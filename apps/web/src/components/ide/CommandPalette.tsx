import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Command,
  FileCode,
  FileJson,
  FileText,
  Keyboard,
  Search,
  Sparkles,
  X,
} from 'lucide-react';

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  keywords?: string;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  mode: 'commands' | 'files';
  onClose: () => void;
  onSwitchMode: (mode: 'commands' | 'files') => void;
  files: Array<{ path: string; isDirectory: boolean; revision?: number }>;
  commands: PaletteCommand[];
  onOpenFile: (path: string) => void;
}

function FileTypeIcon({ path }: { path: string }) {
  if (path.endsWith('.json')) return <FileJson className="size-3.5 text-amber-400 shrink-0" />;
  if (path.endsWith('.md') || path.endsWith('.txt')) return <FileText className="size-3.5 text-nx-muted shrink-0" />;
  return <FileCode className="size-3.5 text-indigo-400 shrink-0" />;
}

export function CommandPalette({
  open,
  mode,
  onClose,
  onSwitchMode,
  files,
  commands,
  onOpenFile,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open, mode]);

  const effectiveMode = query.startsWith('>') ? 'commands' : mode;
  const cleanQuery = (query.startsWith('>') ? query.slice(1) : query).trim().toLowerCase();

  const items = useMemo(() => {
    if (effectiveMode === 'files') {
      const onlyFiles = files.filter((f) => !f.isDirectory);
      const filtered = cleanQuery
        ? onlyFiles.filter((f) => f.path.toLowerCase().includes(cleanQuery))
        : onlyFiles;
      return filtered.slice(0, 30).map((f) => ({
        id: `file:${f.path}`,
        kind: 'file' as const,
        title: f.path.split('/').pop() ?? f.path,
        subtitle: f.path,
        shortcut: f.revision ? `r${f.revision}` : undefined,
        run: () => {
          onOpenFile(f.path);
          onClose();
        },
      }));
    }

    const filtered = cleanQuery
      ? commands.filter((c) =>
          `${c.category} ${c.label} ${c.keywords ?? ''}`.toLowerCase().includes(cleanQuery),
        )
      : commands;

    return filtered.slice(0, 30).map((c) => ({
      id: `cmd:${c.id}`,
      kind: 'command' as const,
      title: c.label,
      subtitle: c.category,
      shortcut: c.shortcut,
      run: () => {
        onClose();
        c.action();
      },
    }));
  }, [effectiveMode, cleanQuery, files, commands, onOpenFile, onClose]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [cleanQuery, effectiveMode]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[selectedIndex]) {
      e.preventDefault();
      items[selectedIndex].run();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-start justify-center pt-[12dvh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={effectiveMode === 'files' ? 'Quick Open File' : 'Command Palette'}
    >
      <div className="w-full max-w-xl rounded-md border border-nx-border bg-nx-chrome shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-nx-border bg-nx-panel">
          {effectiveMode === 'files' ? (
            <Search className="size-4 text-nx-muted shrink-0" />
          ) : (
            <Command className="size-4 text-indigo-400 shrink-0" />
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              effectiveMode === 'files'
                ? 'Search files by path... (prefix ">" for commands)'
                : 'Type a command to run...'
            }
            className="flex-1 min-w-0 bg-transparent text-xs text-nx-text placeholder:text-nx-subtle focus:outline-none font-mono"
          />
          <div className="flex items-center gap-1 shrink-0 text-[10px]">
            <button
              type="button"
              onClick={() => onSwitchMode('files')}
              className={`px-1.5 py-0.5 rounded font-medium ${
                effectiveMode === 'files'
                  ? 'bg-nx-elevated text-nx-text border border-nx-border'
                  : 'text-nx-subtle hover:text-nx-text'
              }`}
            >
              Files
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('commands')}
              className={`px-1.5 py-0.5 rounded font-medium ${
                effectiveMode === 'commands'
                  ? 'bg-nx-elevated text-nx-text border border-nx-border'
                  : 'text-nx-subtle hover:text-nx-text'
              }`}
            >
              Commands
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close palette"
              className="p-1 text-nx-subtle hover:text-nx-text"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto py-1">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-nx-subtle">
              No matching {effectiveMode === 'files' ? 'files' : 'commands'}.
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={item.run}
                  className={`w-full px-3 py-2 flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                    active ? 'bg-nx-elevated text-nx-text' : 'text-nx-muted hover:bg-nx-panel'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {item.kind === 'file' ? (
                      <FileTypeIcon path={item.subtitle} />
                    ) : (
                      <Sparkles className="size-3.5 text-indigo-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium truncate text-nx-text">{item.title}</div>
                      <div className="text-[10.5px] font-mono text-nx-subtle truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  {item.shortcut && (
                    <kbd className="px-1.5 py-0.5 rounded bg-nx-bg border border-nx-border font-mono text-[10px] text-nx-subtle shrink-0 tabular-nums">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="px-3 py-1.5 border-t border-nx-border bg-nx-panel/70 flex items-center justify-between text-[10px] text-nx-subtle font-mono">
          <span>↑↓ Navigate · Enter Select · Esc Close</span>
          <span className="tabular-nums">{items.length} results</span>
        </div>
      </div>
    </div>
  );
}

export function KeyboardShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const groups = [
    {
      title: 'Navigation & Palette',
      items: [
        { keys: 'Ctrl + K', desc: 'Open Command Palette' },
        { keys: 'Ctrl + P', desc: 'Quick Open File' },
        { keys: 'Ctrl + Shift + F', desc: 'Search Across Project' },
        { keys: 'Ctrl + Tab', desc: 'Switch to Next Open Tab' },
      ],
    },
    {
      title: 'Editor & Tabs',
      items: [
        { keys: 'Ctrl + S', desc: 'Save Active File' },
        { keys: 'Ctrl + Shift + S', desc: 'Save All Unsaved Files' },
        { keys: 'Shift + Alt + F', desc: 'Format Active Document' },
        { keys: 'Ctrl + F / H', desc: 'Find / Replace in File' },
        { keys: 'Ctrl + \\', desc: 'Toggle Split Editor' },
        { keys: 'Alt + W', desc: 'Close Active Tab' },
      ],
    },
    {
      title: 'Workspace Panels',
      items: [
        { keys: 'Ctrl + B', desc: 'Toggle Left Sidebar' },
        { keys: 'Ctrl + L', desc: 'Toggle AI & Chat Sidebar' },
        { keys: 'Ctrl + `', desc: 'Toggle Integrated Terminal' },
        { keys: 'Ctrl + /', desc: 'Show Keyboard Shortcuts' },
      ],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
    >
      <div className="w-full max-w-lg rounded-md border border-nx-border bg-nx-chrome shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-nx-border bg-nx-panel flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-nx-text">
            <Keyboard className="size-4 text-indigo-400" />
            <span>NEXUS Keyboard Shortcuts</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="p-1 rounded hover:bg-nx-elevated text-nx-muted"
          >
            <X className="size-3.5" />
          </button>
        </div>
        <div className="p-4 space-y-4 max-h-[70dvh] overflow-y-auto text-xs">
          {groups.map((g) => (
            <div key={g.title} className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase text-nx-subtle">{g.title}</div>
              <div className="divide-y divide-nx-border/60 rounded border border-nx-border bg-nx-bg/60">
                {g.items.map((it) => (
                  <div key={it.keys} className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-nx-muted">{it.desc}</span>
                    <kbd className="px-2 py-0.5 rounded bg-nx-panel border border-nx-border font-mono text-[10.5px] text-nx-text">
                      {it.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ConfirmAlertDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-sm rounded-md border border-nx-border bg-nx-chrome p-5 shadow-2xl space-y-3">
        <h2 className="text-sm font-semibold text-nx-text text-balance">{title}</h2>
        <p className="text-xs text-nx-muted text-pretty leading-relaxed">{description}</p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded border border-nx-border hover:bg-nx-elevated text-xs text-nx-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-3.5 py-1.5 rounded text-xs font-medium text-white ${
              destructive
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-nx-accent hover:bg-nx-accentHover'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
