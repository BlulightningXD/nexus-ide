import React, { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Check, Copy, Play, Plus, Square, Terminal as TerminalIcon, Trash2, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';

interface TerminalSession {
  id: string;
  label: string;
  history: string[];
  bufferLog: string[];
}

interface IntegratedTerminalProps {
  projectId: string;
  theme: 'dark' | 'light';
  externalOutputChunk?: { seq: number; text: string } | null;
  devices?: Array<{ id: string; name: string; status: string }>;
  onExecutionComplete?: (res: any) => void;
}

export function IntegratedTerminal({
  projectId,
  theme,
  externalOutputChunk,
  devices = [],
  onExecutionComplete,
}: IntegratedTerminalProps) {
  const [sessions, setSessions] = useState<TerminalSession[]>([
    { id: 'term-1', label: 'sandbox-1', history: [], bufferLog: [] },
  ]);
  const [activeSessionId, setActiveSessionId] = useState('term-1');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const lineBufRef = useRef<string>('');
  const historyRef = useRef<string[]>([]);
  const historyIdxRef = useRef<number>(-1);
  const activeLogRef = useRef<string[]>([]);

  const [commandInput, setCommandInput] = useState('');
  const [inputHistoryIdx, setInputHistoryIdx] = useState(-1);
  const [runningExecId, setRunningExecId] = useState<string | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);

  const writePrompt = (term: XTerm | null) => {
    term?.write('\x1b[38;5;99mnexus\x1b[0m \x1b[90m$\x1b[0m ');
  };

  const runCommand = async (cmd: string) => {
    const trimmed = cmd.trim();
    if (!trimmed) {
      termRef.current?.writeln('');
      writePrompt(termRef.current);
      return;
    }

    // Save to command history
    historyRef.current = [trimmed, ...historyRef.current.filter((h) => h !== trimmed)].slice(0, 50);
    historyIdxRef.current = -1;
    setInputHistoryIdx(-1);
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSessionId ? { ...s, history: historyRef.current } : s)),
    );

    const term = termRef.current;
    if (trimmed === 'clear' || trimmed === 'cls') {
      term?.clear();
      activeLogRef.current = [];
      writePrompt(term);
      return;
    }

    setRunning(true);
    const envLabel = selectedDeviceId ? 'local-agent' : 'sandbox';
    term?.writeln(`\r\n\x1b[36m▶ [${envLabel}] ${trimmed}\x1b[0m`);
    activeLogRef.current.push(`$ ${trimmed}`);

    try {
      const res = await apiRequest(`/api/projects/${projectId}/executions`, {
        method: 'POST',
        body: JSON.stringify({
          command: trimmed,
          deviceId: selectedDeviceId || undefined,
        }),
      });
      setRunningExecId(res.executionId ?? null);
      if (typeof res.output === 'string' && res.output.length > 0) {
        term?.writeln(res.output.replace(/\r?\n/g, '\r\n'));
        activeLogRef.current.push(res.output);
      }
      const color = res.exitCode === 0 ? '\x1b[32m' : '\x1b[31m';
      term?.writeln(
        `${color}■ Exit ${res.exitCode ?? 0} (${res.environment}, ${res.durationMs ?? 0}ms)\x1b[0m`,
      );
      onExecutionComplete?.(res);
    } catch (err: any) {
      term?.writeln(`\x1b[31m✖ ${err.message}\x1b[0m`);
      activeLogRef.current.push(`Error: ${err.message}`);
    } finally {
      setRunning(false);
      setRunningExecId(null);
      writePrompt(term);
    }
  };

  useEffect(() => {
    if (!containerRef.current) return;
    const activeSess = sessions.find((s) => s.id === activeSessionId);
    historyRef.current = activeSess?.history ?? [];
    activeLogRef.current = [];
    lineBufRef.current = '';
    historyIdxRef.current = -1;

    const term = new XTerm({
      fontSize: 12,
      lineHeight: 1.35,
      fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
      cursorBlink: true,
      theme:
        theme === 'dark'
          ? {
              background: '#0a0c10',
              foreground: '#e2e8f0',
              cursor: '#818cf8',
              selectionBackground: 'rgba(99, 102, 241, 0.35)',
            }
          : {
              background: '#f6f8fb',
              foreground: '#0f172a',
              cursor: '#4f46e5',
              selectionBackground: 'rgba(79, 70, 229, 0.25)',
            },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current);

    let disposed = false;
    const safeFit = () => {
      if (disposed || !containerRef.current) return;
      const { clientWidth, clientHeight } = containerRef.current;
      if (clientWidth < 40 || clientHeight < 30) return;
      try {
        fitAddon.fit();
      } catch {
        // xterm renderer not yet initialized
      }
    };

    const rafId = requestAnimationFrame(safeFit);

    term.writeln(`\x1b[1;38;5;99mNEXUS Sandbox Terminal (${activeSess?.label ?? 'sandbox-1'})\x1b[0m`);
    term.writeln('\x1b[90mUse ↑/↓ for command history, or click a quick preset above.\x1b[0m');
    writePrompt(term);

    const replaceCurrentLine = (nextText: string) => {
      const prevLen = lineBufRef.current.length;
      if (prevLen > 0) {
        term.write('\b \b'.repeat(prevLen));
      }
      lineBufRef.current = nextText;
      if (nextText) term.write(nextText);
    };

    term.onData((data) => {
      if (data === '\r') {
        const cmd = lineBufRef.current;
        lineBufRef.current = '';
        void runCommand(cmd);
      } else if (data === '\u007F') {
        if (lineBufRef.current.length > 0) {
          lineBufRef.current = lineBufRef.current.slice(0, -1);
          term.write('\b \b');
        }
      } else if (data === '\x1b[A') {
        // ArrowUp: previous command
        if (historyRef.current.length === 0) return;
        const nextIdx = Math.min(historyIdxRef.current + 1, historyRef.current.length - 1);
        historyIdxRef.current = nextIdx;
        replaceCurrentLine(historyRef.current[nextIdx] ?? '');
      } else if (data === '\x1b[B') {
        // ArrowDown: newer command
        if (historyIdxRef.current <= 0) {
          historyIdxRef.current = -1;
          replaceCurrentLine('');
        } else {
          const nextIdx = historyIdxRef.current - 1;
          historyIdxRef.current = nextIdx;
          replaceCurrentLine(historyRef.current[nextIdx] ?? '');
        }
      } else if (data === '\x03') {
        // Ctrl+C clears current buffer
        lineBufRef.current = '';
        term.writeln('^C');
        writePrompt(term);
      } else if (data >= ' ') {
        lineBufRef.current += data;
        term.write(data);
      }
    });

    termRef.current = term;
    fitRef.current = fitAddon;

    const resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(safeFit);
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      term.dispose();
    };
  }, [projectId, theme, activeSessionId]);

  useEffect(() => {
    if (externalOutputChunk?.text && termRef.current) {
      termRef.current.write(externalOutputChunk.text.replace(/\r?\n/g, '\r\n'));
      activeLogRef.current.push(externalOutputChunk.text);
    }
  }, [externalOutputChunk]);

  const handleStop = async () => {
    if (!runningExecId) return;
    await apiRequest(`/api/projects/${projectId}/executions/${runningExecId}/stop`, {
      method: 'POST',
    }).catch(() => {});
  };

  const addSession = () => {
    const nextNum = sessions.length + 1;
    const id = `term-${Date.now()}`;
    setSessions((prev) => [...prev, { id, label: `sandbox-${nextNum}`, history: [], bufferLog: [] }]);
    setActiveSessionId(id);
  };

  const closeSession = (id: string) => {
    if (sessions.length <= 1) return;
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeSessionId === id && next[0]) setActiveSessionId(next[0].id);
      return next;
    });
  };

  return (
    <div className="h-full w-full min-w-0 flex flex-col bg-nx-bg overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 px-2 py-1 border-b border-nx-border bg-nx-chrome text-xs min-w-0 shrink-0">
        {/* Session Tabs */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center gap-1 max-w-[175px] overflow-x-auto">
            {sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => setActiveSessionId(s.id)}
                className={`px-1.5 py-0.5 rounded font-mono text-[10.5px] inline-flex items-center gap-1 cursor-pointer border shrink-0 ${
                  s.id === activeSessionId
                    ? 'bg-nx-elevated border-nx-border text-nx-text'
                    : 'border-transparent text-nx-subtle hover:text-nx-text'
                }`}
              >
                <TerminalIcon className="size-2.5 text-indigo-400 shrink-0" />
                <span>{s.label}</span>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${s.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeSession(s.id);
                    }}
                    className="hover:text-red-400"
                  >
                    <X className="size-2.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            aria-label="New terminal session"
            onClick={addSession}
            title="New terminal session"
            className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text shrink-0"
          >
            <Plus className="size-3" />
          </button>
        </div>

        <select
          aria-label="Execution environment"
          value={selectedDeviceId}
          onChange={(e) => setSelectedDeviceId(e.target.value)}
          className="w-28 shrink-0 px-1.5 py-1 rounded bg-nx-bg border border-nx-border text-[11px] font-mono text-nx-muted truncate"
          title="Select execution target"
        >
          <option value="">Env: Sandbox</option>
          {devices.map((d) => (
            <option key={d.id} value={d.id} disabled={d.status !== 'online'}>
              {d.name} ({d.status})
            </option>
          ))}
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const c = commandInput;
            setCommandInput('');
            void runCommand(c);
          }}
          className="flex-1 min-w-[150px] flex items-center gap-1.5"
        >
          <input
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' && historyRef.current.length > 0) {
                e.preventDefault();
                const next = Math.min(inputHistoryIdx + 1, historyRef.current.length - 1);
                setInputHistoryIdx(next);
                setCommandInput(historyRef.current[next] ?? '');
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (inputHistoryIdx <= 0) {
                  setInputHistoryIdx(-1);
                  setCommandInput('');
                } else {
                  const next = inputHistoryIdx - 1;
                  setInputHistoryIdx(next);
                  setCommandInput(historyRef.current[next] ?? '');
                }
              }
            }}
            placeholder="Run command (↑↓ history)..."
            className="flex-1 min-w-0 px-2 py-1 rounded bg-nx-bg border border-nx-border text-xs font-mono text-nx-text focus:outline-none focus:border-nx-accent"
          />
          <button
            type="submit"
            disabled={running}
            className="shrink-0 px-2 py-1 rounded bg-nx-accent hover:bg-nx-accentHover disabled:opacity-50 text-white text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Play className="size-3" /> Run
          </button>
          {running && runningExecId && (
            <button
              type="button"
              onClick={handleStop}
              className="shrink-0 px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] inline-flex items-center gap-1"
            >
              <Square className="size-3" /> Stop
            </button>
          )}
        </form>

        {/* Quick Presets */}
        <div className="hidden xl:flex items-center gap-1 shrink-0">
          {['npm test', 'npm start', 'git status'].map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={running}
              onClick={() => void runCommand(preset)}
              className="px-1.5 py-0.5 rounded border border-nx-border bg-nx-panel hover:bg-nx-elevated text-[10.5px] font-mono text-nx-muted hover:text-nx-text whitespace-nowrap"
            >
              {preset}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-label="Copy terminal output"
          onClick={() => {
            navigator.clipboard?.writeText(activeLogRef.current.join('\n'));
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="shrink-0 p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
          title="Copy terminal output"
        >
          {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
        </button>
        <button
          type="button"
          aria-label="Clear terminal"
          onClick={() => {
            termRef.current?.clear();
            activeLogRef.current = [];
            writePrompt(termRef.current);
          }}
          className="shrink-0 p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
          title="Clear terminal"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>

      <div ref={containerRef} className="flex-1 min-w-0 overflow-hidden p-1.5" />
    </div>
  );
}
