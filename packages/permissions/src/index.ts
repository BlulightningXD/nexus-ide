import {
  AIPermissionPolicy,
  AgentCategory,
  ConversationType,
  ProjectRole,
} from '@nexus/shared-types';

const ROLE_WEIGHT: Record<ProjectRole, number> = {
  VIEWER: 1,
  REVIEWER: 2,
  DEVELOPER: 3,
  ADMIN: 4,
  OWNER: 5,
};

export type ProjectAction =
  | 'project.read'
  | 'project.update'
  | 'project.delete'
  | 'members.read'
  | 'members.manage'
  | 'files.read'
  | 'files.write'
  | 'files.delete'
  | 'chat.read'
  | 'chat.write'
  | 'agents.read'
  | 'agents.invoke'
  | 'agents.configure'
  | 'tasks.read'
  | 'tasks.write'
  | 'execution.run'
  | 'git.read'
  | 'git.write'
  | 'approvals.resolve'
  | 'devices.manage';

const ACTION_MIN_ROLE: Record<ProjectAction, ProjectRole> = {
  'project.read': 'VIEWER',
  'project.update': 'ADMIN',
  'project.delete': 'OWNER',
  'members.read': 'VIEWER',
  'members.manage': 'ADMIN',
  'files.read': 'VIEWER',
  'files.write': 'DEVELOPER',
  'files.delete': 'DEVELOPER',
  'chat.read': 'VIEWER',
  'chat.write': 'REVIEWER',
  'agents.read': 'VIEWER',
  'agents.invoke': 'DEVELOPER',
  'agents.configure': 'ADMIN',
  'tasks.read': 'VIEWER',
  'tasks.write': 'DEVELOPER',
  'execution.run': 'DEVELOPER',
  'git.read': 'VIEWER',
  'git.write': 'DEVELOPER',
  'approvals.resolve': 'DEVELOPER',
  'devices.manage': 'DEVELOPER',
};

export function hasMinRole(role: ProjectRole, minRole: ProjectRole): boolean {
  return ROLE_WEIGHT[role] >= ROLE_WEIGHT[minRole];
}

export function canPerformProjectAction(role: ProjectRole, action: ProjectAction): boolean {
  return hasMinRole(role, ACTION_MIN_ROLE[action]);
}

export function canAccessConversation(params: {
  conversationType: ConversationType;
  ownerUserId: string | null;
  requesterUserId: string;
  requesterRole: ProjectRole;
}): boolean {
  if (params.conversationType === 'PERSONAL_AI') {
    return params.ownerUserId === params.requesterUserId;
  }
  return canPerformProjectAction(params.requesterRole, 'chat.read');
}

export function canInvokeAgent(params: {
  agentCategory: AgentCategory;
  agentOwnerUserId: string | null;
  requesterUserId: string;
  requesterRole: ProjectRole;
  isMentionedInSharedChannel?: boolean;
}): { allowed: boolean; reason?: string } {
  if (!canPerformProjectAction(params.requesterRole, 'agents.invoke')) {
    return { allowed: false, reason: `Role ${params.requesterRole} cannot invoke AI agents` };
  }
  if (params.agentCategory === 'PERSONAL') {
    if (params.agentOwnerUserId === params.requesterUserId) {
      return { allowed: true };
    }
    if (params.isMentionedInSharedChannel) {
      // Delegated mention of another teammate's personal agent is allowed for project tasks
      // while NEVER exposing that user's private conversation history.
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Cannot directly invoke another user’s private personal AI outside shared project mentions',
    };
  }
  return { allowed: true };
}

export function getDefaultAIPolicy(category: AgentCategory): AIPermissionPolicy {
  if (category === 'SHARED') {
    return {
      readFiles: true,
      editFiles: true,
      deleteFiles: false,
      executeCommands: true,
      installDependencies: false,
      commitChanges: true,
      pushChanges: false,
      accessSecrets: false,
      delegateTasks: true,
      sendMessages: true,
      requireApprovalFor: ['delete_file', 'execute_command', 'git_commit', 'git_push'],
    };
  }
  if (category === 'SPECIALIZED') {
    return {
      readFiles: true,
      editFiles: true,
      deleteFiles: false,
      executeCommands: true,
      installDependencies: false,
      commitChanges: false,
      pushChanges: false,
      accessSecrets: false,
      delegateTasks: false,
      sendMessages: true,
      requireApprovalFor: ['delete_file', 'execute_command', 'git_commit'],
    };
  }
  // PERSONAL
  return {
    readFiles: true,
    editFiles: true,
    deleteFiles: true,
    executeCommands: true,
    installDependencies: false,
    commitChanges: true,
    pushChanges: false,
    accessSecrets: false,
    delegateTasks: true,
    sendMessages: true,
    requireApprovalFor: ['delete_file', 'execute_command', 'git_commit', 'git_push'],
  };
}

export interface ToolAuthDecision {
  allowed: boolean;
  requiresApproval: boolean;
  reason?: string;
}

const TOOL_POLICY_MAP: Record<string, keyof Omit<AIPermissionPolicy, 'requireApprovalFor'>> = {
  read_file: 'readFiles',
  list_directory: 'readFiles',
  search_files: 'readFiles',
  search_code: 'readFiles',
  git_status: 'readFiles',
  git_diff: 'readFiles',
  git_log: 'readFiles',
  inspect_errors: 'readFiles',
  get_process_output: 'readFiles',
  list_processes: 'readFiles',
  create_file: 'editFiles',
  update_file: 'editFiles',
  rename_file: 'editFiles',
  propose_patch: 'readFiles',
  apply_patch: 'editFiles',
  delete_file: 'deleteFiles',
  execute_command: 'executeCommands',
  stop_process: 'executeCommands',
  run_tests: 'executeCommands',
  run_linter: 'executeCommands',
  git_commit: 'commitChanges',
  git_branch: 'commitChanges',
  git_push: 'pushChanges',
  send_message: 'sendMessages',
  mention_user: 'sendMessages',
  mention_agent: 'delegateTasks',
  create_task: 'delegateTasks',
  assign_task: 'delegateTasks',
  delegate_task: 'delegateTasks',
};

const TOOL_MIN_USER_ROLE: Record<string, ProjectRole> = {
  read_file: 'VIEWER',
  list_directory: 'VIEWER',
  search_files: 'VIEWER',
  search_code: 'VIEWER',
  git_status: 'VIEWER',
  git_diff: 'VIEWER',
  git_log: 'VIEWER',
  inspect_errors: 'VIEWER',
  propose_patch: 'REVIEWER',
  create_file: 'DEVELOPER',
  update_file: 'DEVELOPER',
  apply_patch: 'DEVELOPER',
  rename_file: 'DEVELOPER',
  delete_file: 'DEVELOPER',
  execute_command: 'DEVELOPER',
  stop_process: 'DEVELOPER',
  run_tests: 'DEVELOPER',
  run_linter: 'DEVELOPER',
  git_commit: 'DEVELOPER',
  git_branch: 'DEVELOPER',
  git_push: 'ADMIN',
  send_message: 'REVIEWER',
  mention_user: 'REVIEWER',
  mention_agent: 'DEVELOPER',
  create_task: 'DEVELOPER',
  assign_task: 'DEVELOPER',
  delegate_task: 'DEVELOPER',
};

export function evaluateToolAuthorization(params: {
  invokerRole: ProjectRole;
  policy: AIPermissionPolicy;
  toolName: string;
  alreadyApproved?: boolean;
}): ToolAuthDecision {
  const minRole = TOOL_MIN_USER_ROLE[params.toolName] ?? 'ADMIN';
  if (!hasMinRole(params.invokerRole, minRole)) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `User role ${params.invokerRole} lacks permission for tool ${params.toolName} (requires ${minRole})`,
    };
  }

  const policyKey = TOOL_POLICY_MAP[params.toolName];
  if (!policyKey) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Unknown tool: ${params.toolName}`,
    };
  }

  if (!params.policy[policyKey]) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Agent AI policy disables ${policyKey} (blocking ${params.toolName})`,
    };
  }

  const requiresApproval =
    !params.alreadyApproved &&
    Array.isArray(params.policy.requireApprovalFor) &&
    params.policy.requireApprovalFor.includes(params.toolName);

  return {
    allowed: true,
    requiresApproval,
  };
}
