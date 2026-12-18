import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Code2,
  Key,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  ThumbsUp,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest, streamAgentRun } from '../../lib/api';

export type RightTab = 'personal' | 'shared' | 'chat';

interface StreamToolPill {
  id: string;
  toolName: string;
  status: string;
  durationMs?: number;
  summary?: string;
}

interface RightSidebarPanelsProps {
  projectId: string;
  activeTab: RightTab;
  onChangeTab: (tab: RightTab) => void;
  conversations: any[];
  agents: any[];
  models: any[];
  activeFilePath: string | null;
  selectedCode: { path: string; code: string } | null;
  onlineUsers: any[];
  typingUsers: string[];
  onEmitTyping: (conversationId: string, isTyping: boolean) => void;
  onRefreshConversations: () => Promise<void>;
  onRefreshFiles: () => Promise<void>;
  onRefreshRuns: () => Promise<void>;
  incomingChatSignal: number;
}

export function RightSidebarPanels({
  projectId,
  activeTab,
  onChangeTab,
  conversations,
  agents,
  models,
  activeFilePath,
  selectedCode,
  onlineUsers,
  typingUsers,
  onEmitTyping,
  onRefreshConversations,
  onRefreshFiles,
  onRefreshRuns,
  incomingChatSignal,
}: RightSidebarPanelsProps) {
  const [selectedPersonalConvId, setSelectedPersonalConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [streamConvId, setStreamConvId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [streamStatus, setStreamStatus] = useState('');
  const [streamTools, setStreamTools] = useState<StreamToolPill[]>([]);
  const [attachActiveFile, setAttachActiveFile] = useState(true);
  const [attachSelection, setAttachSelection] = useState(true);
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string>('nexus-coder-v1');
  const [sendError, setSendError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const personalConvs = conversations.filter((c) => c.type === 'PERSONAL_AI');
  const sharedConv = conversations.find((c) => c.type === 'SHARED_AI');
  const groupConv = conversations.find((c) => c.type === 'GROUP_CHAT');

  const activeConv =
    activeTab === 'personal'
      ? personalConvs.find((c) => c.id === selectedPersonalConvId) ?? personalConvs[0]
      : activeTab === 'shared'
        ? sharedConv
        : groupConv;

  const activeAgent = agents.find((a) => a.id === activeConv?.agentId) ?? null;
  const selectedModelSpec = models.find((m) => m.id === selectedModelId) ?? null;

  useEffect(() => {
    if (personalConvs.length > 0 && !selectedPersonalConvId) {
      setSelectedPersonalConvId(personalConvs[0].id);
    }
  }, [personalConvs.length]);

  // Sync model dropdown to the active agent's persisted configuration
  useEffect(() => {
    if (activeAgent?.config?.model) {
      setSelectedModelId(activeAgent.config.model);
    }
  }, [activeAgent?.id, activeAgent?.config?.model]);

  const loadMessages = async () => {
    if (!activeConv?.id) {
      setMessages([]);
      return;
    }
    try {
      const list = await apiRequest(`/api/projects/${projectId}/conversations/${activeConv.id}/messages`);
      setMessages(list ?? []);
    } catch {
      setMessages([]);
    }
  };

  useEffect(() => {
    void loadMessages();
  }, [activeConv?.id, incomingChatSignal]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText, streamTools.length]);

  const handleNewPersonalThread = async () => {
    const created = await apiRequest(`/api/projects/${projectId}/conversations`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'PERSONAL_AI',
        title: `Personal Thread #${personalConvs.length + 1}`,
      }),
    });
    await onRefreshConversations();
    setSelectedPersonalConvId(created.id);
  };

  const handleModelSelect = async (modelId: string) => {
    setSelectedModelId(modelId);
    const spec = models.find((m) => m.id === modelId);
    if (activeAgent && spec) {
      try {
        await apiRequest(`/api/projects/${projectId}/agents/${activeAgent.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ provider: spec.provider, model: spec.id }),
        });
      } catch {
        // Non-owner/admin on shared agent falls back to per-request override
      }
    }
  };

  const handleCancelRun = async () => {
    if (!activeRunId) return;
    await apiRequest(`/api/projects/${projectId}/agents/runs/${activeRunId}/cancel`, {
      method: 'POST',
    }).catch(() => {});
    setStreamStatus('CANCELLED: Stopped by user');
  };

  const handleSend = async (e?: React.FormEvent, overridePrompt?: string) => {
    e?.preventDefault();
    const text = (overridePrompt ?? input).trim();
    if (!text || !activeConv || sending) return;

    setInput('');
    setSendError('');
    setSending(true);
    setActiveRunId(null);
    setStreamConvId(activeConv.id);
    setStreamingText('');
    setStreamStatus('');
    setStreamTools([]);
    onEmitTyping(activeConv.id, false);

    const attachedFiles = attachActiveFile && activeFilePath ? [activeFilePath] : [];
    const selCode = attachSelection && selectedCode ? selectedCode : undefined;
    const modelSpec = models.find((m) => m.id === selectedModelId);

    try {
      if (activeTab === 'personal' || activeTab === 'shared') {
        const agentId = activeConv.agentId;
        if (agentId) {
          const optimisticMsg = {
            id: `tmp_${Date.now()}`,
            senderType: 'USER',
            senderName: 'You',
            senderColor: '#3b82f6',
            content: text,
            createdAt: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, optimisticMsg]);

          await streamAgentRun(
            projectId,
            agentId,
            {
              prompt: text,
              conversationId: activeConv.id,
              attachedFiles,
              selectedCode: selCode,
              overrideProvider: modelSpec?.provider ?? 'nexus-builtin',
              overrideModel: selectedModelId,
            },
            {
              onRunCreated: (runId) => setActiveRunId(runId),
              onStatus: (st, detail) => setStreamStatus(`${st}: ${detail}`),
              onToolEvent: (ev) => {
                setStreamTools((prev) => {
                  const idx = prev.findIndex((t) => t.id === ev.id);
                  if (idx === -1) return [...prev, ev];
                  const next = [...prev];
                  next[idx] = { ...next[idx], ...ev };
                  return next;
                });
              },
              onToken: (chunk) => setStreamingText((prev) => prev + chunk),
              onDone: () => {
                setStreamingText('');
                setStreamStatus('');
                setStreamTools([]);
                setStreamConvId(null);
                setActiveRunId(null);
              },
            },
          );
          await loadMessages();
          await onRefreshFiles();
          await onRefreshRuns();
        }
      } else {
        await apiRequest(`/api/projects/${projectId}/conversations/${activeConv.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            content: text,
            parentMessageId: replyToId ?? undefined,
            attachedFiles,
          }),
        });
        setReplyToId(null);
        await loadMessages();
        await onRefreshFiles();
        await onRefreshRuns();
      }
    } catch (err: any) {
      setSendError(err.message || 'Failed to send message');
    } finally {
      setSending(false);
      setActiveRunId(null);
      setStreamConvId(null);
      setStreamingText('');
      setStreamStatus('');
      setStreamTools([]);
    }
  };

  const handleReaction = async (messageId: string, emoji: string) => {
    await apiRequest(`/api/projects/${projectId}/messages/${messageId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    await loadMessages();
  };

  return (
    <div className="h-full flex flex-col bg-nx-chrome">
      {/* 3 Primary Tabs */}
      <div className="grid grid-cols-3 border-b border-nx-border text-[11px] font-medium">
        {[
          { id: 'personal' as const, label: 'Personal AI', icon: Lock },
          { id: 'shared' as const, label: 'Shared AI', icon: Sparkles },
          { id: 'chat' as const, label: 'Group Chat', icon: MessageSquare },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeTab(t.id)}
            className={`py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              activeTab === t.id
                ? 'border-nx-accent text-nx-text bg-nx-panel/60'
                : 'border-transparent text-nx-muted hover:text-nx-text'
            }`}
          >
            <t.icon className="size-3.5" />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Personal AI Sub-header */}
      {activeTab === 'personal' && (
        <div className="px-2.5 py-2 border-b border-nx-border bg-nx-panel/40 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-1.5">
            <select
              aria-label="Personal AI thread"
              value={activeConv?.id ?? ''}
              onChange={(e) => setSelectedPersonalConvId(e.target.value)}
              className="flex-1 min-w-0 px-2 py-1 rounded bg-nx-bg border border-nx-border text-[11px]"
            >
              {personalConvs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="New private AI thread"
              onClick={() => void handleNewPersonalThread()}
              className="p-1 rounded border border-nx-border hover:bg-nx-elevated text-nx-muted shrink-0"
              title="New private conversation"
            >
              <Plus className="size-3.5" />
            </button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <select
              aria-label="Personal AI model"
              value={selectedModelId}
              onChange={(e) => void handleModelSelect(e.target.value)}
              className="flex-1 min-w-0 px-2 py-1 rounded bg-nx-bg border border-nx-border text-[11px] font-mono text-nx-muted"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.provider}){!m.configured ? ' · Key Needed' : ''}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-emerald-400 inline-flex items-center gap-1 shrink-0">
              <Lock className="size-2.5" /> Private
            </span>
          </div>
          {selectedModelSpec && !selectedModelSpec.configured && (
            <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-[10.5px] text-amber-300">
              <span className="inline-flex items-center gap-1 truncate">
                <Key className="size-3 shrink-0" /> {selectedModelSpec.provider} API key required
              </span>
              <Link to="/settings/ai" className="underline font-medium shrink-0">
                Add Key
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Shared Project AI Sub-header */}
      {activeTab === 'shared' && (
        <div className="px-2.5 py-2 border-b border-nx-border bg-nx-panel/40 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <select
              aria-label="Shared AI model"
              value={selectedModelId}
              onChange={(e) => void handleModelSelect(e.target.value)}
              className="flex-1 min-w-0 px-2 py-1 rounded bg-nx-bg border border-nx-border text-[11px] font-mono text-nx-muted"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.provider}){!m.configured ? ' · Key Needed' : ''}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-indigo-300 font-mono shrink-0">Project-Wide</span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => void handleSend(undefined, 'list files and summarize project architecture')}
              className="px-2 py-0.5 rounded bg-nx-bg border border-nx-border hover:border-nx-accent text-nx-muted hover:text-nx-text"
            >
              Summarize
            </button>
            <button
              type="button"
              onClick={() => void handleSend(undefined, 'git status')}
              className="px-2 py-0.5 rounded bg-nx-bg border border-nx-border hover:border-nx-accent text-nx-muted hover:text-nx-text"
            >
              Git Status
            </button>
            <button
              type="button"
              onClick={() => void handleSend(undefined, 'delegate to @TestingAgent: run tests')}
              className="px-2 py-0.5 rounded bg-nx-bg border border-nx-border hover:border-nx-accent text-indigo-300 hover:text-indigo-200"
            >
              Delegate @TestingAgent
            </button>
          </div>
        </div>
      )}

      {/* Group Chat Sub-header */}
      {activeTab === 'chat' && (
        <div className="px-2.5 py-1.5 border-b border-nx-border bg-nx-panel/40 flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-nx-muted shrink-0 tabular-nums">
            <Users className="size-3 text-emerald-400" />
            {onlineUsers.length || 1} online
          </span>
          <div className="flex items-center gap-1 overflow-x-auto min-w-0">
            {agents.slice(0, 4).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setInput((prev) => `${prev ? prev + ' ' : ''}@${a.handle} `)}
                className="px-1.5 py-0.5 rounded bg-nx-bg border border-nx-border hover:border-indigo-500 text-[10px] font-mono text-indigo-300 shrink-0"
              >
                @{a.handle}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {messages.length === 0 && !streamingText && !sending && (
          <div className="py-10 text-center text-nx-subtle space-y-1.5">
            <Bot className="size-6 mx-auto text-indigo-400/70" />
            <p className="text-xs font-medium text-nx-muted">
              {activeTab === 'personal'
                ? 'Private Personal AI Assistant'
                : activeTab === 'shared'
                  ? 'Shared Project AI Coordinator'
                  : 'Real-Time Team & Agent Chat'}
            </p>
            <p className="text-[11px] max-w-[240px] mx-auto text-pretty">
              {activeTab === 'chat'
                ? 'Chat with teammates or mention @SharedAI / @TestingAgent to invoke an AI agent directly.'
                : 'Read files, apply revision-checked patches, delegate tasks to @TestingAgent, or run tests.'}
            </p>
          </div>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`p-2.5 rounded border ${
              m.senderType === 'AGENT'
                ? 'bg-nx-panel border-indigo-500/25'
                : 'bg-nx-bg border-nx-border'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="size-4 rounded-full text-[9px] font-bold text-white flex items-center justify-center shrink-0"
                  style={{ backgroundColor: m.senderColor || '#6366f1' }}
                >
                  {m.senderType === 'AGENT' ? 'AI' : (m.senderName ?? 'U').slice(0, 1).toUpperCase()}
                </span>
                <span className="font-medium text-[11px] text-nx-text truncate">{m.senderName}</span>
                {m.metadata?.model && (
                  <span className="text-[9px] font-mono px-1 rounded bg-nx-elevated text-nx-subtle shrink-0">
                    {m.metadata.model}
                  </span>
                )}
                {typeof m.metadata?.toolCallsCount === 'number' && m.metadata.toolCallsCount > 0 && (
                  <span className="text-[9px] font-mono px-1 rounded bg-indigo-500/15 text-indigo-300 shrink-0 tabular-nums">
                    {m.metadata.toolCallsCount} tool{m.metadata.toolCallsCount === 1 ? '' : 's'}
                  </span>
                )}
              </div>
              <span className="text-[10px] text-nx-subtle shrink-0 tabular-nums">
                {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            {m.parentMessageId && (
              <div className="text-[10px] text-nx-subtle border-l-2 border-nx-border pl-1.5 mb-1">
                Replying to thread
              </div>
            )}
            <div className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-nx-text/95 font-sans">
              {m.content}
            </div>
            {activeTab === 'chat' && (
              <div className="mt-2 flex items-center gap-2 text-[10px] text-nx-subtle">
                <button
                  type="button"
                  onClick={() => void handleReaction(m.id, '👍')}
                  className="px-1.5 py-0.5 rounded bg-nx-panel hover:bg-nx-elevated inline-flex items-center gap-1 tabular-nums"
                >
                  <ThumbsUp className="size-2.5" />
                  <span>{(m.reactions?.['👍'] ?? []).length || ''}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReplyToId(m.id)}
                  className="hover:text-nx-text"
                >
                  Reply
                </button>
              </div>
            )}
          </div>
        ))}

        {/* Live Streaming Status, Tool Execution Pills, and Token Output */}
        {streamConvId === activeConv?.id &&
          (sending || streamingText || streamStatus || streamTools.length > 0) && (
          <div className="p-2.5 rounded border border-indigo-500/40 bg-nx-panel space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-mono text-indigo-400 flex items-center gap-1.5 min-w-0">
                <span className="size-1.5 rounded-full bg-indigo-400 animate-pulse shrink-0" />
                <span className="truncate">{streamStatus || 'Agent executing...'}</span>
              </div>
              {sending && activeRunId && (
                <button
                  type="button"
                  onClick={() => void handleCancelRun()}
                  className="px-1.5 py-0.5 rounded bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 text-[10px] font-mono inline-flex items-center gap-1 shrink-0"
                >
                  <Square className="size-2.5" /> Stop
                </button>
              )}
            </div>

            {streamTools.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {streamTools.map((t) => (
                  <span
                    key={t.id}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] border tabular-nums ${
                      t.status === 'SUCCEEDED'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : t.status === 'AWAITING_APPROVAL'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : t.status === 'FAILED' || t.status === 'DENIED'
                            ? 'border-red-500/40 bg-red-500/10 text-red-300'
                            : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300'
                    }`}
                  >
                    {t.status === 'SUCCEEDED' ? (
                      <CheckCircle2 className="size-2.5" />
                    ) : t.status === 'AWAITING_APPROVAL' ? (
                      <ShieldAlert className="size-2.5" />
                    ) : (
                      <Wrench className="size-2.5" />
                    )}
                    <span>{t.toolName}</span>
                    {typeof t.durationMs === 'number' && <span>{t.durationMs}ms</span>}
                  </span>
                ))}
              </div>
            )}

            {streamingText && (
              <div className="whitespace-pre-wrap text-[12px] text-nx-text">{streamingText}</div>
            )}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Typing indicator */}
      {activeTab === 'chat' && typingUsers.length > 0 && (
        <div className="px-3 py-1 text-[10px] text-nx-subtle italic">
          {typingUsers.join(', ')} typing...
        </div>
      )}

      {/* Composer */}
      <div className="p-2.5 border-t border-nx-border bg-nx-panel/50 space-y-2">
        {sendError && (
          <div className="px-2 py-1 rounded bg-red-500/10 border border-red-500/30 text-[11px] text-red-400 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 truncate">
              <AlertCircle className="size-3 shrink-0" /> {sendError}
            </span>
            <button type="button" aria-label="Dismiss error" onClick={() => setSendError('')}>
              <X className="size-3" />
            </button>
          </div>
        )}

        {replyToId && (
          <div className="flex items-center justify-between text-[10px] px-2 py-1 rounded bg-nx-bg border border-nx-border">
            <span>Replying to message</span>
            <button type="button" aria-label="Cancel reply" onClick={() => setReplyToId(null)}>
              <X className="size-3" />
            </button>
          </div>
        )}

        {(activeTab === 'personal' || activeTab === 'shared') && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            {activeFilePath && (
              <button
                type="button"
                onClick={() => setAttachActiveFile((v) => !v)}
                className={`px-1.5 py-0.5 rounded border inline-flex items-center gap-1 font-mono ${
                  attachActiveFile
                    ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-300'
                    : 'border-nx-border text-nx-subtle'
                }`}
              >
                <Paperclip className="size-2.5" /> {activeFilePath}
              </button>
            )}
            {selectedCode && (
              <button
                type="button"
                onClick={() => setAttachSelection((v) => !v)}
                className={`px-1.5 py-0.5 rounded border inline-flex items-center gap-1 font-mono ${
                  attachSelection
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                    : 'border-nx-border text-nx-subtle'
                }`}
              >
                <Code2 className="size-2.5" /> Selection ({selectedCode.code.split('\n').length}L)
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSend} className="flex items-end gap-1.5">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (activeTab === 'chat' && activeConv) {
                onEmitTyping(activeConv.id, e.target.value.length > 0);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              activeTab === 'chat'
                ? 'Message team or mention @SharedAI...'
                : 'Ask AI to read, patch, delegate (@TestingAgent), or run tests...'
            }
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-nx-bg border border-nx-border text-xs text-nx-text resize-none focus:outline-none focus:border-nx-accent"
          />
          <button
            type="submit"
            aria-label="Send message"
            disabled={sending || !input.trim()}
            className="p-2 rounded bg-nx-accent hover:bg-nx-accentHover disabled:opacity-40 text-white shrink-0"
            title="Send (Enter)"
          >
            <Send className="size-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
