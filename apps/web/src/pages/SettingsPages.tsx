import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  ArrowLeft,
  Cpu,
  CreditCard,
  Key,
  Link2,
  Moon,
  Palette,
  ShieldCheck,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import { NexusLogo } from '../components/NexusLogo';
import { apiRequest } from '../lib/api';
import { useAuthStore } from '../store/auth';

export function SettingsLayout() {
  return (
    <div className="min-h-screen bg-nx-bg text-nx-text flex flex-col">
      <header className="h-12 border-b border-nx-border bg-nx-chrome px-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link to="/dashboard"><NexusLogo /></Link>
          <span className="text-xs text-nx-subtle">/ Settings</span>
        </div>
        <Link
          to="/dashboard"
          className="px-2.5 py-1 rounded border border-nx-border hover:bg-nx-elevated text-xs inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
        </Link>
      </header>
      <div className="max-w-5xl w-full mx-auto px-6 py-8 grid grid-cols-1 md:grid-cols-12 gap-6 flex-1">
        <nav className="md:col-span-3 space-y-1 text-xs">
          {[
            { to: '/settings/profile', icon: User, label: 'Profile' },
            { to: '/settings/ai', icon: Cpu, label: 'AI Models & Keys' },
            { to: '/settings/appearance', icon: Palette, label: 'Appearance' },
            { to: '/settings/billing', icon: CreditCard, label: 'Usage & Billing' },
            { to: '/settings/connections', icon: Link2, label: 'Connections' },
          ].map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 rounded font-medium transition-colors ${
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

export function ProfileSettingsPage() {
  const { user, updateUser } = useAuthStore();
  const [name, setName] = useState(user?.name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatarColor, setAvatarColor] = useState(user?.avatarColor ?? '#3b82f6');
  const [saved, setSaved] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name, bio, avatarColor }),
    });
    updateUser(res);
    setSaved('Profile saved.');
    setTimeout(() => setSaved(''), 2000);
  };

  return (
    <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-4">
      <div>
        <h1 className="text-base font-semibold">Developer Profile</h1>
        <p className="text-xs text-nx-muted">Visible to collaborators in multiplayer cursors and group chat.</p>
      </div>
      <form onSubmit={handleSave} className="space-y-4 text-xs max-w-md">
        <div>
          <label className="block text-nx-muted mb-1">Display name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded bg-nx-bg border border-nx-border" />
        </div>
        <div>
          <label className="block text-nx-muted mb-1">Bio / Role</label>
          <input value={bio} onChange={(e) => setBio(e.target.value)} className="w-full px-3 py-2 rounded bg-nx-bg border border-nx-border" />
        </div>
        <div>
          <label className="block text-nx-muted mb-1">Collaborator Cursor Color</label>
          <div className="flex gap-2">
            {['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setAvatarColor(c)}
                className={`w-6 h-6 rounded-full border-2 ${avatarColor === c ? 'border-white scale-110' : 'border-transparent'}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" className="px-4 py-2 rounded bg-nx-accent hover:bg-nx-accentHover text-white font-medium">
            Save Changes
          </button>
          {saved && <span className="text-emerald-400">{saved}</span>}
        </div>
      </form>
    </div>
  );
}

export function AiSettingsPage() {
  const { user, updateUser } = useAuthStore();
  const [models, setModels] = useState<any[]>([]);
  const [creds, setCreds] = useState<any[]>([]);
  const [provider, setProvider] = useState('openai');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [defaultModel, setDefaultModel] = useState(user?.defaultModel ?? 'nexus-coder-v1');
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    const [m, c] = await Promise.all([
      apiRequest('/api/providers/models'),
      apiRequest('/api/providers/credentials'),
    ]);
    setModels(m.models ?? []);
    setCreds(c.credentials ?? []);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) return;
    await apiRequest('/api/providers/credentials', {
      method: 'POST',
      body: JSON.stringify({ provider, apiKey: apiKey.trim(), baseUrl: baseUrl.trim() || undefined }),
    });
    setApiKey('');
    setBaseUrl('');
    setFeedback(`Encrypted ${provider} API key saved (AES-256-GCM).`);
    await load();
  };

  const handleDeleteKey = async (id: string) => {
    await apiRequest(`/api/providers/credentials/${id}`, { method: 'DELETE' });
    await load();
  };

  const handleSaveDefaultModel = async (modelId: string) => {
    setDefaultModel(modelId);
    const spec = models.find((m) => m.id === modelId);
    const res = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ defaultProvider: spec?.provider ?? 'nexus-builtin', defaultModel: modelId }),
    });
    updateUser(res);
    setFeedback(`Default model set to ${modelId}`);
  };

  return (
    <div className="space-y-5">
      <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-base font-semibold">Encrypted AI Provider Keys</h1>
            <p className="text-xs text-nx-muted mt-0.5">
              Keys are encrypted server-side with AES-256-GCM and never returned to the browser.
            </p>
          </div>
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
        </div>

        {feedback && <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">{feedback}</div>}

        <form onSubmit={handleSaveKey} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            className="sm:col-span-3 px-2.5 py-2 rounded bg-nx-bg border border-nx-border"
          >
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="gemini">Google Gemini</option>
            <option value="openrouter">OpenRouter</option>
            <option value="custom">Custom OpenAI-Compatible</option>
          </select>
          <input
            type="password"
            required
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Paste provider API key (never stored plaintext)"
            className="sm:col-span-6 px-3 py-2 rounded bg-nx-bg border border-nx-border font-mono"
          />
          <button type="submit" className="sm:col-span-3 px-3 py-2 rounded bg-nx-accent hover:bg-nx-accentHover text-white font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
            <Key className="w-3.5 h-3.5 shrink-0" /> Encrypt & Save
          </button>
          {provider === 'custom' && (
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="Custom Base URL (e.g. http://localhost:11434/v1)"
              className="sm:col-span-12 px-3 py-2 rounded bg-nx-bg border border-nx-border font-mono"
            />
          )}
        </form>

        <div className="space-y-2 pt-2">
          {creds.length === 0 ? (
            <p className="text-xs text-nx-subtle">No personal provider API keys stored yet. Built-in workspace assistant remains available.</p>
          ) : (
            creds.map((c) => (
              <div key={c.id} className="flex items-center justify-between px-3 py-2 rounded bg-nx-panel border border-nx-border text-xs font-mono">
                <div className="flex items-center gap-3">
                  <span className="uppercase text-indigo-400">{c.provider}</span>
                  <span className="text-nx-muted">{c.maskedKey}</span>
                </div>
                <button onClick={() => void handleDeleteKey(c.id)} className="text-nx-subtle hover:text-red-400">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-3">
        <h2 className="text-sm font-semibold">Model Capability Registry</h2>
        <div className="space-y-2 text-xs">
          {models.map((m) => (
            <div
              key={m.id}
              className={`p-3 rounded border flex items-center justify-between gap-3 ${
                defaultModel === m.id ? 'border-indigo-500 bg-nx-panel' : 'border-nx-border bg-nx-bg'
              }`}
            >
              <div>
                <div className="font-medium flex items-center gap-2">
                  <span>{m.displayName}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-nx-elevated text-nx-muted">{m.provider}</span>
                  {m.configured ? (
                    <span className="text-[10px] font-mono text-emerald-400">Ready</span>
                  ) : (
                    <span className="text-[10px] font-mono text-amber-400">Key Required</span>
                  )}
                </div>
                <div className="text-[11px] text-nx-subtle mt-0.5">
                  Context: {(m.capabilities.contextWindow / 1000).toFixed(0)}k · Tools: {m.capabilities.toolCalling ? 'Yes' : 'No'} · Vision: {m.capabilities.vision ? 'Yes' : 'No'}
                </div>
              </div>
              <button
                onClick={() => void handleSaveDefaultModel(m.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                  defaultModel === m.id ? 'bg-indigo-600 text-white' : 'border border-nx-border hover:bg-nx-elevated'
                }`}
              >
                {defaultModel === m.id ? 'Default' : 'Set Default'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AppearanceSettingsPage() {
  const { theme, setTheme } = useAuthStore();
  return (
    <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-4">
      <h1 className="text-base font-semibold">Appearance & Theme</h1>
      <p className="text-xs text-nx-muted">Choose between NEXUS Dark (default developer surface) and Light theme.</p>
      <div className="grid grid-cols-2 gap-3 max-w-md text-xs">
        <button
          onClick={() => setTheme('dark')}
          className={`p-4 rounded border text-left space-y-2 ${theme === 'dark' ? 'border-indigo-500 bg-nx-panel' : 'border-nx-border bg-nx-bg'}`}
        >
          <Moon className="w-4 h-4 text-indigo-400" />
          <div className="font-medium">NEXUS Dark</div>
          <div className="text-[11px] text-nx-subtle">High-contrast dark chrome optimized for long coding sessions.</div>
        </button>
        <button
          onClick={() => setTheme('light')}
          className={`p-4 rounded border text-left space-y-2 ${theme === 'light' ? 'border-indigo-500 bg-nx-panel' : 'border-nx-border bg-nx-bg'}`}
        >
          <Sun className="w-4 h-4 text-amber-400" />
          <div className="font-medium">NEXUS Light</div>
          <div className="text-[11px] text-nx-subtle">Clean daylight theme with crisp borders.</div>
        </button>
      </div>
    </div>
  );
}

export function BillingSettingsPage() {
  const [usage, setUsage] = useState<any>(null);
  useEffect(() => {
    void apiRequest('/api/usage').then(setUsage).catch(() => {});
  }, []);

  return (
    <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-4">
      <h1 className="text-base font-semibold">Usage & Billing</h1>
      <div className="grid grid-cols-3 gap-3 text-xs">
        <div className="p-3.5 rounded bg-nx-panel border border-nx-border">
          <div className="text-nx-subtle">Total Tokens</div>
          <div className="text-xl font-mono font-semibold mt-1">{(usage?.totalTokens ?? 0).toLocaleString()}</div>
        </div>
        <div className="p-3.5 rounded bg-nx-panel border border-nx-border">
          <div className="text-nx-subtle">Estimated Cost (USD)</div>
          <div className="text-xl font-mono font-semibold mt-1">${(usage?.totalCostUsd ?? 0).toFixed(4)}</div>
        </div>
        <div className="p-3.5 rounded bg-nx-panel border border-nx-border">
          <div className="text-nx-subtle">Plan</div>
          <div className="text-xl font-semibold mt-1 text-indigo-400">Developer</div>
        </div>
      </div>
      <div className="space-y-1.5 text-xs">
        <div className="text-[11px] font-semibold text-nx-subtle uppercase">Usage by Model</div>
        {Object.entries(usage?.byModel ?? {}).length === 0 ? (
          <p className="text-nx-subtle">No AI token usage recorded yet.</p>
        ) : (
          Object.entries(usage.byModel).map(([model, stats]: [string, any]) => (
            <div key={model} className="flex items-center justify-between px-3 py-2 rounded bg-nx-bg border border-nx-border font-mono">
              <span>{model}</span>
              <span>{stats.tokens.toLocaleString()} tokens · {stats.runs} runs · ${stats.costUsd.toFixed(4)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function ConnectionsSettingsPage() {
  const [googleStatus, setGoogleStatus] = useState<{ configured: boolean; callbackUrl: string } | null>(null);
  useEffect(() => {
    void apiRequest('/api/auth/google/status').then(setGoogleStatus).catch(() => {});
  }, []);

  return (
    <div className="rounded border border-nx-border bg-nx-chrome p-6 space-y-4 text-xs">
      <h1 className="text-base font-semibold">Connected Providers & Integrations</h1>
      <div className="p-4 rounded bg-nx-panel border border-nx-border flex items-center justify-between">
        <div>
          <div className="font-semibold">Google OAuth</div>
          <div className="text-nx-muted mt-0.5">
            {googleStatus?.configured
              ? 'Configured and ready for SSO.'
              : 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend .env to enable Google sign-in.'}
          </div>
        </div>
        <span className={`font-mono px-2 py-0.5 rounded ${googleStatus?.configured ? 'bg-emerald-500/20 text-emerald-300' : 'bg-nx-elevated text-nx-subtle'}`}>
          {googleStatus?.configured ? 'Configured' : 'Env Required'}
        </span>
      </div>
      <div className="p-4 rounded bg-nx-panel border border-nx-border">
        <div className="font-semibold">Local Workspace Agent & Tauri Desktop</div>
        <div className="text-nx-muted mt-1">
          Pair any workstation from a project’s Settings page to synchronize files and execute authorized local commands via outbound authenticated WebSocket.
        </div>
      </div>
    </div>
  );
}
