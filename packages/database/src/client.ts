import * as fs from 'fs';
import * as path from 'path';
import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { schema } from './schema';

export type NexusDb = NodePgDatabase<typeof schema>;

export interface DatabaseConnection {
  db: NexusDb;
  driver: 'postgres' | 'pglite';
  execRaw: (sqlText: string) => Promise<void>;
  close: () => Promise<void>;
}

export function resolveDatabaseUrl(inputUrl?: string): string {
  const url = inputUrl ?? process.env.DATABASE_URL ?? 'pglite://./data/nexus-pg';
  return url;
}

export async function createDatabase(databaseUrl?: string): Promise<DatabaseConnection> {
  const url = resolveDatabaseUrl(databaseUrl);

  if (url.startsWith('pglite://') || url.startsWith('memory://')) {
    const isMemory = url.startsWith('memory://');
    let dataDir: string | undefined;
    if (!isMemory) {
      const rawPath = url.replace('pglite://', '');
      dataDir = path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const client = isMemory ? new PGlite() : new PGlite(dataDir);
    await client.waitReady;
    const db = drizzlePglite(client, { schema }) as unknown as NexusDb;
    return {
      db,
      driver: 'pglite',
      execRaw: async (sqlText: string) => {
        await client.exec(sqlText);
      },
      close: async () => {
        await client.close();
      },
    };
  }

  const pool = new Pool({ connectionString: url });
  const db = drizzlePg(pool, { schema });
  return {
    db,
    driver: 'postgres',
    execRaw: async (sqlText: string) => {
      await pool.query(sqlText);
    },
    close: async () => {
      await pool.end();
    },
  };
}

export async function runMigrations(conn: DatabaseConnection): Promise<string[]> {
  const migrationsDir = path.resolve(__dirname, '../migrations');
  if (!fs.existsSync(migrationsDir)) {
    return [];
  }
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    const sqlText = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    await conn.execRaw(sqlText);
    applied.push(file);
  }
  return applied;
}
