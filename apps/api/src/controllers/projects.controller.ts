import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  agentConfigs,
  agents,
  auditLogs,
  conversations,
  events,
  fileVersions,
  gitSnapshots,
  projectMembers,
  projects,
  tasks,
  users,
  workspaces,
} from '@nexus/database';
import { getDefaultAIPolicy } from '@nexus/permissions';
import type { AuthTokenPayload, ProjectRole } from '@nexus/shared-types';
import { AuthGuard, CurrentUser } from '../auth.guard';
import { NexusContextService } from '../nexus-context.service';

const VALID_ROLES = new Set<ProjectRole>(['OWNER', 'ADMIN', 'DEVELOPER', 'REVIEWER', 'VIEWER']);

const STARTER_TEMPLATES: Record<string, Array<{ path: string; content: string }>> = {
  blank: [
    { path: 'README.md', content: '# New NEXUS Project\n\nStart coding collaboratively with your team and AI agents.\n' },
  ],
  'typescript-node': [
    {
      path: 'package.json',
      content:
        JSON.stringify(
          { name: 'nexus-node-app', version: '1.0.0', scripts: { start: 'node src/index.js', test: 'node tests/app.test.js' } },
          null,
          2,
        ) + '\n',
    },
    {
      path: 'src/index.js',
      content: `function greet(name) {\n  return \`Hello, \${name}! Welcome to NEXUS.\`;\n}\n\nif (require.main === module) {\n  console.log(greet('Developer'));\n}\n\nmodule.exports = { greet };\n`,
    },
    {
      path: 'tests/app.test.js',
      content: `const assert = require('assert');\nconst { greet } = require('../src/index');\nassert.strictEqual(greet('NEXUS'), 'Hello, NEXUS! Welcome to NEXUS.');\nconsole.log('Tests passed!');\n`,
    },
    { path: 'README.md', content: '# Node Starter\n\nRun `npm start` or `npm test` in the integrated terminal.\n' },
  ],
  'react-web': [
    { path: 'index.html', content: `<!doctype html>\n<html>\n  <head><title>NEXUS Web App</title></head>\n  <body><div id="root"></div><script src="./src/app.js"></script></body>\n</html>\n` },
    { path: 'src/app.js', content: `export function renderApp() {\n  return 'NEXUS Collaborative Web App';\n}\n` },
    { path: 'src/styles.css', content: `body { font-family: system-ui, sans-serif; background: #0b0d12; color: #e5e7eb; }\n` },
  ],
  'python-api': [
    { path: 'main.py', content: `def health_check() -> dict:\n    return {"status": "ok", "platform": "NEXUS"}\n\nif __name__ == "__main__":\n    print(health_check())\n` },
    { path: 'test_main.py', content: `from main import health_check\n\nassert health_check()["status"] == "ok"\nprint("Python tests passed!")\n` },
  ],
};

@Controller('api/projects')
@UseGuards(AuthGuard)
export class ProjectsController {
  constructor(@Inject(NexusContextService) private readonly ctx: NexusContextService) {}

  private async ensurePersonalAgentAndConversation(projectId: string, userId: string) {
    const userRows = await this.ctx.db.select().from(users).where(eq(users.id, userId));
    if (userRows.length === 0) return;
    const u = userRows[0];

    const existingAgents = await this.ctx.db
      .select()
      .from(agents)
      .where(and(eq(agents.projectId, projectId), eq(agents.ownerUserId, userId), eq(agents.category, 'PERSONAL')));

    let personalAgentId: string;
    if (existingAgents.length === 0) {
      personalAgentId = `agt_${crypto.randomUUID().slice(0, 10)}`;
      const baseHandle = `${u.handle.replace(/[^a-zA-Z0-9]/g, '')}AI`;
      const handle = baseHandle.charAt(0).toUpperCase() + baseHandle.slice(1);
      await this.ctx.db.insert(agents).values({
        id: personalAgentId,
        projectId,
        ownerUserId: userId,
        category: 'PERSONAL',
        name: handle,
        handle,
        avatarColor: u.avatarColor,
        description: `${u.name}'s private personal AI coding agent.`,
      });
      await this.ctx.db.insert(agentConfigs).values({
        id: `cfg_${crypto.randomUUID().slice(0, 10)}`,
        agentId: personalAgentId,
        provider: u.defaultProvider || 'nexus-builtin',
        model: u.defaultModel || 'nexus-coder-v1',
        systemPrompt: `You are ${handle}, ${u.name}'s personal coding agent inside NEXUS.`,
        permissions: getDefaultAIPolicy('PERSONAL'),
      });
    } else {
      personalAgentId = existingAgents[0].id;
    }

    const existingConv = await this.ctx.db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.projectId, projectId),
          eq(conversations.ownerUserId, userId),
          eq(conversations.type, 'PERSONAL_AI'),
        ),
      );
    if (existingConv.length === 0) {
      await this.ctx.db.insert(conversations).values({
        id: `conv_${crypto.randomUUID().slice(0, 10)}`,
        projectId,
        type: 'PERSONAL_AI',
        ownerUserId: userId,
        agentId: personalAgentId,
        title: `${u.name}'s Personal AI`,
      });
    }
  }

  @Get()
  async listProjects(@CurrentUser() user: AuthTokenPayload) {
    const memberships = await this.ctx.db
      .select()
      .from(projectMembers)
      .where(eq(projectMembers.userId, user.sub));
    if (memberships.length === 0) {
      return { projects: [], recentTasks: [], recentEvents: [] };
    }

    const projectIds = memberships.map((m) => m.projectId);
    const roleMap = new Map(memberships.map((m) => [m.projectId, m.role as ProjectRole]));

    const projRows = await this.ctx.db
      .select()
      .from(projects)
      .where(inArray(projects.id, projectIds))
      .orderBy(desc(projects.updatedAt));

    const allMembers = await this.ctx.db
      .select({
        projectId: projectMembers.projectId,
        userId: users.id,
        name: users.name,
        handle: users.handle,
        avatarColor: users.avatarColor,
        role: projectMembers.role,
      })
      .from(projectMembers)
      .innerJoin(users, eq(projectMembers.userId, users.id))
      .where(inArray(projectMembers.projectId, projectIds));

    const allAgents = await this.ctx.db
      .select()
      .from(agents)
      .where(inArray(agents.projectId, projectIds));

    const recentTasks = await this.ctx.db
      .select()
      .from(tasks)
      .where(inArray(tasks.projectId, projectIds))
      .orderBy(desc(tasks.updatedAt))
      .limit(12);

    const recentEvents = (
      await this.ctx.db
        .select()
        .from(events)
        .where(inArray(events.projectId, projectIds))
        .orderBy(desc(events.createdAt))
        .limit(40)
    )
      .filter((ev) => {
        const target = (ev.payload as Record<string, unknown> | null)?.targetUserId;
        return !target || target === user.sub;
      })
      .slice(0, 20);

    const enriched = projRows.map((p) => ({
      ...p,
      role: roleMap.get(p.id) ?? 'VIEWER',
      members: allMembers.filter((m) => m.projectId === p.id),
      agentCount: allAgents.filter((a) => a.projectId === p.id).length,
      onlineUsers: this.ctx.realtime?.getPresence(p.id) ?? [],
    }));

    return { projects: enriched, recentTasks, recentEvents };
  }

  @Post()
  async createProject(
    @CurrentUser() user: AuthTokenPayload,
    @Body()
    body: {
      name?: string;
      description?: string;
      template?: string;
      visibility?: string;
      gitRemoteUrl?: string;
      uploadedFiles?: Array<{ path: string; content: string }>;
    },
  ) {
    const name = (body.name ?? '').trim();
    if (!name) throw new BadRequestException('Project name is required');

    const projectId = `prj_${crypto.randomUUID().slice(0, 10)}`;
    const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
    const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
    const inviteCode = `NEXUS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const template = body.template ?? 'typescript-node';

    await this.ctx.db.insert(projects).values({
      id: projectId,
      name,
      slug,
      description: body.description ?? '',
      ownerId: user.sub,
      visibility: body.visibility ?? 'private',
      inviteCode,
      defaultBranch: 'main',
      template,
      gitRemoteUrl: body.gitRemoteUrl ?? null,
      status: 'ready',
    });

    await this.ctx.db.insert(projectMembers).values({
      id: `mem_${crypto.randomUUID().slice(0, 10)}`,
      projectId,
      userId: user.sub,
      role: 'OWNER',
    });

    const rootBase = path.resolve(process.env.WORKSPACES_ROOT ?? './data/workspaces');
    const rootPath = path.join(rootBase, projectId);
    fs.mkdirSync(rootPath, { recursive: true });

    await this.ctx.db.insert(workspaces).values({
      id: `ws_${crypto.randomUUID().slice(0, 10)}`,
      projectId,
      rootPath,
      executionMode: process.env.EXECUTION_MODE ?? 'sandbox-local',
      status: 'active',
    });

    // Seed initial files from uploaded archive or starter template (capped for safety)
    if (Array.isArray(body.uploadedFiles)) {
      if (body.uploadedFiles.length > 50) {
        throw new BadRequestException('Uploaded archive cannot exceed 50 files');
      }
      for (const f of body.uploadedFiles) {
        if (typeof f.content === 'string' && Buffer.byteLength(f.content, 'utf8') > 1024 * 1024) {
          throw new BadRequestException(`Uploaded file "${f.path}" exceeds 1MB limit`);
        }
      }
    }
    const initialFiles =
      Array.isArray(body.uploadedFiles) && body.uploadedFiles.length > 0
        ? body.uploadedFiles
        : STARTER_TEMPLATES[template] ?? STARTER_TEMPLATES.blank;

    for (const f of initialFiles) {
      await this.ctx.fsService.createEntry({
        projectId,
        path: f.path,
        isDirectory: false,
        content: f.content,
        authorType: 'USER',
        authorId: user.sub,
      });
    }

    // Initialize Git repository & first commit
    try {
      await this.ctx.git.ensureRepo(projectId);
      await this.ctx.git.commit({
        projectId,
        message: `Initialize ${name} (${template})`,
        authorName: user.name,
        authorEmail: user.email,
        authorId: user.sub,
      });
    } catch {
      // Git optional
    }

    // Create Shared Project AI + Group Chat + Shared AI Conversation + Owner Personal AI
    const sharedAgentId = `agt_${crypto.randomUUID().slice(0, 10)}`;
    await this.ctx.db.insert(agents).values({
      id: sharedAgentId,
      projectId,
      ownerUserId: null,
      category: 'SHARED',
      name: 'SharedAI',
      handle: 'SharedAI',
      avatarColor: '#8b5cf6',
      description: `Shared project AI coordinator for ${name}.`,
    });
    await this.ctx.db.insert(agentConfigs).values({
      id: `cfg_${crypto.randomUUID().slice(0, 10)}`,
      agentId: sharedAgentId,
      provider: 'nexus-builtin',
      model: 'nexus-coder-v1',
      systemPrompt: `You are SharedAI for ${name}. Coordinate tasks, review diffs, and keep project architecture clean.`,
      permissions: getDefaultAIPolicy('SHARED'),
    });

    await this.ctx.db.insert(conversations).values([
      {
        id: `conv_${crypto.randomUUID().slice(0, 10)}`,
        projectId,
        type: 'GROUP_CHAT',
        title: 'Project Group Chat',
      },
      {
        id: `conv_${crypto.randomUUID().slice(0, 10)}`,
        projectId,
        type: 'SHARED_AI',
        agentId: sharedAgentId,
        title: 'Shared Project AI',
      },
    ]);

    await this.ensurePersonalAgentAndConversation(projectId, user.sub);

    await this.ctx.recordAudit({
      projectId,
      actorType: 'USER',
      actorId: user.sub,
      action: 'project.created',
      resourceType: 'project',
      resourceId: projectId,
    });

    const created = await this.ctx.db.select().from(projects).where(eq(projects.id, projectId));
    return { ...created[0], role: 'OWNER' };
  }

  @Post('join')
  async joinProject(@CurrentUser() user: AuthTokenPayload, @Body() body: { inviteCode?: string }) {
    const code = (body.inviteCode ?? '').trim();
    if (!code) throw new BadRequestException('Invite code is required');

    const rows = await this.ctx.db.select().from(projects).where(eq(projects.inviteCode, code));
    if (rows.length === 0) throw new NotFoundException('Invalid project invite code');
    const project = rows[0];

    const existing = await this.ctx.db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, project.id), eq(projectMembers.userId, user.sub)));

    if (existing.length === 0) {
      await this.ctx.db.insert(projectMembers).values({
        id: `mem_${crypto.randomUUID().slice(0, 10)}`,
        projectId: project.id,
        userId: user.sub,
        role: 'DEVELOPER',
      });
    }

    await this.ensurePersonalAgentAndConversation(project.id, user.sub);

    await this.ctx.recordAudit({
      projectId: project.id,
      actorType: 'USER',
      actorId: user.sub,
      action: 'project.joined',
      resourceType: 'project',
      resourceId: project.id,
    });

    return { project, role: existing[0]?.role ?? 'DEVELOPER' };
  }

  @Get(':projectId')
  async getProject(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    const role = await this.ctx.requireProjectRole(projectId, user.sub, 'project.read');
    await this.ensurePersonalAgentAndConversation(projectId, user.sub);

    const rows = await this.ctx.db.select().from(projects).where(eq(projects.id, projectId));
    if (rows.length === 0) throw new NotFoundException('Project not found');

    const wsRows = await this.ctx.db.select().from(workspaces).where(eq(workspaces.projectId, projectId));
    const members = await this.ctx.db
      .select({
        id: projectMembers.id,
        userId: users.id,
        email: users.email,
        name: users.name,
        handle: users.handle,
        avatarColor: users.avatarColor,
        role: projectMembers.role,
        joinedAt: projectMembers.joinedAt,
      })
      .from(projectMembers)
      .innerJoin(users, eq(projectMembers.userId, users.id))
      .where(eq(projectMembers.projectId, projectId));

    return {
      ...rows[0],
      role,
      workspace: wsRows[0] ?? null,
      members,
      onlineUsers: this.ctx.realtime?.getPresence(projectId) ?? [],
    };
  }

  @Patch(':projectId')
  async updateProject(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { name?: string; description?: string; visibility?: string; defaultBranch?: string; gitRemoteUrl?: string },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'project.update');
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim();
    if (typeof body.description === 'string') updates.description = body.description;
    if (typeof body.visibility === 'string') updates.visibility = body.visibility;
    if (typeof body.defaultBranch === 'string') updates.defaultBranch = body.defaultBranch;
    if (typeof body.gitRemoteUrl === 'string') updates.gitRemoteUrl = body.gitRemoteUrl;

    const updated = await this.ctx.db
      .update(projects)
      .set(updates)
      .where(eq(projects.id, projectId))
      .returning();

    await this.ctx.recordAudit({
      projectId,
      actorType: 'USER',
      actorId: user.sub,
      action: 'project.updated',
      resourceType: 'project',
      resourceId: projectId,
    });

    return updated[0];
  }

  @Delete(':projectId')
  async deleteProject(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'project.delete');
    const wsRows = await this.ctx.db.select().from(workspaces).where(eq(workspaces.projectId, projectId));
    this.ctx.yjsManager?.closeProjectDocs(projectId);
    await this.ctx.db.delete(projects).where(eq(projects.id, projectId));
    if (wsRows.length > 0 && wsRows[0].rootPath && fs.existsSync(wsRows[0].rootPath)) {
      try {
        fs.rmSync(wsRows[0].rootPath, { recursive: true, force: true });
      } catch {
        // best-effort disk cleanup
      }
    }
    return { deleted: true };
  }

  @Get(':projectId/members')
  async listMembers(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'members.read');
    return this.ctx.db
      .select({
        id: projectMembers.id,
        userId: users.id,
        email: users.email,
        name: users.name,
        handle: users.handle,
        avatarColor: users.avatarColor,
        role: projectMembers.role,
        joinedAt: projectMembers.joinedAt,
      })
      .from(projectMembers)
      .innerJoin(users, eq(projectMembers.userId, users.id))
      .where(eq(projectMembers.projectId, projectId));
  }

  @Post(':projectId/members')
  async inviteMember(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { email?: string; role?: ProjectRole },
  ) {
    const actorRole = await this.ctx.requireProjectRole(projectId, user.sub, 'members.manage');
    const email = (body.email ?? '').trim().toLowerCase();
    const role: ProjectRole = body.role ?? 'DEVELOPER';
    if (!VALID_ROLES.has(role)) {
      throw new BadRequestException(`Invalid role "${role}"`);
    }
    if (role === 'OWNER' && actorRole !== 'OWNER') {
      throw new ForbiddenException('Only a project OWNER can assign the OWNER role');
    }
    const targetUsers = await this.ctx.db.select().from(users).where(eq(users.email, email));
    if (targetUsers.length === 0) {
      throw new NotFoundException(`No registered NEXUS user found with email ${email}`);
    }
    const target = targetUsers[0];

    const existing = await this.ctx.db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, target.id)));

    if (existing.length > 0) {
      if (existing[0].role === 'OWNER' && actorRole !== 'OWNER') {
        throw new ForbiddenException('Only a project OWNER can modify another OWNER');
      }
      await this.ctx.db
        .update(projectMembers)
        .set({ role })
        .where(eq(projectMembers.id, existing[0].id));
    } else {
      await this.ctx.db.insert(projectMembers).values({
        id: `mem_${crypto.randomUUID().slice(0, 10)}`,
        projectId,
        userId: target.id,
        role,
      });
    }

    await this.ensurePersonalAgentAndConversation(projectId, target.id);

    await this.ctx.recordAudit({
      projectId,
      actorType: 'USER',
      actorId: user.sub,
      action: 'member.invited',
      resourceType: 'project_member',
      resourceId: target.id,
      metadata: { email, role },
    });

    return { added: true, userId: target.id, email: target.email, name: target.name, role };
  }

  @Patch(':projectId/members/:memberId')
  async updateMemberRole(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @Body() body: { role?: ProjectRole },
  ) {
    const actorRole = await this.ctx.requireProjectRole(projectId, user.sub, 'members.manage');
    if (!body.role || !VALID_ROLES.has(body.role)) {
      throw new BadRequestException('Valid role is required');
    }
    const targetRows = await this.ctx.db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.id, memberId), eq(projectMembers.projectId, projectId)));
    if (targetRows.length === 0) throw new NotFoundException('Member not found');
    const target = targetRows[0];

    if (body.role === 'OWNER' && actorRole !== 'OWNER') {
      throw new ForbiddenException('Only a project OWNER can promote members to OWNER');
    }
    if (target.role === 'OWNER' && actorRole !== 'OWNER') {
      throw new ForbiddenException('Only a project OWNER can change an OWNER’s role');
    }
    if (target.role === 'OWNER' && body.role !== 'OWNER') {
      const owners = await this.ctx.db
        .select()
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.role, 'OWNER')));
      if (owners.length <= 1) {
        throw new BadRequestException('Cannot demote the sole project OWNER');
      }
    }

    await this.ctx.db
      .update(projectMembers)
      .set({ role: body.role })
      .where(and(eq(projectMembers.id, memberId), eq(projectMembers.projectId, projectId)));
    return { updated: true, memberId, role: body.role };
  }

  @Delete(':projectId/members/:memberId')
  async removeMember(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
  ) {
    const actorRole = await this.ctx.requireProjectRole(projectId, user.sub, 'members.manage');
    const targetRows = await this.ctx.db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.id, memberId), eq(projectMembers.projectId, projectId)));
    if (targetRows.length === 0) throw new NotFoundException('Member not found');
    if (targetRows[0].role === 'OWNER') {
      if (actorRole !== 'OWNER') {
        throw new ForbiddenException('Only a project OWNER can remove an OWNER');
      }
      const owners = await this.ctx.db
        .select()
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.role, 'OWNER')));
      if (owners.length <= 1) {
        throw new BadRequestException('Cannot remove the sole project OWNER');
      }
    }
    await this.ctx.db
      .delete(projectMembers)
      .where(and(eq(projectMembers.id, memberId), eq(projectMembers.projectId, projectId)));
    return { removed: true };
  }

  @Get(':projectId/activity')
  async getActivity(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'project.read');
    const [eventRows, auditRows] = await Promise.all([
      this.ctx.db
        .select()
        .from(events)
        .where(eq(events.projectId, projectId))
        .orderBy(desc(events.createdAt))
        .limit(150),
      this.ctx.db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.projectId, projectId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(100),
    ]);
    const visibleEvents = eventRows
      .filter((ev) => {
        const target = (ev.payload as Record<string, unknown> | null)?.targetUserId;
        return !target || target === user.sub;
      })
      .slice(0, 100);
    return { events: visibleEvents, auditLogs: auditRows };
  }

  @Get(':projectId/history')
  async getHistory(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'project.read');
    const [versions, snapshots] = await Promise.all([
      this.ctx.db
        .select()
        .from(fileVersions)
        .where(eq(fileVersions.projectId, projectId))
        .orderBy(desc(fileVersions.createdAt))
        .limit(100),
      this.ctx.db
        .select()
        .from(gitSnapshots)
        .where(eq(gitSnapshots.projectId, projectId))
        .orderBy(desc(gitSnapshots.createdAt))
        .limit(50),
    ]);
    return { fileVersions: versions, gitSnapshots: snapshots };
  }
}
