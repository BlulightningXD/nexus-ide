# NEXUS Development Guide

## Prerequisites

- **Node.js** >= 20
- **pnpm** >= 9
- **Git** (for version control integration)
- **Optional (for Docker/Production stack)**: Docker Desktop (PostgreSQL + pgvector, Redis, MinIO, container sandboxes)
- **Optional (for building Desktop binary)**: Rust + Cargo + Tauri 2 CLI

## Quick Start (Zero-External-Infra Dev Mode)

NEXUS runs fully locally out of the box using embedded PostgreSQL (`PGlite` persisted to `./data/nexus-pg`), an in-process event bus, and the confined local sandbox runner:

```bash
cp .env.example .env
pnpm install
pnpm build
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Services start on:
- **Web IDE**: `http://localhost:5173`
- **API Server**: `http://localhost:4000`
- **Realtime Yjs & Events Server**: `ws://localhost:4001`

## Full Infrastructure Mode (Docker Compose)

```bash
docker compose up -d
# Update .env:
# DATABASE_URL=postgresql://nexus:nexus_dev_password@localhost:5432/nexus
# REDIS_URL=redis://localhost:6379
# EXECUTION_MODE=docker
pnpm db:migrate
pnpm db:seed
pnpm dev
```

## Running Tests

```bash
pnpm test
```

## Running the Local Workspace Agent

```bash
pnpm --filter @nexus/local-agent dev -- --token <pairing-token> --dir <local-project-dir>
```
