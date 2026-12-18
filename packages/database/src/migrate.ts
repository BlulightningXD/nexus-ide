import { createDatabase, runMigrations } from './client';

async function main() {
  const conn = await createDatabase();
  try {
    const applied = await runMigrations(conn);
    console.log(`[NEXUS DB] Driver=${conn.driver} applied migrations: ${applied.join(', ')}`);
  } finally {
    await conn.close();
  }
}

main().catch((err) => {
  console.error('[NEXUS DB] Migration failed:', err);
  process.exit(1);
});
