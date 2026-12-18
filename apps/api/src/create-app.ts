import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { AppModule } from './app.module';
import { NexusContextService } from './nexus-context.service';

export interface CreateApiOptions {
  databaseUrl?: string;
  workspacesRoot?: string;
  realtimePort?: number;
  embedRealtime?: boolean;
  seed?: boolean;
}

function createRateLimiter(maxPerMinute: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const isAuth = req.path.startsWith('/api/auth/');
    const isSensitive =
      isAuth || req.path.includes('/executions') || req.path.includes('/agents/');
    const limit = isAuth ? Math.min(maxPerMinute, 120) : isSensitive ? maxPerMinute : maxPerMinute * 3;
    const key = `${ip}:${isAuth ? 'auth' : isSensitive ? 'sens' : 'gen'}`;
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > limit) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({ statusCode: 429, message: 'Too many requests; please try again shortly.' });
      return;
    }
    next();
  };
}

export async function createNexusApiApp(options?: CreateApiOptions): Promise<{
  app: INestApplication;
  ctx: NexusContextService;
}> {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });

  // Security headers middleware
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Sliding-window rate limiting
  const rateLimitMax = Number(process.env.RATE_LIMIT_MAX ?? 300);
  if (rateLimitMax > 0) {
    app.use(createRateLimiter(rateLimitMax));
  }

  const configuredOrigins = (process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({
    origin: configuredOrigins.length > 0 ? configuredOrigins : true,
    credentials: true,
  });

  const ctx = app.get(NexusContextService);
  await ctx.init(options);

  // Health endpoint for Docker, desktop app, and load balancers
  const httpAdapter = app.getHttpAdapter();
  const expressApp = httpAdapter.getInstance();
  expressApp.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'nexus-api',
      db: ctx.conn?.driver ?? 'unknown',
      realtimePort: ctx.realtime?.port ?? null,
    });
  });

  // Optional single-server SPA serving (used by Electron built-in local server)
  const webDistDir = process.env.NEXUS_SERVE_WEB_DIST;
  if (webDistDir && fs.existsSync(path.join(webDistDir, 'index.html'))) {
    const resolvedDist = path.resolve(webDistDir);
    const MIME: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.ico': 'image/x-icon',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
      '.ttf': 'font/ttf',
      '.wasm': 'application/wasm',
    };
    expressApp.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      const reqPath = decodeURIComponent(req.path === '/' ? '/index.html' : req.path);
      const candidate = path.resolve(resolvedDist, `.${reqPath}`);
      if (candidate.startsWith(resolvedDist) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        if (MIME[ext]) res.setHeader('Content-Type', MIME[ext]);
        res.sendFile(candidate);
        return;
      }
      // SPA fallback for client-side routes
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.sendFile(path.join(resolvedDist, 'index.html'));
    });
  }

  await app.init();
  return { app, ctx };
}
