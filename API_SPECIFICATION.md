# NEXUS API Specification

Base URL: `http://localhost:4000/api`
Realtime WebSocket: `ws://localhost:4001`

All protected endpoints require `Authorization: Bearer <accessToken>` and enforce server-side project membership + RBAC + AI policy checks.

## Authentication (`/api/auth`)
- `POST /api/auth/signup` — Register account (creates user + default personal AI preferences)
- `POST /api/auth/login` — Email/password login, returns access & refresh tokens
- `POST /api/auth/refresh` — Rotate session token
- `POST /api/auth/logout` — Revoke current session
- `POST /api/auth/forgot-password` — Generate password reset token
- `GET /api/auth/me` — Get current authenticated user profile
- `PATCH /api/auth/profile` — Update user profile, display name, theme, preferences
- `GET /api/auth/google` — OAuth initiation endpoint (when `GOOGLE_CLIENT_ID` configured)

## Projects & Membership (`/api/projects`)
- `GET /api/projects` — List projects the user belongs to (with member counts, active agents, recent activity)
- `POST /api/projects` — Create project (blank, starter template, git repo, or uploaded archive)
- `GET /api/projects/:projectId` — Get project details, workspace info, role, and active collaborators
- `PATCH /api/projects/:projectId` — Update project settings (OWNER/ADMIN)
- `DELETE /api/projects/:projectId` — Delete project (OWNER)
- `GET /api/projects/:projectId/members` — List members and roles
- `POST /api/projects/:projectId/members` — Invite collaborator by email and role (OWNER/ADMIN)
- `PATCH /api/projects/:projectId/members/:memberId` — Update member role
- `DELETE /api/projects/:projectId/members/:memberId` — Remove member
- `POST /api/projects/join` — Join project via invite code
- `GET /api/projects/:projectId/activity` — Paginated project events & audit log
- `GET /api/projects/:projectId/history` — File versions and Git snapshots

## Filesystem (`/api/projects/:projectId/files`)
- `GET /api/projects/:projectId/files` — List project file tree
- `GET /api/projects/:projectId/files/content?path=...` — Read file content and current revision
- `POST /api/projects/:projectId/files` — Create file or directory
- `PUT /api/projects/:projectId/files/content` — Save file with optimistic revision check
- `POST /api/projects/:projectId/files/patch` — Apply revision-aware patch with conflict detection
- `POST /api/projects/:projectId/files/rename` — Rename or move file/directory
- `DELETE /api/projects/:projectId/files?path=...` — Delete file or directory
- `GET /api/projects/:projectId/files/search?q=...` — Search filenames and file contents
- `GET /api/projects/:projectId/files/versions?path=...` — List file version history

## Chat & Conversations (`/api/projects/:projectId/chat`)
- `GET /api/projects/:projectId/conversations` — List authorized conversations (user's private Personal AI + Shared AI + Group Chat)
- `POST /api/projects/:projectId/conversations` — Create a new Personal AI conversation
- `GET /api/projects/:projectId/conversations/:conversationId/messages` — Read messages (enforces privacy for `PERSONAL_AI`)
- `POST /api/projects/:projectId/conversations/:conversationId/messages` — Post message, trigger `@mention` AI agent invocation
- `POST /api/projects/:projectId/messages/:messageId/reactions` — Toggle emoji reaction

## AI Providers & Models (`/api/providers`)
- `GET /api/providers/models` — Model registry with provider capabilities (streaming, tool calling, vision, context window)
- `GET /api/providers/credentials` — List configured providers (masked hints only, NEVER plaintext keys)
- `POST /api/providers/credentials` — Store encrypted API key (AES-256-GCM)
- `DELETE /api/providers/credentials/:id` — Remove stored credential
- `GET /api/usage` — User and project token/cost usage overview

## AI Agents, Orchestration & Tasks (`/api/projects/:projectId/agents`)
- `GET /api/projects/:projectId/agents` — List project agents (user's Personal AI, Shared AI, Specialized agents)
- `POST /api/projects/:projectId/agents` — Create/enable a specialized agent
- `PATCH /api/projects/:projectId/agents/:agentId` — Update agent model, instructions, and tool permissions
- `POST /api/projects/:projectId/agents/:agentId/run` — Start an agent run (supports SSE streaming)
- `GET /api/projects/:projectId/agents/runs` — List recent and active agent runs + tool invocations
- `POST /api/projects/:projectId/agents/runs/:runId/cancel` — Cancel an active run
- `GET /api/projects/:projectId/approvals` — List pending/resolved approval requests
- `POST /api/projects/:projectId/approvals/:approvalId/resolve` — Approve or reject a sensitive tool call
- `GET /api/projects/:projectId/tasks` — List project tasks
- `POST /api/projects/:projectId/tasks` — Create/delegate task to a user or AI agent
- `PATCH /api/projects/:projectId/tasks/:taskId` — Update task status or assignee

## Terminal Execution (`/api/projects/:projectId/executions`)
- `GET /api/projects/:projectId/executions` — List execution history & running processes
- `POST /api/projects/:projectId/executions` — Execute command in authorized environment (cloud Docker, local sandbox, or paired local agent)
- `POST /api/projects/:projectId/executions/:executionId/stop` — Stop running process

## Git (`/api/projects/:projectId/git`)
- `GET /api/projects/:projectId/git/status` — Branch, modified/untracked files, ahead/behind
- `GET /api/projects/:projectId/git/diff?path=...` — Unified diff for workspace or specific file
- `GET /api/projects/:projectId/git/log` — Commit history
- `GET /api/projects/:projectId/git/branches` — List branches
- `POST /api/projects/:projectId/git/branches` — Create or checkout branch
- `POST /api/projects/:projectId/git/commit` — Stage & commit changes + record snapshot
- `POST /api/projects/:projectId/git/restore` — Restore file/project to a previous commit snapshot

## Local Devices (`/api/projects/:projectId/devices`)
- `GET /api/projects/:projectId/devices` — List paired local workspace agents
- `POST /api/projects/:projectId/devices/pair` — Issue one-time pairing token for `apps/local-agent` / Tauri desktop

## Realtime WebSocket Protocol (`ws://localhost:4001`)
- `ws://localhost:4001/yjs/:projectId/:encodedFilePath?token=<jwt>` — Authenticated Yjs CRDT sync + Awareness cursors
- `ws://localhost:4001/events/:projectId?token=<jwt>` — Project presence, typing indicators, live chat, file updates, agent progress, terminal streaming
- `ws://localhost:4001/local-agent?token=<deviceToken>` — Outbound authenticated channel for Local Workspace Agent sync & command execution
