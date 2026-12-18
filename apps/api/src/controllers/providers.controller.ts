import * as crypto from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { providerCredentials, usageRecords } from '@nexus/database';
import { MODEL_REGISTRY, encryptCredential } from '@nexus/model-providers';
import type { AuthTokenPayload, ProviderId } from '@nexus/shared-types';
import { AuthGuard, CurrentUser } from '../auth.guard';
import { NexusContextService } from '../nexus-context.service';

@Controller('api')
@UseGuards(AuthGuard)
export class ProvidersController {
  constructor(@Inject(NexusContextService) private readonly ctx: NexusContextService) {}

  @Get('providers/models')
  async listModels(@CurrentUser() user: AuthTokenPayload) {
    const userCreds = await this.ctx.db
      .select()
      .from(providerCredentials)
      .where(eq(providerCredentials.userId, user.sub));
    const configuredProviders = new Set(userCreds.map((c) => c.provider));
    if (process.env.OPENAI_API_KEY) configuredProviders.add('openai');
    if (process.env.ANTHROPIC_API_KEY) configuredProviders.add('anthropic');
    if (process.env.GEMINI_API_KEY) configuredProviders.add('gemini');
    if (process.env.OPENROUTER_API_KEY) configuredProviders.add('openrouter');
    configuredProviders.add('nexus-builtin');

    return {
      models: MODEL_REGISTRY.map((m) => ({
        ...m,
        configured: !m.requiresApiKey || configuredProviders.has(m.provider),
      })),
    };
  }

  @Get('providers/credentials')
  async listCredentials(@CurrentUser() user: AuthTokenPayload) {
    const rows = await this.ctx.db
      .select({
        id: providerCredentials.id,
        provider: providerCredentials.provider,
        label: providerCredentials.label,
        maskedKey: providerCredentials.maskedKey,
        baseUrl: providerCredentials.baseUrl,
        createdAt: providerCredentials.createdAt,
        updatedAt: providerCredentials.updatedAt,
      })
      .from(providerCredentials)
      .where(eq(providerCredentials.userId, user.sub))
      .orderBy(desc(providerCredentials.updatedAt));
    return { credentials: rows };
  }

  @Post('providers/credentials')
  async saveCredential(
    @CurrentUser() user: AuthTokenPayload,
    @Body() body: { provider?: ProviderId; apiKey?: string; label?: string; baseUrl?: string },
  ) {
    const provider = body.provider;
    const apiKey = (body.apiKey ?? '').trim();
    if (!provider || !apiKey) {
      throw new BadRequestException('provider and apiKey are required');
    }

    const encrypted = encryptCredential(apiKey);
    const existing = await this.ctx.db
      .select()
      .from(providerCredentials)
      .where(and(eq(providerCredentials.userId, user.sub), eq(providerCredentials.provider, provider)));

    if (existing.length > 0) {
      await this.ctx.db
        .update(providerCredentials)
        .set({
          label: body.label ?? existing[0].label,
          encryptedKey: encrypted.encryptedKey,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
          maskedKey: encrypted.maskedKey,
          baseUrl: body.baseUrl ?? null,
          updatedAt: new Date(),
        })
        .where(eq(providerCredentials.id, existing[0].id));

      await this.ctx.recordAudit({
        actorType: 'USER',
        actorId: user.sub,
        action: 'provider_credential.updated',
        resourceType: 'provider_credential',
        resourceId: existing[0].id,
        metadata: { provider },
      });

      return { id: existing[0].id, provider, maskedKey: encrypted.maskedKey };
    }

    const id = `crd_${crypto.randomUUID().slice(0, 10)}`;
    await this.ctx.db.insert(providerCredentials).values({
      id,
      userId: user.sub,
      scope: 'user',
      provider,
      label: body.label ?? `${provider} key`,
      encryptedKey: encrypted.encryptedKey,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      maskedKey: encrypted.maskedKey,
      baseUrl: body.baseUrl ?? null,
    });

    await this.ctx.recordAudit({
      actorType: 'USER',
      actorId: user.sub,
      action: 'provider_credential.created',
      resourceType: 'provider_credential',
      resourceId: id,
      metadata: { provider },
    });

    return { id, provider, maskedKey: encrypted.maskedKey };
  }

  @Delete('providers/credentials/:id')
  async deleteCredential(@CurrentUser() user: AuthTokenPayload, @Param('id') id: string) {
    await this.ctx.db
      .delete(providerCredentials)
      .where(and(eq(providerCredentials.id, id), eq(providerCredentials.userId, user.sub)));
    return { deleted: true };
  }

  @Get('usage')
  async getUsage(@CurrentUser() user: AuthTokenPayload) {
    const rows = await this.ctx.db
      .select()
      .from(usageRecords)
      .where(eq(usageRecords.userId, user.sub))
      .orderBy(desc(usageRecords.createdAt))
      .limit(100);

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCostUsd = 0;
    const byModel: Record<string, { tokens: number; costUsd: number; runs: number }> = {};

    for (const r of rows) {
      totalInputTokens += r.inputTokens;
      totalOutputTokens += r.outputTokens;
      totalCostUsd += r.estimatedCostUsd;
      const entry = byModel[r.model] ?? { tokens: 0, costUsd: 0, runs: 0 };
      entry.tokens += r.inputTokens + r.outputTokens;
      entry.costUsd += r.estimatedCostUsd;
      entry.runs += 1;
      byModel[r.model] = entry;
    }

    return {
      totalInputTokens,
      totalOutputTokens,
      totalTokens: totalInputTokens + totalOutputTokens,
      totalCostUsd: Number(totalCostUsd.toFixed(6)),
      byModel,
      records: rows,
    };
  }
}
