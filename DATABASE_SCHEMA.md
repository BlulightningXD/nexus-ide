# NEXUS Database Schema

NEXUS uses **PostgreSQL** with **Drizzle ORM** (`packages/database`). All tables enforce relational integrity via foreign keys and tenant/project-level authorization.

## Core Tables (21 Tables)

| Table | Purpose |
|---|---|
| `users` | Registered user accounts, scrypt password hashes, profile metadata, theme preferences, OAuth links |
| `projects` | Collaborative software projects, visibility, default branch, execution mode, template/git source |
| `project_members` | Project membership join table with RBAC role (`OWNER`, `ADMIN`, `DEVELOPER`, `REVIEWER`, `VIEWER`) |
| `workspaces` | Execution environment records per project (`cloud`, `sandbox-local`, `hybrid`) and root storage path |
| `files` | Project file/directory metadata, relative path, MIME/language, current revision number, SHA-256 content hash, Yjs state snapshot |
| `file_versions` | Historical revisions of files for diffing, conflict detection, and recovery |
| `agents` | Registered AI agents per project/user (`PERSONAL`, `SHARED`, `SPECIALIZED`) with handle (`@AlexAI`, `@SharedAI`, etc.) |
| `agent_configs` | Per-agent model selection, provider, system prompt, temperature, token budget, and granular AI permission policies |
| `conversations` | Chat/AI threads (`PERSONAL_AI` private to owner, `SHARED_AI` project-wide, `GROUP_CHAT` project room) |
| `messages` | Messages authored by humans or AI agents, supporting mentions, code snippets, attachments, threaded replies, reactions |
| `tasks` | Shared project tasks assignable to humans or AI agents with status, priority, file targets, and delegation chain |
| `events` | Persistent project event log (`user.joined`, `file.updated`, `agent.started`, `task.assigned`, etc.) |
| `executions` | Terminal / build / test command execution records with environment target, exit code, logs, and duration |
| `git_snapshots` | Recorded Git commits, branch snapshots, and restore points linked to workspace revisions |
| `provider_credentials` | User/platform AI provider API keys encrypted at rest with AES-256-GCM (never returned in plaintext) |
| `approvals` | Explicit human approval requests for sensitive or destructive AI tool invocations |
| `agent_runs` | Persistent state machine records (`IDLE`, `PLANNING`, `AWAITING_APPROVAL`, `EXECUTING`, `VALIDATING`, `COMPLETED`, `FAILED`, `CANCELLED`) |
| `tool_invocations` | Detailed audit log of every tool called by an AI agent, inputs, outputs, authorization result, and latency |
| `usage_records` | Token usage, provider, model, estimated cost, and quota accounting per user/project/agent |
| `workspace_devices` | Paired desktop/local-agent machines with hashed pairing tokens, online status, and capabilities |
| `audit_logs` | Immutable security audit log for auth events, membership changes, credential updates, executions, and approvals |

## Migrations

SQL migrations are stored in `packages/database/migrations/` and executed automatically via `packages/database/src/migrate.ts` (`pnpm db:migrate`).
