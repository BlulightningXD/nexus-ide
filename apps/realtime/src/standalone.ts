import { createDatabase, runMigrations } from '@nexus/database';
import { NexusEventBus } from '@nexus/events';
import { WorkspaceFilesystemService } from '@nexus/agent-tools';
import { YjsDocumentManager } from '@nexus/collaboration';
import { startRealtimeServer } from './server';

async function main() {
  const conn = await createDatabase();
  await runMigrations(conn);
  const eventBus = new NexusEventBus({ redisUrl: process.env.REDIS_URL });
  let yjsManager!: YjsDocumentManager;
  const fsService = new WorkspaceFilesystemService(conn.db, eventBus, (projectId, relPath, content) => {
    yjsManager?.applyExternalUpdate(projectId, relPath, content);
  });
  yjsManager = new YjsDocumentManager(conn.db, fsService);

  const port = Number(process.env.REALTIME_PORT ?? 4001);
  const jwtSecret = process.env.JWT_SECRET ?? 'nexus-dev-jwt-secret-change-me-in-production-32chars';

  const handle = await startRealtimeServer({
    port,
    db: conn.db,
    eventBus,
    fsService,
    yjsManager,
    jwtSecret,
  });

  console.log(`[NEXUS Realtime] Listening on ws://localhost:${handle.port}`);

  process.on('SIGINT', async () => {
    await handle.close();
    await eventBus.close();
    await conn.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[NEXUS Realtime] Fatal:', err);
  process.exit(1);
});
