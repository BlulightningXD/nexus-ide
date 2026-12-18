export type LocalAgentMessage =
  | {
      type: 'agent.hello';
      deviceId: string;
      projectId: string;
      hostname: string;
      platform: string;
      localPath: string;
      protocolVersion: '1.0';
    }
  | {
      type: 'sync.manifest';
      projectId: string;
      files: Array<{ path: string; sha256: string; sizeBytes: number; mtimeMs: number }>;
    }
  | {
      type: 'file.changed';
      projectId: string;
      path: string;
      content: string;
      sha256: string;
    }
  | {
      type: 'file.deleted';
      projectId: string;
      path: string;
    }
  | {
      type: 'exec.output';
      executionId: string;
      stream: 'stdout' | 'stderr';
      chunk: string;
    }
  | {
      type: 'exec.completed';
      executionId: string;
      exitCode: number;
      durationMs: number;
    }
  | {
      type: 'heartbeat';
      timestamp: string;
    };

export type ServerToLocalAgentMessage =
  | {
      type: 'server.ack';
      deviceId: string;
      projectId: string;
    }
  | {
      type: 'file.sync.write';
      path: string;
      content: string;
      revision: number;
    }
  | {
      type: 'file.sync.delete';
      path: string;
    }
  | {
      type: 'exec.request';
      executionId: string;
      command: string;
      cwd: string;
      timeoutMs: number;
    }
  | {
      type: 'exec.stop';
      executionId: string;
    }
  | {
      type: 'error';
      message: string;
    };
