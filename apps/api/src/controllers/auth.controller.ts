import * as crypto from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Post,
  Query,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { eq } from 'drizzle-orm';
import { users } from '@nexus/database';
import type { AuthTokenPayload } from '@nexus/shared-types';
import { AuthGuard, CurrentUser } from '../auth.guard';
import {
  getJwtRefreshSecret,
  getJwtSecret,
  hashPassword,
  pickAvatarColor,
  signJwt,
  verifyJwt,
  verifyPassword,
} from '../auth.util';
import { NexusContextService } from '../nexus-context.service';

@Controller('api/auth')
export class AuthController {
  constructor(@Inject(NexusContextService) private readonly ctx: NexusContextService) {}

  private buildTokens(user: typeof users.$inferSelect) {
    const base = {
      sub: user.id,
      email: user.email,
      name: user.name,
      handle: user.handle,
      avatarColor: user.avatarColor,
    };
    const accessToken = signJwt({ ...base, type: 'access' }, getJwtSecret(), 60 * 60 * 24);
    const refreshToken = signJwt({ ...base, type: 'refresh' }, getJwtRefreshSecret(), 60 * 60 * 24 * 14);
    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        handle: user.handle,
        avatarColor: user.avatarColor,
        bio: user.bio,
        theme: user.theme,
        defaultProvider: user.defaultProvider,
        defaultModel: user.defaultModel,
        monthlyTokenBudget: user.monthlyTokenBudget,
      },
    };
  }

  @Post('signup')
  async signup(@Body() body: { email?: string; password?: string; name?: string; handle?: string }) {
    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';
    const name = (body.name ?? '').trim();
    if (!email || !email.includes('@')) throw new BadRequestException('Valid email is required');
    if (password.length < 8) throw new BadRequestException('Password must be at least 8 characters');
    if (!name) throw new BadRequestException('Name is required');

    const existing = await this.ctx.db.select().from(users).where(eq(users.email, email));
    if (existing.length > 0) throw new BadRequestException('An account with this email already exists');

    const rawHandle = (body.handle ?? name.toLowerCase().replace(/[^a-z0-9]/g, '')).slice(0, 20) || 'dev';
    const existingHandle = await this.ctx.db.select().from(users).where(eq(users.handle, rawHandle));
    const handle = existingHandle.length > 0 ? `${rawHandle}${crypto.randomInt(100, 999)}` : rawHandle;

    const id = `usr_${crypto.randomUUID().slice(0, 10)}`;
    const inserted = await this.ctx.db
      .insert(users)
      .values({
        id,
        email,
        passwordHash: hashPassword(password),
        name,
        handle,
        avatarColor: pickAvatarColor(email),
        theme: 'dark',
      })
      .returning();

    await this.ctx.recordAudit({
      actorType: 'USER',
      actorId: id,
      action: 'auth.signup',
      resourceType: 'user',
      resourceId: id,
    });

    return this.buildTokens(inserted[0]);
  }

  @Post('login')
  async login(@Body() body: { email?: string; password?: string }) {
    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';
    const rows = await this.ctx.db.select().from(users).where(eq(users.email, email));
    if (rows.length === 0 || !verifyPassword(password, rows[0].passwordHash)) {
      throw new UnauthorizedException('Invalid email or password');
    }

    await this.ctx.recordAudit({
      actorType: 'USER',
      actorId: rows[0].id,
      action: 'auth.login',
      resourceType: 'user',
      resourceId: rows[0].id,
    });

    return this.buildTokens(rows[0]);
  }

  @Post('refresh')
  async refresh(@Body() body: { refreshToken?: string }) {
    const payload = verifyJwt(body.refreshToken ?? '', getJwtRefreshSecret());
    if (!payload || payload.type !== 'refresh') {
      throw new UnauthorizedException('Invalid refresh token');
    }
    const rows = await this.ctx.db.select().from(users).where(eq(users.id, payload.sub));
    if (rows.length === 0) throw new UnauthorizedException('Account not found');
    return this.buildTokens(rows[0]);
  }

  @Post('logout')
  @UseGuards(AuthGuard)
  async logout(@CurrentUser() user: AuthTokenPayload) {
    await this.ctx.recordAudit({
      actorType: 'USER',
      actorId: user.sub,
      action: 'auth.logout',
      resourceType: 'user',
      resourceId: user.sub,
    });
    return { ok: true };
  }

  @Post('forgot-password')
  async forgotPassword(@Body() body: { email?: string }) {
    const email = (body.email ?? '').trim().toLowerCase();
    const rows = await this.ctx.db.select().from(users).where(eq(users.email, email));
    if (rows.length > 0) {
      const token = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      await this.ctx.db
        .update(users)
        .set({
          passwordResetToken: tokenHash,
          passwordResetExpiresAt: new Date(Date.now() + 3600_000),
        })
        .where(eq(users.id, rows[0].id));
      return {
        ok: true,
        message: 'If an account exists for that email, a password recovery link has been issued.',
        devResetToken: process.env.NODE_ENV !== 'production' ? token : undefined,
      };
    }
    return {
      ok: true,
      message: 'If an account exists for that email, a password recovery link has been issued.',
    };
  }

  @Post('reset-password')
  async resetPassword(@Body() body: { token?: string; newPassword?: string }) {
    if (!body.token || !body.newPassword || body.newPassword.length < 8) {
      throw new BadRequestException('Valid token and password (min 8 chars) required');
    }
    const tokenHash = crypto.createHash('sha256').update(body.token.trim()).digest('hex');
    const rows = await this.ctx.db
      .select()
      .from(users)
      .where(eq(users.passwordResetToken, tokenHash));
    if (rows.length === 0) throw new BadRequestException('Invalid or expired reset token');
    const u = rows[0];
    if (u.passwordResetExpiresAt && u.passwordResetExpiresAt.getTime() < Date.now()) {
      throw new BadRequestException('Reset token expired');
    }
    await this.ctx.db
      .update(users)
      .set({
        passwordHash: hashPassword(body.newPassword),
        passwordResetToken: null,
        passwordResetExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, u.id));
    await this.ctx.recordAudit({
      actorType: 'USER',
      actorId: u.id,
      action: 'auth.password_reset',
      resourceType: 'user',
      resourceId: u.id,
    });
    return { ok: true };
  }

  @Get('google/status')
  googleStatus() {
    const port = Number(process.env.API_PORT ?? 4000);
    return {
      configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      callbackUrl:
        process.env.GOOGLE_CALLBACK_URL ?? `http://localhost:${port}/api/auth/google/callback`,
    };
  }

  @Get('google')
  googleRedirect(@Query('redirect') redirect: string | undefined, @Res() res: Response) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const port = Number(process.env.API_PORT ?? 4000);
    const webUrl = (process.env.WEB_URL ?? `http://localhost:${port === 4000 ? 5173 : port}`).replace(/\/+$/, '');
    const callbackUrl =
      process.env.GOOGLE_CALLBACK_URL ?? `http://localhost:${port}/api/auth/google/callback`;

    if (!clientId || !clientSecret) {
      res.redirect(
        `${webUrl}/login?error=${encodeURIComponent('Google OAuth is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.')}`,
      );
      return;
    }

    const stateNonce = crypto.randomBytes(16).toString('hex');
    const statePayload = {
      sub: stateNonce,
      email: 'oauth-state',
      name: 'oauth-state',
      handle: redirect && redirect.startsWith(webUrl) ? redirect : webUrl,
      avatarColor: '#000000',
      type: 'access' as const,
    };
    const stateToken = signJwt(statePayload, getJwtSecret(), 600);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state: stateToken,
      access_type: 'offline',
      prompt: 'select_account',
    });

    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Res() res: Response,
  ) {
    const port = Number(process.env.API_PORT ?? 4000);
    const defaultWebUrl = (process.env.WEB_URL ?? `http://localhost:${port === 4000 ? 5173 : port}`).replace(/\/+$/, '');
    const redirectError = (targetBase: string, message: string) => {
      res.redirect(`${targetBase}/login?error=${encodeURIComponent(message)}`);
    };

    if (oauthError) {
      redirectError(defaultWebUrl, `Google sign-in cancelled or failed: ${oauthError}`);
      return;
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const callbackUrl =
      process.env.GOOGLE_CALLBACK_URL ?? `http://localhost:${port}/api/auth/google/callback`;

    if (!clientId || !clientSecret || !code || !state) {
      redirectError(defaultWebUrl, 'Invalid Google OAuth callback or missing server credentials.');
      return;
    }

    const verifiedState = verifyJwt(state, getJwtSecret());
    if (!verifiedState || verifiedState.email !== 'oauth-state') {
      redirectError(defaultWebUrl, 'Invalid or expired Google OAuth state parameter.');
      return;
    }

    const targetWebUrl =
      verifiedState.handle && verifiedState.handle.startsWith('http')
        ? verifiedState.handle.replace(/\/+$/, '')
        : defaultWebUrl;

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: callbackUrl,
          grant_type: 'authorization_code',
        }).toString(),
      });

      if (!tokenRes.ok) {
        redirectError(targetWebUrl, 'Failed to exchange Google authorization code.');
        return;
      }

      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) {
        redirectError(targetWebUrl, 'Google did not return an access token.');
        return;
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });

      if (!profileRes.ok) {
        redirectError(targetWebUrl, 'Failed to retrieve Google user profile.');
        return;
      }

      const profile = (await profileRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
      };

      const email = (profile.email ?? '').trim().toLowerCase();
      if (!email || !profile.email_verified) {
        redirectError(targetWebUrl, 'Google account email must be verified to sign in.');
        return;
      }

      let rows = await this.ctx.db.select().from(users).where(eq(users.email, email));
      let user: typeof users.$inferSelect;

      if (rows.length === 0) {
        const displayName = (profile.name ?? email.split('@')[0]).trim() || 'Developer';
        const rawHandle = displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'dev';
        const existingHandle = await this.ctx.db.select().from(users).where(eq(users.handle, rawHandle));
        const handle = existingHandle.length > 0 ? `${rawHandle}${crypto.randomInt(100, 999)}` : rawHandle;
        const id = `usr_${crypto.randomUUID().slice(0, 10)}`;
        const randomPassword = crypto.randomBytes(32).toString('hex');

        const inserted = await this.ctx.db
          .insert(users)
          .values({
            id,
            email,
            passwordHash: hashPassword(randomPassword),
            name: displayName,
            handle,
            avatarColor: pickAvatarColor(email),
            theme: 'dark',
          })
          .returning();
        user = inserted[0];
      } else {
        user = rows[0];
      }

      await this.ctx.recordAudit({
        actorType: 'USER',
        actorId: user.id,
        action: 'auth.google_login',
        resourceType: 'user',
        resourceId: user.id,
        metadata: { email },
      });

      const tokens = this.buildTokens(user);
      const hashParams = new URLSearchParams({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      });
      res.redirect(`${targetWebUrl}/auth/callback#${hashParams.toString()}`);
    } catch {
      redirectError(targetWebUrl, 'Unexpected error during Google authentication.');
    }
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@CurrentUser() user: AuthTokenPayload) {
    const rows = await this.ctx.db.select().from(users).where(eq(users.id, user.sub));
    if (rows.length === 0) throw new UnauthorizedException('Account not found');
    const u = rows[0];
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      handle: u.handle,
      avatarColor: u.avatarColor,
      bio: u.bio,
      theme: u.theme,
      defaultProvider: u.defaultProvider,
      defaultModel: u.defaultModel,
      monthlyTokenBudget: u.monthlyTokenBudget,
      preferences: u.preferences,
      createdAt: u.createdAt,
    };
  }

  @Patch('profile')
  @UseGuards(AuthGuard)
  async updateProfile(
    @CurrentUser() user: AuthTokenPayload,
    @Body()
    body: {
      name?: string;
      bio?: string;
      theme?: 'dark' | 'light';
      avatarColor?: string;
      defaultProvider?: string;
      defaultModel?: string;
      monthlyTokenBudget?: number;
      preferences?: Record<string, unknown>;
    },
  ) {
    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof body.name === 'string' && body.name.trim()) updateData.name = body.name.trim();
    if (typeof body.bio === 'string') updateData.bio = body.bio;
    if (body.theme === 'dark' || body.theme === 'light') updateData.theme = body.theme;
    if (typeof body.avatarColor === 'string') updateData.avatarColor = body.avatarColor;
    if (typeof body.defaultProvider === 'string') updateData.defaultProvider = body.defaultProvider;
    if (typeof body.defaultModel === 'string') updateData.defaultModel = body.defaultModel;
    if (typeof body.monthlyTokenBudget === 'number') updateData.monthlyTokenBudget = body.monthlyTokenBudget;
    if (body.preferences && typeof body.preferences === 'object') updateData.preferences = body.preferences;

    const updated = await this.ctx.db
      .update(users)
      .set(updateData)
      .where(eq(users.id, user.sub))
      .returning();

    const u = updated[0];
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      handle: u.handle,
      avatarColor: u.avatarColor,
      bio: u.bio,
      theme: u.theme,
      defaultProvider: u.defaultProvider,
      defaultModel: u.defaultModel,
      monthlyTokenBudget: u.monthlyTokenBudget,
      preferences: u.preferences,
    };
  }
}
