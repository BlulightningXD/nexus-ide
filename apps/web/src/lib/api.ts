const API_BASE = import.meta.env.VITE_API_URL ?? '';
const REALTIME_BASE =
  import.meta.env.VITE_REALTIME_URL ??
  `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.hostname}:4001`;

export function getRealtimeBaseUrl(): string {
  return REALTIME_BASE;
}

export function getStoredToken(): string | null {
  return sessionStorage.getItem('nexus_access_token') ?? localStorage.getItem('nexus_access_token');
}

function getStoredRefreshToken(): string | null {
  return sessionStorage.getItem('nexus_refresh_token') ?? localStorage.getItem('nexus_refresh_token');
}

let refreshInFlight: Promise<string | null> | null = null;

async function attemptTokenRefresh(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return null;
  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (typeof data?.accessToken === 'string') {
        sessionStorage.setItem('nexus_access_token', data.accessToken);
        localStorage.setItem('nexus_access_token', data.accessToken);
        if (typeof data?.refreshToken === 'string') {
          sessionStorage.setItem('nexus_refresh_token', data.refreshToken);
          localStorage.setItem('nexus_refresh_token', data.refreshToken);
        }
        return data.accessToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {},
  allowRefresh = true,
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && allowRefresh && !path.startsWith('/api/auth/')) {
    const newToken = await attemptTokenRefresh();
    if (newToken) {
      return apiRequest<T>(path, options, false);
    }
  }

  if (!res.ok) {
    let payload: any = null;
    try {
      payload = await res.json();
    } catch {
      payload = { message: res.statusText };
    }
    const msg =
      typeof payload?.message === 'string'
        ? payload.message
        : Array.isArray(payload?.message)
          ? payload.message.join(', ')
          : payload?.conflictReason ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, payload);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export async function streamAgentRun(
  projectId: string,
  agentId: string,
  body: Record<string, unknown>,
  handlers: {
    onRunCreated?: (runId: string) => void;
    onStatus?: (status: string, detail: string) => void;
    onToolEvent?: (ev: {
      id: string;
      toolName: string;
      status: string;
      durationMs?: number;
      summary?: string;
    }) => void;
    onToken?: (chunk: string) => void;
    onDone?: (result: any) => void;
  },
) {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/projects/${projectId}/agents/${agentId}/run/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    throw new ApiError(res.status, 'Failed to stream agent run');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        const raw = line.slice(5).trim();
        try {
          const parsed = JSON.parse(raw);
          if (currentEvent === 'run') handlers.onRunCreated?.(parsed.runId);
          else if (currentEvent === 'status') handlers.onStatus?.(parsed.status, parsed.detail);
          else if (currentEvent === 'tool') handlers.onToolEvent?.(parsed);
          else if (currentEvent === 'token') handlers.onToken?.(parsed.chunk);
          else if (currentEvent === 'done') handlers.onDone?.(parsed);
        } catch {
          // ignore partial chunks
        }
      }
    }
  }
}
