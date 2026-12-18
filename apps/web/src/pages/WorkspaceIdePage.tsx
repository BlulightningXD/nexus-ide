import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Columns,
  Command,
  Copy,
  FileCode,
  FileJson,
  FilePlus,
  Files,
  FileText,
  GitBranch,
  GitCompare,
  Keyboard,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Play,
  Puzzle,
  Rocket,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  UserPlus,
  Users,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { NexusLogo } from '../components/NexusLogo';
import {
  CollaborativeEditorHandle,
  CollaborativeMonacoEditor,
} from '../components/ide/CollaborativeMonacoEditor';
import { IntegratedTerminal } from '../components/ide/IntegratedTerminal';
import { FileNode, LeftSidebarPanels, LeftTab } from '../components/ide/LeftSidebarPanels';
import { RightSidebarPanels, RightTab } from '../components/ide/RightSidebarPanels';
import {
  CommandPalette,
  ConfirmAlertDialog,
  KeyboardShortcutsModal,
  PaletteCommand,
} from '../components/ide/CommandPalette';
import { apiRequest, getRealtimeBaseUrl, getStoredToken } from '../lib/api';
import { useAuthStore } from '../store/auth';

interface OpenTab {
  path: string;
  language: string;
  content: string;
  savedContent: string;
  revision: number;
  dirty: boolean;
  pinned?: boolean;
}

type BottomTab = 'terminal' | 'problems' | 'output' | 'debug' | 'tests' | 'activity';

function TabFileIcon({ path }: { path: string }) {
  const lower = path.toLowerCase();
  if (lower.endsWith('.json')) return <FileJson className="size-3 text-amber-400 shrink-0" />;
  if (lower.endsWith('.md') || lower.endsWith('.txt')) return <FileText className="size-3 text-nx-muted shrink-0" />;
  return <FileCode className="size-3 text-indigo-400 shrink-0" />;
}

export function WorkspaceIdePage() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const { user, theme, setTheme } = useAuthStore();

  const [project, setProject] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Viewport & Resizable Layout state
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  );
  const isCompactViewport = viewportWidth < 1024;

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bottomMaximized, setBottomMaximized] = useState(false);

  const [leftWidth, setLeftWidth] = useState(232);
  const [rightWidth, setRightWidth] = useState(336);
  const [bottomHeight, setBottomHeight] = useState(224);

  const [leftTab, setLeftTab] = useState<LeftTab>('explorer');
  const [rightTab, setRightTab] = useState<RightTab>('personal');
  const [bottomTab, setBottomTab] = useState<BottomTab>('terminal');

  // Editor & Tab state
  const [fileTree, setFileTree] = useState<FileNode[]>([]);
  const [flatFiles, setFlatFiles] = useState<Array<{ path: string; isDirectory: boolean; revision: number }>>([]);
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [splitFilePath, setSplitFilePath] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [collabStatus, setCollabStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [selectedCode, setSelectedCode] = useState<{ path: string; code: string } | null>(null);
  const [cursorPos, setCursorPos] = useState<{ line: number; column: number; selectedChars: number }>({
    line: 1,
    column: 1,
    selectedChars: 0,
  });
  const [targetLine, setTargetLine] = useState<{ line: number; seq: number } | null>(null);
  const [diagnostics, setDiagnostics] = useState<
    Array<{ path: string; line: number; message: string; severity: string }>
  >([]);
  const [editorPrefs, setEditorPrefs] = useState({
    minimap: typeof window !== 'undefined' ? window.innerWidth >= 1280 : true,
    wordWrap: false,
    fontSize: 13,
  });
  const [saveToast, setSaveToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const [dragTabPath, setDragTabPath] = useState<string | null>(null);
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; path: string } | null>(null);
  const [dirtyClosePath, setDirtyClosePath] = useState<string | null>(null);
  const [createFileSignal, setCreateFileSignal] = useState(0);

  const editorHandleRef = useRef<CollaborativeEditorHandle | null>(null);
  const tabBarRef = useRef<HTMLDivElement | null>(null);

  // Command Palette & Modals
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<'commands' | 'files'>('commands');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // Domain state
  const [gitStatus, setGitStatus] = useState<any>(null);
  const [gitLog, setGitLog] = useState<any>(null);
  const [gitBranches, setGitBranches] = useState<Array<{ name: string; current: boolean }>>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [conversations, setConversations] = useState<any[]>([]);
  const [agentRuns, setAgentRuns] = useState<any[]>([]);
  const [toolInvocations, setToolInvocations] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [executions, setExecutions] = useState<any[]>([]);
  const [outputLines, setOutputLines] = useState<string[]>(['[NEXUS] IDE Workspace initialized.']);
  const [testResult, setTestResult] = useState<any>(null);
  const [externalTermChunk, setExternalTermChunk] = useState<{ seq: number; text: string } | null>(null);

  // Realtime state
  const [onlineUsers, setOnlineUsers] = useState<any[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [incomingChatSignal, setIncomingChatSignal] = useState(0);
  const eventsWsRef = useRef<WebSocket | null>(null);
  const activeFileRef = useRef<string | null>(null);
  activeFileRef.current = activeFilePath;

  // Modals
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('DEVELOPER');
  const [inviteFeedback, setInviteFeedback] = useState('');
  const [showDeploy, setShowDeploy] = useState(false);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!tabContextMenu) return;
    const close = () => setTabContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [tabContextMenu]);

  const showToast = useCallback((text: string, isError = false) => {
    setSaveToast({ text, isError });
    window.setTimeout(() => setSaveToast(null), 2600);
  }, []);

  const appendOutput = useCallback((line: string) => {
    setOutputLines((prev) => [...prev.slice(-150), `[${new Date().toLocaleTimeString()}] ${line}`]);
  }, []);

  const toggleLeftSidebar = useCallback(
    (force?: boolean) => {
      setLeftOpen((prev) => {
        const next = force !== undefined ? force : !prev;
        if (next && isCompactViewport) setRightOpen(false);
        return next;
      });
    },
    [isCompactViewport],
  );

  const toggleRightSidebar = useCallback(
    (force?: boolean) => {
      setRightOpen((prev) => {
        const next = force !== undefined ? force : !prev;
        if (next && isCompactViewport) setLeftOpen(false);
        return next;
      });
    },
    [isCompactViewport],
  );

  // Drag-resize helper
  const startResize = (axis: 'left' | 'right' | 'bottom', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = leftWidth;
    const origRight = rightWidth;
    const origBottom = bottomHeight;

    document.body.style.cursor = axis === 'bottom' ? 'row-resize' : 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: MouseEvent) => {
      if (axis === 'left') {
        setLeftWidth(Math.max(180, Math.min(420, origLeft + (ev.clientX - startX))));
      } else if (axis === 'right') {
        setRightWidth(Math.max(260, Math.min(520, origRight - (ev.clientX - startX))));
      } else {
        setBottomMaximized(false);
        setBottomHeight(Math.max(130, Math.min(540, origBottom - (ev.clientY - startY))));
      }
    };

    const onUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const refreshFiles = useCallback(async () => {
    const res = await apiRequest(`/api/projects/${projectId}/files`);
    setFileTree(res.tree ?? []);
    setFlatFiles(res.flat ?? []);
    return res.flat ?? [];
  }, [projectId]);

  const refreshGit = useCallback(async () => {
    try {
      const [st, lg, br] = await Promise.all([
        apiRequest(`/api/projects/${projectId}/git/status`),
        apiRequest(`/api/projects/${projectId}/git/log`),
        apiRequest(`/api/projects/${projectId}/git/branches`),
      ]);
      setGitStatus(st);
      setGitLog(lg);
      setGitBranches(br.branches ?? []);
    } catch {
      // git optional
    }
  }, [projectId]);

  const refreshAgents = useCallback(async () => {
    const [ag, md] = await Promise.all([
      apiRequest(`/api/projects/${projectId}/agents`),
      apiRequest('/api/providers/models'),
    ]);
    setAgents(ag ?? []);
    setModels(md.models ?? []);
  }, [projectId]);

  const refreshTasks = useCallback(async () => {
    const list = await apiRequest(`/api/projects/${projectId}/tasks`);
    setTasks(list ?? []);
  }, [projectId]);

  const refreshConversations = useCallback(async () => {
    const list = await apiRequest(`/api/projects/${projectId}/conversations`);
    setConversations(list ?? []);
  }, [projectId]);

  const refreshRunsAndApprovals = useCallback(async () => {
    const [r, a, ex] = await Promise.all([
      apiRequest(`/api/projects/${projectId}/agents/runs`),
      apiRequest(`/api/projects/${projectId}/approvals`),
      apiRequest(`/api/projects/${projectId}/executions`),
    ]);
    setAgentRuns(r.runs ?? []);
    setToolInvocations(r.invocations ?? []);
    setApprovals(a ?? []);
    setExecutions(ex.history ?? []);
  }, [projectId]);

  const openFile = useCallback(
    async (filePath: string, line?: number) => {
      const existing = openTabs.find((t) => t.path === filePath);
      if (existing) {
        setActiveFilePath(filePath);
        if (line) setTargetLine({ line, seq: Date.now() });
        if (eventsWsRef.current?.readyState === WebSocket.OPEN) {
          eventsWsRef.current.send(JSON.stringify({ type: 'presence.active_file', path: filePath }));
        }
        return;
      }
      try {
        const data = await apiRequest(
          `/api/projects/${projectId}/files/content?path=${encodeURIComponent(filePath)}`,
        );
        const tab: OpenTab = {
          path: data.path,
          language: data.language || 'plaintext',
          content: data.content,
          savedContent: data.content,
          revision: data.revision,
          dirty: false,
        };
        setOpenTabs((prev) => [...prev, tab]);
        setActiveFilePath(data.path);
        if (line) setTargetLine({ line, seq: Date.now() });
        if (eventsWsRef.current?.readyState === WebSocket.OPEN) {
          eventsWsRef.current.send(JSON.stringify({ type: 'presence.active_file', path: data.path }));
        }
      } catch (err: any) {
        appendOutput(`Failed to open ${filePath}: ${err.message}`);
      }
    },
    [projectId, openTabs, appendOutput],
  );

  const openInSplit = useCallback(
    async (filePath: string) => {
      await openFile(filePath);
      setSplitFilePath(filePath);
    },
    [openFile],
  );

  // Initial Workspace Load
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      setLoading(true);
      setError('');
      try {
        const proj = await apiRequest(`/api/projects/${projectId}`);
        if (!mounted) return;
        setProject(proj);
        setOnlineUsers(proj.onlineUsers ?? []);

        const [flat] = await Promise.all([
          refreshFiles(),
          refreshGit(),
          refreshAgents(),
          refreshTasks(),
          refreshConversations(),
          refreshRunsAndApprovals(),
          apiRequest(`/api/projects/${projectId}/devices`)
            .then((d) => setDevices(d.devices ?? []))
            .catch(() => {}),
        ]);

        const preferred =
          flat.find((f: any) => !f.isDirectory && f.path.startsWith('src/')) ??
          flat.find((f: any) => !f.isDirectory);
        if (preferred && mounted) {
          const data = await apiRequest(
            `/api/projects/${projectId}/files/content?path=${encodeURIComponent(preferred.path)}`,
          );
          if (mounted) {
            setOpenTabs([
              {
                path: data.path,
                language: data.language || 'plaintext',
                content: data.content,
                savedContent: data.content,
                revision: data.revision,
                dirty: false,
              },
            ]);
            setActiveFilePath(data.path);
          }
        }
      } catch (err: any) {
        if (mounted) setError(err.message || 'Unable to load workspace');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void init();
    return () => {
      mounted = false;
    };
  }, [projectId]);

  // Live Project Events & Presence WebSocket
  useEffect(() => {
    const token = getStoredToken();
    if (!token || !projectId) return;

    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const ws = new WebSocket(
        `${getRealtimeBaseUrl()}/events/${projectId}?token=${encodeURIComponent(token)}`,
      );
      eventsWsRef.current = ws;

      ws.onopen = () => {
        if (activeFileRef.current) {
          ws.send(JSON.stringify({ type: 'presence.active_file', path: activeFileRef.current }));
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'presence.update') {
            setOnlineUsers(msg.users ?? []);
          } else if (msg.type === 'project.event') {
            const pe = msg.event;
            if (pe.type === 'chat.message.created' || pe.type === 'chat.message.mentioned') {
              setIncomingChatSignal((s) => s + 1);
            } else if (pe.type === 'chat.typing') {
              const name = pe.payload?.name;
              if (name && name !== user?.name) {
                setTypingUsers((prev) =>
                  pe.payload.isTyping
                    ? Array.from(new Set([...prev, name]))
                    : prev.filter((n) => n !== name),
                );
              }
            } else if (
              pe.type === 'file.created' ||
              pe.type === 'file.deleted' ||
              pe.type === 'file.renamed' ||
              pe.type === 'file.updated'
            ) {
              void refreshFiles();
              void refreshGit();
              const updatedPath = pe.payload?.path;
              const updatedRev = pe.payload?.revision;
              if (pe.type === 'file.updated' && typeof updatedPath === 'string') {
                void apiRequest(
                  `/api/projects/${projectId}/files/content?path=${encodeURIComponent(updatedPath)}`,
                )
                  .then((latest) => {
                    setOpenTabs((prev) =>
                      prev.map((t) =>
                        t.path === updatedPath &&
                        (typeof updatedRev !== 'number' || latest.revision >= t.revision)
                          ? {
                              ...t,
                              content: latest.content,
                              savedContent: latest.content,
                              revision: latest.revision,
                              dirty: false,
                            }
                          : t,
                      ),
                    );
                  })
                  .catch(() => {});
              }
              appendOutput(`${pe.type}: ${pe.payload?.path ?? pe.payload?.toPath ?? ''}`);
            } else if (
              pe.type === 'agent.started' ||
              pe.type === 'agent.progress' ||
              pe.type === 'agent.tool.called' ||
              pe.type === 'agent.approval.requested' ||
              pe.type === 'agent.completed' ||
              pe.type === 'agent.failed'
            ) {
              void refreshAgents();
              void refreshRunsAndApprovals();
              if (pe.type === 'agent.approval.requested') {
                setBottomOpen(true);
                setBottomTab('activity');
              }
              appendOutput(`${pe.type}: ${pe.payload?.step ?? pe.payload?.toolName ?? pe.payload?.status ?? ''}`);
            } else if (pe.type === 'execution.output' && pe.payload?.chunk) {
              setExternalTermChunk({ seq: Date.now(), text: pe.payload.chunk });
            } else if (pe.type === 'task.created' || pe.type === 'task.assigned' || pe.type === 'task.completed') {
              void refreshTasks();
            }
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      eventsWsRef.current?.close();
    };
  }, [projectId, user?.name]);

  useEffect(() => {
    if (eventsWsRef.current?.readyState === WebSocket.OPEN) {
      eventsWsRef.current.send(
        JSON.stringify({ type: 'presence.active_file', path: activeFilePath }),
      );
    }
  }, [activeFilePath]);

  const activeTabObj = openTabs.find((t) => t.path === activeFilePath) ?? null;
  const splitTabObj = openTabs.find((t) => t.path === splitFilePath) ?? null;

  const handleSaveFile = useCallback(
    async (targetPath: string, contentToSave?: string) => {
      const tab = openTabs.find((t) => t.path === targetPath);
      if (!tab) return;
      const content = contentToSave ?? tab.content;
      try {
        const res = await apiRequest(`/api/projects/${projectId}/files/content`, {
          method: 'PUT',
          body: JSON.stringify({
            path: tab.path,
            content,
            baseRevision: tab.revision,
            summary: `Saved ${tab.path}`,
          }),
        });
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.path === tab.path
              ? { ...t, content, savedContent: content, revision: res.newRevision, dirty: false }
              : t,
          ),
        );
        showToast(`Saved ${tab.path} (r${res.newRevision})`);
        await refreshGit();
      } catch (err: any) {
        showToast(`Conflict/Error: ${err.message}`, true);
        appendOutput(`Save error on ${tab.path}: ${err.message}`);
      }
    },
    [openTabs, projectId, refreshGit, showToast, appendOutput],
  );

  const handleSaveAll = useCallback(async () => {
    const dirtyTabs = openTabs.filter((t) => t.dirty);
    for (const t of dirtyTabs) {
      await handleSaveFile(t.path);
    }
    if (dirtyTabs.length === 0) showToast('All files already saved');
  }, [openTabs, handleSaveFile, showToast]);

  const forceCloseTab = useCallback(
    (path: string) => {
      setOpenTabs((prev) => {
        const idx = prev.findIndex((t) => t.path === path);
        const next = prev.filter((t) => t.path !== path);
        if (activeFilePath === path) {
          const fallback = next[Math.min(idx, next.length - 1)] ?? null;
          setActiveFilePath(fallback?.path ?? null);
        }
        if (splitFilePath === path) setSplitFilePath(null);
        return next;
      });
    },
    [activeFilePath, splitFilePath],
  );

  const requestCloseTab = useCallback(
    (path: string) => {
      const tab = openTabs.find((t) => t.path === path);
      if (!tab) return;
      if (tab.dirty) {
        setDirtyClosePath(path);
        return;
      }
      forceCloseTab(path);
    },
    [openTabs, forceCloseTab],
  );

  const togglePinTab = (path: string) => {
    setOpenTabs((prev) => {
      const updated = prev.map((t) => (t.path === path ? { ...t, pinned: !t.pinned } : t));
      return [...updated.filter((t) => t.pinned), ...updated.filter((t) => !t.pinned)];
    });
  };

  const reorderTabs = (fromPath: string, toPath: string) => {
    if (fromPath === toPath) return;
    setOpenTabs((prev) => {
      const fromIdx = prev.findIndex((t) => t.path === fromPath);
      const toIdx = prev.findIndex((t) => t.path === toPath);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const handleRunApplication = useCallback(async () => {
    setBottomOpen(true);
    setBottomTab('terminal');
    appendOutput('Executing project start command...');
    const res = await apiRequest(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      body: JSON.stringify({ command: 'npm start' }),
    });
    setExternalTermChunk({
      seq: Date.now(),
      text: `\r\n$ npm start\r\n${res.output}\r\n[exit ${res.exitCode}]\r\n`,
    });
    await refreshRunsAndApprovals();
  }, [projectId, appendOutput, refreshRunsAndApprovals]);

  const handleRunTests = useCallback(async () => {
    setBottomOpen(true);
    setBottomTab('tests');
    const res = await apiRequest(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      body: JSON.stringify({ command: 'npm test' }),
    });
    setTestResult(res);
    await refreshRunsAndApprovals();
  }, [projectId, refreshRunsAndApprovals]);

  const handleResolveApproval = async (approvalId: string, approved: boolean) => {
    await apiRequest(`/api/projects/${projectId}/approvals/${approvalId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ approved }),
    });
    await Promise.all([
      refreshRunsAndApprovals(),
      refreshAgents(),
      refreshFiles(),
      refreshGit(),
    ]);
    showToast(approved ? 'Approval executed' : 'Approval rejected');
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteFeedback('');
    try {
      await apiRequest(`/api/projects/${projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setInviteFeedback(`Invited ${inviteEmail} as ${inviteRole}`);
      setInviteEmail('');
      const updated = await apiRequest(`/api/projects/${projectId}`);
      setProject(updated);
    } catch (err: any) {
      setInviteFeedback(`Error: ${err.message}`);
    }
  };

  // Global IDE Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteMode('commands');
        setPaletteOpen((v) => !v);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPaletteMode('commands');
        setPaletteOpen(true);
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPaletteMode('files');
        setPaletteOpen(true);
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleLeftSidebar();
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        toggleRightSidebar();
      } else if (mod && e.key === '`') {
        e.preventDefault();
        setBottomOpen((v) => !v);
        setBottomTab('terminal');
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        if (splitFilePath) setSplitFilePath(null);
        else if (activeTabObj) {
          const other = openTabs.find((t) => t.path !== activeFilePath) ?? activeTabObj;
          setSplitFilePath(other.path);
        }
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setLeftTab('search');
        toggleLeftSidebar(true);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveAll();
      } else if (e.shiftKey && e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        editorHandleRef.current?.formatDocument();
      } else if (e.altKey && e.key.toLowerCase() === 'w' && activeFilePath) {
        e.preventDefault();
        requestCloseTab(activeFilePath);
      } else if (mod && e.key === '/') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    toggleLeftSidebar,
    toggleRightSidebar,
    splitFilePath,
    activeTabObj,
    openTabs,
    activeFilePath,
    handleSaveAll,
    requestCloseTab,
  ]);

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      {
        id: 'file.new',
        category: 'File',
        label: 'New File in Explorer',
        action: () => {
          setLeftTab('explorer');
          toggleLeftSidebar(true);
          setCreateFileSignal((n) => n + 1);
        },
      },
      {
        id: 'file.save',
        category: 'File',
        label: 'Save Active File',
        shortcut: 'Ctrl+S',
        action: () => {
          if (activeFilePath) void handleSaveFile(activeFilePath);
        },
      },
      {
        id: 'file.saveAll',
        category: 'File',
        label: 'Save All Unsaved Files',
        shortcut: 'Ctrl+Shift+S',
        action: () => void handleSaveAll(),
      },
      {
        id: 'editor.format',
        category: 'Editor',
        label: 'Format Document',
        shortcut: 'Shift+Alt+F',
        action: () => editorHandleRef.current?.formatDocument(),
      },
      {
        id: 'editor.find',
        category: 'Editor',
        label: 'Find and Replace in File',
        shortcut: 'Ctrl+H',
        action: () => editorHandleRef.current?.openFindReplace(),
      },
      {
        id: 'editor.split',
        category: 'Editor',
        label: splitFilePath ? 'Close Split Editor' : 'Open Split Editor',
        shortcut: 'Ctrl+\\',
        action: () => {
          if (splitFilePath) setSplitFilePath(null);
          else if (activeTabObj) {
            const other = openTabs.find((t) => t.path !== activeFilePath) ?? activeTabObj;
            setSplitFilePath(other.path);
          }
        },
      },
      {
        id: 'editor.diff',
        category: 'Editor',
        label: showDiff ? 'Exit Diff View' : 'Open Diff View',
        action: () => setShowDiff((v) => !v),
      },
      {
        id: 'editor.wrap',
        category: 'Editor',
        label: 'Toggle Word Wrap',
        action: () => setEditorPrefs((p) => ({ ...p, wordWrap: !p.wordWrap })),
      },
      {
        id: 'editor.minimap',
        category: 'Editor',
        label: 'Toggle Editor Minimap',
        action: () => setEditorPrefs((p) => ({ ...p, minimap: !p.minimap })),
      },
      {
        id: 'view.left',
        category: 'View',
        label: 'Toggle Left Sidebar',
        shortcut: 'Ctrl+B',
        action: () => toggleLeftSidebar(),
      },
      {
        id: 'view.right',
        category: 'View',
        label: 'Toggle AI & Chat Sidebar',
        shortcut: 'Ctrl+L',
        action: () => toggleRightSidebar(),
      },
      {
        id: 'view.terminal',
        category: 'View',
        label: 'Toggle Integrated Terminal',
        shortcut: 'Ctrl+`',
        action: () => {
          setBottomOpen((v) => !v);
          setBottomTab('terminal');
        },
      },
      {
        id: 'view.search',
        category: 'Search',
        label: 'Search Across Project',
        shortcut: 'Ctrl+Shift+F',
        action: () => {
          setLeftTab('search');
          toggleLeftSidebar(true);
        },
      },
      {
        id: 'run.app',
        category: 'Run',
        label: 'Run Application (npm start)',
        action: () => void handleRunApplication(),
      },
      {
        id: 'run.tests',
        category: 'Run',
        label: 'Run Project Tests (npm test)',
        action: () => void handleRunTests(),
      },
      {
        id: 'ai.personal',
        category: 'AI',
        label: 'Focus Personal AI Assistant',
        action: () => {
          setRightTab('personal');
          toggleRightSidebar(true);
        },
      },
      {
        id: 'ai.shared',
        category: 'AI',
        label: 'Focus Shared Project AI',
        action: () => {
          setRightTab('shared');
          toggleRightSidebar(true);
        },
      },
      {
        id: 'ai.chat',
        category: 'Collaboration',
        label: 'Focus Group Chat',
        action: () => {
          setRightTab('chat');
          toggleRightSidebar(true);
        },
      },
      {
        id: 'theme.toggle',
        category: 'Appearance',
        label: `Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Theme`,
        action: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'tabs.closeActive',
        category: 'Tabs',
        label: 'Close Active Tab',
        shortcut: 'Alt+W',
        action: () => {
          if (activeFilePath) requestCloseTab(activeFilePath);
        },
      },
      {
        id: 'tabs.closeAll',
        category: 'Tabs',
        label: 'Close All Open Tabs',
        action: () => {
          setOpenTabs([]);
          setActiveFilePath(null);
          setSplitFilePath(null);
        },
      },
      {
        id: 'help.shortcuts',
        category: 'Help',
        label: 'Show Keyboard Shortcuts Reference',
        shortcut: 'Ctrl+/',
        action: () => setShortcutsOpen(true),
      },
    ],
    [
      activeFilePath,
      activeTabObj,
      handleRunApplication,
      handleRunTests,
      handleSaveAll,
      handleSaveFile,
      openTabs,
      requestCloseTab,
      setTheme,
      showDiff,
      splitFilePath,
      theme,
      toggleLeftSidebar,
      toggleRightSidebar,
    ],
  );

  const pendingApprovals = approvals.filter((a) => a.status === 'PENDING');
  const activeAgentsCount = agents.filter((a) => a.status && a.status !== 'IDLE').length;
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity !== 'error').length;

  if (loading) {
    return (
      <div className="h-dvh w-screen bg-nx-bg flex flex-col">
        <div className="h-11 border-b border-nx-border bg-nx-chrome px-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="size-6 rounded bg-nx-elevated animate-pulse" />
            <div className="w-36 h-3.5 rounded bg-nx-elevated animate-pulse" />
          </div>
          <div className="w-48 h-6 rounded bg-nx-elevated animate-pulse" />
        </div>
        <div className="flex-1 flex">
          <div className="w-60 border-r border-nx-border bg-nx-chrome p-3 space-y-2.5">
            <div className="w-24 h-3 rounded bg-nx-elevated animate-pulse" />
            <div className="w-full h-6 rounded bg-nx-panel animate-pulse" />
            <div className="w-4/5 h-3.5 rounded bg-nx-panel animate-pulse" />
            <div className="w-3/5 h-3.5 rounded bg-nx-panel animate-pulse" />
          </div>
          <div className="flex-1 bg-nx-bg p-6 space-y-3">
            <div className="w-1/3 h-4 rounded bg-nx-panel animate-pulse" />
            <div className="w-2/3 h-3 rounded bg-nx-panel animate-pulse" />
            <div className="w-1/2 h-3 rounded bg-nx-panel animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="h-dvh bg-nx-bg text-nx-text flex flex-col items-center justify-center gap-3 p-6">
        <AlertTriangle className="size-8 text-amber-400" />
        <div className="text-sm font-medium">{error || 'Workspace unavailable'}</div>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="px-3.5 py-1.5 rounded bg-nx-accent text-white text-xs"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="h-dvh w-screen overflow-hidden bg-nx-bg text-nx-text flex flex-col">
      {/* ==================== TOP NAVIGATION ==================== */}
      <header className="h-11 shrink-0 border-b border-nx-border bg-nx-chrome px-2.5 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link to="/dashboard" title="Back to Dashboard" aria-label="Back to Dashboard">
            <NexusLogo compact />
          </Link>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-semibold text-nx-text truncate max-w-[150px] lg:max-w-[200px]">
              {project.name}
            </span>
            <button
              type="button"
              onClick={() => {
                setLeftTab('git');
                toggleLeftSidebar(true);
              }}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-nx-panel border border-nx-border hover:border-nx-accent font-mono text-[10.5px] text-nx-muted shrink-0"
              title="Open Source Control"
            >
              <GitBranch className="size-3 text-indigo-400" />
              <span>{gitStatus?.branch ?? project.defaultBranch}</span>
            </button>
            <span
              className={`hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] border shrink-0 ${
                collabStatus === 'connected'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${
                  collabStatus === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {collabStatus === 'connected' ? 'CRDT Live' : collabStatus}
            </span>
          </div>
        </div>

        {/* Center Command Palette Trigger */}
        <button
          type="button"
          onClick={() => {
            setPaletteMode('files');
            setPaletteOpen(true);
          }}
          className="hidden lg:flex items-center justify-between gap-4 px-2.5 py-1 w-64 xl:w-80 rounded bg-nx-bg border border-nx-border hover:border-nx-accent/70 text-[11px] text-nx-subtle transition-colors"
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <Search className="size-3 shrink-0" />
            <span className="truncate">Search files or run commands...</span>
          </span>
          <kbd className="font-mono text-[10px] px-1 py-0.25 rounded bg-nx-panel border border-nx-border text-nx-muted shrink-0">
            Ctrl+K
          </kbd>
        </button>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {saveToast && (
            <span
              className={`hidden xl:inline text-[11px] font-mono px-2 py-0.5 rounded border ${
                saveToast.isError
                  ? 'text-red-300 bg-red-500/10 border-red-500/30'
                  : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
              }`}
            >
              {saveToast.text}
            </span>
          )}

          {/* Online Collaborators (click to follow collaborator's active file) */}
          <div className="hidden sm:flex items-center -space-x-1.5 mr-0.5">
            {(onlineUsers.length > 0
              ? onlineUsers
              : [{ userId: user?.id, name: user?.name, avatarColor: user?.avatarColor, activeFile: activeFilePath }]
            ).map((u: any) => (
              <button
                key={u.userId}
                type="button"
                onClick={() => {
                  if (u.activeFile && u.activeFile !== activeFilePath) {
                    void openFile(u.activeFile);
                    showToast(`Following ${u.name} in ${u.activeFile}`);
                  }
                }}
                title={`${u.name}${u.activeFile ? ` · editing ${u.activeFile} (click to follow)` : ' · online'}`}
                className="relative size-6 rounded-full text-[10px] font-semibold text-white flex items-center justify-center border border-nx-chrome hover:ring-2 hover:ring-nx-accent transition-shadow"
                style={{ backgroundColor: u.avatarColor || '#3b82f6' }}
              >
                {(u.name ?? 'U').slice(0, 2).toUpperCase()}
                <span className="size-2 rounded-full bg-emerald-400 border border-nx-chrome absolute -bottom-0.5 -right-0.5" />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setInviteFeedback('');
              setShowInvite(true);
            }}
            className="px-2 py-1 rounded border border-nx-border hover:bg-nx-elevated text-nx-text inline-flex items-center gap-1 text-[11px]"
          >
            <UserPlus className="size-3 text-indigo-400" />
            <span className="hidden sm:inline">Invite</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setBottomOpen(true);
              setBottomTab('activity');
            }}
            className={`px-2 py-1 rounded border text-[11px] inline-flex items-center gap-1 font-mono tabular-nums ${
              pendingApprovals.length > 0
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                : activeAgentsCount > 0
                  ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-300'
                  : 'border-nx-border bg-nx-panel text-nx-muted'
            }`}
            title="AI Agent Activity & Approvals"
          >
            <Bot className="size-3" />
            <span className="hidden sm:inline">
              {pendingApprovals.length > 0
                ? `${pendingApprovals.length} Approval`
                : activeAgentsCount > 0
                  ? `${activeAgentsCount} Active`
                  : 'AI Idle'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleRunApplication()}
            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium inline-flex items-center gap-1"
          >
            <Play className="size-3" /> Run
          </button>

          <button
            type="button"
            onClick={() => setShowDeploy(true)}
            className="hidden md:inline-flex px-2.5 py-1 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-[11px] font-medium items-center gap-1"
          >
            <Rocket className="size-3" /> Deploy
          </button>

          <button
            type="button"
            aria-label="Open Command Palette"
            onClick={() => {
              setPaletteMode('commands');
              setPaletteOpen(true);
            }}
            className="lg:hidden p-1 rounded hover:bg-nx-elevated text-nx-muted"
            title="Command Palette (Ctrl+K)"
          >
            <Command className="size-3.5" />
          </button>

          <button
            type="button"
            aria-label="Toggle Light/Dark Theme"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="p-1 rounded hover:bg-nx-elevated text-nx-muted"
            title="Toggle Light/Dark Theme"
          >
            {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          </button>

          <button
            type="button"
            aria-label="Toggle Left Sidebar"
            onClick={() => toggleLeftSidebar()}
            className="p-1 rounded hover:bg-nx-elevated text-nx-muted"
            title="Toggle Left Sidebar (Ctrl+B)"
          >
            {leftOpen ? <PanelLeftClose className="size-3.5" /> : <PanelLeftOpen className="size-3.5" />}
          </button>
          <button
            type="button"
            aria-label="Toggle AI and Chat Sidebar"
            onClick={() => toggleRightSidebar()}
            className="p-1 rounded hover:bg-nx-elevated text-nx-muted"
            title="Toggle AI & Chat Sidebar (Ctrl+L)"
          >
            {rightOpen ? <PanelRightClose className="size-3.5" /> : <PanelRightOpen className="size-3.5" />}
          </button>

          <Link
            to="/settings/profile"
            aria-label="Profile Settings"
            className="size-6 rounded-full text-[10px] font-semibold text-white flex items-center justify-center"
            style={{ backgroundColor: user?.avatarColor ?? '#3b82f6' }}
            title={user?.email}
          >
            {(user?.name ?? 'U').slice(0, 2).toUpperCase()}
          </Link>
        </div>
      </header>

      {/* ==================== MAIN IDE WORKBENCH ==================== */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Activity Icon Bar */}
        <aside className="w-11 shrink-0 border-r border-nx-border bg-nx-chrome flex flex-col items-center justify-between py-2">
          <div className="flex flex-col items-center gap-1.5">
            {[
              { id: 'explorer' as const, icon: Files, label: 'Explorer' },
              { id: 'search' as const, icon: Search, label: 'Search (Ctrl+Shift+F)' },
              {
                id: 'git' as const,
                icon: GitBranch,
                label: 'Source Control',
                badge: gitStatus?.changes?.length || 0,
              },
              { id: 'extensions' as const, icon: Puzzle, label: 'Extensions & Prefs' },
              { id: 'agents' as const, icon: Bot, label: 'AI Agents' },
              { id: 'tasks' as const, icon: CheckSquare, label: 'Tasks' },
              { id: 'settings' as const, icon: Settings, label: 'Project Settings' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                onClick={() => {
                  if (leftTab === item.id && leftOpen) toggleLeftSidebar(false);
                  else {
                    setLeftTab(item.id);
                    toggleLeftSidebar(true);
                  }
                }}
                title={item.label}
                className={`relative size-8 rounded flex items-center justify-center transition-colors ${
                  leftOpen && leftTab === item.id
                    ? 'bg-nx-elevated text-nx-text border border-nx-border'
                    : 'text-nx-muted hover:text-nx-text hover:bg-nx-panel'
                }`}
              >
                <item.icon className="size-4" />
                {item.badge ? (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-nx-accent text-[9px] font-mono text-white flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-label="Keyboard Shortcuts"
            onClick={() => setShortcutsOpen(true)}
            title="Keyboard Shortcuts (Ctrl+/)"
            className="size-8 rounded flex items-center justify-center text-nx-subtle hover:text-nx-text hover:bg-nx-panel"
          >
            <Keyboard className="size-4" />
          </button>
        </aside>

        {/* Left Collapsible & Resizable Panel */}
        {leftOpen && (
          <>
            <aside
              style={{ width: isCompactViewport ? Math.min(leftWidth, 224) : leftWidth }}
              className="shrink-0 bg-nx-chrome overflow-hidden"
            >
              <LeftSidebarPanels
                projectId={projectId}
                activeTab={leftTab}
                tree={fileTree}
                activeFilePath={activeFilePath}
                onSelectFile={(p, line) => void openFile(p, line)}
                onOpenInSplit={(p) => void openInSplit(p)}
                onRefreshFiles={async () => {
                  await refreshFiles();
                }}
                gitStatus={gitStatus}
                gitLog={gitLog}
                gitBranches={gitBranches}
                onRefreshGit={refreshGit}
                agents={agents}
                models={models}
                onRefreshAgents={refreshAgents}
                tasks={tasks}
                members={project.members ?? []}
                onlineUsers={onlineUsers}
                onRefreshTasks={refreshTasks}
                editorPrefs={editorPrefs}
                onChangeEditorPrefs={setEditorPrefs}
                onShowDiffForFile={() => setShowDiff(true)}
                createFileSignal={createFileSignal}
              />
            </aside>
            {/* Left Resize Handle */}
            <div
              onMouseDown={(e) => startResize('left', e)}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize left sidebar"
              className="w-1 shrink-0 cursor-col-resize bg-nx-border/70 hover:bg-nx-accent transition-colors"
            />
          </>
        )}

        {/* Center Editor + Bottom Panel */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Editor Tab Bar & Actions */}
          <div className="h-9 shrink-0 border-b border-nx-border bg-nx-chrome flex items-center justify-between gap-1">
            <div
              ref={tabBarRef}
              onWheel={(e) => {
                if (tabBarRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  tabBarRef.current.scrollLeft += e.deltaY;
                }
              }}
              className="flex items-center overflow-x-auto min-w-0 flex-1 h-full"
            >
              {openTabs.map((tab) => {
                const isActive = tab.path === activeFilePath;
                return (
                  <div
                    key={tab.path}
                    draggable
                    onDragStart={() => setDragTabPath(tab.path)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragTabPath) reorderTabs(dragTabPath, tab.path);
                      setDragTabPath(null);
                    }}
                    onClick={() => setActiveFilePath(tab.path)}
                    onMouseDown={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        requestCloseTab(tab.path);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setTabContextMenu({ x: e.clientX, y: e.clientY, path: tab.path });
                    }}
                    title={tab.path}
                    className={`group h-full px-2.5 flex items-center gap-1.5 border-r border-nx-border cursor-pointer text-xs font-mono shrink-0 select-none transition-colors ${
                      isActive
                        ? 'bg-nx-bg text-nx-text border-t-2 border-t-nx-accent'
                        : 'bg-nx-chrome text-nx-muted hover:bg-nx-panel'
                    }`}
                  >
                    {tab.pinned && <Pin className="size-2.5 text-indigo-400 shrink-0" />}
                    <TabFileIcon path={tab.path} />
                    <span className="max-w-[140px] truncate">{tab.path.split('/').pop()}</span>
                    <span className="text-[9px] text-nx-subtle tabular-nums">r{tab.revision}</span>
                    <button
                      type="button"
                      aria-label={`Close ${tab.path}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        requestCloseTab(tab.path);
                      }}
                      className="size-4 rounded hover:bg-nx-elevated flex items-center justify-center shrink-0"
                    >
                      {tab.dirty ? (
                        <>
                          <span className="size-1.5 rounded-full bg-amber-400 group-hover:hidden" />
                          <X className="size-3 hidden group-hover:block text-nx-muted hover:text-red-400" />
                        </>
                      ) : (
                        <X className="size-3 opacity-50 group-hover:opacity-100 hover:text-red-400" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {activeTabObj && (
              <div className="flex items-center gap-1 px-1.5 shrink-0 border-l border-nx-border/70">
                <button
                  type="button"
                  onClick={() => setShowDiff((v) => !v)}
                  className={`px-2 py-1 rounded text-[11px] inline-flex items-center gap-1 ${
                    showDiff ? 'bg-indigo-600 text-white' : 'text-nx-muted hover:bg-nx-elevated hover:text-nx-text'
                  }`}
                  title="Toggle Diff View"
                >
                  <GitCompare className="size-3" />
                  <span className="hidden sm:inline">Diff</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (splitFilePath) setSplitFilePath(null);
                    else {
                      const other = openTabs.find((t) => t.path !== activeFilePath) ?? activeTabObj;
                      setSplitFilePath(other.path);
                    }
                  }}
                  className={`px-2 py-1 rounded text-[11px] inline-flex items-center gap-1 ${
                    splitFilePath ? 'bg-indigo-600 text-white' : 'text-nx-muted hover:bg-nx-elevated hover:text-nx-text'
                  }`}
                  title="Toggle Split Editor (Ctrl+\)"
                >
                  <Columns className="size-3" />
                  <span className="hidden sm:inline">Split</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveFile(activeTabObj.path)}
                  className={`px-2 py-1 rounded text-[11px] inline-flex items-center gap-1 font-medium ${
                    activeTabObj.dirty
                      ? 'bg-nx-accent hover:bg-nx-accentHover text-white'
                      : 'bg-nx-elevated hover:bg-nx-accent hover:text-white text-nx-text'
                  }`}
                  title="Save Active File (Ctrl+S)"
                >
                  <Save className="size-3" />
                  <span className="hidden sm:inline">Save</span>
                </button>
              </div>
            )}
          </div>

          {/* Center Monaco Area */}
          {!bottomMaximized && (
            <div className="flex-1 min-h-0 flex overflow-hidden">
              {activeTabObj ? (
                <>
                  <div className="flex-1 min-w-0 h-full">
                    <CollaborativeMonacoEditor
                      ref={editorHandleRef}
                      projectId={projectId}
                      filePath={activeTabObj.path}
                      paneId="main"
                      language={activeTabObj.language}
                      initialContent={activeTabObj.content}
                      savedContent={activeTabObj.savedContent}
                      theme={theme}
                      showDiff={showDiff}
                      minimap={editorPrefs.minimap}
                      wordWrap={editorPrefs.wordWrap}
                      fontSize={editorPrefs.fontSize}
                      targetLine={targetLine}
                      user={{
                        name: user?.name ?? 'Developer',
                        color: user?.avatarColor ?? '#3b82f6',
                        handle: user?.handle ?? 'dev',
                      }}
                      onContentChange={(next) => {
                        setOpenTabs((prev) =>
                          prev.map((t) =>
                            t.path === activeTabObj.path
                              ? { ...t, content: next, dirty: next !== t.savedContent }
                              : t,
                          ),
                        );
                      }}
                      onSave={(val) => void handleSaveFile(activeTabObj.path, val)}
                      onSelectionChange={setSelectedCode}
                      onCursorChange={setCursorPos}
                      onCollabStatusChange={setCollabStatus}
                      onDiagnosticsChange={setDiagnostics}
                      onToggleMinimap={() => setEditorPrefs((p) => ({ ...p, minimap: !p.minimap }))}
                      onToggleWordWrap={() => setEditorPrefs((p) => ({ ...p, wordWrap: !p.wordWrap }))}
                    />
                  </div>
                  {splitTabObj && (
                    <div className="flex-1 min-w-0 h-full border-l border-nx-border flex flex-col">
                      <div className="h-7 px-2 bg-nx-panel border-b border-nx-border flex items-center justify-between gap-2 text-[11px] font-mono text-nx-muted">
                        <select
                          aria-label="Split editor file"
                          value={splitTabObj.path}
                          onChange={(e) => setSplitFilePath(e.target.value)}
                          className="bg-transparent text-nx-text focus:outline-none truncate max-w-[220px]"
                        >
                          {openTabs.map((t) => (
                            <option key={t.path} value={t.path} className="bg-nx-chrome text-nx-text">
                              {t.path}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          aria-label="Close split editor"
                          onClick={() => setSplitFilePath(null)}
                          className="p-0.5 rounded hover:bg-nx-elevated"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                      <div className="flex-1 min-h-0">
                        <CollaborativeMonacoEditor
                          projectId={projectId}
                          filePath={splitTabObj.path}
                          paneId="split"
                          language={splitTabObj.language}
                          initialContent={splitTabObj.content}
                          savedContent={splitTabObj.savedContent}
                          theme={theme}
                          showBreadcrumbs={false}
                          minimap={false}
                          wordWrap={editorPrefs.wordWrap}
                          fontSize={editorPrefs.fontSize}
                          user={{
                            name: user?.name ?? 'Developer',
                            color: user?.avatarColor ?? '#3b82f6',
                            handle: user?.handle ?? 'dev',
                          }}
                          onSave={(val) => void handleSaveFile(splitTabObj.path, val)}
                        />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-nx-bg">
                  <div className="max-w-xs space-y-4">
                    <Files className="size-8 text-nx-subtle mx-auto opacity-60" />
                    <div>
                      <div className="text-sm font-medium text-nx-text">No file open</div>
                      <p className="text-xs text-nx-subtle mt-1 text-pretty">
                        Open a project file or launch the Command Palette to navigate.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setPaletteMode('files');
                          setPaletteOpen(true);
                        }}
                        className="px-3 py-2 rounded bg-nx-accent hover:bg-nx-accentHover text-white font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        <Search className="size-3.5" /> Quick Open
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLeftTab('explorer');
                          toggleLeftSidebar(true);
                          setCreateFileSignal((n) => n + 1);
                        }}
                        className="px-3 py-2 rounded border border-nx-border bg-nx-chrome hover:bg-nx-elevated text-nx-text inline-flex items-center justify-center gap-1.5"
                      >
                        <FilePlus className="size-3.5 text-indigo-400" /> New File
                      </button>
                    </div>
                    <div className="text-[11px] font-mono text-nx-subtle space-y-1 pt-2 border-t border-nx-border/60">
                      <div>Ctrl+P · Quick Open File</div>
                      <div>Ctrl+K · Command Palette</div>
                      <div>Ctrl+` · Toggle Terminal</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Bottom Panel Resize Handle */}
          {bottomOpen && !bottomMaximized && (
            <div
              onMouseDown={(e) => startResize('bottom', e)}
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize bottom panel"
              className="h-1 shrink-0 cursor-row-resize bg-nx-border/70 hover:bg-nx-accent transition-colors"
            />
          )}

          {/* Bottom Integrated Panel */}
          <div
            style={bottomOpen && !bottomMaximized ? { height: bottomHeight } : undefined}
            className={`shrink-0 bg-nx-chrome flex flex-col min-w-0 ${
              !bottomOpen ? 'h-8 border-t border-nx-border' : bottomMaximized ? 'flex-1 min-h-0' : ''
            }`}
          >
            <div className="h-8 shrink-0 px-2 border-b border-nx-border flex items-center justify-between gap-2 text-[11px] min-w-0">
              <div className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1">
                {(
                  [
                    { id: 'terminal', label: 'Terminal' },
                    { id: 'problems', label: `Problems (${diagnostics.length})` },
                    { id: 'output', label: 'Output' },
                    { id: 'debug', label: 'Debug' },
                    { id: 'tests', label: 'Tests' },
                    {
                      id: 'activity',
                      label: `Agents${pendingApprovals.length ? ` (${pendingApprovals.length})` : ''}`,
                    },
                  ] as Array<{ id: BottomTab; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setBottomTab(tab.id);
                      setBottomOpen(true);
                    }}
                    className={`px-2 py-1 rounded font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                      bottomOpen && bottomTab === tab.id
                        ? 'bg-nx-elevated text-nx-text'
                        : 'text-nx-muted hover:text-nx-text'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                {bottomOpen && (
                  <button
                    type="button"
                    aria-label={bottomMaximized ? 'Restore panel height' : 'Maximize bottom panel'}
                    onClick={() => setBottomMaximized((v) => !v)}
                    className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
                    title={bottomMaximized ? 'Restore Panel' : 'Maximize Panel'}
                  >
                    {bottomMaximized ? <Minimize2 className="size-3" /> : <Maximize2 className="size-3" />}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={bottomOpen ? 'Collapse bottom panel' : 'Expand bottom panel'}
                  onClick={() => {
                    setBottomOpen((v) => !v);
                    setBottomMaximized(false);
                  }}
                  className="p-1 rounded hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
                  title="Toggle Bottom Panel (Ctrl+`)"
                >
                  {bottomOpen ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
                </button>
              </div>
            </div>

            {bottomOpen && (
              <div className="flex-1 min-h-0 overflow-hidden">
                <div className={bottomTab === 'terminal' ? 'h-full' : 'hidden'}>
                  <IntegratedTerminal
                    projectId={projectId}
                    theme={theme}
                    externalOutputChunk={externalTermChunk}
                    devices={devices}
                    onExecutionComplete={() => void refreshRunsAndApprovals()}
                  />
                </div>

                {bottomTab === 'problems' && (
                  <div className="h-full overflow-y-auto p-3 text-xs font-mono space-y-1.5">
                    {diagnostics.length === 0 ? (
                      <div className="text-nx-subtle">No problems detected in active editor buffers.</div>
                    ) : (
                      diagnostics.map((d, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => void openFile(d.path, d.line)}
                          className="w-full text-left px-2 py-1 rounded hover:bg-nx-panel flex items-center gap-2 text-amber-300"
                        >
                          <AlertTriangle className="size-3.5 shrink-0" />
                          <span className="shrink-0 tabular-nums">
                            {d.path}:{d.line}
                          </span>
                          <span className="text-nx-text truncate">{d.message}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}

                {bottomTab === 'output' && (
                  <div className="h-full overflow-y-auto p-3 text-[11px] font-mono text-nx-muted space-y-1">
                    {outputLines.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                )}

                {bottomTab === 'debug' && (
                  <div className="h-full overflow-y-auto p-3 text-xs font-mono space-y-2">
                    <div className="text-nx-subtle tabular-nums">
                      Recent Sandbox Executions ({executions.length}):
                    </div>
                    {executions.slice(0, 10).map((ex) => (
                      <div key={ex.id} className="p-2 rounded bg-nx-panel border border-nx-border">
                        <div className="flex items-center justify-between text-[11px] gap-2">
                          <span className="text-indigo-400 truncate">$ {ex.command}</span>
                          <span
                            className={`shrink-0 tabular-nums ${
                              ex.exitCode === 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {ex.status} (exit {ex.exitCode ?? '-'}, {ex.environment})
                          </span>
                        </div>
                        {ex.output && (
                          <pre className="mt-1 text-[10.5px] text-nx-muted whitespace-pre-wrap max-h-24 overflow-y-auto">
                            {ex.output}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {bottomTab === 'tests' && (
                  <div className="h-full overflow-y-auto p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-nx-muted">Automated Workspace Test Runner</span>
                      <button
                        type="button"
                        onClick={() => void handleRunTests()}
                        className="px-2.5 py-1 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-[11px] inline-flex items-center gap-1"
                      >
                        <Play className="size-3" /> Run Test Suite
                      </button>
                    </div>
                    {testResult ? (
                      <div className="p-3 rounded bg-nx-panel border border-nx-border font-mono space-y-1.5">
                        <div className="flex items-center gap-2 tabular-nums">
                          {testResult.exitCode === 0 ? (
                            <CheckCircle2 className="size-4 text-emerald-400" />
                          ) : (
                            <XCircle className="size-4 text-red-400" />
                          )}
                          <span>
                            {testResult.exitCode === 0 ? 'TESTS PASSED' : 'TESTS FAILED'} ({testResult.durationMs}ms)
                          </span>
                        </div>
                        <pre className="text-[11px] text-nx-muted whitespace-pre-wrap">{testResult.output}</pre>
                      </div>
                    ) : (
                      <div className="text-nx-subtle">
                        Click "Run Test Suite" to execute project tests inside the sandbox.
                      </div>
                    )}
                  </div>
                )}

                {bottomTab === 'activity' && (
                  <div className="h-full overflow-y-auto p-3 text-xs space-y-3">
                    {pendingApprovals.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold text-amber-400 flex items-center gap-1.5">
                          <ShieldAlert className="size-3.5" /> Pending Human Approvals
                        </div>
                        {pendingApprovals.map((apr) => (
                          <div
                            key={apr.id}
                            className="p-2.5 rounded bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-mono text-amber-200">{apr.toolName}</div>
                              <div className="text-[11px] text-nx-muted truncate">{apr.reason}</div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleResolveApproval(apr.id, true)}
                                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleResolveApproval(apr.id, false)}
                                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="text-[10px] uppercase text-nx-subtle font-semibold">Recent Agent Runs</div>
                        {agentRuns.length === 0 ? (
                          <div className="text-nx-subtle">No agent runs yet.</div>
                        ) : (
                          agentRuns.slice(0, 8).map((r) => (
                            <div key={r.id} className="p-2 rounded bg-nx-panel border border-nx-border">
                              <div className="flex items-center justify-between font-mono text-[10.5px]">
                                <span className="text-indigo-400">{r.model}</span>
                                <span className="text-nx-muted">{r.status}</span>
                              </div>
                              <div className="text-[11px] truncate mt-0.5">{r.prompt}</div>
                            </div>
                          ))
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <div className="text-[10px] uppercase text-nx-subtle font-semibold">Tool Invocations</div>
                        {toolInvocations.length === 0 ? (
                          <div className="text-nx-subtle">No tool invocations recorded yet.</div>
                        ) : (
                          toolInvocations.slice(0, 8).map((inv) => (
                            <div
                              key={inv.id}
                              className="p-2 rounded bg-nx-panel border border-nx-border font-mono text-[10.5px] flex items-center justify-between tabular-nums"
                            >
                              <span>{inv.toolName}</span>
                              <span
                                className={
                                  inv.status === 'SUCCEEDED'
                                    ? 'text-emerald-400'
                                    : inv.status === 'REJECTED' || inv.status === 'DENIED' || inv.status === 'FAILED'
                                      ? 'text-red-400'
                                      : 'text-amber-400'
                                }
                              >
                                {inv.status} ({inv.durationMs}ms)
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Collapsible & Resizable Sidebar (Personal AI / Shared AI / Group Chat) */}
        {rightOpen && (
          <>
            <div
              onMouseDown={(e) => startResize('right', e)}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize AI sidebar"
              className="w-1 shrink-0 cursor-col-resize bg-nx-border/70 hover:bg-nx-accent transition-colors"
            />
            <aside
              style={{ width: isCompactViewport ? Math.min(rightWidth, 310) : rightWidth }}
              className="shrink-0 bg-nx-chrome overflow-hidden"
            >
              <RightSidebarPanels
                projectId={projectId}
                activeTab={rightTab}
                onChangeTab={setRightTab}
                conversations={conversations}
                agents={agents}
                models={models}
                activeFilePath={activeFilePath}
                selectedCode={selectedCode}
                onlineUsers={onlineUsers}
                typingUsers={typingUsers}
                onEmitTyping={(conversationId, isTyping) => {
                  if (eventsWsRef.current?.readyState === WebSocket.OPEN) {
                    eventsWsRef.current.send(
                      JSON.stringify({ type: 'chat.typing', conversationId, isTyping }),
                    );
                  }
                }}
                onRefreshConversations={refreshConversations}
                onRefreshFiles={async () => {
                  await refreshFiles();
                }}
                onRefreshRuns={refreshRunsAndApprovals}
                incomingChatSignal={incomingChatSignal}
              />
            </aside>
          </>
        )}
      </div>

      {/* ==================== IDE STATUS BAR ==================== */}
      <footer className="h-6 shrink-0 border-t border-nx-border bg-nx-chrome px-2.5 flex items-center justify-between gap-3 text-[10.5px] font-mono text-nx-subtle select-none">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setLeftTab('git');
              toggleLeftSidebar(true);
            }}
            className="inline-flex items-center gap-1 hover:text-nx-text shrink-0"
          >
            <GitBranch className="size-3 text-indigo-400" />
            <span>{gitStatus?.branch ?? project.defaultBranch}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setBottomOpen(true);
              setBottomTab('problems');
            }}
            className="inline-flex items-center gap-1.5 hover:text-nx-text tabular-nums shrink-0"
          >
            <span className={errorCount > 0 ? 'text-red-400' : ''}>✕ {errorCount}</span>
            <span className={warningCount > 0 ? 'text-amber-400' : ''}>⚠ {warningCount}</span>
          </button>
          <span className="hidden sm:inline-flex items-center gap-1 tabular-nums shrink-0">
            <Users className="size-3 text-emerald-400" />
            <span>{onlineUsers.length || 1} online</span>
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0 tabular-nums">
          {activeTabObj && (
            <>
              <span>
                Ln {cursorPos.line}, Col {cursorPos.column}
                {cursorPos.selectedChars > 0 ? ` (${cursorPos.selectedChars} sel)` : ''}
              </span>
              <span className="hidden md:inline">Spaces: 2</span>
              <span className="hidden md:inline">UTF-8</span>
              <span className="uppercase text-nx-muted">{activeTabObj.language}</span>
              <button
                type="button"
                onClick={() => editorHandleRef.current?.formatDocument()}
                className="hidden sm:inline-flex items-center gap-1 hover:text-nx-text"
                title="Format Document (Shift+Alt+F)"
              >
                <Wand2 className="size-3" /> Format
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            className="hover:text-nx-text inline-flex items-center gap-1"
            title="Keyboard Shortcuts (Ctrl+/)"
          >
            <Keyboard className="size-3" />
            <span className="hidden sm:inline">Shortcuts</span>
          </button>
        </div>
      </footer>

      {/* ==================== TAB CONTEXT MENU ==================== */}
      {tabContextMenu && (
        <div
          style={{
            top: Math.min(tabContextMenu.y, window.innerHeight - 220),
            left: Math.min(tabContextMenu.x, window.innerWidth - 190),
          }}
          className="fixed z-50 w-44 rounded-md border border-nx-border bg-nx-chrome py-1 shadow-2xl text-xs"
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => requestCloseTab(tabContextMenu.path)}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated"
          >
            Close
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenTabs((prev) => prev.filter((t) => t.path === tabContextMenu.path || t.pinned));
              setActiveFilePath(tabContextMenu.path);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated"
          >
            Close Others
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => setOpenTabs((prev) => prev.filter((t) => t.dirty || t.pinned))}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated"
          >
            Close Saved
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenTabs([]);
              setActiveFilePath(null);
              setSplitFilePath(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated"
          >
            Close All
          </button>
          <div className="my-1 border-t border-nx-border" />
          <button
            type="button"
            role="menuitem"
            onClick={() => togglePinTab(tabContextMenu.path)}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated"
          >
            {openTabs.find((t) => t.path === tabContextMenu.path)?.pinned ? 'Unpin Tab' : 'Pin Tab'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => setSplitFilePath(tabContextMenu.path)}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated"
          >
            Open in Split Right
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              navigator.clipboard?.writeText(tabContextMenu.path);
              showToast('Copied file path');
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-nx-elevated"
          >
            Copy Path
          </button>
        </div>
      )}

      {/* ==================== PALETTE, SHORTCUTS & DIALOGS ==================== */}
      <CommandPalette
        open={paletteOpen}
        mode={paletteMode}
        onClose={() => setPaletteOpen(false)}
        onSwitchMode={setPaletteMode}
        files={flatFiles}
        commands={paletteCommands}
        onOpenFile={(p) => void openFile(p)}
      />

      <KeyboardShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <ConfirmAlertDialog
        open={Boolean(dirtyClosePath)}
        title={`Discard unsaved changes in "${dirtyClosePath ?? ''}"?`}
        description="You have unsaved edits in this tab. Closing it will discard unsaved local changes."
        confirmLabel="Discard & Close"
        destructive
        onCancel={() => setDirtyClosePath(null)}
        onConfirm={() => {
          if (dirtyClosePath) forceCloseTab(dirtyClosePath);
          setDirtyClosePath(null);
        }}
      />

      {/* Invite Modal */}
      {showInvite && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowInvite(false);
          }}
        >
          <div className="w-full max-w-md rounded-md border border-nx-border bg-nx-chrome p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Invite Collaborators to {project.name}</h2>
              <button
                type="button"
                aria-label="Close invite dialog"
                onClick={() => setShowInvite(false)}
              >
                <X className="size-4 text-nx-muted" />
              </button>
            </div>
            <div className="p-3 rounded bg-nx-panel border border-nx-border space-y-1.5">
              <div className="text-[10px] uppercase text-nx-subtle">Project Invite Code</div>
              <div className="flex items-center justify-between gap-2">
                <code className="text-xs font-mono text-indigo-300">{project.inviteCode}</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(project.inviteCode);
                    setInviteFeedback('Copied invite code to clipboard');
                  }}
                  className="px-2 py-1 rounded border border-nx-border hover:bg-nx-elevated text-[11px] inline-flex items-center gap-1"
                >
                  <Copy className="size-3" /> Copy
                </button>
              </div>
            </div>
            <form onSubmit={handleInviteMember} className="space-y-2.5 text-xs">
              <div className="text-[11px] text-nx-muted">Or invite an existing NEXUS user by email:</div>
              <div className="flex gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@company.com"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-nx-bg border border-nx-border"
                />
                <select
                  aria-label="Member role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="px-2 py-1.5 rounded bg-nx-bg border border-nx-border"
                >
                  <option value="DEVELOPER">DEVELOPER</option>
                  <option value="ADMIN">ADMIN</option>
                  <option value="REVIEWER">REVIEWER</option>
                  <option value="VIEWER">VIEWER</option>
                </select>
              </div>
              {inviteFeedback && <div className="text-[11px] text-indigo-300">{inviteFeedback}</div>}
              <button type="submit" className="w-full py-1.5 rounded bg-nx-accent text-white font-medium">
                Send Invite
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Deploy Snapshot Modal */}
      {showDeploy && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowDeploy(false);
          }}
        >
          <div className="w-full max-w-md rounded-md border border-nx-border bg-nx-chrome p-5 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold inline-flex items-center gap-1.5">
                <Rocket className="size-4 text-indigo-400" /> Deploy & Release Readiness
              </h2>
              <button
                type="button"
                aria-label="Close deploy dialog"
                onClick={() => setShowDeploy(false)}
              >
                <X className="size-4 text-nx-muted" />
              </button>
            </div>
            <div className="p-3 rounded bg-nx-panel border border-nx-border space-y-1.5 font-mono text-[11px] tabular-nums">
              <div className="flex justify-between">
                <span>Branch:</span>
                <span className="text-indigo-300">{gitStatus?.branch ?? 'main'}</span>
              </div>
              <div className="flex justify-between">
                <span>Uncommitted files:</span>
                <span>{gitStatus?.changes?.length ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Execution mode:</span>
                <span>{project.workspace?.executionMode ?? 'sandbox-local'}</span>
              </div>
            </div>
            <p className="text-nx-muted text-pretty">
              Run verification tests in the sandbox before deploying a tagged Git snapshot to your configured container registry or Docker host.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeploy(false)}
                className="px-3 py-1.5 rounded border border-nx-border"
              >
                Close
              </button>
              <button
                type="button"
                onClick={async () => {
                  setShowDeploy(false);
                  await handleRunTests();
                }}
                className="px-3.5 py-1.5 rounded bg-nx-accent text-white font-medium inline-flex items-center gap-1"
              >
                <Check className="size-3.5" /> Run Verification Tests
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
