import { createDatabase, runMigrations } from './client';

/**
 * Production-ready database initializer.
 * Runs PostgreSQL schema migrations without inserting any demo accounts or demo projects.
 */
export async function seedDatabase(databaseUrl?: string, _workspacesRoot?: string) {
  const conn = await createDatabase(databaseUrl);
  try {
    await runMigrations(conn);
    console.log('[NEXUS DB] Schema migrations verified. No demo accounts or demo projects seeded.');
  } finally {
    await conn.close();
  }
}

if (require.main === module) {
  seedDatabase().catch((err) => {
    console.error('[NEXUS DB] Initialization failed:', err);
    process.exit(1);
  });
}
