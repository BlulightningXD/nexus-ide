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
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  agentConfigs,
  agentRuns,
  agents,
  approvals,
  conversations,
  messages,
  tasks,
  toolInvocations,
} from '@nexus/database';
import { canAccessConversation, canInvokeAgent, getDefaultAIPolicy } from '@nexus/permissions';
import type {
  AIPermissionPolicy,
  AuthTokenPayload,
  ConversationType,
  ProviderId,
  SpecializedAgentRole,
  TaskPriority,
  TaskStatus,
} from '@nexus/shared-types';
import { AuthGuard, CurrentUser } from '../auth.guard';
import { NexusContextService } from '../nexus-context.service';

@Controller('api/projects/:projectId')
@UseGuards(AuthGuard)
export class AgentsController {
  constructor(@Inject(NexusContextService) private readonly ctx: NexusContextService) {}

  @Get('agents')
  async listAgents(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'agents.read');
    const agentRows = await this.ctx.db
      .select()
      .from(agents)
      .where(eq(agents.projectId, projectId));
    const agentIds = agentRows.map((a) => a.id);
    const configRows =
      agentIds.length > 0
        ? await this.ctx.db
            .select()
            .from(agentConfigs)
            .where(inArray(agentConfigs.agentId, agentIds))
        : [];
    const configMap = new Map(configRows.map((c) => [c.agentId, c]));

    return agentRows.map((a) => ({
      ...a,
      isMine: a.ownerUserId === user.sub,
      config: configMap.get(a.id) ?? null,
    }));
  }

  private async verifyConversationAccess(
    projectId: string,
    conversationId: string | undefined,
    userId: string,
    role: any,
  ) {
    if (!conversationId) return;
    const convRows = await this.ctx.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.projectId, projectId)));
    if (convRows.length === 0) {
      throw new NotFoundException('Conversation not found in project');
    }
    const conv = convRows[0];
    if (
      !canAccessConversation({
        conversationType: conv.type as ConversationType,
        ownerUserId: conv.ownerUserId,
        requesterUserId: userId,
        requesterRole: role,
      })
    ) {
      throw new ForbiddenException('Cannot access another user’s private Personal AI conversation');
    }
  }

  @Post('agents')
  async createSpecializedAgent(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body()
    body: {
      name?: string;
      handle?: string;
      specializedRole?: SpecializedAgentRole;
      description?: string;
      provider?: ProviderId;
      model?: string;
      systemPrompt?: string;
      avatarColor?: string;
    },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'agents.configure');
    const name = (body.name ?? '').trim();
    const handle = (body.handle ?? name.replace(/[^A-Za-z0-9_-]/g, '')).trim();
    if (!name || !handle) throw new BadRequestException('Agent name and handle are required');

    const agentId = `agt_${crypto.randomUUID().slice(0, 10)}`;
    await this.ctx.db.insert(agents).values({
      id: agentId,
      projectId,
      ownerUserId: null,
      category: 'SPECIALIZED',
      specializedRole: body.specializedRole ?? 'FRONTEND',
      name,
      handle,
      avatarColor: body.avatarColor ?? '#06b6d4',
      description: body.description ?? `Specialized ${body.specializedRole ?? 'ENGINEERING'} agent`,
    });

    await this.ctx.db.insert(agentConfigs).values({
      id: `cfg_${crypto.randomUUID().slice(0, 10)}`,
      agentId,
      provider: body.provider ?? 'nexus-builtin',
      model: body.model ?? 'nexus-coder-v1',
      systemPrompt: body.systemPrompt ?? `You are ${name}, a specialized ${body.specializedRole ?? 'ENGINEERING'} AI agent in NEXUS.`,
      permissions: getDefaultAIPolicy('SPECIALIZED'),
    });

    return { id: agentId, name, handle, category: 'SPECIALIZED' };
  }

  @Patch('agents/:agentId')
  async updateAgentConfig(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('agentId') agentId: string,
    @Body()
    body: {
      provider?: ProviderId;
      model?: string;
      systemPrompt?: string;
      temperature?: number;
      maxSteps?: number;
      permissions?: Partial<AIPermissionPolicy>;
    },
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'agents.read');
    const rows = await this.ctx.db
      .select()
      .from(agents)
      .where(and(eq(agents.id, agentId), eq(agents.projectId, projectId)));
    if (rows.length === 0) throw new NotFoundException('Agent not found');
    const agent = rows[0];

    if (agent.category === 'PERSONAL' && agent.ownerUserId !== user.sub) {
      throw new ForbiddenException('Only the owner can configure their personal AI agent');
    }
    if (agent.category !== 'PERSONAL' && role !== 'OWNER' && role !== 'ADMIN') {
      throw new ForbiddenException('Only project OWNER or ADMIN can configure shared/specialized agents');
    }

    const existing = await this.ctx.db
      .select()
      .from(agentConfigs)
      .where(eq(agentConfigs.agentId, agentId));
    if (existing.length === 0) throw new NotFoundException('Agent config missing');

    const nextPerms = body.permissions
      ? { ...existing[0].permissions, ...body.permissions }
      : existing[0].permissions;

    const updated = await this.ctx.db
      .update(agentConfigs)
      .set({
        provider: body.provider ?? existing[0].provider,
        model: body.model ?? existing[0].model,
        systemPrompt: body.systemPrompt ?? existing[0].systemPrompt,
        temperature: typeof body.temperature === 'number' ? body.temperature : existing[0].temperature,
        maxSteps: typeof body.maxSteps === 'number' ? body.maxSteps : existing[0].maxSteps,
        permissions: nextPerms,
        updatedAt: new Date(),
      })
      .where(eq(agentConfigs.agentId, agentId))
      .returning();

    return updated[0];
  }

  @Post('agents/:agentId/run')
  async runAgent(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('agentId') agentId: string,
    @Body()
    body: {
      prompt?: string;
      conversationId?: string;
      taskId?: string;
      attachedFiles?: string[];
      selectedCode?: { path: string; code: string };
      overrideProvider?: ProviderId;
      overrideModel?: string;
    },
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'agents.invoke');
    const rows = await this.ctx.db
      .select()
      .from(agents)
      .where(and(eq(agents.id, agentId), eq(agents.projectId, projectId)));
    if (rows.length === 0) throw new NotFoundException('Agent not found');
    const agent = rows[0];

    const auth = canInvokeAgent({
      agentCategory: agent.category as any,
      agentOwnerUserId: agent.ownerUserId,
      requesterUserId: user.sub,
      requesterRole: role,
    });
    if (!auth.allowed) throw new ForbiddenException(auth.reason);

    if (!body.prompt?.trim()) throw new BadRequestException('prompt is required');
    await this.verifyConversationAccess(projectId, body.conversationId, user.sub, role);

    return this.ctx.orchestrator.runAgent({
      projectId,
      agentId,
      invokerUserId: user.sub,
      invokerRole: role,
      prompt: body.prompt.trim(),
      conversationId: body.conversationId,
      taskId: body.taskId,
      attachedFiles: body.attachedFiles,
      selectedCode: body.selectedCode,
      overrideProvider: body.overrideProvider,
      overrideModel: body.overrideModel,
    });
  }

  @Post('agents/:agentId/run/stream')
  async runAgentStream(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('agentId') agentId: string,
    @Body()
    body: {
      prompt?: string;
      conversationId?: string;
      attachedFiles?: string[];
      selectedCode?: { path: string; code: string };
      overrideProvider?: ProviderId;
      overrideModel?: string;
    },
    @Res() res: Response,
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'agents.invoke');
    const rows = await this.ctx.db
      .select()
      .from(agents)
      .where(and(eq(agents.id, agentId), eq(agents.projectId, projectId)));
    if (rows.length === 0) throw new NotFoundException('Agent not found');

    const auth = canInvokeAgent({
      agentCategory: rows[0].category as any,
      agentOwnerUserId: rows[0].ownerUserId,
      requesterUserId: user.sub,
      requesterRole: role,
    });
    if (!auth.allowed) throw new ForbiddenException(auth.reason);

    const promptText = (body.prompt ?? '').trim();
    if (!promptText) throw new BadRequestException('prompt is required');
    await this.verifyConversationAccess(projectId, body.conversationId, user.sub, role);

    // Persist the user's prompt message into the conversation thread before streaming the agent's reply
    if (body.conversationId && promptText) {
      await this.ctx.db.insert(messages).values({
        id: `msg_${crypto.randomUUID().slice(0, 10)}`,
        conversationId: body.conversationId,
        projectId,
        senderType: 'USER',
        senderUserId: user.sub,
        senderName: user.name,
        senderColor: user.avatarColor,
        content: promptText,
      });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const result = await this.ctx.orchestrator.runAgent({
      projectId,
      agentId,
      invokerUserId: user.sub,
      invokerRole: role,
      prompt: promptText,
      conversationId: body.conversationId,
      attachedFiles: body.attachedFiles,
      selectedCode: body.selectedCode,
      overrideProvider: body.overrideProvider,
      overrideModel: body.overrideModel,
      onRunCreated: (runId) => writeEvent('run', { runId }),
      onStatus: (status, detail) => writeEvent('status', { status, detail }),
      onToolEvent: (toolEv) => writeEvent('tool', toolEv),
      onToken: (chunk) => writeEvent('token', { chunk }),
    });

    writeEvent('done', result);
    res.end();
  }

  @Get('agents/runs')
  async listRuns(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'agents.read');
    const projectAgents = await this.ctx.db
      .select({ id: agents.id, category: agents.category, ownerUserId: agents.ownerUserId })
      .from(agents)
      .where(eq(agents.projectId, projectId));
    const hiddenPersonalAgentIds = new Set(
      projectAgents
        .filter((a) => a.category === 'PERSONAL' && a.ownerUserId !== user.sub)
        .map((a) => a.id),
    );

    const allRuns = await this.ctx.db
      .select()
      .from(agentRuns)
      .where(eq(agentRuns.projectId, projectId))
      .orderBy(desc(agentRuns.startedAt))
      .limit(80);
    const runs = allRuns
      .filter((r) => !hiddenPersonalAgentIds.has(r.agentId))
      .slice(0, 50);

    const allInvocations = await this.ctx.db
      .select()
      .from(toolInvocations)
      .where(eq(toolInvocations.projectId, projectId))
      .orderBy(desc(toolInvocations.createdAt))
      .limit(150);
    const invocations = allInvocations
      .filter((inv) => !hiddenPersonalAgentIds.has(inv.agentId))
      .slice(0, 100);

    return { runs, invocations };
  }

  @Post('agents/runs/:runId/cancel')
  async cancelRun(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('runId') runId: string,
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'agents.invoke');
    const runRows = await this.ctx.db
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.projectId, projectId)));
    if (runRows.length === 0) throw new NotFoundException('Agent run not found in project');
    const run = runRows[0];
    if (run.triggeredByUserId !== user.sub && role !== 'OWNER' && role !== 'ADMIN') {
      throw new ForbiddenException('You can only cancel your own agent runs unless OWNER or ADMIN');
    }
    await this.ctx.orchestrator.cancelRun(runId);
    return { cancelled: true, runId };
  }

  @Get('approvals')
  async listApprovals(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'agents.read');
    const projectAgents = await this.ctx.db
      .select({ id: agents.id, category: agents.category, ownerUserId: agents.ownerUserId })
      .from(agents)
      .where(eq(agents.projectId, projectId));
    const hiddenPersonalAgentIds = new Set(
      projectAgents
        .filter((a) => a.category === 'PERSONAL' && a.ownerUserId !== user.sub)
        .map((a) => a.id),
    );
    const allApprovals = await this.ctx.db
      .select()
      .from(approvals)
      .where(eq(approvals.projectId, projectId))
      .orderBy(desc(approvals.createdAt))
      .limit(80);
    return allApprovals
      .filter((a) => !hiddenPersonalAgentIds.has(a.agentId))
      .slice(0, 50);
  }

  @Post('approvals/:approvalId/resolve')
  async resolveApproval(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('approvalId') approvalId: string,
    @Body() body: { approved?: boolean; note?: string },
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'approvals.resolve');
    const res = await this.ctx.orchestrator.resolveApproval({
      projectId,
      approvalId,
      resolverUserId: user.sub,
      resolverRole: role,
      approved: Boolean(body.approved),
      note: body.note,
    });
    await this.ctx.recordAudit({
      projectId,
      actorType: 'USER',
      actorId: user.sub,
      action: body.approved ? 'approval.approved' : 'approval.rejected',
      resourceType: 'approval',
      resourceId: approvalId,
    });
    return res;
  }

  @Get('tasks')
  async listTasks(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'tasks.read');
    return this.ctx.db
      .select()
      .from(tasks)
      .where(eq(tasks.projectId, projectId))
      .orderBy(desc(tasks.updatedAt));
  }

  @Post('tasks')
  async createTask(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body()
    body: {
      title?: string;
      description?: string;
      priority?: TaskPriority;
      assigneeUserId?: string;
      assigneeAgentId?: string;
      targetFiles?: string[];
      autoRunAgent?: boolean;
    },
  ) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'tasks.write');
    const title = (body.title ?? '').trim();
    if (!title) throw new BadRequestException('Task title is required');

    const id = `tsk_${crypto.randomUUID().slice(0, 10)}`;
    const inserted = await this.ctx.db
      .insert(tasks)
      .values({
        id,
        projectId,
        title,
        description: body.description ?? '',
        status: 'TODO',
        priority: body.priority ?? 'MEDIUM',
        createdByUserId: user.sub,
        assigneeUserId: body.assigneeUserId ?? null,
        assigneeAgentId: body.assigneeAgentId ?? null,
        targetFiles: body.targetFiles ?? [],
      })
      .returning();

    await this.ctx.eventBus.publish({
      projectId,
      type: body.assigneeAgentId || body.assigneeUserId ? 'task.assigned' : 'task.created',
      actorType: 'USER',
      actorId: user.sub,
      payload: { task: inserted[0] },
    });

    let runResult = null;
    if (body.autoRunAgent && body.assigneeAgentId) {
      const targetRows = await this.ctx.db
        .select()
        .from(agents)
        .where(and(eq(agents.id, body.assigneeAgentId), eq(agents.projectId, projectId)));
      if (targetRows.length === 0) {
        throw new NotFoundException('Assigned agent not found in project');
      }
      const auth = canInvokeAgent({
        agentCategory: targetRows[0].category as any,
        agentOwnerUserId: targetRows[0].ownerUserId,
        requesterUserId: user.sub,
        requesterRole: role,
        isMentionedInSharedChannel: true,
      });
      if (!auth.allowed) throw new ForbiddenException(auth.reason);

      await this.ctx.db.update(tasks).set({ status: 'IN_PROGRESS' }).where(eq(tasks.id, id));
      runResult = await this.ctx.orchestrator.runAgent({
        projectId,
        agentId: body.assigneeAgentId,
        invokerUserId: user.sub,
        invokerRole: role,
        taskId: id,
        prompt: `Execute delegated task: ${title}\n${body.description ?? ''}`,
        attachedFiles: body.targetFiles,
      });
      if (runResult.status === 'COMPLETED') {
        await this.ctx.db
          .update(tasks)
          .set({ status: 'IN_REVIEW', resultSummary: runResult.output.slice(0, 500), updatedAt: new Date() })
          .where(eq(tasks.id, id));
      }
    }

    return { task: inserted[0], runResult };
  }

  @Patch('tasks/:taskId')
  async updateTask(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body()
    body: {
      title?: string;
      description?: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      assigneeUserId?: string | null;
      assigneeAgentId?: string | null;
    },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'tasks.write');
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (body.title) updates.title = body.title;
    if (body.description !== undefined) updates.description = body.description;
    if (body.status) updates.status = body.status;
    if (body.priority) updates.priority = body.priority;
    if (body.assigneeUserId !== undefined) updates.assigneeUserId = body.assigneeUserId;
    if (body.assigneeAgentId !== undefined) updates.assigneeAgentId = body.assigneeAgentId;

    const updated = await this.ctx.db
      .update(tasks)
      .set(updates)
      .where(and(eq(tasks.id, taskId), eq(tasks.projectId, projectId)))
      .returning();

    if (body.status === 'DONE') {
      await this.ctx.eventBus.publish({
        projectId,
        type: 'task.completed',
        actorType: 'USER',
        actorId: user.sub,
        payload: { taskId },
      });
    }

    return updated[0];
  }
}
