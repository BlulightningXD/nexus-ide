import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  History,
  Laptop,
  RotateCcw,
  Settings,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { NexusLogo } from '../components/NexusLogo';
import { apiRequest } from '../lib/api';

export function ProjectSubLayout() {
  const { projectId = '' } = useParams();
  return (
    <div className="min-h-screen bg-nx-bg text-nx-text flex flex-col">
      <header className="h-12 border-b border-nx-border bg-nx-chrome px-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link to="/dashboard"><NexusLogo /></Link>
          <span className="text-xs text-nx-subtle">/ Workspace Management</span>
        </div>
        <Link
          to={`/workspace/${projectId}`}
          className="px-2.5 py-1 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Return to IDE
        </Link>
      </header>
      <div className="max-w-5xl w-full mx-auto px-6 py-8 grid grid-cols-1 md:grid-cols-12 gap-6 flex-1">
        <nav className="md:col-span-3 space-y-1 text-xs">
          {[
            { to: `/workspace/${projectId}/settings`, icon: Settings, label: 'Settings & Devices' },
            { to: `/workspace/${projectId}/members`, icon: Users, label: 'Members & Roles' },
            { to: `/workspace/${projectId}/activity`, icon: Activity, label: 'Activity & Audit' },
            { to: `/workspace/${projectId}/history`, icon: History, label: 'Version History' },
          ].map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 rounded font-medium ${
                  isActive
                    ? 'bg-nx-elevated text-nx-text border border-nx-border'
                    : 'text-nx-muted hover:text-nx-text hover:bg-nx-panel'
                }`
              }
            >
              <item.icon className="w-3.5 h-3.5 text-indigo-400" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="md:col-span-9">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

export function ProjectSettingsPage() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState<any>(null);
  const [devices, setDevices] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [deviceName, setDeviceName] = useState('My Workstation');
  const [pairResult, setPairResult] = useState<any>(null);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = async () => {
    try {
      const [p, d] = await Promise.all([
        apiRequest(`/api/projects/${projectId}`),
        apiRequest(`/api/projects/${projectId}/devices`).catch(() => ({ devices: [] })),
      ]);
      setProject(p);
      setName(p.name);
      setDesc(p.description ?? '');
      setDevices(d.devices ?? []);
    } catch (err: any) {
      setError(err.message || 'Failed to load project settings');
    }
  };

  useEffect(() => {
    void load();
  }, [projectId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`/api/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, description: desc }),
      });
      setSaved('Project settings updated.');
      setTimeout(() => setSaved(''), 2500);
    } catch (err: any) {
      setError(err.message || 'Unable to update project settings');
    }
  };

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest(`/api/projects/${projectId}/devices/pair`, {
        method: 'POST',
        body: JSON.stringify({ name: deviceName, platform: 'desktop' }),
      });
      setPairResult(res);
      await load();
    } catch (err: any) {
      setError(err.message || 'Unable to issue pairing token');
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setError('');
    try {
      await apiRequest(`/api/projects/${projectId}/devices/${deviceId}`, { method: 'DELETE' });
      await load();
    } catch (err: any) {
      setError(err.message || 'Unable to revoke device');
    }
  };

  const handleDeleteProject = async () => {
    setError('');
    try {
      await apiRequest(`/api/projects/${projectId}`, { method: 'DELETE' });
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Unable to delete project');
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {error && (
        <div className="p-2.5 rounded bg-red-500/10 border border-red-500/30 text-red-300">
          {error}
        </div>
      )}
      <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-semibold">Project Settings</h1>
          {project?.role && (
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-nx-panel border border-nx-border text-nx-muted">
              Your role: {project.role}
            </span>
          )}
        </div>
        <form onSubmit={handleSave} className="space-y-3 max-w-md">
          <div>
            <label className="block text-nx-muted mb-1">Project Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded bg-nx-bg border border-nx-border" />
          </div>
          <div>
            <label className="block text-nx-muted mb-1">Description</label>
            <textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} className="w-full px-3 py-2 rounded bg-nx-bg border border-nx-border" />
          </div>
          <div className="flex items-center gap-3">
            <button type="submit" className="px-4 py-2 rounded bg-nx-accent hover:bg-nx-accentHover text-white font-medium">Save Project</button>
            {saved && <span className="text-emerald-400">{saved}</span>}
          </div>
        </form>
      </div>

      <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Laptop className="w-4 h-4 text-indigo-400" />
          <h2 className="text-sm font-semibold">Paired Local Workspace Agents (Hybrid Execution)</h2>
        </div>
        <form onSubmit={handlePair} className="flex gap-2 max-w-md">
          <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} className="flex-1 px-3 py-1.5 rounded bg-nx-bg border border-nx-border" />
          <button type="submit" className="px-3.5 py-1.5 rounded bg-nx-accent hover:bg-nx-accentHover text-white font-medium">Issue Pairing Token</button>
        </form>
        {pairResult && (
          <div className="p-3 rounded bg-nx-panel border border-indigo-500/40 font-mono text-[11px] space-y-1">
            <div className="text-indigo-300">Run this command on your local machine:</div>
            <div className="break-all text-nx-text">
              pnpm --filter @nexus/local-agent dev -- --url {pairResult.realtimeWsUrl} --dir ./local-sync
            </div>
          </div>
        )}
        <div className="space-y-1.5">
          {devices.length === 0 ? (
            <div className="text-nx-subtle">No local workspace devices paired yet.</div>
          ) : (
            devices.map((d) => (
              <div key={d.id} className="flex items-center justify-between px-3 py-2 rounded bg-nx-panel border border-nx-border font-mono">
                <span>{d.name} ({d.platform})</span>
                <div className="flex items-center gap-3">
                  <span className={d.status === 'online' ? 'text-emerald-400' : 'text-nx-subtle'}>{d.status}</span>
                  <button
                    type="button"
                    aria-label={`Revoke ${d.name}`}
                    onClick={() => void handleRevokeDevice(d.id)}
                    className="text-nx-subtle hover:text-red-400"
                    title="Revoke & disconnect device"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {project?.role === 'OWNER' && (
        <div className="rounded border border-red-500/30 bg-red-500/5 p-6 space-y-3">
          <div className="flex items-center gap-2 text-red-400 font-semibold">
            <AlertTriangle className="w-4 h-4" />
            <span>Danger Zone</span>
          </div>
          <p className="text-nx-muted">
            Permanently delete this project, its workspace files, agent history, and chat threads.
          </p>
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="px-3.5 py-1.5 rounded border border-red-500/40 text-red-300 hover:bg-red-500/15 font-medium"
            >
              Delete Project
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDeleteProject()}
                className="px-3.5 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white font-medium"
              >
                Confirm Permanent Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-3 py-1.5 rounded border border-nx-border text-nx-muted hover:text-nx-text"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ProjectMembersPage() {
  const { projectId = '' } = useParams();
  const [members, setMembers] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('DEVELOPER');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const list = await apiRequest(`/api/projects/${projectId}/members`);
    setMembers(list ?? []);
  };

  useEffect(() => {
    void load();
  }, [projectId]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    try {
      await apiRequest(`/api/projects/${projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      });
      setEmail('');
      setMsg('Member invited.');
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-4 text-xs">
      <h1 className="text-base font-semibold">Project Members & RBAC</h1>
      <form onSubmit={handleInvite} className="flex flex-wrap gap-2">
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@nexus.dev" className="flex-1 min-w-[200px] px-3 py-1.5 rounded bg-nx-bg border border-nx-border" />
        <select value={role} onChange={(e) => setRole(e.target.value)} className="px-2.5 py-1.5 rounded bg-nx-bg border border-nx-border">
          <option value="DEVELOPER">DEVELOPER</option>
          <option value="ADMIN">ADMIN</option>
          <option value="REVIEWER">REVIEWER</option>
          <option value="VIEWER">VIEWER</option>
        </select>
        <button type="submit" className="px-3.5 py-1.5 rounded bg-nx-accent text-white font-medium inline-flex items-center gap-1">
          <UserPlus className="w-3.5 h-3.5" /> Add Member
        </button>
      </form>
      {msg && <div className="text-indigo-300">{msg}</div>}
      <div className="space-y-2">
        {members.map((m) => (
          <div key={m.id} className="flex items-center justify-between px-3 py-2.5 rounded bg-nx-panel border border-nx-border">
            <div>
              <div className="font-medium">{m.name} <span className="text-nx-subtle font-mono">@{m.handle}</span></div>
              <div className="text-nx-subtle text-[11px]">{m.email}</div>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label={`Role for ${m.name}`}
                value={m.role}
                onChange={async (e) => {
                  setMsg('');
                  try {
                    await apiRequest(`/api/projects/${projectId}/members/${m.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ role: e.target.value }),
                    });
                    setMsg(`Updated ${m.name}'s role to ${e.target.value}.`);
                    await load();
                  } catch (err: any) {
                    setMsg(`Error: ${err.message}`);
                  }
                }}
                className="px-2 py-1 rounded bg-nx-bg border border-nx-border font-mono text-[11px]"
              >
                <option value="OWNER">OWNER</option>
                <option value="ADMIN">ADMIN</option>
                <option value="DEVELOPER">DEVELOPER</option>
                <option value="REVIEWER">REVIEWER</option>
                <option value="VIEWER">VIEWER</option>
              </select>
              {m.role !== 'OWNER' && (
                <button
                  type="button"
                  aria-label={`Remove ${m.name}`}
                  onClick={async () => {
                    setMsg('');
                    try {
                      await apiRequest(`/api/projects/${projectId}/members/${m.id}`, { method: 'DELETE' });
                      setMsg(`Removed ${m.name} from project.`);
                      await load();
                    } catch (err: any) {
                      setMsg(`Error: ${err.message}`);
                    }
                  }}
                  className="text-nx-subtle hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProjectActivityPage() {
  const { projectId = '' } = useParams();
  const [data, setData] = useState<{ events: any[]; auditLogs: any[] }>({ events: [], auditLogs: [] });

  useEffect(() => {
    void apiRequest(`/api/projects/${projectId}/activity`).then(setData).catch(() => {});
  }, [projectId]);

  return (
    <div className="space-y-5 text-xs">
      <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-3">
        <h1 className="text-base font-semibold">Project Event Stream</h1>
        <div className="space-y-1.5 max-h-80 overflow-y-auto font-mono">
          {data.events.map((ev) => (
            <div key={ev.id} className="px-3 py-2 rounded bg-nx-panel border border-nx-border flex items-center justify-between gap-2">
              <span className="text-indigo-400">{ev.type}</span>
              <span className="text-nx-subtle truncate">{JSON.stringify(ev.payload).slice(0, 90)}</span>
              <span className="text-nx-subtle shrink-0">{new Date(ev.createdAt).toLocaleTimeString()}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-3">
        <h2 className="text-sm font-semibold">Security Audit Log</h2>
        <div className="space-y-1.5 max-h-64 overflow-y-auto font-mono">
          {data.auditLogs.map((a) => (
            <div key={a.id} className="px-3 py-2 rounded bg-nx-bg border border-nx-border flex items-center justify-between">
              <span className="text-emerald-400">{a.action}</span>
              <span className="text-nx-subtle">{a.resourceType} · {a.actorId}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProjectHistoryPage() {
  const { projectId = '' } = useParams();
  const [history, setHistory] = useState<{ fileVersions: any[]; gitSnapshots: any[] }>({
    fileVersions: [],
    gitSnapshots: [],
  });
  const [msg, setMsg] = useState('');

  const load = async () => {
    const res = await apiRequest(`/api/projects/${projectId}/history`);
    setHistory(res);
  };

  useEffect(() => {
    void load();
  }, [projectId]);

  return (
    <div className="space-y-5 text-xs">
      {msg && <div className="p-2.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">{msg}</div>}
      <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-3">
        <h1 className="text-base font-semibold">Git Snapshots</h1>
        <div className="space-y-2">
          {history.gitSnapshots.map((s) => (
            <div key={s.id} className="p-3 rounded bg-nx-panel border border-nx-border flex items-center justify-between">
              <div>
                <div className="font-mono text-indigo-400">{s.commitHash} · {s.branch}</div>
                <div className="text-nx-text mt-0.5">{s.message}</div>
                <div className="text-nx-subtle text-[11px]">{s.authorName}</div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiRequest(`/api/projects/${projectId}/git/restore`, {
                      method: 'POST',
                      body: JSON.stringify({ commitHash: s.commitHash }),
                    });
                    setMsg(`Restored project files to snapshot ${s.commitHash}`);
                    await load();
                  } catch (err: any) {
                    setMsg(`Restore failed: ${err.message}`);
                  }
                }}
                className="px-2.5 py-1 rounded border border-nx-border hover:bg-nx-elevated inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Restore
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-3">
        <h2 className="text-sm font-semibold">File Revision History</h2>
        <div className="space-y-1.5 max-h-72 overflow-y-auto font-mono">
          {history.fileVersions.map((v) => (
            <div key={v.id} className="px-3 py-2 rounded bg-nx-bg border border-nx-border flex items-center justify-between">
              <span>{v.path} <span className="text-indigo-400">rev {v.revision}</span></span>
              <span className="text-nx-subtle">{v.authorType} · {v.summary}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
