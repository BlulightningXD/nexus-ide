# NEXUS — Multiplayer AI-Native Software Development IDE

> **Build together. Think together. Ship together.**

NEXUS is a full-stack collaborative software development platform where multiple human developers, their personal AI coding agents, and a shared project AI work together inside a single real-time workspace.

## Key Capabilities

- **Real-Time Multiplayer IDE**: Monaco Editor with Yjs CRDT synchronization, live collaborator cursors, presence, split views, diff view, and file explorer backed by real project files.
- **Three Participant Classes**:
  1. Human developers with project RBAC (`OWNER`, `ADMIN`, `DEVELOPER`, `REVIEWER`, `VIEWER`).
  2. Private **Personal AI Agents** per user (isolated conversation history, custom model/key/instructions).
  3. **Shared Project AI** & **Specialized Agents** (Frontend, Backend, Database, Testing, Code Reviewer, Security, Docs).
- **Multi-Agent Orchestration**: Persistent run state machine (`IDLE` → `PLANNING` → `AWAITING_APPROVAL` → `EXECUTING` → `VALIDATING` → `COMPLETED`), `@mention` invocation in Group Chat, task delegation, and explicit human approval gates.
- **Conflict-Safe AI Editing**: Revision-aware patch engine detects concurrent human/agent edits and refuses to silently overwrite newer changes.
- **Provider-Independent AI Layer**: OpenAI, Anthropic, Google Gemini, OpenRouter, and OpenAI-compatible endpoints with AES-256-GCM encrypted credentials and capability-aware model registry.
- **Real Execution & Git**: Integrated xterm.js terminal connected to isolated sandbox/Docker execution + real Git status, diffs, commits, branches, and snapshot restore.
- **Hybrid Desktop & Local Agent**: Tauri 2 desktop application + outbound authenticated Local Workspace Agent for local sync and command execution.

## Documentation

- [Architecture](./ARCHITECTURE.md)
- [Database Schema](./DATABASE_SCHEMA.md)
- [API Specification](./API_SPECIFICATION.md)
- [Security](./SECURITY.md)
- [Development Guide](./DEVELOPMENT.md)
- [Project Status](./PROJECT_STATUS.md)
