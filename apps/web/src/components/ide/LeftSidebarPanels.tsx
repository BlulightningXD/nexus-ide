import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns,
  Copy,
  Database,
  Edit3,
  FileCode,
  FileJson,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitCommit,
  History,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { ConfirmAlertDialog } from './CommandPalette';

export type LeftTab = 'explorer' | 'search' | 'git' | 'extensions' | 'agents' | 'tasks' | 'settings';

export interface FileNode {
  id: string;
  path: string;
  name: string;
  isDirectory: boolean;
  language?: string | null;
  revision: number;
  children?: FileNode[];
}

interface LeftSidebarPanelsProps {
  projectId: string;
  activeTab: LeftTab;
  tree: FileNode[];
  activeFilePath: string | null;
  onSelectFile: (path: string, line?: number) => void;
  onOpenInSplit: (path: string) => void;
  onRefreshFiles: () => Promise<void>;
  gitStatus: any;
  gitLog: any;
  gitBranches: Array<{ name: string; current: boolean }>;
  onRefreshGit: () => Promise<void>;
  agents: any[];
  models: any[];
  onRefreshAgents: () => Promise<void>;
  tasks: any[];
  members: any[];
  onlineUsers?: Array<{ userId: string; name: string; avatarColor: string; activeFile?: string | null }>;
  onRefreshTasks: () => Promise<void>;
  editorPrefs: { minimap: boolean; wordWrap: boolean; fontSize: number };
  onChangeEditorPrefs: (next: { minimap: boolean; wordWrap: boolean; fontSize: number }) => void;
  onShowDiffForFile: (path: string) => void;
  createFileSignal?: number;
}

function FileIcon({ name }: { name: string }) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json')) return <FileJson className="size-3.5 text-amber-400 shrink-0" />;
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return <FileCode className="size-3.5 text-sky-400 shrink-0" />;
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) {
    return <FileCode className="size-3.5 text-yellow-400 shrink-0" />;
  }
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return <FileCode className="size-3.5 text-cyan-400 shrink-0" />;
  if (lower.endsWith('.html')) return <FileCode className="size-3.5 text-orange-400 shrink-0" />;
  if (lower.endsWith('.py')) return <FileCode className="size-3.5 text-emerald-400 shrink-0" />;
  if (lower.endsWith('.sql')) return <Database className="size-3.5 text-violet-400 shrink-0" />;
  if (lower.endsWith('.md') || lower.endsWith('.txt')) return <FileText className="size-3.5 text-nx-muted shrink-0" />;
  return <FileCode className="size-3.5 text-indigo-400 shrink-0" />;
}

function collectAllDirPaths(nodes: FileNode[], acc: string[] = []): string[] {
  for (const n of nodes) {
    if (n.isDirectory) {
      acc.push(n.path);
      if (n.children) collectAllDirPaths(n.children, acc);
    }
  }
  return acc;
}

function filterTreeNodes(nodes: FileNode[], query: string): FileNode[] {
  if (!query) return nodes;
  const q = query.toLowerCase();
  const result: FileNode[] = [];
  for (const node of nodes) {
    if (node.isDirectory) {
      const filteredChildren = filterTreeNodes(node.children ?? [], query);
      if (node.name.toLowerCase().includes(q) || filteredChildren.length > 0) {
        result.push({ ...node, children: filteredChildren });
      }
    } else if (node.path.toLowerCase().includes(q)) {
      result.push(node);
    }
  }
  return result;
}

export function LeftSidebarPanels({
  projectId,
  activeTab,
  tree,
  activeFilePath,
  onSelectFile,
  onOpenInSplit,
  onRefreshFiles,
  gitStatus,
  gitLog,
  gitBranches,
  onRefreshGit,
  agents,
  models,
  onRefreshAgents,
  tasks,
  members,
  onlineUsers = [],
  onRefreshTasks,
  editorPrefs,
  onChangeEditorPrefs,
  onShowDiffForFile,
  createFileSignal = 0,
}: LeftSidebarPanelsProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ src: true, tests: true });
  const [fileFilter, setFileFilter] = useState('');
  const [creatingType, setCreatingType] = useState<'file' | 'folder' | null>(null);
  const [newPath, setNewPath] = useState('');
  const [explorerError, setExplorerError] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [dragPath, setDragPath] = useState<string | null>(null);
  const [dragOverDir, setDragOverDir] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    node: FileNode;
  } | null>(null);

  // Confirm AlertDialog state (replaces window.confirm)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ path: string; line: number; preview: string }>>([]);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Git state
  const [commitMsg, setCommitMsg] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [gitFeedback, setGitFeedback] = useState('');

  // Agent creation & permission editing state
  const [showNewAgent, setShowNewAgent] = useState(false);
  const [agentName, setAgentName] = useState('');
  const [agentRole, setAgentRole] = useState('FRONTEND');
  const [agentModel, setAgentModel] = useState('nexus-coder-v1');
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [agentFeedback, setAgentFeedback] = useState('');

  // Task creation state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskAssigneeAgent, setTaskAssigneeAgent] = useState('');
  const [taskAutoRun, setTaskAutoRun] = useState(true);

  useEffect(() => {
    if (createFileSignal > 0) {
      setCreatingType('file');
      setNewPath('');
      setExplorerError('');
    }
  }, [createFileSignal]);

  useEffect(() => {
    if (activeTab === 'search') {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [activeTab]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  const gitChangeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of gitStatus?.changes ?? []) {
      map.set(c.path, c.status);
    }
    return map;
  }, [gitStatus]);

  const filteredTree = useMemo(() => filterTreeNodes(tree, fileFilter.trim()), [tree, fileFilter]);

  const toggleDir = (p: string) => setExpanded((prev) => ({ ...prev, [p]: !prev[p] }));

  const expandAll = () => {
    const next: Record<string, boolean> = {};
    for (const d of collectAllDirPaths(tree)) next[d] = true;
    setExpanded(next);
  };

  const collapseAll = () => setExpanded({});

  const startCreateIn = (type: 'file' | 'folder', prefix = '') => {
    setExplorerError('');
    setCreatingType(type);
    setNewPath(prefix ? `${prefix}/` : '');
    if (prefix) setExpanded((prev) => ({ ...prev, [prefix]: true }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = newPath.trim();
    if (!target || !creatingType) return;
    setExplorerError('');
    try {
      await apiRequest(`/api/projects/${projectId}/files`, {
        method: 'POST',
        body: JSON.stringify({ path: target, isDirectory: creatingType === 'folder', content: '' }),
      });
      setNewPath('');
      setCreatingType(null);
      await onRefreshFiles();
      if (creatingType === 'file') onSelectFile(target);
      else setExpanded((prev) => ({ ...prev, [target]: true }));
    } catch (err: any) {
      setExplorerError(err.message || 'Failed to create entry');
    }
  };

  const requestDelete = (p: string, isDir: boolean) => {
    setConfirmDialog({
      title: `Delete ${isDir ? 'folder' : 'file'} "${p}"?`,
      description: isDir
        ? 'This permanently removes the folder and all nested files from the workspace.'
        : 'This permanently deletes the file from the project workspace.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        await apiRequest(`/api/projects/${projectId}/files?path=${encodeURIComponent(p)}`, {
          method: 'DELETE',
        });
        await onRefreshFiles();
        await onRefreshGit();
      },
    });
  };

  const handleDuplicate = async (node: FileNode) => {
    if (node.isDirectory) return;
    try {
      const data = await apiRequest(
        `/api/projects/${projectId}/files/content?path=${encodeURIComponent(node.path)}`,
      );
      const dotIdx = node.path.lastIndexOf('.');
      const copyPath =
        dotIdx > node.path.lastIndexOf('/')
          ? `${node.path.slice(0, dotIdx)}.copy${node.path.slice(dotIdx)}`
          : `${node.path}.copy`;
      await apiRequest(`/api/projects/${projectId}/files`, {
        method: 'POST',
        body: JSON.stringify({ path: copyPath, isDirectory: false, content: data.content }),
      });
      await onRefreshFiles();
      onSelectFile(copyPath);
    } catch (err: any) {
      setExplorerError(err.message || 'Duplicate failed');
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingPath || !renameValue.trim()) return;
    setExplorerError('');
    try {
      await apiRequest(`/api/projects/${projectId}/files/rename`, {
        method: 'POST',
        body: JSON.stringify({ fromPath: renamingPath, toPath: renameValue.trim() }),
      });
      setRenamingPath(null);
      setRenameValue('');
      await onRefreshFiles();
      await onRefreshGit();
    } catch (err: any) {
      setExplorerError(err.message || 'Rename failed');
    }
  };

  const handleDropIntoFolder = async (targetDir: string) => {
    setDragOverDir(null);
    if (!dragPath || dragPath === targetDir) return;
    const baseName = dragPath.split('/').pop() ?? dragPath;
    const toPath = targetDir ? `${targetDir}/${baseName}` : baseName;
    if (toPath === dragPath) return;
    try {
      await apiRequest(`/api/projects/${projectId}/files/rename`, {
        method: 'POST',
        body: JSON.stringify({ fromPath: dragPath, toPath }),
      });
      setDragPath(null);
      await onRefreshFiles();
      await onRefreshGit();
    } catch (err: any) {
      setExplorerError(err.message || 'Move failed');
    }
  };

  const renderTreeNodes = (nodes: FileNode[], depth = 0) => {
    return nodes.map((node) => {
      const isOpen = fileFilter.trim().length > 0 || Boolean(expanded[node.path]);
      const isActive = activeFilePath === node.path;
      const gitBadge = gitChangeMap.get(node.path);
      const isDropTarget = node.isDirectory && dragOverDir === node.path;
      const editorsOnFile = node.isDirectory
        ? []
        : onlineUsers.filter((u) => u.activeFile === node.path);

      if (renamingPath === node.path) {
        return (
          <form
            key={node.id}
            onSubmit={handleRenameSubmit}
            className="px-2 py-0.5"
            style={{ paddingLeft: depth * 12 + 8 }}
          >
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setRenamingPath(null);
                  setRenameValue('');
                }
              }}
              onBlur={() => setRenamingPath(null)}
              className="w-full px-1.5 py-0.5 rounded bg-nx-bg border border-nx-accent text-xs font-mono text-nx-text focus:outline-none"
            />
          </form>
        );
      }

      return (
        <div key={node.id} className="relative">
          {depth > 0 && (
            <span
              className="pointer-events-none absolute top-0 bottom-0 border-l border-nx-border/50"
              style={{ left: depth * 12 + 2 }}
            />
          )}
          <div
            role="treeitem"
            tabIndex={0}
            aria-selected={isActive}
            draggable
            onDragStart={() => setDragPath(node.path)}
            onDragEnd={() => {
              setDragPath(null);
              setDragOverDir(null);
            }}
            onDragOver={(e) => {
              if (node.isDirectory) {
                e.preventDefault();
                setDragOverDir(node.path);
              }
            }}
            onDragLeave={() => {
              if (dragOverDir === node.path) setDragOverDir(null);
            }}
            onDrop={(e) => {
              if (node.isDirectory) {
                e.preventDefault();
                e.stopPropagation();
                void handleDropIntoFolder(node.path);
              }
            }}
            onClick={() => (node.isDirectory ? toggleDir(node.path) : onSelectFile(node.path))}
            onDoubleClick={() => {
              if (!node.isDirectory) onSelectFile(node.path);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu({ x: e.clientX, y: e.clientY, node });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (node.isDirectory) toggleDir(node.path);
                else onSelectFile(node.path);
              } else if (e.key === 'F2') {
                e.preventDefault();
                setRenamingPath(node.path);
                setRenameValue(node.path);
              } else if (e.key === 'Delete') {
                e.preventDefault();
                requestDelete(node.path, node.isDirectory);
              }
            }}
            style={{ paddingLeft: depth * 12 + 8 }}
            className={`group flex items-center justify-between pr-2 py-1 text-xs cursor-pointer select-none outline-none focus-visible:ring-1 focus-visible:ring-nx-accent ${
              isDropTarget
                ? 'bg-indigo-500/20 text-nx-text ring-1 ring-indigo-400'
                : isActive
                  ? 'bg-nx-elevated text-nx-text font-medium'
                  : 'text-nx-muted hover:bg-nx-panel hover:text-nx-text'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {node.isDirectory ? (
                <>
                  {isOpen ? (
                    <ChevronDown className="size-3 shrink-0 text-nx-subtle" />
                  ) : (
                    <ChevronRight className="size-3 shrink-0 text-nx-subtle" />
                  )}
                  {isOpen ? (
                    <FolderOpen className="size-3.5 text-indigo-400 shrink-0" />
                  ) : (
                    <Folder className="size-3.5 text-indigo-400 shrink-0" />
                  )}
                </>
              ) : (
                <>
                  <span className="w-3 shrink-0" />
                  <FileIcon name={node.name} />
                </>
              )}
              <span
                className={`truncate font-mono text-[11.5px] ${
                  gitBadge === 'M'
                    ? 'text-amber-300'
                    : gitBadge === '??' || gitBadge === 'A'
                      ? 'text-emerald-400'
                      : ''
                }`}
              >
                {node.name}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {editorsOnFile.length > 0 && (
                <div className="group-hover:hidden flex items-center -space-x-1 mr-0.5">
                  {editorsOnFile.slice(0, 3).map((ed) => (
                    <span
                      key={ed.userId}
                      title={`${ed.name} is editing ${node.path}`}
                      className="size-2 rounded-full border border-nx-chrome"
                      style={{ backgroundColor: ed.avatarColor || '#3b82f6' }}
                    />
                  ))}
                </div>
              )}
              {gitBadge && (
                <span
                  className={`group-hover:hidden text-[9.5px] font-mono font-semibold ${
                    gitBadge === 'M' ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  {gitBadge === '??' ? 'U' : gitBadge}
                </span>
              )}
              <div className="hidden group-hover:flex items-center gap-0.5">
                {node.isDirectory && (
                  <button
                    type="button"
                    aria-label={`New file in ${node.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      startCreateIn('file', node.path);
                    }}
                    className="p-0.5 rounded hover:bg-nx-bg text-nx-subtle hover:text-nx-text"
                    title="New file here"
                  >
                    <FilePlus className="size-3" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Rename ${node.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenamingPath(node.path);
                    setRenameValue(node.path);
                  }}
                  className="p-0.5 rounded hover:bg-nx-bg text-nx-subtle hover:text-nx-text"
                  title="Rename (F2)"
                >
                  <Edit3 className="size-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${node.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    requestDelete(node.path, node.isDirectory);
                  }}
                  className="p-0.5 rounded hover:bg-nx-bg text-nx-subtle hover:text-red-400"
                  title="Delete"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            </div>
          </div>
          {node.isDirectory && isOpen && node.children && renderTreeNodes(node.children, depth + 1)}
        </div>
      );
    });
  };

  return (
    <>
      {activeTab === 'explorer' && (
        <div className="h-full flex flex-col">
          <div className="px-2.5 py-2 border-b border-nx-border flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold uppercase text-nx-subtle truncate">Explorer</span>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                aria-label="New File"
                onClick={() => startCreateIn('file')}
                className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
                title="New File"
              >
                <FilePlus className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="New Folder"
                onClick={() => startCreateIn('folder')}
                className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
                title="New Folder"
              >
                <FolderPlus className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="Expand All Folders"
                onClick={expandAll}
                className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
                title="Expand All"
              >
                <ChevronsUpDown className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="Collapse All Folders"
                onClick={collapseAll}
                className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
                title="Collapse All"
              >
                <ChevronsDownUp className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="Refresh Explorer"
                onClick={() => void onRefreshFiles()}
                className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
                title="Refresh Explorer"
              >
                <RefreshCw className="size-3.5" />
              </button>
            </div>
          </div>

          <div className="p-2 border-b border-nx-border">
            <div className="relative">
              <input
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Filter files..."
                className="w-full px-2 pr-6 py-1 rounded bg-nx-bg border border-nx-border text-[11px] text-nx-text focus:outline-none focus:border-nx-accent"
              />
              {fileFilter && (
                <button
                  type="button"
                  aria-label="Clear file filter"
                  onClick={() => setFileFilter('')}
                  className="absolute right-1.5 top-1.5 text-nx-subtle hover:text-nx-text"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          </div>

          {explorerError && (
            <div className="px-2.5 py-1.5 bg-red-500/10 border-b border-red-500/30 text-[11px] text-red-400 flex items-center justify-between gap-2">
              <span className="truncate">{explorerError}</span>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => setExplorerError('')}
                className="shrink-0"
              >
                <X className="size-3" />
              </button>
            </div>
          )}

          {creatingType && (
            <form onSubmit={handleCreate} className="p-2 border-b border-nx-border bg-nx-panel space-y-1.5">
              <div className="text-[10px] uppercase font-mono text-indigo-400">
                New {creatingType === 'file' ? 'File' : 'Folder'} Path
              </div>
              <input
                autoFocus
                value={newPath}
                onChange={(e) => setNewPath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setCreatingType(null);
                    setNewPath('');
                  }
                }}
                placeholder={creatingType === 'file' ? 'src/utils.js' : 'src/services'}
                className="w-full px-2 py-1 rounded bg-nx-bg border border-nx-accent text-xs font-mono text-nx-text focus:outline-none"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCreatingType(null);
                    setNewPath('');
                  }}
                  className="px-2 py-0.5 text-[11px] text-nx-muted hover:text-nx-text"
                >
                  Cancel
                </button>
                <button type="submit" className="px-2 py-0.5 rounded bg-nx-accent text-white text-[11px]">
                  Create
                </button>
              </div>
            </form>
          )}

          <div
            role="tree"
            className="flex-1 overflow-y-auto py-1"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleDropIntoFolder('');
            }}
          >
            {filteredTree.length === 0 ? (
              <div className="p-4 text-xs text-nx-subtle text-center space-y-2">
                <div>{fileFilter ? 'No matching files.' : 'No files in workspace.'}</div>
                {!fileFilter && (
                  <button
                    type="button"
                    onClick={() => startCreateIn('file')}
                    className="px-2.5 py-1 rounded bg-nx-accent text-white text-[11px]"
                  >
                    Create first file
                  </button>
                )}
              </div>
            ) : (
              renderTreeNodes(filteredTree)
            )}
          </div>
        </div>
      )}

      {activeTab === 'search' && (
        <div className="h-full flex flex-col">
          <div className="px-3 py-2 border-b border-nx-border text-[11px] font-semibold uppercase text-nx-subtle">
            Search Code
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!searchQuery.trim()) return;
              setSearching(true);
              try {
                const res = await apiRequest(
                  `/api/projects/${projectId}/files/search?q=${encodeURIComponent(searchQuery)}`,
                );
                setSearchResults(res.matches ?? []);
              } finally {
                setSearching(false);
              }
            }}
            className="p-2 border-b border-nx-border flex gap-1.5"
          >
            <input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search workspace text..."
              className="flex-1 min-w-0 px-2 py-1 rounded bg-nx-bg border border-nx-border text-xs font-mono focus:outline-none focus:border-nx-accent"
            />
            <button
              type="submit"
              aria-label="Run workspace search"
              className="px-2 py-1 rounded bg-nx-accent text-white text-xs shrink-0"
            >
              <Search className="size-3.5" />
            </button>
          </form>
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {searching && <div className="text-xs text-nx-subtle">Searching...</div>}
            {!searching && searchResults.length === 0 && (
              <div className="text-xs text-nx-subtle">Enter text to search across all project files.</div>
            )}
            {searchResults.map((m, i) => (
              <button
                key={`${m.path}-${m.line}-${i}`}
                type="button"
                onClick={() => onSelectFile(m.path, m.line)}
                className="w-full text-left p-2 rounded bg-nx-panel hover:bg-nx-elevated border border-nx-border"
              >
                <div className="text-[11px] font-mono text-indigo-400 flex justify-between gap-2 tabular-nums">
                  <span className="truncate">{m.path}</span>
                  <span className="shrink-0">:{m.line}</span>
                </div>
                <div className="text-[11px] font-mono text-nx-muted truncate mt-0.5">{m.preview}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'git' && (
        <div className="h-full flex flex-col overflow-y-auto">
          <div className="px-3 py-2 border-b border-nx-border flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase text-nx-subtle">Source Control</span>
            <button
              type="button"
              aria-label="Refresh Git status"
              onClick={() => void onRefreshGit()}
              className="p-1 rounded hover:bg-nx-elevated text-nx-muted"
            >
              <RefreshCw className="size-3.5" />
            </button>
          </div>
          <div className="p-2.5 space-y-3 text-xs">
            {gitFeedback && (
              <div className="p-2 rounded bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-[11px]">
                {gitFeedback}
              </div>
            )}

            <div>
              <div className="text-[10px] uppercase text-nx-subtle mb-1">Active Branch</div>
              <select
                aria-label="Active Git Branch"
                value={gitStatus?.branch ?? 'main'}
                onChange={async (e) => {
                  await apiRequest(`/api/projects/${projectId}/git/branches`, {
                    method: 'POST',
                    body: JSON.stringify({ name: e.target.value, create: false }),
                  });
                  await onRefreshGit();
                  await onRefreshFiles();
                }}
                className="w-full px-2 py-1 rounded bg-nx-bg border border-nx-border text-xs font-mono"
              >
                {gitBranches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newBranchName.trim()) return;
                  await apiRequest(`/api/projects/${projectId}/git/branches`, {
                    method: 'POST',
                    body: JSON.stringify({ name: newBranchName.trim(), create: true }),
                  });
                  setNewBranchName('');
                  await onRefreshGit();
                }}
                className="flex gap-1 mt-1.5"
              >
                <input
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="New branch..."
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-nx-bg border border-nx-border text-[11px] font-mono"
                />
                <button
                  type="submit"
                  aria-label="Create Git branch"
                  className="px-2 py-1 rounded border border-nx-border hover:bg-nx-elevated text-[11px] shrink-0"
                >
                  <GitBranch className="size-3" />
                </button>
              </form>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!commitMsg.trim()) return;
                const res = await apiRequest(`/api/projects/${projectId}/git/commit`, {
                  method: 'POST',
                  body: JSON.stringify({ message: commitMsg }),
                });
                setCommitMsg('');
                setGitFeedback(res.committed ? `Committed ${res.commitHash}` : res.message);
                await onRefreshGit();
              }}
              className="space-y-1.5"
            >
              <input
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                placeholder="Commit message..."
                className="w-full px-2 py-1.5 rounded bg-nx-bg border border-nx-border text-xs"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 tabular-nums"
              >
                <GitCommit className="size-3.5" /> Commit ({gitStatus?.changes?.length ?? 0})
              </button>
            </form>

            <div>
              <div className="text-[10px] uppercase text-nx-subtle mb-1">Changed Files</div>
              {(gitStatus?.changes ?? []).length === 0 ? (
                <div className="text-[11px] text-nx-subtle">Working tree clean.</div>
              ) : (
                <div className="space-y-1">
                  {gitStatus.changes.map((c: any) => (
                    <button
                      key={c.path}
                      type="button"
                      onClick={() => {
                        onSelectFile(c.path);
                        onShowDiffForFile(c.path);
                      }}
                      className="w-full flex items-center justify-between px-2 py-1 rounded bg-nx-panel hover:bg-nx-elevated text-[11px] font-mono"
                    >
                      <span className="truncate">{c.path}</span>
                      <span className="text-amber-400 shrink-0">{c.status}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="text-[10px] uppercase text-nx-subtle mb-1">Recent Commits</div>
              <div className="space-y-1.5">
                {(gitLog?.commits ?? []).slice(0, 8).map((c: any) => (
                  <div key={c.hash} className="p-2 rounded bg-nx-panel border border-nx-border space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono text-indigo-400">{c.shortHash}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDialog({
                            title: `Restore snapshot ${c.shortHash}?`,
                            description: `Workspace files will be restored to commit "${c.message}". Uncommitted edits will be overwritten.`,
                            confirmLabel: 'Restore Snapshot',
                            destructive: true,
                            onConfirm: async () => {
                              await apiRequest(`/api/projects/${projectId}/git/restore`, {
                                method: 'POST',
                                body: JSON.stringify({ commitHash: c.shortHash }),
                              });
                              setGitFeedback(`Restored snapshot ${c.shortHash}`);
                              await onRefreshFiles();
                              await onRefreshGit();
                            },
                          })
                        }
                        className="text-[10px] text-nx-muted hover:text-nx-text inline-flex items-center gap-0.5"
                      >
                        <RotateCcw className="size-3" /> Restore
                      </button>
                    </div>
                    <div className="text-[11px] text-nx-text truncate">{c.message}</div>
                    <div className="text-[10px] text-nx-subtle">{c.author}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'extensions' && (
        <div className="h-full flex flex-col overflow-y-auto">
          <div className="px-3 py-2 border-b border-nx-border text-[11px] font-semibold uppercase text-nx-subtle">
            IDE Capabilities & Prefs
          </div>
          <div className="p-3 space-y-3 text-xs">
            <div className="space-y-2 pb-3 border-b border-nx-border">
              <div className="text-[10px] uppercase text-nx-subtle">Editor Preferences</div>
              <label className="flex items-center justify-between">
                <span>Show Minimap</span>
                <input
                  type="checkbox"
                  checked={editorPrefs.minimap}
                  onChange={(e) => onChangeEditorPrefs({ ...editorPrefs, minimap: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between">
                <span>Word Wrap</span>
                <input
                  type="checkbox"
                  checked={editorPrefs.wordWrap}
                  onChange={(e) => onChangeEditorPrefs({ ...editorPrefs, wordWrap: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between">
                <span className="tabular-nums">Font Size ({editorPrefs.fontSize}px)</span>
                <input
                  type="range"
                  min={11}
                  max={18}
                  value={editorPrefs.fontSize}
                  onChange={(e) => onChangeEditorPrefs({ ...editorPrefs, fontSize: Number(e.target.value) })}
                  className="w-20"
                />
              </label>
            </div>
            {[
              { name: 'Yjs CRDT Multiplayer', desc: 'Live cursor & buffer sync', status: 'Active' },
              { name: 'Monaco Language Services', desc: 'TS/JS/JSON/CSS/HTML diagnostics', status: 'Active' },
              { name: 'NEXUS Tool Gateway', desc: 'Revision-checked AI file & git tools', status: 'Active' },
              { name: 'Hybrid Execution Bridge', desc: 'Sandbox, Docker & Local Agent', status: 'Active' },
            ].map((ext) => (
              <div key={ext.name} className="p-2.5 rounded bg-nx-panel border border-nx-border">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium inline-flex items-center gap-1.5 truncate">
                    <Puzzle className="size-3.5 text-indigo-400 shrink-0" /> {ext.name}
                  </span>
                  <span className="text-[10px] font-mono text-emerald-400 shrink-0">{ext.status}</span>
                </div>
                <p className="text-[11px] text-nx-subtle mt-1">{ext.desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'agents' && (
        <div className="h-full flex flex-col overflow-y-auto">
          <div className="px-3 py-2 border-b border-nx-border flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase text-nx-subtle">AI Agents</span>
            <button
              type="button"
              aria-label="Add Specialized Agent"
              onClick={() => setShowNewAgent((v) => !v)}
              className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
              title="Add Specialized Agent"
            >
              <Plus className="size-3.5" />
            </button>
          </div>

          {showNewAgent && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!agentName.trim()) return;
                const spec = models.find((m) => m.id === agentModel);
                await apiRequest(`/api/projects/${projectId}/agents`, {
                  method: 'POST',
                  body: JSON.stringify({
                    name: agentName.trim(),
                    specializedRole: agentRole,
                    provider: spec?.provider ?? 'nexus-builtin',
                    model: agentModel,
                  }),
                });
                setAgentName('');
                setShowNewAgent(false);
                await onRefreshAgents();
              }}
              className="p-2.5 border-b border-nx-border bg-nx-panel space-y-2 text-xs"
            >
              <input
                required
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                placeholder="e.g. SecurityAgent"
                className="w-full px-2 py-1 rounded bg-nx-bg border border-nx-border text-xs"
              />
              <select
                value={agentRole}
                onChange={(e) => setAgentRole(e.target.value)}
                className="w-full px-2 py-1 rounded bg-nx-bg border border-nx-border text-xs"
              >
                <option value="FRONTEND">Frontend Developer</option>
                <option value="BACKEND">Backend Developer</option>
                <option value="DATABASE">Database Engineer</option>
                <option value="TESTING">Testing Agent</option>
                <option value="CODE_REVIEWER">Code Reviewer</option>
                <option value="SECURITY">Security Reviewer</option>
                <option value="DOCUMENTATION">Documentation Agent</option>
              </select>
              <select
                value={agentModel}
                onChange={(e) => setAgentModel(e.target.value)}
                className="w-full px-2 py-1 rounded bg-nx-bg border border-nx-border text-xs"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </select>
              <button type="submit" className="w-full py-1 rounded bg-nx-accent text-white text-xs font-medium">
                Register Agent
              </button>
            </form>
          )}

          <div className="p-2.5 space-y-2">
            {agentFeedback && (
              <div className="px-2 py-1 rounded bg-indigo-500/10 border border-indigo-500/30 text-[11px] text-indigo-300">
                {agentFeedback}
              </div>
            )}
            {agents.map((a) => {
              const perms = a.config?.permissions ?? {};
              const isExpanded = editingAgentId === a.id;
              const togglePerm = async (key: string, nextVal: boolean) => {
                setAgentFeedback('');
                try {
                  await apiRequest(`/api/projects/${projectId}/agents/${a.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ permissions: { [key]: nextVal } }),
                  });
                  await onRefreshAgents();
                  setAgentFeedback(`Updated ${a.handle} permission: ${key}=${nextVal}`);
                } catch (err: any) {
                  setAgentFeedback(`Error: ${err.message}`);
                }
              };

              return (
                <div key={a.id} className="p-2.5 rounded bg-nx-panel border border-nx-border space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: a.avatarColor }} />
                      <span className="font-mono font-medium truncate">@{a.handle}</span>
                    </div>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-nx-bg text-nx-muted shrink-0">
                      {a.status}
                    </span>
                  </div>
                  <div className="text-[10px] text-nx-subtle flex items-center justify-between">
                    <span>
                      {a.category} {a.specializedRole ? `· ${a.specializedRole}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingAgentId(isExpanded ? null : a.id)}
                      className="text-indigo-400 hover:underline font-medium"
                    >
                      {isExpanded ? 'Hide Policy' : 'Permissions'}
                    </button>
                  </div>
                  <select
                    aria-label={`Model for ${a.handle}`}
                    value={a.config?.model ?? 'nexus-coder-v1'}
                    onChange={async (e) => {
                      const spec = models.find((m) => m.id === e.target.value);
                      setAgentFeedback('');
                      try {
                        await apiRequest(`/api/projects/${projectId}/agents/${a.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ provider: spec?.provider ?? 'nexus-builtin', model: e.target.value }),
                        });
                        await onRefreshAgents();
                      } catch (err: any) {
                        setAgentFeedback(`Error: ${err.message}`);
                      }
                    }}
                    className="w-full px-1.5 py-1 rounded bg-nx-bg border border-nx-border text-[11px] font-mono text-nx-muted"
                  >
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} {!m.configured ? '(key needed)' : ''}
                      </option>
                    ))}
                  </select>

                  {isExpanded && (
                    <div className="pt-2 mt-1 border-t border-nx-border space-y-1.5 text-[11px]">
                      <div className="text-[10px] uppercase font-mono text-nx-subtle">Tool Permissions</div>
                      {(
                        [
                          ['readFiles', 'Read Files'],
                          ['editFiles', 'Patch / Edit Files'],
                          ['deleteFiles', 'Delete Files'],
                          ['executeCommands', 'Execute Commands'],
                          ['commitChanges', 'Git Commit'],
                          ['delegateTasks', 'Delegate to Agents'],
                        ] as Array<[string, string]>
                      ).map(([key, label]) => (
                        <label key={key} className="flex items-center justify-between text-nx-muted">
                          <span>{label}</span>
                          <input
                            type="checkbox"
                            checked={Boolean(perms[key])}
                            onChange={(e) => void togglePerm(key, e.target.checked)}
                          />
                        </label>
                      ))}
                      <div className="pt-1 text-[10px] text-nx-subtle font-mono">
                        Approval gates: {(perms.requireApprovalFor ?? []).join(', ') || 'none'}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'tasks' && (
        <div className="h-full flex flex-col overflow-y-auto">
          <div className="px-3 py-2 border-b border-nx-border text-[11px] font-semibold uppercase text-nx-subtle">
            Shared Tasks & Delegation
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!taskTitle.trim()) return;
              await apiRequest(`/api/projects/${projectId}/tasks`, {
                method: 'POST',
                body: JSON.stringify({
                  title: taskTitle.trim(),
                  description: taskDesc.trim(),
                  assigneeAgentId: taskAssigneeAgent || undefined,
                  autoRunAgent: Boolean(taskAssigneeAgent && taskAutoRun),
                  targetFiles: activeFilePath ? [activeFilePath] : [],
                }),
              });
              setTaskTitle('');
              setTaskDesc('');
              await onRefreshTasks();
            }}
            className="p-2.5 border-b border-nx-border space-y-2 text-xs"
          >
            <input
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Task title..."
              className="w-full px-2 py-1 rounded bg-nx-bg border border-nx-border text-xs"
            />
            <textarea
              rows={2}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              placeholder="Instructions or target files..."
              className="w-full px-2 py-1 rounded bg-nx-bg border border-nx-border text-xs"
            />
            <select
              value={taskAssigneeAgent}
              onChange={(e) => setTaskAssigneeAgent(e.target.value)}
              className="w-full px-2 py-1 rounded bg-nx-bg border border-nx-border text-[11px]"
            >
              <option value="">Unassigned (Human Team)</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  Delegate to @{a.handle}
                </option>
              ))}
            </select>
            {taskAssigneeAgent && (
              <label className="flex items-center gap-1.5 text-[11px] text-nx-muted">
                <input
                  type="checkbox"
                  checked={taskAutoRun}
                  onChange={(e) => setTaskAutoRun(e.target.checked)}
                />
                Auto-run assigned AI agent
              </label>
            )}
            <button type="submit" className="w-full py-1.5 rounded bg-nx-accent text-white text-xs font-medium">
              Create & Delegate
            </button>
          </form>
          <div className="p-2.5 space-y-2">
            {tasks.map((t) => {
              const agent = agents.find((a) => a.id === t.assigneeAgentId);
              const member = members.find((m) => m.userId === t.assigneeUserId);
              return (
                <div key={t.id} className="p-2.5 rounded bg-nx-panel border border-nx-border space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium leading-snug">{t.title}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const order = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
                        const next = order[(order.indexOf(t.status) + 1) % order.length];
                        await apiRequest(`/api/projects/${projectId}/tasks/${t.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: next }),
                        });
                        await onRefreshTasks();
                      }}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-nx-bg border border-nx-border hover:border-nx-accent shrink-0"
                      title="Click to advance status"
                    >
                      {t.status}
                    </button>
                  </div>
                  {t.description && <p className="text-[11px] text-nx-muted">{t.description}</p>}
                  <div className="text-[10px] text-nx-subtle flex items-center justify-between">
                    <span>{agent ? `@${agent.handle}` : member ? member.name : 'Unassigned'}</span>
                    <span className="font-mono">{t.priority}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="h-full flex flex-col p-3 space-y-2 text-xs">
          <div className="text-[11px] font-semibold uppercase text-nx-subtle mb-1">
            Project Management
          </div>
          {[
            { to: `/workspace/${projectId}/settings`, icon: Settings, label: 'Project Settings & Devices' },
            { to: `/workspace/${projectId}/members`, icon: Users, label: 'Members & RBAC Roles' },
            { to: `/workspace/${projectId}/activity`, icon: Bot, label: 'Activity & Audit Log' },
            { to: `/workspace/${projectId}/history`, icon: History, label: 'Version & Git History' },
          ].map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="flex items-center gap-2 px-3 py-2 rounded bg-nx-panel border border-nx-border hover:border-nx-accent text-nx-text"
            >
              <link.icon className="size-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">{link.label}</span>
            </Link>
          ))}
        </div>
      )}

      {/* Explorer Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{
            top: Math.min(contextMenu.y, window.innerHeight - 240),
            left: Math.min(contextMenu.x, window.innerWidth - 200),
          }}
          className="fixed z-50 w-48 rounded-md border border-nx-border bg-nx-chrome py-1 shadow-2xl text-xs"
          role="menu"
        >
          {contextMenu.node.isDirectory ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => startCreateIn('file', contextMenu.node.path)}
                className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated flex items-center gap-2"
              >
                <FilePlus className="size-3.5 text-indigo-400" /> New File Here
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => startCreateIn('folder', contextMenu.node.path)}
                className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated flex items-center gap-2"
              >
                <FolderPlus className="size-3.5 text-indigo-400" /> New Folder Here
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => onOpenInSplit(contextMenu.node.path)}
                className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated flex items-center gap-2"
              >
                <Columns className="size-3.5 text-indigo-400" /> Open to the Side
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleDuplicate(contextMenu.node)}
                className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated flex items-center gap-2"
              >
                <Copy className="size-3.5 text-nx-muted" /> Duplicate File
              </button>
            </>
          )}
          <div className="my-1 border-t border-nx-border" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setRenamingPath(contextMenu.node.path);
              setRenameValue(contextMenu.node.path);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated flex items-center gap-2"
          >
            <Edit3 className="size-3.5 text-nx-muted" /> Rename
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => navigator.clipboard?.writeText(contextMenu.node.path)}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated flex items-center gap-2"
          >
            <Copy className="size-3.5 text-nx-muted" /> Copy Relative Path
          </button>
          <div className="my-1 border-t border-nx-border" />
          <button
            type="button"
            role="menuitem"
            onClick={() => requestDelete(contextMenu.node.path, contextMenu.node.isDirectory)}
            className="w-full px-3 py-1.5 text-left hover:bg-red-500/15 text-red-400 flex items-center gap-2"
          >
            <Trash2 className="size-3.5" /> Delete
          </button>
        </div>
      )}

      <ConfirmAlertDialog
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title ?? ''}
        description={confirmDialog?.description ?? ''}
        confirmLabel={confirmDialog?.confirmLabel ?? 'Confirm'}
        destructive={confirmDialog?.destructive}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={async () => {
          const fn = confirmDialog?.onConfirm;
          setConfirmDialog(null);
          if (fn) await fn();
        }}
      />
    </>
  );
}
