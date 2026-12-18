import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { createNexusApiApp } from './create-app';

function loadRootEnv() {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
    break;
  }
}

async function bootstrap() {
  loadRootEnv();
  const port = Number(process.env.API_PORT ?? 4000);
  const { app, ctx } = await createNexusApiApp();
  await app.listen(port);
  console.log(`[NEXUS API] Listening on http://localhost:${port} (db=${ctx.conn.driver})`);
  if (ctx.realtime) {
    console.log(`[NEXUS Realtime] Listening on ws://localhost:${ctx.realtime.port}`);
  }
}

bootstrap().catch((err) => {
  console.error('[NEXUS API] Failed to start:', err);
  process.exit(1);
});
