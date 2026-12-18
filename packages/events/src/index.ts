import * as crypto from 'crypto';
import { EventEmitter } from 'events';
import Redis from 'ioredis';
import type { ProjectEvent, ProjectEventType } from '@nexus/shared-types';

export type ProjectEventHandler = (event: ProjectEvent) => void | Promise<void>;

export interface EventBusOptions {
  redisUrl?: string;
}

const CHANNEL_PREFIX = 'nexus:project:';

export class NexusEventBus {
  private readonly emitter = new EventEmitter();
  private pub?: Redis;
  private sub?: Redis;
  private readonly subscribedProjects = new Set<string>();

  constructor(options: EventBusOptions = {}) {
    this.emitter.setMaxListeners(200);
    if (options.redisUrl && options.redisUrl.trim().length > 0) {
      this.pub = new Redis(options.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
      this.sub = new Redis(options.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
      this.sub.on('message', (_channel, raw) => {
        try {
          const parsed = JSON.parse(raw) as ProjectEvent;
          this.emitter.emit(parsed.projectId, parsed);
          this.emitter.emit('*', parsed);
        } catch {
          // ignore malformed messages
        }
      });
    }
  }

  async publish<T extends Record<string, unknown>>(params: {
    projectId: string;
    type: ProjectEventType;
    actorType: 'USER' | 'AGENT' | 'SYSTEM';
    actorId: string;
    payload: T;
  }): Promise<ProjectEvent<T>> {
    const event: ProjectEvent<T> = {
      id: `evt_${crypto.randomUUID().slice(0, 12)}`,
      projectId: params.projectId,
      type: params.type,
      actorType: params.actorType,
      actorId: params.actorId,
      payload: params.payload,
      timestamp: new Date().toISOString(),
    };

    if (this.pub) {
      try {
        await this.pub.publish(`${CHANNEL_PREFIX}${params.projectId}`, JSON.stringify(event));
        return event;
      } catch {
        // fallback to in-process if redis temporarily unreachable
      }
    }

    this.emitter.emit(params.projectId, event);
    this.emitter.emit('*', event);
    return event;
  }

  subscribeProject(
    projectId: string,
    handler: ProjectEventHandler,
    filterTypes?: ProjectEventType[],
  ): () => void {
    const wrapped: ProjectEventHandler = (ev) => {
      if (filterTypes && filterTypes.length > 0 && !filterTypes.includes(ev.type)) {
        return;
      }
      void handler(ev);
    };
    this.emitter.on(projectId, wrapped);

    if (this.sub && !this.subscribedProjects.has(projectId)) {
      this.subscribedProjects.add(projectId);
      void this.sub.subscribe(`${CHANNEL_PREFIX}${projectId}`).catch(() => {});
    }

    return () => {
      this.emitter.off(projectId, wrapped);
    };
  }

  subscribeAll(handler: ProjectEventHandler): () => void {
    this.emitter.on('*', handler);
    return () => {
      this.emitter.off('*', handler);
    };
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
    if (this.pub) await this.pub.quit().catch(() => {});
    if (this.sub) await this.sub.quit().catch(() => {});
  }
}

export function isEventRelevantForAgent(
  event: ProjectEvent,
  agentHandle: string,
  watchedFiles: string[] = [],
): boolean {
  if (event.type === 'chat.message.mentioned') {
    const mentions = (event.payload.mentions as string[] | undefined) ?? [];
    return mentions.some((m) => m.toLowerCase() === agentHandle.toLowerCase());
  }
  if (event.type === 'task.assigned') {
    return event.payload.assigneeHandle === agentHandle;
  }
  if (
    (event.type === 'file.updated' || event.type === 'file.deleted') &&
    watchedFiles.length > 0
  ) {
    return watchedFiles.includes(String(event.payload.path ?? ''));
  }
  return false;
}
