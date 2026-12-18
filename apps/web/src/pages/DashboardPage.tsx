import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  CheckSquare,
  FolderGit2,
  GitBranch,
  LogOut,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  Upload,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { NexusLogo } from '../components/NexusLogo';
import { apiRequest } from '../lib/api';
import { useAuthStore } from '../store/auth';

export function DashboardPage() {
  const navigate = useNavigate();
  const { user, theme, setTheme, logout } = useAuthStore();
  const [projects, setProjects] = useState<any[]>([]);
  const [recentTasks, setRecentTasks] = useState<any[]>([]);
  const [recentEvents, setRecentEvents] = useState<any[]>([]);
  const [usage, setUsage] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTemplate, setNewTemplate] = useState('typescript-node');
  const [newGitUrl, setNewGitUrl] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ path: string; content: string }>>([]);
  const [inviteCode, setInviteCode] = useState('');
  const [modalError, setModalError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [projData, usageData] = await Promise.all([
        apiRequest('/api/projects'),
        apiRequest('/api/usage'),
      ]);
      setProjects(projData.projects ?? []);
      setRecentTasks(projData.recentTasks ?? []);
      setRecentEvents(projData.recentEvents ?? []);
      setUsage(usageData);
    } catch {
      // handled
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList) return;
    const loaded: Array<{ path: string; content: string }> = [];
    for (let i = 0; i < Math.min(fileList.length, 25); i++) {
      const f = fileList[i];
      const text = await f.text();
      loaded.push({ path: f.webkitRelativePath || f.name, content: text });
    }
    setUploadedFiles(loaded);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setBusy(true);
    try {
      const created = await apiRequest('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          description: newDesc,
          template: newTemplate,
          gitRemoteUrl: newGitUrl || undefined,
          uploadedFiles: uploadedFiles.length > 0 ? uploadedFiles : undefined,
        }),
      });
      setShowCreate(false);
      navigate(`/workspace/${created.id}`);
    } catch (err: any) {
      setModalError(err.message || 'Failed to create project');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setBusy(true);
    try {
      const res = await apiRequest('/api/projects/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode }),
      });
      setShowJoin(false);
      navigate(`/workspace/${res.project.id}`);
    } catch (err: any) {
      setModalError(err.message || 'Invalid invite code');
    } finally {
      setBusy(false);
    }
  };

  const filtered = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.description ?? '').toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="min-h-screen bg-nx-bg text-nx-text flex flex-col">
      {/* Top Bar */}
      <header className="h-13 border-b border-nx-border bg-nx-chrome px-6 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <Link to="/dashboard">
            <NexusLogo />
          </Link>
          <span className="text-xs text-nx-muted font-medium">Workspace Dashboard</span>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="p-1.5 rounded border border-nx-border hover:bg-nx-elevated text-nx-muted hover:text-nx-text"
            title="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <Link
            to="/settings/ai"
            className="px-2.5 py-1.5 rounded border border-nx-border hover:bg-nx-elevated text-xs text-nx-muted hover:text-nx-text inline-flex items-center gap-1.5"
          >
            <Settings className="w-3.5 h-3.5" /> Settings
          </Link>
          <div className="h-5 w-px bg-nx-border mx-1" />
          <Link to="/settings/profile" className="inline-flex items-center gap-2 text-xs">
            <span
              className="w-6 h-6 rounded-full text-[10px] font-semibold text-white flex items-center justify-center"
              style={{ backgroundColor: user?.avatarColor ?? '#3b82f6' }}
            >
              {(user?.name ?? 'U').slice(0, 2).toUpperCase()}
            </span>
            <span className="hidden sm:inline font-medium">{user?.name}</span>
          </Link>
          <button
            onClick={async () => { await logout(); navigate('/login'); }}
            className="p-1.5 rounded hover:bg-nx-elevated text-nx-muted hover:text-red-400"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-6 py-8 flex-1 space-y-8">
        {/* Header Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Welcome back, {user?.name?.split(' ')[0]}</h1>
            <p className="text-xs text-nx-muted mt-0.5">
              Open a collaborative workspace, invite teammates, or configure your personal AI agents.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => { setModalError(''); setShowJoin(true); }}
              className="px-3.5 py-2 rounded border border-nx-border bg-nx-chrome hover:bg-nx-elevated text-xs font-medium inline-flex items-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5 text-nx-muted" /> Join via Code
            </button>
            <button
              onClick={() => { setModalError(''); setShowCreate(true); }}
              className="px-3.5 py-2 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> New Project
            </button>
          </div>
        </div>

        {/* Metrics Strip (Real Backend Data) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded border border-nx-border bg-nx-chrome">
            <div className="text-[11px] text-nx-subtle flex items-center justify-between">
              <span>Active Projects</span>
              <FolderGit2 className="w-3.5 h-3.5 text-indigo-400" />
            </div>
            <div className="text-2xl font-semibold font-mono mt-1">{projects.length}</div>
          </div>
          <div className="p-4 rounded border border-nx-border bg-nx-chrome">
            <div className="text-[11px] text-nx-subtle flex items-center justify-between">
              <span>Registered AI Agents</span>
              <Bot className="w-3.5 h-3.5 text-violet-400" />
            </div>
            <div className="text-2xl font-semibold font-mono mt-1">
              {projects.reduce((acc, p) => acc + (p.agentCount ?? 0), 0)}
            </div>
          </div>
          <div className="p-4 rounded border border-nx-border bg-nx-chrome">
            <div className="text-[11px] text-nx-subtle flex items-center justify-between">
              <span>Open Tasks</span>
              <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="text-2xl font-semibold font-mono mt-1">
              {recentTasks.filter((t) => t.status !== 'DONE').length}
            </div>
          </div>
          <div className="p-4 rounded border border-nx-border bg-nx-chrome">
            <div className="text-[11px] text-nx-subtle flex items-center justify-between">
              <span>AI Token Usage</span>
              <Zap className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="text-2xl font-semibold font-mono mt-1">
              {(usage?.totalTokens ?? 0).toLocaleString()}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Projects Column */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Projects</h2>
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-nx-subtle absolute left-2.5 top-2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search projects..."
                  className="w-full pl-8 pr-3 py-1.5 rounded bg-nx-chrome border border-nx-border text-xs text-nx-text focus:outline-none focus:border-nx-accent"
                />
              </div>
            </div>

            {loading ? (
              <div className="p-8 rounded border border-nx-border bg-nx-chrome text-center text-xs text-nx-muted">
                Loading workspaces...
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-10 rounded border border-dashed border-nx-border bg-nx-chrome text-center">
                <FolderGit2 className="w-8 h-8 text-nx-subtle mx-auto mb-2" />
                <div className="text-sm font-medium mb-1">No projects yet</div>
                <p className="text-xs text-nx-muted mb-4">Create a new project from a template or join a teammate using an invite code.</p>
                <button
                  onClick={() => setShowCreate(true)}
                  className="px-3.5 py-1.5 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium"
                >
                  Create your first project
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filtered.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 rounded border border-nx-border bg-nx-chrome hover:border-indigo-500/50 transition-colors flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <Link to={`/workspace/${p.id}`} className="text-sm font-semibold hover:text-indigo-400 transition-colors">
                          {p.name}
                        </Link>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-nx-panel border border-nx-border text-nx-muted">
                          {p.role}
                        </span>
                      </div>
                      <p className="text-xs text-nx-muted mt-1 line-clamp-2">
                        {p.description || 'Collaborative NEXUS workspace'}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-nx-border text-[11px] text-nx-subtle">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <GitBranch className="w-3 h-3" /> {p.defaultBranch}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3 h-3" /> {p.members?.length ?? 1}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Bot className="w-3 h-3 text-violet-400" /> {p.agentCount ?? 0}
                        </span>
                      </div>
                      <Link
                        to={`/workspace/${p.id}`}
                        className="px-2.5 py-1 rounded bg-nx-elevated hover:bg-nx-accent hover:text-white text-nx-text font-medium transition-colors"
                      >
                        Open IDE
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Sidebar: Tasks & Activity */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded border border-nx-border bg-nx-chrome p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-nx-subtle">Recent Tasks</h3>
                <CheckSquare className="w-3.5 h-3.5 text-nx-subtle" />
              </div>
              {recentTasks.length === 0 ? (
                <p className="text-xs text-nx-subtle">No active tasks across your projects.</p>
              ) : (
                <div className="space-y-2">
                  {recentTasks.slice(0, 5).map((t) => (
                    <Link
                      key={t.id}
                      to={`/workspace/${t.projectId}`}
                      className="block p-2.5 rounded bg-nx-panel border border-nx-border hover:border-nx-accent/50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium truncate">{t.title}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-nx-elevated text-nx-muted shrink-0">
                          {t.status}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded border border-nx-border bg-nx-chrome p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-nx-subtle">Recent Activity</h3>
                <Activity className="w-3.5 h-3.5 text-nx-subtle" />
              </div>
              {recentEvents.length === 0 ? (
                <p className="text-xs text-nx-subtle">Project events will appear here as teammates and agents work.</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {recentEvents.slice(0, 8).map((ev) => (
                    <div key={ev.id} className="text-[11px] flex items-center justify-between gap-2 py-1 border-b border-nx-border/50 last:border-0">
                      <span className="font-mono text-indigo-400 truncate">{ev.type}</span>
                      <span className="text-nx-subtle shrink-0">
                        {new Date(ev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Create Project Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded border border-nx-border bg-nx-chrome p-5 shadow-2xl">
            <h2 className="text-sm font-semibold mb-1">Create New Project</h2>
            <p className="text-xs text-nx-muted mb-4">Initializes a real workspace, Git repository, Shared AI, and your Personal AI.</p>
            {modalError && <div className="mb-3 p-2 rounded bg-red-500/10 text-red-400 text-xs">{modalError}</div>}
            <form onSubmit={handleCreateProject} className="space-y-3">
              <div>
                <label className="block text-xs text-nx-muted mb-1">Project name</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Realtime Billing Service"
                  className="w-full px-3 py-1.5 rounded bg-nx-bg border border-nx-border text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-nx-muted mb-1">Description</label>
                <input
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Short summary of the codebase"
                  className="w-full px-3 py-1.5 rounded bg-nx-bg border border-nx-border text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-nx-muted mb-1">Starter Template</label>
                <select
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded bg-nx-bg border border-nx-border text-xs"
                >
                  <option value="typescript-node">Node.js Service + Tests</option>
                  <option value="react-web">Web Frontend Starter</option>
                  <option value="python-api">Python API + Tests</option>
                  <option value="blank">Blank Project</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-nx-muted mb-1">Git Remote URL (optional)</label>
                <input
                  value={newGitUrl}
                  onChange={(e) => setNewGitUrl(e.target.value)}
                  placeholder="https://github.com/org/repo.git"
                  className="w-full px-3 py-1.5 rounded bg-nx-bg border border-nx-border text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-nx-muted mb-1">Or upload starter files (optional)</label>
                <label className="flex items-center justify-center gap-2 px-3 py-2 rounded border border-dashed border-nx-border bg-nx-bg hover:border-nx-accent cursor-pointer text-xs text-nx-muted">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadedFiles.length > 0 ? `${uploadedFiles.length} file(s) staged` : 'Choose project files'}</span>
                  <input type="file" multiple className="hidden" onChange={handleFileUpload} />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-3 py-1.5 rounded border border-nx-border text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3.5 py-1.5 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium"
                >
                  {busy ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Join Project Modal */}
      {showJoin && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded border border-nx-border bg-nx-chrome p-5 shadow-2xl">
            <h2 className="text-sm font-semibold mb-1">Join Collaborative Project</h2>
            <p className="text-xs text-nx-muted mb-4">Enter a project invite code provided by your workspace owner (e.g. <code className="font-mono">NEXUS-XXXX-XXXX</code>).</p>
            {modalError && <div className="mb-3 p-2 rounded bg-red-500/10 text-red-400 text-xs">{modalError}</div>}
            <form onSubmit={handleJoinProject} className="space-y-3">
              <input
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="NEXUS-XXXX-XXXX"
                className="w-full px-3 py-2 rounded bg-nx-bg border border-nx-border text-xs font-mono"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowJoin(false)} className="px-3 py-1.5 rounded border border-nx-border text-xs">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="px-3.5 py-1.5 rounded bg-nx-accent text-white text-xs font-medium">
                  {busy ? 'Joining...' : 'Join Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
