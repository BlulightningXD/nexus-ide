import * as crypto from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { executions, workspaceDevices } from '@nexus/database';
import type { AuthTokenPayload } from '@nexus/shared-types';
import { AuthGuard, CurrentUser } from '../auth.guard';
import { NexusContextService } from '../nexus-context.service';

@Controller('api/projects/:projectId')
@UseGuards(AuthGuard)
export class ExecutionGitDevicesController {
  constructor(@Inject(NexusContextService) private readonly ctx: NexusContextService) {}

  // ==================== EXECUTIONS ====================

  @Get('executions')
  async listExecutions(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'project.read');
    const history = await this.ctx.db
      .select()
      .from(executions)
      .where(eq(executions.projectId, projectId))
      .orderBy(desc(executions.startedAt))
      .limit(40);
    return {
      running: this.ctx.sandbox.listRunning(projectId),
      history,
    };
  }

  @Post('executions')
  async runCommand(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { command?: string; cwd?: string; deviceId?: string; timeoutMs?: number },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'execution.run');
    const command = (body.command ?? '').trim();
    if (!command) throw new BadRequestException('command is required');

    // Hybrid execution routing: verify device belongs to THIS project before dispatching
    if (body.deviceId) {
      const deviceRows = await this.ctx.db
        .select()
        .from(workspaceDevices)
        .where(and(eq(workspaceDevices.id, body.deviceId), eq(workspaceDevices.projectId, projectId)));
      if (deviceRows.length === 0) {
        throw new ForbiddenException('Target local workspace device does not belong to this project');
      }
      const executionId = `exe_${crypto.randomUUID().slice(0, 10)}`;
      const dispatched = this.ctx.realtime?.sendToLocalAgent(body.deviceId, {
        type: 'exec.request',
        executionId,
        command,
        cwd: body.cwd ?? '.',
        timeoutMs: body.timeoutMs ?? 30000,
      });
      if (!dispatched) {
        throw new BadRequestException('Target local workspace device is offline');
      }
      await this.ctx.db.insert(executions).values({
        id: executionId,
        projectId,
        triggeredByType: 'USER',
        triggeredById: user.sub,
        environment: 'local-agent',
        deviceId: body.deviceId,
        command,
        cwd: body.cwd ?? '.',
        status: 'RUNNING',
      });
      return { executionId, environment: 'local-agent', deviceId: body.deviceId, status: 'RUNNING' };
    }

    try {
      const res = await this.ctx.sandbox.execute({
        projectId,
        command,
        cwd: body.cwd ?? '',
        triggeredByType: 'USER',
        triggeredById: user.sub,
        timeoutMs: body.timeoutMs,
      });
      await this.ctx.recordAudit({
        projectId,
        actorType: 'USER',
        actorId: user.sub,
        action: 'execution.ran',
        resourceType: 'execution',
        resourceId: res.executionId,
        metadata: { command, environment: res.environment, exitCode: res.exitCode },
      });
      return res;
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
  }

  @Post('executions/:executionId/stop')
  async stopExecution(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('executionId') executionId: string,
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'execution.run');
    const stopped = await this.ctx.sandbox.stopProcess(executionId, projectId);
    return { stopped, executionId };
  }

  // ==================== GIT ====================

  @Get('git/status')
  async gitStatus(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'git.read');
    return this.ctx.git.status(projectId);
  }

  @Get('git/diff')
  async gitDiff(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Query('path') filePath?: string,
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'git.read');
    const diff = await this.ctx.git.diff(projectId, filePath);
    return { diff };
  }

  @Get('git/log')
  async gitLog(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'git.read');
    return this.ctx.git.log(projectId);
  }

  @Get('git/branches')
  async gitBranches(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'git.read');
    const branches = await this.ctx.git.listBranches(projectId);
    return { branches };
  }

  @Post('git/branches')
  async checkoutBranch(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { name?: string; create?: boolean },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'git.write');
    if (!body.name) throw new BadRequestException('Branch name is required');
    try {
      return await this.ctx.git.checkoutBranch(projectId, body.name, Boolean(body.create));
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
  }

  @Post('git/commit')
  async gitCommit(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { message?: string },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'git.write');
    const msg = (body.message ?? '').trim();
    if (!msg) throw new BadRequestException('Commit message is required');
    return this.ctx.git.commit({
      projectId,
      message: msg,
      authorName: user.name,
      authorEmail: user.email,
      authorId: user.sub,
    });
  }

  @Post('git/restore')
  async gitRestore(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { commitHash?: string; path?: string },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'git.write');
    if (!body.commitHash) throw new BadRequestException('commitHash is required');
    let res;
    try {
      res = await this.ctx.git.restore(projectId, body.commitHash, body.path);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
    await this.ctx.fsService.syncDiskToDb(projectId);
    // Push restored file contents into any live Yjs collaborative rooms
    const flat = await this.ctx.fsService.listFlatFiles(projectId);
    for (const f of flat) {
      if (f.isDirectory) continue;
      if (body.path && f.path !== body.path) continue;
      try {
        const latest = await this.ctx.fsService.readFile(projectId, f.path);
        this.ctx.yjsManager?.applyExternalUpdate(projectId, f.path, latest.content);
        await this.ctx.eventBus.publish({
          projectId,
          type: 'file.updated',
          actorType: 'USER',
          actorId: user.sub,
          payload: { path: f.path, revision: latest.revision, summary: `Restored ${body.commitHash}` },
        });
      } catch {
        // skip binary/unreadable
      }
    }
    return res;
  }

  // ==================== LOCAL WORKSPACE DEVICES ====================

  @Get('devices')
  async listDevices(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'devices.manage');
    const rows = await this.ctx.db
      .select({
        id: workspaceDevices.id,
        name: workspaceDevices.name,
        platform: workspaceDevices.platform,
        status: workspaceDevices.status,
        localPath: workspaceDevices.localPath,
        lastSeenAt: workspaceDevices.lastSeenAt,
        createdAt: workspaceDevices.createdAt,
      })
      .from(workspaceDevices)
      .where(eq(workspaceDevices.projectId, projectId));
    return { devices: rows };
  }

  @Post('devices/pair')
  async pairDevice(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { name?: string; platform?: string },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'devices.manage');
    const rawToken = `nxs_dev_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const id = `dev_${crypto.randomUUID().slice(0, 10)}`;

    await this.ctx.db.insert(workspaceDevices).values({
      id,
      projectId,
      userId: user.sub,
      name: (body.name ?? 'Local Workstation').trim(),
      platform: body.platform ?? 'desktop',
      tokenHash,
      status: 'offline',
    });

    await this.ctx.recordAudit({
      projectId,
      actorType: 'USER',
      actorId: user.sub,
      action: 'device.paired',
      resourceType: 'workspace_device',
      resourceId: id,
    });

    return {
      deviceId: id,
      pairingToken: rawToken,
      realtimeWsUrl: `${process.env.REALTIME_URL ?? 'ws://localhost:4001'}/local-agent?token=${rawToken}`,
    };
  }

  @Delete('devices/:deviceId')
  async revokeDevice(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('deviceId') deviceId: string,
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'devices.manage');
    const existing = await this.ctx.db
      .select()
      .from(workspaceDevices)
      .where(and(eq(workspaceDevices.id, deviceId), eq(workspaceDevices.projectId, projectId)));
    if (existing.length > 0) {
      await this.ctx.db
        .delete(workspaceDevices)
        .where(and(eq(workspaceDevices.id, deviceId), eq(workspaceDevices.projectId, projectId)));
      this.ctx.realtime?.disconnectLocalAgent(deviceId);
      await this.ctx.recordAudit({
        projectId,
        actorType: 'USER',
        actorId: user.sub,
        action: 'device.revoked',
        resourceType: 'workspace_device',
        resourceId: deviceId,
      });
    }
    return { revoked: true };
  }
}
