import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthTokenPayload } from '@nexus/shared-types';
import { AuthGuard, CurrentUser } from '../auth.guard';
import { NexusContextService } from '../nexus-context.service';

@Controller('api/projects/:projectId/files')
@UseGuards(AuthGuard)
export class FilesController {
  constructor(@Inject(NexusContextService) private readonly ctx: NexusContextService) {}

  @Get()
  async listTree(@CurrentUser() user: AuthTokenPayload, @Param('projectId') projectId: string) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.read');
    const [tree, flat] = await Promise.all([
      this.ctx.fsService.listTree(projectId),
      this.ctx.fsService.listFlatFiles(projectId),
    ]);
    return { tree, flat };
  }

  @Get('content')
  async readFile(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Query('path') filePath: string,
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.read');
    if (!filePath) throw new BadRequestException('path query parameter is required');
    try {
      return await this.ctx.fsService.readFile(projectId, filePath);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
  }

  @Post()
  async createEntry(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { path?: string; isDirectory?: boolean; content?: string },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.write');
    if (!body.path) throw new BadRequestException('path is required');
    try {
      return await this.ctx.fsService.createEntry({
        projectId,
        path: body.path,
        isDirectory: Boolean(body.isDirectory),
        content: body.content ?? '',
        authorType: 'USER',
        authorId: user.sub,
      });
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
  }

  @Put('content')
  async saveFile(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { path?: string; content?: string; baseRevision?: number; summary?: string },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.write');
    if (!body.path || typeof body.content !== 'string') {
      throw new BadRequestException('path and content are required');
    }
    let res;
    try {
      const current = await this.ctx.fsService.readFile(projectId, body.path);
      res = await this.ctx.fsService.applyPatch(projectId, {
        path: body.path,
        baseRevision: body.baseRevision ?? current.revision,
        fullContent: body.content,
        authorType: 'USER',
        authorId: user.sub,
        summary: body.summary ?? 'Saved from IDE',
      });
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
    if (res.conflict) {
      throw new ConflictException(res);
    }
    return res;
  }

  @Post('patch')
  async applyPatch(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body()
    body: {
      path?: string;
      baseRevision?: number;
      search?: string;
      replace?: string;
      fullContent?: string;
      summary?: string;
    },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.write');
    if (!body.path || typeof body.baseRevision !== 'number') {
      throw new BadRequestException('path and baseRevision are required');
    }
    let res;
    try {
      res = await this.ctx.fsService.applyPatch(projectId, {
        path: body.path,
        baseRevision: body.baseRevision,
        search: body.search,
        replace: body.replace,
        fullContent: body.fullContent,
        authorType: 'USER',
        authorId: user.sub,
        summary: body.summary,
      });
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
    if (res.conflict) {
      throw new ConflictException(res);
    }
    return res;
  }

  @Post('rename')
  async renameEntry(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Body() body: { fromPath?: string; toPath?: string },
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.write');
    if (!body.fromPath || !body.toPath) throw new BadRequestException('fromPath and toPath are required');
    try {
      return await this.ctx.fsService.renameEntry({
        projectId,
        fromPath: body.fromPath,
        toPath: body.toPath,
        authorType: 'USER',
        authorId: user.sub,
      });
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
  }

  @Delete()
  async deleteEntry(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Query('path') filePath: string,
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.delete');
    if (!filePath) throw new BadRequestException('path query parameter is required');
    try {
      const res = await this.ctx.fsService.deleteEntry({
        projectId,
        path: filePath,
        authorType: 'USER',
        authorId: user.sub,
      });
      await this.ctx.recordAudit({
        projectId,
        actorType: 'USER',
        actorId: user.sub,
        action: 'file.deleted',
        resourceType: 'file',
        resourceId: filePath,
      });
      return res;
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err));
    }
  }

  @Get('search')
  async search(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Query('q') q: string,
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.read');
    const [fileMatches, codeMatches] = await Promise.all([
      this.ctx.fsService.searchFiles(projectId, q ?? ''),
      this.ctx.fsService.searchCode(projectId, q ?? ''),
    ]);
    return { files: fileMatches, matches: codeMatches };
  }

  @Get('versions')
  async versions(
    @CurrentUser() user: AuthTokenPayload,
    @Param('projectId') projectId: string,
    @Query('path') filePath?: string,
  ) {
    await this.ctx.requireProjectRole(projectId, user.sub, 'files.read');
    return this.ctx.fsService.getVersions(projectId, filePath);
  }
}
