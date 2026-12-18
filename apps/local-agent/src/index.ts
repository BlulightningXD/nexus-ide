import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChildProcess, spawn } from 'child_process';
import WebSocket from 'ws';
import type { LocalAgentMessage, ServerToLocalAgentMessage } from '@nexus/workspace-protocol';

export interface LocalAgentConfig {
  realtimeWsUrl: string;
  localDir: string;
}

function safeJoin(root: string, relPath: string): string {
  const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (clean.includes('..') || clean.includes('\0')) {
    throw new Error(`Rejected unsafe relative path: ${relPath}`);
  }
  const abs = path.resolve(root, clean);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (abs !== root && !abs.startsWith(rootWithSep)) {
    throw new Error(`Path escapes local workspace root: ${relPath}`);
  }
  return abs;
}

const BLOCKED_LOCAL_PATTERNS: RegExp[] = [
  /rm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\s+(\/|~|\.\.)/i,
  /mkfs/i,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /format\s+[a-z]:/i,
  /del\s+\/s\s+\/q\s+[a-z]:\\/i,
  /(?:rd|rmdir)\s+\/s/i,
  /curl\s+.*\|\s*(sh|bash)/i,
  /wget\s+.*\|\s*(sh|bash)/i,
  /powershell.*-enc/i,
];

function redactOutput(text: string): string {
  return text
    .replace(/sk-[A-Za-z0-9_-]{16,}/g, '[REDACTED_SECRET]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{20,}/gi, '[REDACTED_SECRET]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_SECRET]');
}

function killLocalTree(child: ChildProcess) {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    // ignore
  }
}

export class NexusLocalAgent {
  private ws: WebSocket | null = null;
  private watcher: fs.FSWatcher | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private deviceId = '';
  private projectId = '';
  private readonly runningProcs = new Map<string, ChildProcess>();
  private readonly recentRemoteHashes = new Map<string, { sha256: string; at: number }>();

  constructor(private readonly config: LocalAgentConfig) {
    fs.mkdirSync(path.resolve(config.localDir), { recursive: true });
  }

  start(): Promise<void> {
    this.stopped = false;
    return this.connect();
  }

  private connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.config.realtimeWsUrl);
      this.ws = ws;
      let acked = false;

      ws.on('open', () => {
        console.log(`[NEXUS Local Agent] Connected to ${this.config.realtimeWsUrl.split('?')[0]}`);
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as ServerToLocalAgentMessage;
          if (msg.type === 'server.ack') {
            this.deviceId = msg.deviceId;
            this.projectId = msg.projectId;
            acked = true;
            this.send({
              type: 'agent.hello',
              deviceId: this.deviceId,
              projectId: this.projectId,
              hostname: os.hostname(),
              platform: `${process.platform}-${process.arch}`,
              localPath: path.resolve(this.config.localDir),
              protocolVersion: '1.0',
            });
            this.startWatcher();
            this.startHeartbeat();
            resolve();
          } else if (msg.type === 'file.sync.write') {
            const abs = safeJoin(path.resolve(this.config.localDir), msg.path);
            const hash = crypto.createHash('sha256').update(msg.content, 'utf8').digest('hex');
            this.recentRemoteHashes.set(msg.path.replace(/\\/g, '/'), { sha256: hash, at: Date.now() });
            fs.mkdirSync(path.dirname(abs), { recursive: true });
            fs.writeFileSync(abs, msg.content, 'utf8');
          } else if (msg.type === 'file.sync.delete') {
            const abs = safeJoin(path.resolve(this.config.localDir), msg.path);
            this.recentRemoteHashes.set(msg.path.replace(/\\/g, '/'), { sha256: '__DELETED__', at: Date.now() });
            if (fs.existsSync(abs)) fs.rmSync(abs, { recursive: true, force: true });
          } else if (msg.type === 'exec.request') {
            this.executeLocalCommand(msg.executionId, msg.command, msg.cwd, msg.timeoutMs);
          } else if (msg.type === 'exec.stop') {
            const proc = this.runningProcs.get(msg.executionId);
            if (proc) {
              killLocalTree(proc);
              this.runningProcs.delete(msg.executionId);
            }
          }
        } catch (err) {
          console.error('[NEXUS Local Agent] Message handling error:', err);
        }
      });

      ws.on('error', (err) => {
        if (!acked) reject(err);
      });

      ws.on('close', () => {
        this.stopHeartbeat();
        if (!this.stopped) {
          console.log('[NEXUS Local Agent] Disconnected; reconnecting in 3s...');
          this.reconnectTimer = setTimeout(() => void this.connect().catch(() => {}), 3000);
        }
      });
    });
  }

  private send(msg: LocalAgentMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.send({ type: 'heartbeat', timestamp: new Date().toISOString() });
    }, 15000);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private startWatcher() {
    if (this.watcher) this.watcher.close();
    const root = path.resolve(this.config.localDir);
    try {
      this.watcher = fs.watch(root, { recursive: true }, (_eventType, filename) => {
        if (!filename) return;
        const rel = filename.replace(/\\/g, '/');
        if (rel.startsWith('.git') || rel.includes('node_modules')) return;
        const abs = path.join(root, rel);
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          const content = fs.readFileSync(abs, 'utf8');
          const sha256 = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
          const recent = this.recentRemoteHashes.get(rel);
          if (recent && recent.sha256 === sha256 && Date.now() - recent.at < 3000) {
            return;
          }
          this.send({
            type: 'file.changed',
            projectId: this.projectId,
            path: rel,
            content,
            sha256,
          });
        } else if (!fs.existsSync(abs)) {
          const recent = this.recentRemoteHashes.get(rel);
          if (recent && recent.sha256 === '__DELETED__' && Date.now() - recent.at < 3000) {
            return;
          }
          this.send({
            type: 'file.deleted',
            projectId: this.projectId,
            path: rel,
          });
        }
      });
    } catch {
      // recursive fs.watch fallback on minimal Linux kernels
    }
  }

  private executeLocalCommand(executionId: string, command: string, cwd: string, timeoutMs: number) {
    for (const pat of BLOCKED_LOCAL_PATTERNS) {
      if (pat.test(command)) {
        this.send({
          type: 'exec.output',
          executionId,
          stream: 'stderr',
          chunk: '[NEXUS Local Agent] Blocked potentially destructive command.\n',
        });
        this.send({ type: 'exec.completed', executionId, exitCode: 126, durationMs: 0 });
        return;
      }
    }
    const root = path.resolve(this.config.localDir);
    const absCwd = safeJoin(root, cwd === '.' ? '' : cwd);
    const start = Date.now();
    const child = spawn(command, [], {
      shell: true,
      cwd: absCwd,
    });
    this.runningProcs.set(executionId, child);

    const timer = setTimeout(() => {
      killLocalTree(child);
    }, Math.min(timeoutMs || 30000, 60000));

    child.stdout?.on('data', (buf: Buffer) => {
      this.send({ type: 'exec.output', executionId, stream: 'stdout', chunk: redactOutput(buf.toString('utf8')) });
    });
    child.stderr?.on('data', (buf: Buffer) => {
      this.send({ type: 'exec.output', executionId, stream: 'stderr', chunk: redactOutput(buf.toString('utf8')) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      this.runningProcs.delete(executionId);
      this.send({
        type: 'exec.completed',
        executionId,
        exitCode: code ?? 1,
        durationMs: Date.now() - start,
      });
    });
  }

  async stop() {
    this.stopped = true;
    this.stopHeartbeat();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.watcher?.close();
    for (const proc of this.runningProcs.values()) proc.kill('SIGTERM');
    this.ws?.close();
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const urlIdx = args.indexOf('--url');
  const dirIdx = args.indexOf('--dir');
  const url = urlIdx !== -1 ? args[urlIdx + 1] : process.env.NEXUS_AGENT_WS_URL;
  const dir = dirIdx !== -1 ? args[dirIdx + 1] : process.env.NEXUS_LOCAL_DIR ?? './nexus-local-workspace';

  if (!url) {
    console.error('Usage: node dist/index.js --url ws://localhost:4001/local-agent?token=<token> --dir <local-dir>');
    process.exit(1);
  }

  const agent = new NexusLocalAgent({ realtimeWsUrl: url, localDir: dir });
  agent.start().catch((err) => {
    console.error('[NEXUS Local Agent] Failed to connect:', err);
    process.exit(1);
  });
}
