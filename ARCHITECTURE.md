# NEXUS Architecture

## Overview

NEXUS is a multiplayer, AI-native software development IDE where human developers, personal AI coding agents, and shared project AI agents collaborate simultaneously inside a single project workspace.

## High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer"]
        WEB["NEXUS Web IDE (React + Monaco + Yjs + xterm.js)"]
        DESK["NEXUS Desktop (Tauri 2 wrapping Web IDE)"]
        AGENT["Local Workspace Agent (Outbound Authenticated WS)"]
    end

    subgraph Edge["Gateway & Realtime Layer"]
        API["NEXUS API (NestJS Modular Monolith :4000)"]
        RT["NEXUS Realtime Server (Yjs CRDT + Presence + Events WS :4001)"]
    end

    subgraph Core["Domain Packages"]
        PERM["@nexus/permissions (RBAC + AI Policy)"]
        COLLAB["@nexus/collaboration (Yjs Doc Manager + Snapshots)"]
        ORCH["@nexus/agent-core (Multi-Agent Orchestrator + Run State Machine)"]
        TOOLS["@nexus/agent-tools (Controlled Tool Gateway + Conflict-Safe Patching)"]
        PROV["@nexus/model-providers (OpenAI, Anthropic, Gemini, OpenRouter + AES-256-GCM)"]
        EV["@nexus/events (Typed Event Bus: Redis / In-Memory)"]
    end

    subgraph Data["Persistence & Execution"]
        PG["PostgreSQL + Drizzle ORM (pg / PGlite embedded fallback)"]
        REDIS["Redis + BullMQ (Optional horizontal scale)"]
        FS["Project Workspaces + Git Repositories"]
        EXEC["Execution Sandbox (Docker Containers / Isolated Local Sandbox)"]
    end

    WEB --> API
    WEB <--> RT
    DESK --> API
    DESK <--> RT
    AGENT <--> RT
    API --> PERM
    API --> ORCH
    API --> TOOLS
    API --> PG
    API --> FS
    API --> EXEC
    RT --> COLLAB
    RT --> EV
    ORCH --> PROV
    ORCH --> TOOLS
    ORCH --> EV
    COLLAB --> PG
    COLLAB --> FS
    EV --> REDIS
```

## Design Principles

1. **Modular Monolith First**: `apps/api` contains cleanly separated NestJS modules (Auth, Users, Projects, Members, Workspaces, Filesystem, Chat, Providers, Agents, Orchestrator, Tools, Execution, Git, Usage, Audit). Realtime (`apps/realtime`) and Local Agent (`apps/local-agent`) run as independently deployable processes.
2. **Separation of CRDT and Filesystem**: Yjs handles real-time collaborative text editing, cursors, selections, and presence. A dedicated Filesystem & Workspace service handles file/folder CRUD, atomic writes, path-traversal guards, revision tracking, and Git integration.
3. **Conflict-Safe AI Editing**: Every AI file mutation records the base file revision, validates the patch, checks for concurrent modifications, and rejects/flags overlapping conflicts instead of blindly overwriting newer edits.
4. **Zero-Trust Tool Gateway**: AI agents never touch raw host paths or arbitrary shell commands. Every tool call passes through server-side RBAC + AI Permission Policy validation, workspace confinement, and explicit approval gates for destructive/sensitive actions.
5. **Dual-Mode Persistence & Execution**:
   - **Database**: Real PostgreSQL via Drizzle ORM (`drizzle-orm/node-postgres` for production/Docker PostgreSQL, and `drizzle-orm/pglite` real WASM PostgreSQL persisted on disk for zero-dependency local development).
   - **Execution**: Docker container runner with CPU/memory/network limits when Docker is enabled (`EXECUTION_MODE=docker`), or confined workspace process sandbox (`EXECUTION_MODE=sandbox-local`) with timeout, output limits, and secret redaction, plus hybrid local machine execution via `apps/local-agent`.
