export type ProjectRole = 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'REVIEWER' | 'VIEWER';

export type AgentCategory = 'PERSONAL' | 'SHARED' | 'SPECIALIZED';

export type SpecializedAgentRole =
  | 'FRONTEND'
  | 'BACKEND'
  | 'DATABASE'
  | 'TESTING'
  | 'CODE_REVIEWER'
  | 'SECURITY'
  | 'DOCUMENTATION';

export type AgentRunStatus =
  | 'IDLE'
  | 'PLANNING'
  | 'AWAITING_APPROVAL'
  | 'EXECUTING'
  | 'VALIDATING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type ConversationType = 'PERSONAL_AI' | 'SHARED_AI' | 'GROUP_CHAT';

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE' | 'BLOCKED';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export type ExecutionMode = 'sandbox-local' | 'docker' | 'local-agent' | 'hybrid';
export type ExecutionStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'TIMED_OUT';

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

export type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'custom' | 'nexus-builtin';

export type ProjectEventType =
  | 'user.joined'
  | 'user.left'
  | 'chat.message.created'
  | 'chat.message.mentioned'
  | 'chat.typing'
  | 'agent.started'
  | 'agent.progress'
  | 'agent.tool.called'
  | 'agent.approval.requested'
  | 'agent.completed'
  | 'agent.failed'
  | 'file.created'
  | 'file.updated'
  | 'file.deleted'
  | 'file.renamed'
  | 'task.created'
  | 'task.assigned'
  | 'task.completed'
  | 'execution.started'
  | 'execution.output'
  | 'execution.completed'
  | 'git.committed'
  | 'device.connected'
  | 'device.disconnected';

export interface AIPermissionPolicy {
  readFiles: boolean;
  editFiles: boolean;
  deleteFiles: boolean;
  executeCommands: boolean;
  installDependencies: boolean;
  commitChanges: boolean;
  pushChanges: boolean;
  accessSecrets: boolean;
  delegateTasks: boolean;
  sendMessages: boolean;
  requireApprovalFor: string[];
}

export interface ModelCapabilities {
  streaming: boolean;
  toolCalling: boolean;
  vision: boolean;
  structuredOutput: boolean;
  contextWindow: number;
  maxOutputTokens: number;
}

export interface ModelRegistryEntry {
  id: string;
  provider: ProviderId;
  displayName: string;
  description: string;
  capabilities: ModelCapabilities;
  inputCostPer1M: number;
  outputCostPer1M: number;
  requiresApiKey: boolean;
}

export interface UserSummary {
  id: string;
  email: string;
  name: string;
  handle: string;
  avatarColor: string;
  avatarUrl?: string | null;
  theme?: 'dark' | 'light';
}

export interface PresenceUser {
  userId: string;
  name: string;
  handle: string;
  avatarColor: string;
  activeFile?: string | null;
  status: 'online' | 'idle' | 'editing';
  lastSeenAt: string;
}

export interface FileTreeNode {
  id: string;
  path: string;
  name: string;
  isDirectory: boolean;
  language?: string | null;
  sizeBytes: number;
  revision: number;
  updatedAt: string;
  children?: FileTreeNode[];
}

export interface FilePatchRequest {
  path: string;
  baseRevision: number;
  search?: string;
  replace?: string;
  fullContent?: string;
  authorType: 'USER' | 'AGENT';
  authorId: string;
  summary?: string;
}

export interface FilePatchResult {
  applied: boolean;
  conflict: boolean;
  path: string;
  previousRevision: number;
  newRevision: number;
  currentRevision: number;
  conflictReason?: string;
  currentContent?: string;
  diff?: string;
}

export interface ProjectEvent<TPayload = Record<string, unknown>> {
  id: string;
  projectId: string;
  type: ProjectEventType;
  actorType: 'USER' | 'AGENT' | 'SYSTEM';
  actorId: string;
  payload: TPayload;
  timestamp: string;
}

export interface AgentSummary {
  id: string;
  projectId: string;
  ownerUserId: string | null;
  category: AgentCategory;
  specializedRole: SpecializedAgentRole | null;
  name: string;
  handle: string;
  avatarColor: string;
  description: string;
  status: AgentRunStatus;
  config: {
    provider: ProviderId;
    model: string;
    systemPrompt: string;
    temperature: number;
    maxSteps: number;
    permissions: AIPermissionPolicy;
  };
}

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
  handle: string;
  avatarColor: string;
  type: 'access' | 'refresh';
  iat: number;
  exp: number;
}
