import * as crypto from 'crypto';
import { agents, messages, tasks, type NexusDb } from '@nexus/database';
import type { NexusEventBus } from '@nexus/events';
import type { ToolDefinition } from '@nexus/model-providers';
import { evaluateToolAuthorization } from '@nexus/permissions';
import type { AIPermissionPolicy, ProjectRole } from '@nexus/shared-types';
import { and, eq } from 'drizzle-orm';
import { WorkspaceFilesystemService } from './filesystem';
import { WorkspaceGitService } from './git';
import { SandboxExecutionService } from './sandbox';

export const NEXUS_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'read_file',
    description: 'Read a project file and return its contents and current revision number.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
  },
  {
    name: 'create_file',
    description: 'Create a new file in the project workspace.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' }, content: { type: 'string' } },
      required: ['path', 'content'],
    },
  },
  {
    name: 'update_file',
    description: 'Update an existing file with revision-checked full content.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        baseRevision: { type: 'number' },
        content: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'propose_patch',
    description: 'Preview a patch diff without applying it to disk.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' }, search: { type: 'string' }, replace: { type: 'string' } },
      required: ['path', 'search', 'replace'],
    },
  },
  {
    name: 'apply_patch',
    description: 'Apply a revision-aware search/replace or full patch with conflict detection.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        baseRevision: { type: 'number' },
        search: { type: 'string' },
        replace: { type: 'string' },
        fullContent: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['path'],
    },
  },
  {
    name: 'delete_file',
    description: 'Delete a file from the project workspace (may require human approval).',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
  },
  {
    name: 'rename_file',
    description: 'Rename or move a file within the project workspace.',
    parameters: {
      type: 'object',
      properties: { fromPath: { type: 'string' }, toPath: { type: 'string' } },
      required: ['fromPath', 'toPath'],
    },
  },
  {
    name: 'list_directory',
    description: 'List files and directories inside the project workspace.',
    parameters: { type: 'object', properties: { path: { type: 'string' } } },
  },
  {
    name: 'search_files',
    description: 'Search project files by filename/path pattern.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
  {
    name: 'search_code',
    description: 'Search text across all project files.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
  {
    name: 'execute_command',
    description: 'Run a shell command in the isolated project sandbox.',
    parameters: {
      type: 'object',
      properties: { command: { type: 'string' }, cwd: { type: 'string' } },
      required: ['command'],
    },
  },
  {
    name: 'list_processes',
    description: 'List currently running processes in the project workspace.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'stop_process',
    description: 'Stop a running process by executionId.',
    parameters: {
      type: 'object',
      properties: { executionId: { type: 'string' } },
      required: ['executionId'],
    },
  },
  {
    name: 'get_process_output',
    description: 'Get live output of a running process.',
    parameters: {
      type: 'object',
      properties: { executionId: { type: 'string' } },
      required: ['executionId'],
    },
  },
  {
    name: 'git_status',
    description: 'Inspect git branch and modified files.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'git_diff',
    description: 'Inspect git diff for the repository or a specific file.',
    parameters: { type: 'object', properties: { path: { type: 'string' } } },
  },
  {
    name: 'git_log',
    description: 'Inspect recent git commits.',
    parameters: { type: 'object', properties: { limit: { type: 'number' } } },
  },
  {
    name: 'git_branch',
    description: 'List or create/checkout git branches.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' }, create: { type: 'boolean' } },
    },
  },
  {
    name: 'git_commit',
    description: 'Commit workspace changes with a commit message.',
    parameters: {
      type: 'object',
      properties: { message: { type: 'string' } },
      required: ['message'],
    },
  },
  {
    name: 'run_tests',
    description: 'Run the project test suite in the sandbox.',
    parameters: { type: 'object', properties: { command: { type: 'string' } } },
  },
  {
    name: 'run_linter',
    description: 'Run the project linter in the sandbox.',
    parameters: { type: 'object', properties: { command: { type: 'string' } } },
  },
  {
    name: 'inspect_errors',
    description: 'Inspect recent execution/syntax diagnostics in the workspace.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'create_task',
    description: 'Create a shared project task.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string' },
        assigneeAgentHandle: { type: 'string' },
        targetFiles: { type: 'array', items: { type: 'string' } },
      },
      required: ['title'],
    },
  },
  {
    name: 'delegate_task',
    description: 'Delegate a task to another AI agent by handle (e.g. TestingAgent, ReviewerAgent, SharedAI).',
    parameters: {
      type: 'object',
      properties: {
        agentHandle: { type: 'string' },
        title: { type: 'string' },
        instructions: { type: 'string' },
        targetFiles: { type: 'array', items: { type: 'string' } },
      },
      required: ['agentHandle', 'title'],
    },
  },
  {
    name: 'send_message',
    description: 'Post a message to the project Group Chat.',
    parameters: {
      type: 'object',
      properties: { content: { type: 'string' }, conversationId: { type: 'string' } },
      required: ['content'],
    },
  },
];

export interface ToolExecutionContext {
  projectId: string;
  agentId: string;
  agentName: string;
  agentColor: string;
  invokerUserId: string;
  invokerRole: ProjectRole;
  policy: AIPermissionPolicy;
  alreadyApproved?: boolean;
  groupConversationId?: string;
  delegationDepth?: number;
  onDelegateTask?: (params: {
    taskId: string;
    targetAgentId: string;
    targetHandle: string;
    instructions: string;
    targetFiles: string[];
  }) => Promise<{ runId: string; status: string; output: string }>;
}

export interface ToolGatewayResult {
  status: 'SUCCEEDED' | 'DENIED' | 'AWAITING_APPROVAL' | 'FAILED';
  data?: Record<string, unknown>;
  error?: string;
  approvalReason?: string;
}

export class ControlledToolGateway {
  constructor(
    private readonly db: NexusDb,
    private readonly fsService: WorkspaceFilesystemService,
    private readonly sandbox: SandboxExecutionService,
    private readonly git: WorkspaceGitService,
    private readonly eventBus?: NexusEventBus,
  ) {}

  async execute(
    ctx: ToolExecutionContext,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<ToolGatewayResult> {
    const auth = evaluateToolAuthorization({
      invokerRole: ctx.invokerRole,
      policy: ctx.policy,
      toolName,
      alreadyApproved: ctx.alreadyApproved,
    });

    if (!auth.allowed) {
      return { status: 'DENIED', error: auth.reason ?? 'Tool authorization denied' };
    }

    if (auth.requiresApproval) {
      return {
        status: 'AWAITING_APPROVAL',
        approvalReason: `Agent ${ctx.agentName} requests approval to run "${toolName}" with args ${JSON.stringify(args).slice(0, 200)}`,
      };
    }

    try {
      switch (toolName) {
        case 'read_file': {
          const data = await this.fsService.readFile(ctx.projectId, String(args.path ?? ''));
          return { status: 'SUCCEEDED', data };
        }
        case 'create_file': {
          const data = await this.fsService.createEntry({
            projectId: ctx.projectId,
            path: String(args.path ?? ''),
            isDirectory: false,
            content: String(args.content ?? ''),
            authorType: 'AGENT',
            authorId: ctx.agentId,
          });
          return { status: 'SUCCEEDED', data: data as Record<string, unknown> };
        }
        case 'update_file': {
          const targetPath = String(args.path ?? '');
          let baseRevision = typeof args.baseRevision === 'number' ? args.baseRevision : undefined;
          if (baseRevision === undefined) {
            const cur = await this.fsService.readFile(ctx.projectId, targetPath);
            baseRevision = cur.revision;
          }
          const res = await this.fsService.applyPatch(ctx.projectId, {
            path: targetPath,
            baseRevision,
            fullContent: String(args.content ?? ''),
            authorType: 'AGENT',
            authorId: ctx.agentId,
            summary: String(args.summary ?? `Updated by ${ctx.agentName}`),
          });
          return { status: 'SUCCEEDED', data: res as unknown as Record<string, unknown> };
        }
        case 'propose_patch': {
          const cur = await this.fsService.readFile(ctx.projectId, String(args.path ?? ''));
          const search = String(args.search ?? '');
          const replace = String(args.replace ?? '');
          const matched = cur.content.includes(search);
          return {
            status: 'SUCCEEDED',
            data: {
              path: cur.path,
              baseRevision: cur.revision,
              canApply: matched,
              preview: matched ? cur.content.replace(search, replace) : null,
            },
          };
        }
        case 'apply_patch': {
          const targetPath = String(args.path ?? '');
          let baseRevision = typeof args.baseRevision === 'number' ? args.baseRevision : undefined;
          if (baseRevision === undefined) {
            const cur = await this.fsService.readFile(ctx.projectId, targetPath);
            baseRevision = cur.revision;
          }
          const res = await this.fsService.applyPatch(ctx.projectId, {
            path: targetPath,
            baseRevision,
            search: typeof args.search === 'string' ? args.search : undefined,
            replace: typeof args.replace === 'string' ? args.replace : undefined,
            fullContent: typeof args.fullContent === 'string' ? args.fullContent : undefined,
            authorType: 'AGENT',
            authorId: ctx.agentId,
            summary: String(args.summary ?? `Patched by ${ctx.agentName}`),
          });
          return { status: 'SUCCEEDED', data: res as unknown as Record<string, unknown> };
        }
        case 'delete_file': {
          const data = await this.fsService.deleteEntry({
            projectId: ctx.projectId,
            path: String(args.path ?? ''),
            authorType: 'AGENT',
            authorId: ctx.agentId,
          });
          return { status: 'SUCCEEDED', data };
        }
        case 'rename_file': {
          const data = await this.fsService.renameEntry({
            projectId: ctx.projectId,
            fromPath: String(args.fromPath ?? ''),
            toPath: String(args.toPath ?? ''),
            authorType: 'AGENT',
            authorId: ctx.agentId,
          });
          return { status: 'SUCCEEDED', data };
        }
        case 'list_directory': {
          const entries = await this.fsService.listFlatFiles(ctx.projectId);
          const prefix = String(args.path ?? '').replace(/^\/+|\/+$/g, '');
          const filtered = prefix
            ? entries.filter((e) => e.path === prefix || e.path.startsWith(`${prefix}/`))
            : entries;
          return { status: 'SUCCEEDED', data: { entries: filtered } };
        }
        case 'search_files': {
          const entries = await this.fsService.searchFiles(ctx.projectId, String(args.query ?? ''));
          return { status: 'SUCCEEDED', data: { entries } };
        }
        case 'search_code': {
          const matches = await this.fsService.searchCode(ctx.projectId, String(args.query ?? ''));
          return { status: 'SUCCEEDED', data: { matches } };
        }
        case 'execute_command': {
          const res = await this.sandbox.execute({
            projectId: ctx.projectId,
            command: String(args.command ?? ''),
            cwd: typeof args.cwd === 'string' ? args.cwd : '',
            triggeredByType: 'AGENT',
            triggeredById: ctx.agentId,
          });
          return { status: 'SUCCEEDED', data: res };
        }
        case 'list_processes': {
          return { status: 'SUCCEEDED', data: { processes: this.sandbox.listRunning(ctx.projectId) } };
        }
        case 'stop_process': {
          const stopped = await this.sandbox.stopProcess(String(args.executionId ?? ''));
          return { status: 'SUCCEEDED', data: { stopped } };
        }
        case 'get_process_output': {
          const output = this.sandbox.getProcessOutput(String(args.executionId ?? ''));
          return { status: 'SUCCEEDED', data: { output } };
        }
        case 'run_tests': {
          const cmd = typeof args.command === 'string' && args.command.trim() ? args.command : 'npm test';
          const res = await this.sandbox.execute({
            projectId: ctx.projectId,
            command: cmd,
            triggeredByType: 'AGENT',
            triggeredById: ctx.agentId,
          });
          return { status: 'SUCCEEDED', data: res };
        }
        case 'run_linter': {
          const cmd = typeof args.command === 'string' && args.command.trim() ? args.command : 'npm run lint';
          const res = await this.sandbox.execute({
            projectId: ctx.projectId,
            command: cmd,
            triggeredByType: 'AGENT',
            triggeredById: ctx.agentId,
          });
          return { status: 'SUCCEEDED', data: res };
        }
        case 'inspect_errors': {
          const st = await this.git.status(ctx.projectId);
          return { status: 'SUCCEEDED', data: { gitStatus: st, runningProcesses: this.sandbox.listRunning(ctx.projectId) } };
        }
        case 'git_status': {
          const data = await this.git.status(ctx.projectId);
          return { status: 'SUCCEEDED', data };
        }
        case 'git_diff': {
          const diff = await this.git.diff(ctx.projectId, typeof args.path === 'string' ? args.path : undefined);
          return { status: 'SUCCEEDED', data: { diff } };
        }
        case 'git_log': {
          const data = await this.git.log(ctx.projectId, typeof args.limit === 'number' ? args.limit : 15);
          return { status: 'SUCCEEDED', data };
        }
        case 'git_branch': {
          if (typeof args.name === 'string' && args.name.trim()) {
            const data = await this.git.checkoutBranch(ctx.projectId, args.name, Boolean(args.create));
            return { status: 'SUCCEEDED', data };
          }
          const branches = await this.git.listBranches(ctx.projectId);
          return { status: 'SUCCEEDED', data: { branches } };
        }
        case 'git_commit': {
          const data = await this.git.commit({
            projectId: ctx.projectId,
            message: String(args.message ?? `Commit by ${ctx.agentName}`),
            authorName: ctx.agentName,
            authorEmail: `${ctx.agentName.toLowerCase().replace(/\s+/g, '')}@nexus.agent`,
            authorId: ctx.agentId,
          });
          return { status: 'SUCCEEDED', data };
        }
        case 'create_task':
        case 'delegate_task':
        case 'assign_task': {
          let assigneeAgentId: string | null = null;
          let resolvedHandle = '';
          const rawHandle = String(args.agentHandle ?? args.assigneeAgentHandle ?? '').replace(/^@/, '').trim();
          if (rawHandle) {
            const projectAgents = await this.db
              .select()
              .from(agents)
              .where(eq(agents.projectId, ctx.projectId));
            const matched = projectAgents.find(
              (a) => a.handle.toLowerCase() === rawHandle.toLowerCase(),
            );
            if (matched) {
              assigneeAgentId = matched.id;
              resolvedHandle = matched.handle;
            } else if (toolName === 'delegate_task') {
              return {
                status: 'FAILED',
                error: `Target agent "@${rawHandle}" not found in project. Available agents: ${projectAgents.map((a) => '@' + a.handle).join(', ')}`,
              };
            }
          }

          const depth = ctx.delegationDepth ?? 0;
          if (toolName === 'delegate_task' && depth >= 2) {
            return {
              status: 'FAILED',
              error: 'Delegation depth limit reached (max 2 hops) to prevent cyclic agent loops.',
            };
          }

          const targetFiles = Array.isArray(args.targetFiles) ? (args.targetFiles as string[]) : [];
          const instructions = String(args.instructions ?? args.description ?? args.title ?? '').trim();
          const taskId = `tsk_${crypto.randomUUID().slice(0, 10)}`;

          await this.db.insert(tasks).values({
            id: taskId,
            projectId: ctx.projectId,
            title: String(args.title ?? `Delegated to @${resolvedHandle || 'Team'}`),
            description: instructions,
            status: toolName === 'delegate_task' && assigneeAgentId ? 'IN_PROGRESS' : 'TODO',
            priority: String(args.priority ?? 'MEDIUM'),
            createdByAgentId: ctx.agentId,
            assigneeAgentId,
            targetFiles,
          });

          await this.eventBus?.publish({
            projectId: ctx.projectId,
            type: assigneeAgentId ? 'task.assigned' : 'task.created',
            actorType: 'AGENT',
            actorId: ctx.agentId,
            payload: { taskId, title: String(args.title ?? ''), assigneeHandle: resolvedHandle || null },
          });

          if (toolName === 'delegate_task' && assigneeAgentId && ctx.onDelegateTask) {
            const delegated = await ctx.onDelegateTask({
              taskId,
              targetAgentId: assigneeAgentId,
              targetHandle: resolvedHandle,
              instructions,
              targetFiles,
            });
            await this.db
              .update(tasks)
              .set({
                status: delegated.status === 'COMPLETED' ? 'IN_REVIEW' : 'BLOCKED',
                resultSummary: delegated.output.slice(0, 600),
                updatedAt: new Date(),
              })
              .where(eq(tasks.id, taskId));

            return {
              status: 'SUCCEEDED',
              data: {
                taskId,
                assigneeAgentId,
                handle: resolvedHandle,
                delegatedRunId: delegated.runId,
                delegatedStatus: delegated.status,
                delegatedOutput: delegated.output,
              },
            };
          }

          return { status: 'SUCCEEDED', data: { taskId, assigneeAgentId, handle: resolvedHandle || rawHandle } };
        }
        case 'send_message':
        case 'mention_user':
        case 'mention_agent': {
          const convId = String(args.conversationId ?? ctx.groupConversationId ?? '');
          if (!convId) {
            return { status: 'FAILED', error: 'No target conversationId available' };
          }
          const msgId = `msg_${crypto.randomUUID().slice(0, 10)}`;
          const content = String(args.content ?? '');
          await this.db.insert(messages).values({
            id: msgId,
            conversationId: convId,
            projectId: ctx.projectId,
            senderType: 'AGENT',
            senderAgentId: ctx.agentId,
            senderName: ctx.agentName,
            senderColor: ctx.agentColor,
            content,
          });
          await this.eventBus?.publish({
            projectId: ctx.projectId,
            type: 'chat.message.created',
            actorType: 'AGENT',
            actorId: ctx.agentId,
            payload: { messageId: msgId, conversationId: convId, content },
          });
          return { status: 'SUCCEEDED', data: { messageId: msgId } };
        }
        default:
          return { status: 'FAILED', error: `Unsupported tool: ${toolName}` };
      }
    } catch (err) {
      return {
        status: 'FAILED',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
