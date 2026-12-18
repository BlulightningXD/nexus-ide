import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChildProcess, spawn } from 'child_process';
import { eq } from 'drizzle-orm';
import { executions, workspaces, type NexusDb } from '@nexus/database';
import type { NexusEventBus } from '@nexus/events';
import { redactSecrets, safeResolveWorkspacePath } from './security';

const DANGEROUS_COMMAND_PATTERNS: RegExp[] = [
  /rm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive)\s+(\/|~|\.\.)/i,
  /mkfs/i,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /format\s+[a-z]:/i,
  /del\s+\/s\s+\/q\s+[a-z]:\\/i,
  /(?:rd|rmdir)\s+\/s/i,
  /Remove-Item\b.*-Recurse.*([a-z]:\\|\.\.)/i,
  /chmod\s+(-R\s+)?777\s+\//i,
  /\bdd\s+if=/i,
  />\s*\/dev\/sd[a-z]/i,
  /:\(\)\{\s*:\|:&\s*\};:/,
  /curl\s+.*\|\s*(sh|bash)/i,
  /wget\s+.*\|\s*(sh|bash)/i,
  /powershell.*-enc/i,
  /\b(Invoke-Expression|iex)\b/i,
  /\bnc\s+.*-e\b/i,
  /\.nexus-data/i,
];

const FORBIDDEN_ENV_OVERRIDES = new Set([
  'PATH',
  'HOME',
  'USERPROFILE',
  'COMSPEC',
  'SYSTEMROOT',
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'DYLD_INSERT_LIBRARIES',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'CREDENTIAL_ENCRYPTION_KEY',
  'DATABASE_URL',
]);

function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore already exited
    }
  }
}

export interface ActiveProcessInfo {
  executionId: string;
  projectId: string;
  command: string;
  environment: string;
  startedAt: string;
  output: string;
  child: ChildProcess;
}

export class SandboxExecutionService {
  private readonly activeProcesses = new Map<string, ActiveProcessInfo>();

  constructor(
    private readonly db: NexusDb,
    private readonly eventBus?: NexusEventBus,
  ) {}

  validateCommand(command: string): void {
    const trimmed = command.trim();
    if (!trimmed) throw new Error('Command cannot be empty');
    if (trimmed.length > 2000) throw new Error('Command exceeds maximum length');
    for (const pattern of DANGEROUS_COMMAND_PATTERNS) {
      if (pattern.test(trimmed)) {
        throw new Error('Blocked potentially destructive host command by NEXUS sandbox policy');
      }
    }
  }

  listRunning(projectId: string) {
    return Array.from(this.activeProcesses.values())
      .filter((p) => p.projectId === projectId)
      .map((p) => ({
        executionId: p.executionId,
        command: p.command,
        environment: p.environment,
        startedAt: p.startedAt,
      }));
  }

  getProcessOutput(executionId: string): string | null {
    const active = this.activeProcesses.get(executionId);
    return active ? active.output : null;
  }

  async stopProcess(executionId: string, projectId?: string): Promise<boolean> {
    const active = this.activeProcesses.get(executionId);
    if (!active) return false;
    if (projectId && active.projectId !== projectId) return false;
    killProcessTree(active.child);
    this.activeProcesses.delete(executionId);
    await this.db
      .update(executions)
      .set({ status: 'CANCELLED', completedAt: new Date() })
      .where(eq(executions.id, executionId));
    return true;
  }

  async execute(params: {
    projectId: string;
    command: string;
    cwd?: string;
    triggeredByType: 'USER' | 'AGENT';
    triggeredById: string;
    timeoutMs?: number;
    onOutput?: (chunk: string) => void;
  }): Promise<{
    executionId: string;
    environment: string;
    status: string;
    exitCode: number | null;
    output: string;
    durationMs: number;
  }> {
    this.validateCommand(params.command);

    const wsRows = await this.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.projectId, params.projectId));
    if (wsRows.length === 0) {
      throw new Error(`Workspace not found for project ${params.projectId}`);
    }
    const ws = wsRows[0];
    const resolvedCwd = safeResolveWorkspacePath(ws.rootPath, params.cwd ?? '');
    const executionMode = process.env.EXECUTION_MODE ?? ws.executionMode ?? 'sandbox-local';
    const timeoutMs = Math.min(
      params.timeoutMs ?? Number(process.env.EXECUTION_TIMEOUT_MS ?? 30000),
      60000,
    );
    const maxOutputBytes = Number(process.env.EXECUTION_MAX_OUTPUT_BYTES ?? 262144);

    const executionId = `exe_${crypto.randomUUID().slice(0, 10)}`;
    const startedAt = Date.now();

    await this.db.insert(executions).values({
      id: executionId,
      projectId: params.projectId,
      workspaceId: ws.id,
      triggeredByType: params.triggeredByType,
      triggeredById: params.triggeredById,
      environment: executionMode,
      command: params.command,
      cwd: resolvedCwd.relPath || '.',
      status: 'RUNNING',
      output: '',
    });

    await this.eventBus?.publish({
      projectId: params.projectId,
      type: 'execution.started',
      actorType: params.triggeredByType,
      actorId: params.triggeredById,
      payload: {
        executionId,
        command: params.command,
        environment: executionMode,
      },
    });

    return new Promise((resolve) => {
      // Scrub sensitive host secrets before spawning child while keeping OS runtime vars
      // Put tool caches (e.g. npm-cache) outside the project workspace so Explorer stays clean
      const sandboxHome = path.join(os.tmpdir(), 'nexus-sandbox-home');
      fs.mkdirSync(sandboxHome, { recursive: true });
      const sanitizedWsEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(ws.envConfig ?? {})) {
        if (!FORBIDDEN_ENV_OVERRIDES.has(k.toUpperCase()) && typeof v === 'string') {
          sanitizedWsEnv[k] = v;
        }
      }

      const safeEnv: Record<string, string> = {
        ...sanitizedWsEnv,
        PATH: process.env.PATH ?? process.env.Path ?? '',
        SystemRoot: process.env.SystemRoot ?? '',
        ComSpec: process.env.ComSpec ?? '',
        PATHEXT: process.env.PATHEXT ?? '',
        TEMP: process.env.TEMP ?? os.tmpdir(),
        TMP: process.env.TMP ?? os.tmpdir(),
        NODE_ENV: 'development',
        HOME: sandboxHome,
        USERPROFILE: sandboxHome,
        npm_config_cache: path.join(sandboxHome, 'npm-cache'),
        NEXUS_WORKSPACE: ws.rootPath,
        NEXUS_EXECUTION_MODE: executionMode,
      };

      let child: ChildProcess;
      if (executionMode === 'docker') {
        const dockerImage = process.env.DOCKER_SANDBOX_IMAGE ?? 'node:22-alpine';
        child = spawn(
          'docker',
          [
            'run',
            '--rm',
            '--network=none',
            `--cpus=${ws.resourceLimits?.cpuCores ?? 1}`,
            `--memory=${ws.resourceLimits?.memoryMb ?? 512}m`,
            '--pids-limit=128',
            '-v',
            `${ws.rootPath}:/workspace`,
            '-w',
            resolvedCwd.relPath ? `/workspace/${resolvedCwd.relPath}` : '/workspace',
            dockerImage,
            'sh',
            '-c',
            params.command,
          ],
          { env: safeEnv },
        );
      } else {
        child = spawn(params.command, [], {
          shell: true,
          cwd: resolvedCwd.absPath,
          env: safeEnv,
          detached: process.platform !== 'win32',
        });
      }

      let output = '';
      let timedOut = false;

      const info: ActiveProcessInfo = {
        executionId,
        projectId: params.projectId,
        command: params.command,
        environment: executionMode,
        startedAt: new Date(startedAt).toISOString(),
        output: '',
        child,
      };
      this.activeProcesses.set(executionId, info);

      const handleChunk = (buf: Buffer) => {
        const clean = redactSecrets(buf.toString('utf8'));
        if (Buffer.byteLength(output, 'utf8') < maxOutputBytes) {
          output += clean;
          info.output = output;
        }
        params.onOutput?.(clean);
        void this.eventBus?.publish({
          projectId: params.projectId,
          type: 'execution.output',
          actorType: params.triggeredByType,
          actorId: params.triggeredById,
          payload: { executionId, chunk: clean },
        });
      };

      child.stdout?.on('data', handleChunk);
      child.stderr?.on('data', handleChunk);

      const timer = setTimeout(() => {
        timedOut = true;
        killProcessTree(child);
      }, timeoutMs);

      const finalize = async (exitCode: number | null) => {
        clearTimeout(timer);
        this.activeProcesses.delete(executionId);
        const durationMs = Date.now() - startedAt;
        const status = timedOut
          ? 'TIMED_OUT'
          : exitCode === 0
            ? 'COMPLETED'
            : 'FAILED';

        if (timedOut) {
          output += `\n[NEXUS Sandbox] Execution timed out after ${timeoutMs}ms.`;
        }

        await this.db
          .update(executions)
          .set({
            status,
            exitCode,
            output,
            durationMs,
            completedAt: new Date(),
          })
          .where(eq(executions.id, executionId));

        await this.eventBus?.publish({
          projectId: params.projectId,
          type: 'execution.completed',
          actorType: params.triggeredByType,
          actorId: params.triggeredById,
          payload: { executionId, status, exitCode, durationMs },
        });

        resolve({
          executionId,
          environment: executionMode,
          status,
          exitCode,
          output,
          durationMs,
        });
      };

      child.on('error', (err) => {
        output += `\n[NEXUS Sandbox Error] ${err.message}`;
        void finalize(1);
      });

      child.on('close', (code) => {
        void finalize(code);
      });
    });
  }
}
