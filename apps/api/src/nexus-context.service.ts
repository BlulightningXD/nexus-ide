import * as crypto from 'crypto';
import { Injectable, OnModuleDestroy, OnModuleInit, ForbiddenException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  auditLogs,
  createDatabase,
  events,
  projectMembers,
  runMigrations,
  type DatabaseConnection,
  type NexusDb,
} from '@nexus/database';
import { NexusEventBus } from '@nexus/events';
import { ProviderManager } from '@nexus/model-providers';
import {
  ControlledToolGateway,
  SandboxExecutionService,
  WorkspaceFilesystemService,
  WorkspaceGitService,
} from '@nexus/agent-tools';
import { YjsDocumentManager } from '@nexus/collaboration';
import { AgentOrchestrator } from '@nexus/agent-core';
import { canPerformProjectAction, type ProjectAction } from '@nexus/permissions';
import { startRealtimeServer, type RealtimeServerHandle } from '@nexus/realtime';
import type { ProjectRole } from '@nexus/shared-types';
import { getJwtSecret } from './auth.util';

@Injectable()
export class NexusContextService implements OnModuleInit, OnModuleDestroy {
  public conn!: DatabaseConnection;
  public db!: NexusDb;
  public eventBus!: NexusEventBus;
  public fsService!: WorkspaceFilesystemService;
  public yjsManager!: YjsDocumentManager;
  public sandbox!: SandboxExecutionService;
  public git!: WorkspaceGitService;
  public providerManager!: ProviderManager;
  public toolGateway!: ControlledToolGateway;
  public orchestrator!: AgentOrchestrator;
  public realtime?: RealtimeServerHandle;

  private initialized = false;

  async init(options?: {
    databaseUrl?: string;
    workspacesRoot?: string;
    realtimePort?: number;
    embedRealtime?: boolean;
    seed?: boolean;
  }) {
    if (this.initialized) return;
    this.initialized = true;

    const dbUrl = options?.databaseUrl ?? process.env.DATABASE_URL;
    this.conn = await createDatabase(dbUrl);
    await runMigrations(this.conn);
    this.db = this.conn.db;

    this.eventBus = new NexusEventBus({ redisUrl: process.env.REDIS_URL });

    // Persist project events into PostgreSQL events table
    this.eventBus.subscribeAll(async (ev) => {
      if (ev.type === 'execution.output' || ev.type === 'chat.typing') return;
      try {
        await this.db.insert(events).values({
          id: ev.id,
          projectId: ev.projectId,
          type: ev.type,
          actorType: ev.actorType,
          actorId: ev.actorId,
          payload: ev.payload,
        });
      } catch {
        // non-fatal event log write
      }
    });

    this.fsService = new WorkspaceFilesystemService(
      this.db,
      this.eventBus,
      (projectId, relPath, content) => {
        this.yjsManager?.applyExternalUpdate(projectId, relPath, content);
      },
      (projectId, relPath) => {
        this.yjsManager?.closeDoc(projectId, relPath);
      },
    );
    this.yjsManager = new YjsDocumentManager(this.db, this.fsService);
    this.sandbox = new SandboxExecutionService(this.db, this.eventBus);
    this.git = new WorkspaceGitService(this.db, this.eventBus);
    this.providerManager = new ProviderManager();
    this.toolGateway = new ControlledToolGateway(
      this.db,
      this.fsService,
      this.sandbox,
      this.git,
      this.eventBus,
    );
    this.orchestrator = new AgentOrchestrator(
      this.db,
      this.providerManager,
      this.toolGateway,
      this.fsService,
      this.eventBus,
    );

    const shouldEmbedRealtime =
      options?.embedRealtime ?? process.env.EMBED_REALTIME !== 'false';
    if (shouldEmbedRealtime) {
      const rtPort = options?.realtimePort ?? Number(process.env.REALTIME_PORT ?? 4001);
      this.realtime = await startRealtimeServer({
        port: rtPort,
        db: this.db,
        eventBus: this.eventBus,
        fsService: this.fsService,
        yjsManager: this.yjsManager,
        jwtSecret: getJwtSecret(),
      });
    }
  }

  async onModuleInit() {
    await this.init();
  }

  async onModuleDestroy() {
    if (this.yjsManager) await this.yjsManager.flushAll();
    if (this.realtime) await this.realtime.close();
    if (this.eventBus) await this.eventBus.close();
    if (this.conn) await this.conn.close();
  }

  async requireProjectRole(
    projectId: string,
    userId: string,
    action: ProjectAction,
  ): Promise<ProjectRole> {
    const rows = await this.db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    if (rows.length === 0) {
      throw new ForbiddenException('You are not a member of this project');
    }
    const role = rows[0].role as ProjectRole;
    if (!canPerformProjectAction(role, action)) {
      throw new ForbiddenException(`Role ${role} does not permit "${action}"`);
    }
    return role;
  }

  async recordAudit(params: {
    projectId?: string | null;
    actorType: 'USER' | 'AGENT' | 'SYSTEM';
    actorId: string;
    action: string;
    resourceType: string;
    resourceId?: string;
    metadata?: Record<string, unknown>;
  }) {
    try {
      await this.db.insert(auditLogs).values({
        id: `aud_${crypto.randomUUID().slice(0, 10)}`,
        projectId: params.projectId ?? null,
        actorType: params.actorType,
        actorId: params.actorId,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId ?? null,
        metadata: params.metadata ?? {},
      });
    } catch {
      // non-fatal
    }
  }
}
