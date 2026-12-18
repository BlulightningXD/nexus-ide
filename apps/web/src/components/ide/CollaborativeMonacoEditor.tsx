import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Editor, { DiffEditor, OnMount } from '@monaco-editor/react';
import { MonacoBinding } from 'y-monaco';
import {
  Check,
  ChevronRight,
  Copy,
  Map as MapIcon,
  RefreshCw,
  Search,
  Wand2,
  WifiOff,
  WrapText,
} from 'lucide-react';
import { getRealtimeBaseUrl, getStoredToken } from '../../lib/api';
import {
  RemoteFilePeer,
  SharedYjsRoom,
  acquireYjsRoom,
  releaseYjsRoom,
} from '../../lib/yjs-provider';

export interface CollaborativeEditorHandle {
  formatDocument: () => void;
  openFind: () => void;
  openFindReplace: () => void;
  revealLine: (line: number) => void;
  focus: () => void;
}

interface CollaborativeMonacoEditorProps {
  projectId: string;
  filePath: string;
  paneId?: 'main' | 'split';
  language: string;
  initialContent: string;
  savedContent: string;
  theme: 'dark' | 'light';
  showDiff?: boolean;
  showBreadcrumbs?: boolean;
  minimap?: boolean;
  wordWrap?: boolean;
  fontSize?: number;
  targetLine?: { line: number; seq: number } | null;
  user: { name: string; color: string; handle: string };
  onContentChange?: (content: string) => void;
  onSave?: (content: string) => void;
  onSelectionChange?: (selection: { path: string; code: string } | null) => void;
  onCursorChange?: (cursor: { line: number; column: number; selectedChars: number }) => void;
  onCollabStatusChange?: (status: 'connecting' | 'connected' | 'disconnected') => void;
  onDiagnosticsChange?: (diags: Array<{ path: string; line: number; message: string; severity: string }>) => void;
  onToggleMinimap?: () => void;
  onToggleWordWrap?: () => void;
}

let themesRegistered = false;

function registerNexusThemes(monaco: any) {
  if (themesRegistered) return;
  themesRegistered = true;

  monaco.editor.defineTheme('nexus-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '647189', fontStyle: 'italic' },
      { token: 'keyword', foreground: '818cf8' },
      { token: 'string', foreground: '34d399' },
      { token: 'number', foreground: 'fbbf24' },
      { token: 'type', foreground: '38bdf8' },
      { token: 'function', foreground: '93c5fd' },
    ],
    colors: {
      'editor.background': '#0a0c10',
      'editor.foreground': '#e6ecf5',
      'editor.lineHighlightBackground': '#141821',
      'editor.selectionBackground': '#6366f140',
      'editor.inactiveSelectionBackground': '#6366f120',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#cbd5e1',
      'editorGutter.background': '#0a0c10',
      'editorIndentGuide.background1': '#1b202c',
      'editorIndentGuide.activeBackground1': '#334155',
      'editorCursor.foreground': '#818cf8',
      'editorWidget.background': '#101319',
      'editorWidget.border': '#232938',
      'input.background': '#0a0c10',
      'input.border': '#232938',
    },
  });

  monaco.editor.defineTheme('nexus-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
      { token: 'keyword', foreground: '4f46e5' },
      { token: 'string', foreground: '059669' },
      { token: 'number', foreground: 'd97706' },
    ],
    colors: {
      'editor.background': '#f6f8fb',
      'editor.foreground': '#0f172a',
      'editor.lineHighlightBackground': '#eef2f7',
      'editor.selectionBackground': '#4f46e528',
      'editorLineNumber.foreground': '#94a3b8',
      'editorLineNumber.activeForeground': '#334155',
      'editorGutter.background': '#f6f8fb',
      'editorCursor.foreground': '#4f46e5',
    },
  });
}

export const CollaborativeMonacoEditor = forwardRef<
  CollaborativeEditorHandle,
  CollaborativeMonacoEditorProps
>(function CollaborativeMonacoEditor(
  {
    projectId,
    filePath,
    paneId = 'main',
    language,
    initialContent,
    savedContent,
    theme,
    showDiff = false,
    showBreadcrumbs = true,
    minimap = true,
    wordWrap = false,
    fontSize = 13,
    targetLine = null,
    user,
    onContentChange,
    onSave,
    onSelectionChange,
    onCursorChange,
    onCollabStatusChange,
    onDiagnosticsChange,
    onToggleMinimap,
    onToggleWordWrap,
  },
  ref,
) {
  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);
  const activeRoomRef = useRef<SharedYjsRoom | null>(null);
  const [editorReady, setEditorReady] = useState(false);
  const [liveValue, setLiveValue] = useState(initialContent);
  const [copiedPath, setCopiedPath] = useState(false);
  const [filePeers, setFilePeers] = useState<RemoteFilePeer[]>([]);
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [offlinePending, setOfflinePending] = useState(0);

  // Keep latest callbacks in refs so Yjs effect never rebinds on parent re-renders
  const callbacksRef = useRef({
    onContentChange,
    onSave,
    onSelectionChange,
    onCursorChange,
    onCollabStatusChange,
    onDiagnosticsChange,
    initialContent,
  });
  callbacksRef.current = {
    onContentChange,
    onSave,
    onSelectionChange,
    onCursorChange,
    onCollabStatusChange,
    onDiagnosticsChange,
    initialContent,
  };

  useEffect(() => {
    setLiveValue(initialContent);
  }, [filePath, initialContent]);

  useImperativeHandle(ref, () => ({
    formatDocument: () => {
      void editorRef.current?.getAction('editor.action.formatDocument')?.run();
    },
    openFind: () => {
      void editorRef.current?.getAction('actions.find')?.run();
    },
    openFindReplace: () => {
      void editorRef.current?.getAction('editor.action.startFindReplaceAction')?.run();
    },
    revealLine: (line: number) => {
      const ed = editorRef.current;
      if (!ed) return;
      ed.revealLineInCenter(line);
      ed.setPosition({ lineNumber: line, column: 1 });
      ed.focus();
    },
    focus: () => {
      editorRef.current?.focus();
    },
  }));

  useEffect(() => {
    if (targetLine && editorRef.current && !showDiff) {
      editorRef.current.revealLineInCenter(targetLine.line);
      editorRef.current.setPosition({ lineNumber: targetLine.line, column: 1 });
      editorRef.current.focus();
    }
  }, [targetLine?.seq, showDiff]);

  // Single authoritative Yjs binding effect: waits for SyncStep2 BEFORE binding MonacoBinding
  // so Monaco's model is NEVER double-seeded on open or split!
  useEffect(() => {
    if (showDiff || !editorReady || !editorRef.current) return;
    const editor = editorRef.current;
    const token = getStoredToken();
    if (!token) return;

    let cancelled = false;
    let binding: MonacoBinding | null = null;
    let unsubStatus: (() => void) | null = null;
    let unsubPeers: (() => void) | null = null;

    const roomKey = `${projectId}::${filePath}`;
    const encodedPath = encodeURIComponent(filePath);
    const wsUrl = `${getRealtimeBaseUrl()}/yjs/${projectId}/${encodedPath}?token=${encodeURIComponent(token)}`;
    const room = acquireYjsRoom(roomKey, wsUrl, user);
    activeRoomRef.current = room;

    unsubStatus = room.provider.onStatus((st, pending) => {
      setConnStatus(st);
      setOfflinePending(pending);
      callbacksRef.current.onCollabStatusChange?.(st);
    });

    unsubPeers = room.provider.onPeersChange((peers) => {
      setFilePeers(peers);
    });

    const handleDocUpdate = () => {
      if (cancelled) return;
      const next = room.yText.toString();
      setLiveValue(next);
      callbacksRef.current.onContentChange?.(next);
    };

    void room.provider.waitUntilSynced().then(() => {
      if (cancelled) return;
      const model = editor.getModel();
      if (!model || model.isDisposed()) return;

      // Authoritative content always comes from the server YjsDocumentManager via SyncStep2.
      // Never client-seed yText so CRDT duplication is impossible even under slow reconnects.
      const serverText = room.yText.toString();
      if (model.getValue() !== serverText) {
        model.setValue(serverText);
      }

      binding = new MonacoBinding(
        room.yText,
        model,
        new Set([editor]),
        room.provider.awareness,
      );

      const pos = editor.getPosition();
      if (pos) room.provider.updateCursor(pos.lineNumber, pos.column);

      room.doc.on('update', handleDocUpdate);
      setLiveValue(serverText);
    });

    return () => {
      cancelled = true;
      activeRoomRef.current = null;
      setFilePeers([]);
      try {
        room.doc.off('update', handleDocUpdate);
      } catch {
        // ignore
      }
      try {
        binding?.destroy();
      } catch {
        // ignore
      }
      unsubStatus?.();
      unsubPeers?.();
      releaseYjsRoom(roomKey);
    };
  }, [projectId, filePath, showDiff, editorReady, paneId]);

  const handleBeforeMount = (monaco: any) => {
    registerNexusThemes(monaco);
  };

  const handleMount: OnMount = (editor, monaco) => {
    registerNexusThemes(monaco);
    monaco.editor.setTheme(theme === 'dark' ? 'nexus-dark' : 'nexus-light');
    editorRef.current = editor;
    monacoRef.current = monaco;

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const val = editor.getValue();
      callbacksRef.current.onSave?.(val);
    });

    editor.onDidChangeCursorPosition((e: any) => {
      const sel = editor.getSelection();
      const model = editor.getModel();
      const selectedChars = sel && model && !sel.isEmpty() ? model.getValueInRange(sel).length : 0;
      activeRoomRef.current?.provider.updateCursor(e.position.lineNumber, e.position.column);
      callbacksRef.current.onCursorChange?.({
        line: e.position.lineNumber,
        column: e.position.column,
        selectedChars,
      });
    });

    editor.onDidChangeCursorSelection(() => {
      const sel = editor.getSelection();
      const model = editor.getModel();
      const pos = editor.getPosition();
      if (!sel || !model || sel.isEmpty()) {
        callbacksRef.current.onSelectionChange?.(null);
        if (pos) {
          callbacksRef.current.onCursorChange?.({
            line: pos.lineNumber,
            column: pos.column,
            selectedChars: 0,
          });
        }
        return;
      }
      const selected = model.getValueInRange(sel);
      if (pos) {
        callbacksRef.current.onCursorChange?.({
          line: pos.lineNumber,
          column: pos.column,
          selectedChars: selected.length,
        });
      }
      if (selected.trim().length > 0) {
        callbacksRef.current.onSelectionChange?.({ path: filePath, code: selected.slice(0, 4000) });
      }
    });

    monaco.editor.onDidChangeMarkers((uris: readonly any[]) => {
      const model = editor.getModel();
      if (!model || model.isDisposed()) return;
      if (!uris.some((u) => u.toString() === model.uri.toString())) return;
      const markers = monaco.editor.getModelMarkers({ resource: model.uri });
      callbacksRef.current.onDiagnosticsChange?.(
        markers.map((m: any) => ({
          path: filePath,
          line: m.startLineNumber,
          message: m.message,
          severity: m.severity === 8 ? 'error' : 'warning',
        })),
      );
    });

    setEditorReady(true);

    if (targetLine) {
      editor.revealLineInCenter(targetLine.line);
      editor.setPosition({ lineNumber: targetLine.line, column: 1 });
    }
  };

  useEffect(() => {
    if (monacoRef.current) {
      monacoRef.current.editor.setTheme(theme === 'dark' ? 'nexus-dark' : 'nexus-light');
    }
  }, [theme]);

  const segments = filePath.split('/');
  const monacoTheme = theme === 'dark' ? 'nexus-dark' : 'nexus-light';

  return (
    <div className="h-full w-full flex flex-col min-w-0 min-h-0 bg-nx-bg">
      {showBreadcrumbs && (
        <div className="h-7 shrink-0 px-3 border-b border-nx-border/70 bg-nx-bg flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1 min-w-0 font-mono text-nx-subtle overflow-hidden">
            {segments.map((seg, i) => (
              <React.Fragment key={`${seg}-${i}`}>
                {i > 0 && <ChevronRight className="size-3 shrink-0 opacity-50" />}
                <span
                  className={
                    i === segments.length - 1
                      ? 'text-nx-text font-medium truncate'
                      : 'truncate hover:text-nx-muted'
                  }
                >
                  {seg}
                </span>
              </React.Fragment>
            ))}
            {showDiff && (
              <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 text-[10px] shrink-0">
                Diff View
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Live Remote Collaborators currently editing this file */}
            {filePeers.length > 0 && (
              <div className="hidden sm:flex items-center gap-1 mr-1">
                {filePeers.slice(0, 4).map((peer) => (
                  <button
                    key={peer.clientId}
                    type="button"
                    onClick={() => {
                      if (peer.line && editorRef.current) {
                        editorRef.current.revealLineInCenter(peer.line);
                        editorRef.current.setPosition({
                          lineNumber: peer.line,
                          column: peer.column ?? 1,
                        });
                        editorRef.current.focus();
                      }
                    }}
                    title={`Jump to ${peer.name}${peer.line ? ` (Ln ${peer.line})` : ''}`}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-nx-panel border border-nx-border hover:border-nx-accent text-[10px] font-mono text-nx-text tabular-nums"
                  >
                    <span
                      className="size-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: peer.color }}
                    />
                    <span className="max-w-[72px] truncate">{peer.name.split(' ')[0]}</span>
                    {peer.line && <span className="text-nx-subtle">L{peer.line}</span>}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(filePath);
                setCopiedPath(true);
                setTimeout(() => setCopiedPath(false), 1500);
              }}
              aria-label="Copy file path"
              title="Copy relative path"
              className="p-1 rounded hover:bg-nx-elevated text-nx-subtle hover:text-nx-text"
            >
              {copiedPath ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
            </button>
            {!showDiff && (
              <>
                <button
                  type="button"
                  onClick={() => void editorRef.current?.getAction('editor.action.startFindReplaceAction')?.run()}
                  aria-label="Find and replace"
                  title="Find & Replace (Ctrl+H)"
                  className="p-1 rounded hover:bg-nx-elevated text-nx-subtle hover:text-nx-text"
                >
                  <Search className="size-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void editorRef.current?.getAction('editor.action.formatDocument')?.run()}
                  aria-label="Format document"
                  title="Format Document (Shift+Alt+F)"
                  className="p-1 rounded hover:bg-nx-elevated text-nx-subtle hover:text-nx-text"
                >
                  <Wand2 className="size-3" />
                </button>
                {onToggleWordWrap && (
                  <button
                    type="button"
                    onClick={onToggleWordWrap}
                    aria-label="Toggle word wrap"
                    title={`Word Wrap: ${wordWrap ? 'On' : 'Off'}`}
                    className={`p-1 rounded ${
                      wordWrap ? 'bg-nx-elevated text-indigo-400' : 'text-nx-subtle hover:bg-nx-elevated hover:text-nx-text'
                    }`}
                  >
                    <WrapText className="size-3" />
                  </button>
                )}
                {onToggleMinimap && (
                  <button
                    type="button"
                    onClick={onToggleMinimap}
                    aria-label="Toggle minimap"
                    title={`Minimap: ${minimap ? 'On' : 'Off'}`}
                    className={`p-1 rounded ${
                      minimap ? 'bg-nx-elevated text-indigo-400' : 'text-nx-subtle hover:bg-nx-elevated hover:text-nx-text'
                    }`}
                  >
                    <MapIcon className="size-3" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {connStatus === 'disconnected' && !showDiff && (
        <div className="px-3 py-1 bg-amber-500/15 border-b border-amber-500/30 text-[11px] text-amber-200 flex items-center justify-between gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 font-mono">
            <WifiOff className="size-3.5 text-amber-400 shrink-0" />
            <span>
              Reconnecting to collaboration server...
              {offlinePending > 0 ? ` (${offlinePending} offline edit${offlinePending === 1 ? '' : 's'} queued)` : ''}
            </span>
          </span>
          <button
            type="button"
            onClick={() => activeRoomRef.current?.provider.forceReconnect()}
            className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 text-[10.5px] inline-flex items-center gap-1"
          >
            <RefreshCw className="size-3" /> Retry Now
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 min-w-0">
        {showDiff ? (
          <DiffEditor
            height="100%"
            language={language}
            original={savedContent}
            modified={liveValue}
            theme={monacoTheme}
            beforeMount={handleBeforeMount}
            keepCurrentOriginalModel
            keepCurrentModifiedModel
            options={{
              readOnly: true,
              fontSize,
              fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
              minimap: { enabled: false },
              renderSideBySide: true,
              scrollBeyondLastLine: false,
              automaticLayout: true,
            }}
          />
        ) : (
          <Editor
            height="100%"
            path={`nexus://${projectId}/${paneId}/${filePath}`}
            language={language}
            defaultValue=""
            theme={monacoTheme}
            beforeMount={handleBeforeMount}
            onMount={handleMount}
            keepCurrentModel
            options={{
              fontSize,
              lineHeight: Math.round(fontSize * 1.55),
              fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
              fontLigatures: true,
              minimap: { enabled: minimap, scale: 1, showSlider: 'mouseover' },
              wordWrap: wordWrap ? 'on' : 'off',
              bracketPairColorization: { enabled: true },
              guides: { indentation: true, bracketPairs: true },
              renderWhitespace: 'selection',
              smoothScrolling: true,
              cursorBlinking: 'smooth',
              cursorSmoothCaretAnimation: 'on',
              tabSize: 2,
              automaticLayout: true,
              padding: { top: 8, bottom: 16 },
              scrollBeyondLastLine: false,
            }}
          />
        )}
      </div>
    </div>
  );
});
