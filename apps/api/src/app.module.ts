import { Controller, Get, Inject, Module } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import { NexusContextService } from './nexus-context.service';
import { AuthController } from './controllers/auth.controller';
import { ProjectsController } from './controllers/projects.controller';
import { FilesController } from './controllers/files.controller';
import { ChatController } from './controllers/chat.controller';
import { ProvidersController } from './controllers/providers.controller';
import { AgentsController } from './controllers/agents.controller';
import { ExecutionGitDevicesController } from './controllers/execution-git-devices.controller';

@Controller()
export class HealthController {
  constructor(@Inject(NexusContextService) private readonly ctx: NexusContextService) {}

  @Get('api/health')
  health() {
    return {
      ok: true,
      service: 'nexus-api',
      dbDriver: this.ctx.conn?.driver ?? 'unknown',
      realtimePort: this.ctx.realtime?.port ?? null,
      executionMode: process.env.EXECUTION_MODE ?? 'sandbox-local',
      timestamp: new Date().toISOString(),
    };
  }
}

@Module({
  controllers: [
    HealthController,
    AuthController,
    ProjectsController,
    FilesController,
    ChatController,
    ProvidersController,
    AgentsController,
    ExecutionGitDevicesController,
  ],
  providers: [NexusContextService, AuthGuard],
  exports: [NexusContextService],
})
export class AppModule {}
