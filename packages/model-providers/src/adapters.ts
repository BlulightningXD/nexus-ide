import type { ProviderId } from '@nexus/shared-types';

export interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: ToolCallRequest[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ModelGenerationRequest {
  provider: ProviderId;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  messages: ChatMessageInput[];
  tools?: ToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  onToken?: (chunk: string) => void;
  signal?: AbortSignal;
}

export interface ModelGenerationResponse {
  content: string;
  toolCalls: ToolCallRequest[];
  inputTokens: number;
  outputTokens: number;
  finishReason: 'stop' | 'tool_calls' | 'length' | 'error';
  provider: ProviderId;
  model: string;
}

export interface ModelProviderAdapter {
  readonly provider: ProviderId;
  generate(req: ModelGenerationRequest): Promise<ModelGenerationResponse>;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

async function* iterateSseLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        yield line;
      }
    }
    if (buffer.trim()) yield buffer;
  } finally {
    reader.releaseLock();
  }
}

export class OpenAICompatibleAdapter implements ModelProviderAdapter {
  constructor(
    public readonly provider: ProviderId,
    private readonly defaultBaseUrl: string,
  ) {}

  async generate(req: ModelGenerationRequest): Promise<ModelGenerationResponse> {
    if (!req.apiKey) {
      throw new Error(
        `API key required for provider "${this.provider}". Add an encrypted key in Settings → AI Models or configure the server environment variable.`,
      );
    }

    const useStream = Boolean(req.onToken);
    const baseUrl = (req.baseUrl || this.defaultBaseUrl).replace(/\/$/, '');
    const body: Record<string, unknown> = {
      model: req.model,
      temperature: req.temperature ?? 0.2,
      max_tokens: req.maxTokens ?? 4096,
      stream: useStream,
      messages: req.messages.map((m) => {
        if (m.role === 'tool') {
          return { role: 'tool', tool_call_id: m.toolCallId ?? 'call_1', content: m.content };
        }
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          return {
            role: 'assistant',
            content: m.content || null,
            tool_calls: m.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
            })),
          };
        }
        return { role: m.role, content: m.content };
      }),
    };

    if (useStream && this.provider === 'openai') {
      body.stream_options = { include_usage: true };
    }

    if (req.tools && req.tools.length > 0) {
      body.tools = req.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${req.apiKey}`,
    };
    if (this.provider === 'openrouter') {
      headers['HTTP-Referer'] = process.env.WEB_URL || 'http://localhost:5173';
      headers['X-Title'] = 'NEXUS Multiplayer IDE';
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`${this.provider} API error (${res.status}): ${errText.slice(0, 400)}`);
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (useStream && res.body && contentType.includes('text/event-stream')) {
      let content = '';
      let inputTokens = 0;
      let outputTokens = 0;
      const toolAccum = new Map<number, { id: string; name: string; argsRaw: string }>();

      for await (const line of iterateSseLines(res.body)) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const evt = JSON.parse(payload) as any;
          if (evt.usage) {
            inputTokens = evt.usage.prompt_tokens ?? inputTokens;
            outputTokens = evt.usage.completion_tokens ?? outputTokens;
          }
          const delta = evt.choices?.[0]?.delta;
          if (!delta) continue;
          if (typeof delta.content === 'string' && delta.content.length > 0) {
            content += delta.content;
            req.onToken?.(delta.content);
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = typeof tc.index === 'number' ? tc.index : 0;
              const entry = toolAccum.get(idx) ?? {
                id: tc.id ?? `call_${Date.now()}_${idx}`,
                name: '',
                argsRaw: '',
              };
              if (tc.id) entry.id = tc.id;
              if (tc.function?.name) entry.name += tc.function.name;
              if (tc.function?.arguments) entry.argsRaw += tc.function.arguments;
              toolAccum.set(idx, entry);
            }
          }
        } catch {
          // ignore partial SSE JSON
        }
      }

      const toolCalls: ToolCallRequest[] = Array.from(toolAccum.values())
        .filter((t) => t.name)
        .map((t) => ({
          id: t.id,
          name: t.name,
          arguments: safeJsonParse(t.argsRaw || '{}'),
        }));

      return {
        content,
        toolCalls,
        inputTokens: inputTokens || estimateTokens(JSON.stringify(req.messages)),
        outputTokens: outputTokens || estimateTokens(content || JSON.stringify(toolCalls)),
        finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
        provider: this.provider,
        model: req.model,
      };
    }

    const data = (await res.json()) as any;
    const choice = data.choices?.[0];
    const message = choice?.message ?? {};
    const content: string = message.content ?? '';
    if (content && req.onToken) req.onToken(content);

    const toolCalls: ToolCallRequest[] = (message.tool_calls ?? []).map((tc: any) => ({
      id: tc.id ?? `call_${Date.now()}`,
      name: tc.function?.name ?? '',
      arguments: safeJsonParse(tc.function?.arguments ?? '{}'),
    }));

    return {
      content,
      toolCalls,
      inputTokens: data.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(req.messages)),
      outputTokens: data.usage?.completion_tokens ?? estimateTokens(content),
      finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
      provider: this.provider,
      model: req.model,
    };
  }
}

export class AnthropicAdapter implements ModelProviderAdapter {
  readonly provider: ProviderId = 'anthropic';

  async generate(req: ModelGenerationRequest): Promise<ModelGenerationResponse> {
    if (!req.apiKey) {
      throw new Error(
        'API key required for Anthropic. Add your encrypted key in Settings → AI Models or set ANTHROPIC_API_KEY.',
      );
    }

    const useStream = Boolean(req.onToken);
    const systemMsg = req.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');

    const conversation = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => {
        if (m.role === 'tool') {
          return {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: m.toolCallId ?? 'tool_1',
                content: m.content,
              },
            ],
          };
        }
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          const blocks: any[] = [];
          if (m.content) blocks.push({ type: 'text', text: m.content });
          for (const tc of m.toolCalls) {
            blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.arguments });
          }
          return { role: 'assistant', content: blocks };
        }
        return { role: m.role, content: m.content };
      });

    const body: Record<string, unknown> = {
      model: req.model,
      max_tokens: req.maxTokens ?? 4096,
      temperature: req.temperature ?? 0.2,
      stream: useStream,
      system: systemMsg || undefined,
      messages: conversation,
    };

    if (req.tools && req.tools.length > 0) {
      body.tools = req.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': req.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic API error (${res.status}): ${errText.slice(0, 400)}`);
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (useStream && res.body && contentType.includes('text/event-stream')) {
      let content = '';
      let inputTokens = 0;
      let outputTokens = 0;
      const toolBlocks = new Map<number, { id: string; name: string; jsonRaw: string }>();

      for await (const line of iterateSseLines(res.body)) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          const evt = JSON.parse(raw) as any;
          if (evt.type === 'message_start' && evt.message?.usage) {
            inputTokens = evt.message.usage.input_tokens ?? inputTokens;
          } else if (evt.type === 'message_delta' && evt.usage) {
            outputTokens = evt.usage.output_tokens ?? outputTokens;
          } else if (evt.type === 'content_block_start' && evt.content_block?.type === 'tool_use') {
            toolBlocks.set(evt.index, {
              id: evt.content_block.id,
              name: evt.content_block.name,
              jsonRaw: '',
            });
          } else if (evt.type === 'content_block_delta') {
            if (evt.delta?.type === 'text_delta' && typeof evt.delta.text === 'string') {
              content += evt.delta.text;
              req.onToken?.(evt.delta.text);
            } else if (evt.delta?.type === 'input_json_delta' && toolBlocks.has(evt.index)) {
              toolBlocks.get(evt.index)!.jsonRaw += evt.delta.partial_json ?? '';
            }
          }
        } catch {
          // ignore malformed SSE chunk
        }
      }

      const toolCalls: ToolCallRequest[] = Array.from(toolBlocks.values()).map((tb) => ({
        id: tb.id,
        name: tb.name,
        arguments: safeJsonParse(tb.jsonRaw || '{}'),
      }));

      return {
        content,
        toolCalls,
        inputTokens: inputTokens || estimateTokens(JSON.stringify(req.messages)),
        outputTokens: outputTokens || estimateTokens(content || JSON.stringify(toolCalls)),
        finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
        provider: 'anthropic',
        model: req.model,
      };
    }

    const data = (await res.json()) as any;
    const blocks: any[] = data.content ?? [];
    const content = blocks
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
    if (content && req.onToken) req.onToken(content);

    const toolCalls: ToolCallRequest[] = blocks
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({
        id: b.id,
        name: b.name,
        arguments: (b.input ?? {}) as Record<string, unknown>,
      }));

    return {
      content,
      toolCalls,
      inputTokens: data.usage?.input_tokens ?? estimateTokens(JSON.stringify(req.messages)),
      outputTokens: data.usage?.output_tokens ?? estimateTokens(content),
      finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
      provider: 'anthropic',
      model: req.model,
    };
  }
}

export class GeminiAdapter implements ModelProviderAdapter {
  readonly provider: ProviderId = 'gemini';

  async generate(req: ModelGenerationRequest): Promise<ModelGenerationResponse> {
    if (!req.apiKey) {
      throw new Error(
        'API key required for Google Gemini. Add your encrypted key in Settings → AI Models or set GEMINI_API_KEY.',
      );
    }

    const useStream = Boolean(req.onToken);
    const systemInstruction = req.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');

    const contents = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: req.temperature ?? 0.2,
        maxOutputTokens: req.maxTokens ?? 4096,
      },
    };
    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: systemInstruction }] };
    }
    if (req.tools && req.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          })),
        },
      ];
    }

    const endpoint = useStream ? 'streamGenerateContent?alt=sse&' : 'generateContent?';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:${endpoint}key=${encodeURIComponent(req.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 400)}`);
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (useStream && res.body && contentType.includes('text/event-stream')) {
      let content = '';
      let inputTokens = 0;
      let outputTokens = 0;
      const toolCalls: ToolCallRequest[] = [];

      for await (const line of iterateSseLines(res.body)) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          const evt = JSON.parse(raw) as any;
          if (evt.usageMetadata) {
            inputTokens = evt.usageMetadata.promptTokenCount ?? inputTokens;
            outputTokens = evt.usageMetadata.candidatesTokenCount ?? outputTokens;
          }
          const parts: any[] = evt.candidates?.[0]?.content?.parts ?? [];
          for (const p of parts) {
            if (typeof p.text === 'string' && p.text.length > 0) {
              content += p.text;
              req.onToken?.(p.text);
            }
            if (p.functionCall) {
              toolCalls.push({
                id: `gemini_call_${Date.now()}_${toolCalls.length}`,
                name: p.functionCall.name,
                arguments: (p.functionCall.args ?? {}) as Record<string, unknown>,
              });
            }
          }
        } catch {
          // ignore partial chunk
        }
      }

      return {
        content,
        toolCalls,
        inputTokens: inputTokens || estimateTokens(JSON.stringify(req.messages)),
        outputTokens: outputTokens || estimateTokens(content || JSON.stringify(toolCalls)),
        finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
        provider: 'gemini',
        model: req.model,
      };
    }

    const data = (await res.json()) as any;
    const parts: any[] = data.candidates?.[0]?.content?.parts ?? [];
    const content = parts
      .filter((p) => typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n');
    if (content && req.onToken) req.onToken(content);

    const toolCalls: ToolCallRequest[] = parts
      .filter((p) => p.functionCall)
      .map((p, idx) => ({
        id: `gemini_call_${Date.now()}_${idx}`,
        name: p.functionCall.name,
        arguments: (p.functionCall.args ?? {}) as Record<string, unknown>,
      }));

    return {
      content,
      toolCalls,
      inputTokens: data.usageMetadata?.promptTokenCount ?? estimateTokens(JSON.stringify(req.messages)),
      outputTokens: data.usageMetadata?.candidatesTokenCount ?? estimateTokens(content),
      finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
      provider: 'gemini',
      model: req.model,
    };
  }
}

/**
 * Deterministic local workspace tool runner used when `nexus-builtin` is selected
 * (e.g. local dev or tests without external LLM API keys).
 * Never fabricates external LLM calls: executes real filesystem, revision-checked patch,
 * git, test, and agent-to-agent delegation tools and synthesizes responses from real outputs.
 */
export class NexusBuiltinAdapter implements ModelProviderAdapter {
  readonly provider: ProviderId = 'nexus-builtin';

  async generate(req: ModelGenerationRequest): Promise<ModelGenerationResponse> {
    const toolMessages = req.messages.filter((m) => m.role === 'tool');
    const rawLastUserMsg = [...req.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    // Strip untrusted attached file / selected code blocks before parsing user intent
    // so repository text never hijacks tool routing (prompt-injection protection).
    const intentText = rawLastUserMsg
      .split(/\n\nAttached project files:|\n\nSelected code from /)[0]
      .trim();
    const lower = intentText.toLowerCase();
    const availableToolNames = new Set((req.tools ?? []).map((t) => t.name));

    const filePathMatch = intentText.match(/([a-zA-Z0-9_./-]+\.(?:ts|tsx|js|jsx|json|md|css|html|py|sql|txt))/);
    const mentionedPath = filePathMatch?.[1];
    const codeBlock = intentText.match(/```(?:\w+)?\n([\s\S]*?)```/)?.[1];
    const replaceMatch = intentText.match(/replace\s+["'`]([^"'`]+)["'`]\s+with\s+["'`]([^"'`]+)["'`]/i);

    // Step 2 of two-step Read -> Revision-Checked Patch workflow!
    if (toolMessages.length === 1 && toolMessages[0].toolName === 'read_file') {
      const readData = safeJsonParse(toolMessages[0].content);
      const rev = typeof readData.revision === 'number' ? readData.revision : undefined;
      const readPath = typeof readData.path === 'string' ? readData.path : mentionedPath;

      if (readPath && rev !== undefined && availableToolNames.has('apply_patch')) {
        if (replaceMatch) {
          return {
            content: '',
            toolCalls: [
              {
                id: `call_patch_${Date.now()}`,
                name: 'apply_patch',
                arguments: {
                  path: readPath,
                  baseRevision: rev,
                  search: replaceMatch[1],
                  replace: replaceMatch[2],
                  summary: `Patched "${replaceMatch[1]}" → "${replaceMatch[2]}"`,
                },
              },
            ],
            inputTokens: estimateTokens(JSON.stringify(req.messages)),
            outputTokens: 36,
            finishReason: 'tool_calls',
            provider: 'nexus-builtin',
            model: req.model,
          };
        }
        if (codeBlock && (lower.includes('patch') || lower.includes('update') || lower.includes('edit'))) {
          return {
            content: '',
            toolCalls: [
              {
                id: `call_patch_${Date.now()}`,
                name: 'apply_patch',
                arguments: {
                  path: readPath,
                  baseRevision: rev,
                  fullContent: codeBlock,
                  summary: 'Applied revision-checked patch',
                },
              },
            ],
            inputTokens: estimateTokens(JSON.stringify(req.messages)),
            outputTokens: 36,
            finishReason: 'tool_calls',
            provider: 'nexus-builtin',
            model: req.model,
          };
        }
      }
    }

    // Synthesize real tool outputs accurately and stream chunks
    if (toolMessages.length > 0) {
      const lastTool = toolMessages[toolMessages.length - 1];
      const parsed = safeJsonParse(lastTool.content);
      const lines: string[] = [
        `Executed \`${lastTool.toolName ?? 'tool'}\` against the live project workspace:`,
      ];

      if (parsed.error) {
        lines.push(`- **Error**: ${parsed.error}`);
      } else if (parsed.conflict) {
        lines.push(
          `- **Conflict Detected** on \`${parsed.path}\`: base revision ${parsed.previousRevision} is behind current revision ${parsed.currentRevision}. ${parsed.conflictReason ?? 'Manual reconciliation required.'}`,
        );
      } else if (parsed.applied) {
        lines.push(
          `- Applied revision-checked patch to \`${parsed.path}\` (rev ${parsed.previousRevision} → ${parsed.newRevision}).`,
        );
        if (typeof parsed.diff === 'string' && parsed.diff.trim()) {
          lines.push('```diff');
          lines.push(parsed.diff.slice(0, 1200));
          lines.push('```');
        }
      } else if (parsed.delegatedRunId) {
        lines.push(
          `- Delegated task \`${parsed.taskId}\` to **@${parsed.handle}** (child run \`${parsed.delegatedRunId}\`, status: \`${parsed.delegatedStatus}\`):`,
        );
        if (typeof parsed.delegatedOutput === 'string') {
          lines.push('');
          lines.push(parsed.delegatedOutput.slice(0, 1500));
        }
      } else if (typeof parsed.content === 'string') {
        lines.push(
          `- Read \`${parsed.path}\` (rev ${parsed.revision}, ${parsed.content.split('\n').length} lines):`,
        );
        lines.push('```');
        lines.push(parsed.content.slice(0, 1200));
        lines.push('```');
      } else if (Array.isArray(parsed.entries)) {
        lines.push(`- Found ${parsed.entries.length} workspace entries:`);
        lines.push(
          parsed.entries
            .map((e: any) => `  - \`${e.path}\`${e.isDirectory ? '/' : ''}`)
            .join('\n'),
        );
      } else if (Array.isArray(parsed.matches)) {
        lines.push(`- Found ${parsed.matches.length} code matches:`);
        for (const m of (parsed.matches as any[]).slice(0, 10)) {
          lines.push(`  - \`${m.path}:${m.line}\` — \`${m.preview}\``);
        }
      } else if (typeof parsed.output === 'string') {
        lines.push(`- Exit code: \`${parsed.exitCode ?? 0}\``);
        lines.push('```text');
        lines.push(parsed.output.slice(0, 1500));
        lines.push('```');
      } else {
        lines.push('```json');
        lines.push(JSON.stringify(parsed, null, 2).slice(0, 1200));
        lines.push('```');
      }

      const finalText = lines.join('\n');
      if (req.onToken) {
        for (const chunk of finalText.match(/.{1,36}/gs) ?? [finalText]) {
          req.onToken(chunk);
        }
      }
      return {
        content: finalText,
        toolCalls: [],
        inputTokens: estimateTokens(JSON.stringify(req.messages)),
        outputTokens: estimateTokens(finalText),
        finishReason: 'stop',
        provider: 'nexus-builtin',
        model: req.model,
      };
    }

    // First turn: emit real tool calls
    const toolCalls: ToolCallRequest[] = [];
    const delegateMatch = intentText.match(
      /(?:delegate|assign|ask)\s+(?:to\s+)?@([A-Za-z][A-Za-z0-9_-]{1,32})[\s:,-]*(.*)/i,
    );

    if (delegateMatch && availableToolNames.has('delegate_task')) {
      const targetHandle = delegateMatch[1];
      const instructions = (delegateMatch[2] || intentText).trim();
      toolCalls.push({
        id: `call_delegate_${Date.now()}`,
        name: 'delegate_task',
        arguments: {
          agentHandle: targetHandle,
          title: instructions.slice(0, 80) || `Delegated to @${targetHandle}`,
          instructions,
          targetFiles: mentionedPath ? [mentionedPath] : [],
        },
      });
    } else if (
      (lower.includes('create file') || lower.includes('create a file')) &&
      mentionedPath &&
      availableToolNames.has('create_file')
    ) {
      toolCalls.push({
        id: `call_create_${Date.now()}`,
        name: 'create_file',
        arguments: {
          path: mentionedPath,
          content:
            codeBlock ??
            `// Created by NEXUS AI Agent\nmodule.exports = { createdAt: "${new Date().toISOString()}" };\n`,
        },
      });
    } else if (
      (lower.includes('delete') || lower.includes('remove')) &&
      mentionedPath &&
      availableToolNames.has('delete_file')
    ) {
      toolCalls.push({
        id: `call_delete_${Date.now()}`,
        name: 'delete_file',
        arguments: { path: mentionedPath },
      });
    } else if (
      (lower.includes('patch') ||
        lower.includes('update') ||
        lower.includes('edit') ||
        Boolean(replaceMatch)) &&
      mentionedPath &&
      availableToolNames.has('read_file')
    ) {
      // Always read first to record baseRevision before applying a patch!
      toolCalls.push({
        id: `call_read_${Date.now()}`,
        name: 'read_file',
        arguments: { path: mentionedPath },
      });
    } else if (
      (lower.includes('read') ||
        lower.includes('explain') ||
        lower.includes('review') ||
        lower.includes('inspect')) &&
      mentionedPath &&
      availableToolNames.has('read_file')
    ) {
      toolCalls.push({
        id: `call_read_${Date.now()}`,
        name: 'read_file',
        arguments: { path: mentionedPath },
      });
    } else if ((lower.includes('search') || lower.includes('find')) && availableToolNames.has('search_code')) {
      const queryMatch = intentText.match(/(?:search|find)\s+(?:for\s+)?["'`]?([a-zA-Z0-9_.-]+)["'`]?/i);
      toolCalls.push({
        id: `call_search_${Date.now()}`,
        name: 'search_code',
        arguments: { query: queryMatch?.[1] ?? 'MetricsStore' },
      });
    } else if ((lower.includes('run test') || lower.includes('tests')) && availableToolNames.has('run_tests')) {
      toolCalls.push({
        id: `call_tests_${Date.now()}`,
        name: 'run_tests',
        arguments: {},
      });
    } else if (lower.includes('git diff') && availableToolNames.has('git_diff')) {
      toolCalls.push({
        id: `call_diff_${Date.now()}`,
        name: 'git_diff',
        arguments: mentionedPath ? { path: mentionedPath } : {},
      });
    } else if (lower.includes('git status') && availableToolNames.has('git_status')) {
      toolCalls.push({
        id: `call_git_${Date.now()}`,
        name: 'git_status',
        arguments: {},
      });
    } else if (lower.includes('create task') && availableToolNames.has('create_task')) {
      toolCalls.push({
        id: `call_task_${Date.now()}`,
        name: 'create_task',
        arguments: {
          title: intentText.slice(0, 80),
          description: intentText,
          priority: 'MEDIUM',
        },
      });
    } else if (availableToolNames.has('list_directory')) {
      toolCalls.push({
        id: `call_list_${Date.now()}`,
        name: 'list_directory',
        arguments: { path: '' },
      });
    }

    if (toolCalls.length > 0) {
      return {
        content: '',
        toolCalls,
        inputTokens: estimateTokens(JSON.stringify(req.messages)),
        outputTokens: 32,
        finishReason: 'tool_calls',
        provider: 'nexus-builtin',
        model: req.model,
      };
    }

    const reply =
      'NEXUS Built-in Workspace Assistant ready. Ask to read files (`read src/metrics.js`), apply revision-checked patches (`patch src/metrics.js replace "old" with "new"`), delegate to another agent (`delegate to @TestingAgent: run tests`), or add an OpenAI/Anthropic/Gemini/OpenRouter key in **Settings → AI Models**.';
    if (req.onToken) req.onToken(reply);
    return {
      content: reply,
      toolCalls: [],
      inputTokens: estimateTokens(rawLastUserMsg),
      outputTokens: estimateTokens(reply),
      finishReason: 'stop',
      provider: 'nexus-builtin',
      model: req.model,
    };
  }
}

export class ProviderManager {
  private readonly adapters: Record<ProviderId, ModelProviderAdapter>;

  constructor() {
    this.adapters = {
      openai: new OpenAICompatibleAdapter('openai', 'https://api.openai.com/v1'),
      openrouter: new OpenAICompatibleAdapter('openrouter', 'https://openrouter.ai/api/v1'),
      custom: new OpenAICompatibleAdapter('custom', 'http://localhost:11434/v1'),
      anthropic: new AnthropicAdapter(),
      gemini: new GeminiAdapter(),
      'nexus-builtin': new NexusBuiltinAdapter(),
    };
  }

  getAdapter(provider: ProviderId): ModelProviderAdapter {
    const adapter = this.adapters[provider];
    if (!adapter) {
      throw new Error(`Unsupported AI provider: ${provider}`);
    }
    return adapter;
  }

  async generate(req: ModelGenerationRequest): Promise<ModelGenerationResponse> {
    return this.getAdapter(req.provider).generate(req);
  }
}
