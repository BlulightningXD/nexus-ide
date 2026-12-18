import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  real,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import type { AIPermissionPolicy } from '@nexus/shared-types';

// 1. users
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    name: text('name').notNull(),
    handle: text('handle').notNull(),
    avatarColor: text('avatar_color').notNull().default('#3b82f6'),
    avatarUrl: text('avatar_url'),
    bio: text('bio').default(''),
    theme: text('theme').notNull().default('dark'),
    googleId: text('google_id'),
    defaultProvider: text('default_provider').notNull().default('nexus-builtin'),
    defaultModel: text('default_model').notNull().default('nexus-coder-v1'),
    monthlyTokenBudget: integer('monthly_token_budget').notNull().default(2000000),
    preferences: jsonb('preferences').$type<Record<string, unknown>>().notNull().default({}),
    passwordResetToken: text('password_reset_token'),
    passwordResetExpiresAt: timestamp('password_reset_expires_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_email_idx').on(t.email),
    uniqueIndex('users_handle_idx').on(t.handle),
  ],
);

// 2. projects
export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull().default(''),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    visibility: text('visibility').notNull().default('private'),
    inviteCode: text('invite_code').notNull(),
    defaultBranch: text('default_branch').notNull().default('main'),
    template: text('template').notNull().default('blank'),
    gitRemoteUrl: text('git_remote_url'),
    status: text('status').notNull().default('ready'),
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('projects_slug_idx').on(t.slug),
    uniqueIndex('projects_invite_code_idx').on(t.inviteCode),
    index('projects_owner_idx').on(t.ownerId),
  ],
);

// 3. project_members
export const projectMembers = pgTable(
  'project_members',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('DEVELOPER'),
    joinedAt: timestamp('joined_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('project_members_unique_idx').on(t.projectId, t.userId),
    index('project_members_user_idx').on(t.userId),
  ],
);

// 4. workspaces
export const workspaces = pgTable(
  'workspaces',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    rootPath: text('root_path').notNull(),
    executionMode: text('execution_mode').notNull().default('sandbox-local'),
    containerId: text('container_id'),
    status: text('status').notNull().default('active'),
    envConfig: jsonb('env_config').$type<Record<string, string>>().notNull().default({}),
    resourceLimits: jsonb('resource_limits')
      .$type<{ cpuCores: number; memoryMb: number; timeoutMs: number }>()
      .notNull()
      .default({ cpuCores: 1, memoryMb: 512, timeoutMs: 30000 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('workspaces_project_idx').on(t.projectId)],
);

// 5. files
export const files = pgTable(
  'files',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    name: text('name').notNull(),
    isDirectory: boolean('is_directory').notNull().default(false),
    language: text('language'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    revision: integer('revision').notNull().default(1),
    contentHash: text('content_hash').notNull().default(''),
    yjsStateBase64: text('yjs_state_base64'),
    lastModifiedBy: text('last_modified_by'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('files_project_path_idx').on(t.projectId, t.path),
    index('files_project_idx').on(t.projectId),
  ],
);

// 6. file_versions
export const fileVersions = pgTable(
  'file_versions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    fileId: text('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    revision: integer('revision').notNull(),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    authorType: text('author_type').notNull().default('USER'),
    authorId: text('author_id').notNull(),
    summary: text('summary').default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('file_versions_file_rev_idx').on(t.fileId, t.revision),
    index('file_versions_project_idx').on(t.projectId),
  ],
);

// 7. agents
export const agents = pgTable(
  'agents',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    category: text('category').notNull(), // PERSONAL | SHARED | SPECIALIZED
    specializedRole: text('specialized_role'),
    name: text('name').notNull(),
    handle: text('handle').notNull(),
    avatarColor: text('avatar_color').notNull().default('#8b5cf6'),
    description: text('description').notNull().default(''),
    status: text('status').notNull().default('IDLE'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('agents_project_handle_idx').on(t.projectId, t.handle),
    index('agents_project_idx').on(t.projectId),
    index('agents_owner_idx').on(t.ownerUserId),
  ],
);

// 8. agent_configs
export const agentConfigs = pgTable(
  'agent_configs',
  {
    id: text('id').primaryKey(),
    agentId: text('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull().default('nexus-builtin'),
    model: text('model').notNull().default('nexus-coder-v1'),
    systemPrompt: text('system_prompt').notNull().default(''),
    temperature: real('temperature').notNull().default(0.2),
    maxSteps: integer('max_steps').notNull().default(8),
    tokenBudget: integer('token_budget').notNull().default(64000),
    permissions: jsonb('permissions').$type<AIPermissionPolicy>().notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('agent_configs_agent_idx').on(t.agentId)],
);

// 9. conversations
export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // PERSONAL_AI | SHARED_AI | GROUP_CHAT
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    title: text('title').notNull().default('Conversation'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('conversations_project_type_idx').on(t.projectId, t.type),
    index('conversations_owner_idx').on(t.ownerUserId),
  ],
);

// 10. messages
export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    senderType: text('sender_type').notNull(), // USER | AGENT | SYSTEM
    senderUserId: text('sender_user_id').references(() => users.id, { onDelete: 'set null' }),
    senderAgentId: text('sender_agent_id').references(() => agents.id, { onDelete: 'set null' }),
    senderName: text('sender_name').notNull(),
    senderColor: text('sender_color').notNull().default('#3b82f6'),
    content: text('content').notNull(),
    parentMessageId: text('parent_message_id'),
    mentions: jsonb('mentions').$type<string[]>().notNull().default([]),
    attachments: jsonb('attachments')
      .$type<Array<{ type: string; path?: string; name: string; snippet?: string }>>()
      .notNull()
      .default([]),
    reactions: jsonb('reactions').$type<Record<string, string[]>>().notNull().default({}),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('messages_conversation_created_idx').on(t.conversationId, t.createdAt),
    index('messages_project_idx').on(t.projectId),
  ],
);

// 11. tasks
export const tasks = pgTable(
  'tasks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: text('status').notNull().default('TODO'),
    priority: text('priority').notNull().default('MEDIUM'),
    createdByUserId: text('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdByAgentId: text('created_by_agent_id').references(() => agents.id, { onDelete: 'set null' }),
    assigneeUserId: text('assignee_user_id').references(() => users.id, { onDelete: 'set null' }),
    assigneeAgentId: text('assignee_agent_id').references(() => agents.id, { onDelete: 'set null' }),
    targetFiles: jsonb('target_files').$type<string[]>().notNull().default([]),
    resultSummary: text('result_summary'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('tasks_project_status_idx').on(t.projectId, t.status)],
);

// 12. events
export const events = pgTable(
  'events',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('events_project_created_idx').on(t.projectId, t.createdAt)],
);

// 13. executions
export const executions = pgTable(
  'executions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    triggeredByType: text('triggered_by_type').notNull(), // USER | AGENT
    triggeredById: text('triggered_by_id').notNull(),
    environment: text('environment').notNull().default('sandbox-local'),
    deviceId: text('device_id'),
    command: text('command').notNull(),
    cwd: text('cwd').notNull().default('.'),
    status: text('status').notNull().default('RUNNING'),
    exitCode: integer('exit_code'),
    output: text('output').notNull().default(''),
    durationMs: integer('duration_ms'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
  },
  (t) => [index('executions_project_started_idx').on(t.projectId, t.startedAt)],
);

// 14. git_snapshots
export const gitSnapshots = pgTable(
  'git_snapshots',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    branch: text('branch').notNull(),
    commitHash: text('commit_hash').notNull(),
    message: text('message').notNull(),
    authorName: text('author_name').notNull(),
    authorId: text('author_id').notNull(),
    filesChanged: integer('files_changed').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('git_snapshots_project_idx').on(t.projectId, t.createdAt)],
);

// 15. provider_credentials
export const providerCredentials = pgTable(
  'provider_credentials',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('user'), // user | platform
    provider: text('provider').notNull(),
    label: text('label').notNull().default('Default'),
    encryptedKey: text('encrypted_key').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    maskedKey: text('masked_key').notNull(),
    baseUrl: text('base_url'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('provider_credentials_user_provider_idx').on(t.userId, t.provider)],
);

// 16. agent_runs
export const agentRuns = pgTable(
  'agent_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    agentId: text('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
    taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    triggeredByUserId: text('triggered_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    prompt: text('prompt').notNull(),
    status: text('status').notNull().default('IDLE'),
    currentStep: text('current_step').default(''),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    finalOutput: text('final_output'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
  },
  (t) => [
    index('agent_runs_project_started_idx').on(t.projectId, t.startedAt),
    index('agent_runs_agent_idx').on(t.agentId),
  ],
);

// 17. approvals
export const approvals = pgTable(
  'approvals',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    agentRunId: text('agent_run_id')
      .notNull()
      .references(() => agentRuns.id, { onDelete: 'cascade' }),
    agentId: text('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    requestedByUserId: text('requested_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    toolName: text('tool_name').notNull(),
    toolArgs: jsonb('tool_args').$type<Record<string, unknown>>().notNull().default({}),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('PENDING'),
    resolvedByUserId: text('resolved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    resolutionNote: text('resolution_note'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
  },
  (t) => [index('approvals_project_status_idx').on(t.projectId, t.status)],
);

// 18. tool_invocations
export const toolInvocations = pgTable(
  'tool_invocations',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    agentRunId: text('agent_run_id')
      .notNull()
      .references(() => agentRuns.id, { onDelete: 'cascade' }),
    agentId: text('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    toolName: text('tool_name').notNull(),
    args: jsonb('args').$type<Record<string, unknown>>().notNull().default({}),
    result: jsonb('result').$type<Record<string, unknown>>(),
    status: text('status').notNull().default('EXECUTING'), // EXECUTING | SUCCEEDED | FAILED | DENIED | AWAITING_APPROVAL
    durationMs: integer('duration_ms').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('tool_invocations_run_idx').on(t.agentRunId)],
);

// 19. usage_records
export const usageRecords = pgTable(
  'usage_records',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    agentId: text('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    estimatedCostUsd: real('estimated_cost_usd').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('usage_records_user_created_idx').on(t.userId, t.createdAt),
    index('usage_records_project_idx').on(t.projectId),
  ],
);

// 20. workspace_devices
export const workspaceDevices = pgTable(
  'workspace_devices',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    platform: text('platform').notNull().default('unknown'),
    tokenHash: text('token_hash').notNull(),
    status: text('status').notNull().default('offline'),
    localPath: text('local_path'),
    lastSeenAt: timestamp('last_seen_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('workspace_devices_project_idx').on(t.projectId)],
);

// 21. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_project_created_idx').on(t.projectId, t.createdAt),
    index('audit_logs_actor_idx').on(t.actorId),
  ],
);

export const schema = {
  users,
  projects,
  projectMembers,
  workspaces,
  files,
  fileVersions,
  agents,
  agentConfigs,
  conversations,
  messages,
  tasks,
  events,
  executions,
  gitSnapshots,
  providerCredentials,
  agentRuns,
  approvals,
  toolInvocations,
  usageRecords,
  workspaceDevices,
  auditLogs,
};
