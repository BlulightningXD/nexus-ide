import * as crypto from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import { agents, conversations, messages } from '@nexus/database';
import { parseAgentMentions } from '@nexus/agent-core';
import { canAccessConversation, canInvokeAgent } from '@nexus/permissions';
import type { AuthTokenPayload, ConversationType } from '@nexus/shared-types';
import { AuthGuard, CurrentUser } from '../auth.guard';
import { NexusContextService } from '../nexus-context.service';

@Controller('api/projects/:projectId')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(@Inject(NexusContextService) private readonly ctx: NexusContextService) {}

  @Get('conversations')
  async listConversations(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'chat.read');
    const all = await this.ctx.db
      .select()
      .from(conversations)
      .where(eq(conversations.projectId, projectId))
      .orderBy(desc(conversations.updatedAt));

    // Strictly filter private PERSONAL_AI conversations to their owner!
    return all.filter((c) =>
      canAccessConversation({
        conversationType: c.type as ConversationType,
        ownerUserId: c.ownerUserId,
        requesterUserId: user.sub,
        requesterRole: role,
      }),
    );
  }

  @Post('conversations')
  async createConversation(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { title?: string; type?: ConversationType },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'chat.write');
    const type: ConversationType = body.type ?? 'PERSONAL_AI';
    let agentId: string | null = null;
    if (type === 'PERSONAL_AI') {
      const personalAgents = await this.ctx.db
        .select()
        .from(agents)
        .where(and(eq(agents.projectId, projectId), eq(agents.ownerUserId, user.sub), eq(agents.category, 'PERSONAL')));
      agentId = personalAgents[0]?.id ?? null;
    } else if (type === 'SHARED_AI') {
      const sharedAgents = await this.ctx.db
        .select()
        .from(agents)
        .where(and(eq(agents.projectId, projectId), eq(agents.category, 'SHARED')));
      agentId = sharedAgents[0]?.id ?? null;
    }

    const id = `conv_${crypto.randomUUID().slice(0, 10)}`;
    const inserted = await this.ctx.db
      .insert(conversations)
      .values({
        id,
        projectId,
        type,
        ownerUserId: type === 'PERSONAL_AI' ? user.sub : null,
        agentId,
        title: (body.title ?? '').trim() || (type === 'PERSONAL_AI' ? 'New Personal AI Thread' : 'Shared Thread'),
      })
      .returning();
    return inserted[0];
  }

  @Get('conversations/:conversationId/messages')
  async getMessages(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('conversationId') conversationId: string,
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'chat.read');
    const convRows = await this.ctx.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.projectId, projectId)));
    if (convRows.length === 0) throw new NotFoundException('Conversation not found');
    const conv = convRows[0];

    if (
      !canAccessConversation({
        conversationType: conv.type as ConversationType,
        ownerUserId: conv.ownerUserId,
        requesterUserId: user.sub,
        requesterRole: role,
      })
    ) {
      throw new ForbiddenException('Private Personal AI conversations cannot be viewed by other users');
    }

    return this.ctx.db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.createdAt));
  }

  @Post('conversations/:conversationId/messages')
  async postMessage(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('conversationId') conversationId: string,
    @Body()
    body: {
      content?: string;
      parentMessageId?: string;
      attachments?: Array<{ type: string; path?: string; name: string; snippet?: string }>;
      attachedFiles?: string[];
      selectedCode?: { path: string; code: string };
      overrideProvider?: string;
      overrideModel?: string;
    },
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'chat.write');
    const convRows = await this.ctx.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.projectId, projectId)));
    if (convRows.length === 0) throw new NotFoundException('Conversation not found');
    const conv = convRows[0];

    if (
      !canAccessConversation({
        conversationType: conv.type as ConversationType,
        ownerUserId: conv.ownerUserId,
        requesterUserId: user.sub,
        requesterRole: role,
      })
    ) {
      throw new ForbiddenException('You cannot post to another user’s private AI conversation');
    }

    const content = (body.content ?? '').trim();
    if (!content) throw new BadRequestException('Message content cannot be empty');

    const mentions = parseAgentMentions(content);
    const msgId = `msg_${crypto.randomUUID().slice(0, 10)}`;

    const inserted = await this.ctx.db
      .insert(messages)
      .values({
        id: msgId,
        conversationId,
        projectId,
        senderType: 'USER',
        senderUserId: user.sub,
        senderName: user.name,
        senderColor: user.avatarColor,
        content,
        parentMessageId: body.parentMessageId ?? null,
        mentions,
        attachments: body.attachments ?? [],
      })
      .returning();

    await this.ctx.db
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));

    // Only publish non-private chat messages to project-wide realtime feed!
    if (conv.type !== 'PERSONAL_AI') {
      await this.ctx.eventBus.publish({
        projectId,
        type: mentions.length > 0 ? 'chat.message.mentioned' : 'chat.message.created',
        actorType: 'USER',
        actorId: user.sub,
        payload: {
          message: inserted[0],
          conversationId,
          mentions,
        },
      });
    }

    // Trigger AI agents if this is an AI conversation OR an @AgentHandle was mentioned in Group Chat
    const triggeredRuns: Array<{ agentHandle: string; runId: string; status: string; output: string }> = [];

    if (conv.type === 'PERSONAL_AI' || conv.type === 'SHARED_AI') {
      if (conv.agentId) {
        const runRes = await this.ctx.orchestrator.runAgent({
          projectId,
          agentId: conv.agentId,
          invokerUserId: user.sub,
          invokerRole: role,
          prompt: content,
          conversationId,
          attachedFiles: body.attachedFiles,
          selectedCode: body.selectedCode,
          overrideProvider: body.overrideProvider as any,
          overrideModel: body.overrideModel,
        });
        triggeredRuns.push({
          agentHandle: conv.type === 'SHARED_AI' ? 'SharedAI' : 'PersonalAI',
          runId: runRes.runId,
          status: runRes.status,
          output: runRes.output,
        });
      }
    } else if (conv.type === 'GROUP_CHAT' && mentions.length > 0) {
      const projectAgents = await this.ctx.db
        .select()
        .from(agents)
        .where(eq(agents.projectId, projectId));

      for (const handle of mentions) {
        const matched = projectAgents.find((a) => a.handle.toLowerCase() === handle.toLowerCase());
        if (!matched) continue;
        const auth = canInvokeAgent({
          agentCategory: matched.category as any,
          agentOwnerUserId: matched.ownerUserId,
          requesterUserId: user.sub,
          requesterRole: role,
          isMentionedInSharedChannel: true,
        });
        if (!auth.allowed) continue;

        const runRes = await this.ctx.orchestrator.runAgent({
          projectId,
          agentId: matched.id,
          invokerUserId: user.sub,
          invokerRole: role,
          prompt: content,
          conversationId,
          attachedFiles: body.attachedFiles,
        });
        triggeredRuns.push({
          agentHandle: matched.handle,
          runId: runRes.runId,
          status: runRes.status,
          output: runRes.output,
        });
      }
    }

    return { message: inserted[0], triggeredRuns };
  }

  @Post('messages/:messageId/reactions')
  async toggleReaction(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('messageId') messageId: string,
    @Body() body: { emoji?: string },
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'chat.write');
    const emoji = (body.emoji ?? '').trim();
    if (!emoji) throw new BadRequestException('emoji is required');

    const rows = await this.ctx.db
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.projectId, projectId)));
    if (rows.length === 0) throw new NotFoundException('Message not found');

    const convRows = await this.ctx.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, rows[0].conversationId), eq(conversations.projectId, projectId)));
    if (
      convRows.length > 0 &&
      !canAccessConversation({
        conversationType: convRows[0].type as ConversationType,
        ownerUserId: convRows[0].ownerUserId,
        requesterUserId: user.sub,
        requesterRole: role,
      })
    ) {
      throw new ForbiddenException('Cannot react to messages in another user’s private conversation');
    }

    const current = { ...(rows[0].reactions ?? {}) };
    const list = new Set(current[emoji] ?? []);
    if (list.has(user.sub)) list.delete(user.sub);
    else list.add(user.sub);
    if (list.size === 0) delete current[emoji];
    else current[emoji] = Array.from(list);

    await this.ctx.db.update(messages).set({ reactions: current }).where(eq(messages.id, messageId));
    return { messageId, reactions: current };
  }
}
