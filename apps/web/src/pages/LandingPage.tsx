import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  Check,
  Code2,
  Cpu,
  GitBranch,
  Lock,
  MessageSquare,
  Shield,
  Terminal,
  Users,
  Zap,
} from 'lucide-react';
import { NexusLogo } from '../components/NexusLogo';
import { useAuthStore } from '../store/auth';

export function LandingPage() {
  const user = useAuthStore((s) => s.user);

  return (
    <div className="min-h-screen bg-nx-bg text-nx-text flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 h-14 border-b border-nx-border bg-nx-bg/90 backdrop-blur">
        <div className="max-w-7xl mx-auto h-full px-6 flex items-center justify-between">
          <Link to="/">
            <NexusLogo />
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-xs font-medium text-nx-muted">
            <a href="#features" className="hover:text-nx-text transition-colors">Features</a>
            <a href="#multiplayer" className="hover:text-nx-text transition-colors">Multiplayer</a>
            <a href="#agents" className="hover:text-nx-text transition-colors">AI Agents</a>
            <a href="#security" className="hover:text-nx-text transition-colors">Security</a>
            <a href="#pricing" className="hover:text-nx-text transition-colors">Pricing</a>
          </nav>
          <div className="flex items-center gap-3">
            {user ? (
              <Link
                to="/dashboard"
                className="px-3.5 py-1.5 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                Open Dashboard <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <>
                <Link to="/login" className="px-3 py-1.5 text-xs font-medium text-nx-muted hover:text-nx-text transition-colors">
                  Sign in
                </Link>
                <Link
                  to="/signup"
                  className="px-3.5 py-1.5 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  Start Building <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="max-w-7xl mx-auto px-6 pt-20 pb-16">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-nx-border bg-nx-panel text-[11px] font-mono text-nx-muted mb-6">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Yjs CRDT + Multi-Agent Orchestrator + Sandboxed Execution
            </div>
            <h1 className="text-4xl sm:text-6xl font-semibold tracking-tight leading-[1.08] text-nx-text">
              Build together. Think together. Ship together.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-nx-muted max-w-2xl leading-relaxed">
              The collaborative AI-native IDE where developers and their AI agents build software as one team.
              Edit code simultaneously in Monaco, run commands in isolated sandboxes, and coordinate private personal agents alongside a shared project AI.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to={user ? '/dashboard' : '/signup'}
                className="px-5 py-2.5 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
              >
                {user ? 'Launch Workspace' : 'Create Free Workspace'}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/login"
                className="px-5 py-2.5 rounded border border-nx-border bg-nx-chrome hover:bg-nx-elevated text-sm font-medium text-nx-text transition-colors"
              >
                Sign in with Demo Team
              </Link>
            </div>
          </div>

          {/* IDE Architectural Preview Frame */}
          <div className="mt-14 rounded-lg border border-nx-border bg-nx-chrome overflow-hidden shadow-2xl">
            <div className="h-10 border-b border-nx-border px-4 flex items-center justify-between text-xs bg-nx-panel">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-nx-border" />
                  <span className="w-2.5 h-2.5 rounded-full bg-nx-border" />
                  <span className="w-2.5 h-2.5 rounded-full bg-nx-border" />
                </div>
                <span className="font-mono text-nx-text">pulse-analytics-api</span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-nx-elevated border border-nx-border text-[11px] font-mono text-nx-muted">
                  <GitBranch className="w-3 h-3 text-indigo-400" /> main
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex -space-x-1.5">
                  <span className="w-6 h-6 rounded-full bg-blue-600 text-[10px] font-semibold flex items-center justify-center border border-nx-chrome">AR</span>
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-[10px] font-semibold flex items-center justify-center border border-nx-chrome">MC</span>
                  <span className="w-6 h-6 rounded-full bg-violet-600 text-[10px] font-semibold flex items-center justify-center border border-nx-chrome">AI</span>
                </div>
                <span className="text-[11px] font-mono text-emerald-400">CRDT Synced</span>
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[340px] divide-y lg:divide-y-0 lg:divide-x divide-nx-border text-xs font-mono">
              <div className="lg:col-span-3 p-3 bg-nx-chrome space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-nx-subtle mb-2">Explorer</div>
                <div className="text-nx-muted pl-1">src/</div>
                <div className="pl-4 py-1 rounded bg-nx-elevated text-nx-text flex items-center justify-between">
                  <span>metrics.js</span>
                  <span className="text-[10px] text-indigo-400">rev 4</span>
                </div>
                <div className="pl-4 py-1 text-nx-muted">index.js</div>
                <div className="text-nx-muted pl-1 pt-1">tests/</div>
                <div className="pl-4 py-1 text-nx-muted">metrics.test.js</div>
                <div className="pt-4 border-t border-nx-border mt-4">
                  <div className="text-[10px] uppercase tracking-wider text-nx-subtle mb-2">Active Agents</div>
                  <div className="flex items-center justify-between py-1 text-nx-muted">
                    <span className="text-blue-400">@AlexAI</span>
                    <span className="text-[10px] text-emerald-400">IDLE</span>
                  </div>
                  <div className="flex items-center justify-between py-1 text-nx-muted">
                    <span className="text-violet-400">@SharedAI</span>
                    <span className="text-[10px] text-amber-400">VALIDATING</span>
                  </div>
                </div>
              </div>
              <div className="lg:col-span-5 p-4 bg-nx-bg leading-6 overflow-x-auto">
                <div className="text-nx-subtle mb-2">// src/metrics.js — Yjs collaborative buffer</div>
                <div><span className="text-indigo-400">class</span> <span className="text-amber-300">MetricsStore</span> {'{'}</div>
                <div className="pl-4">record(name, value, tags = {'{}'}) {'{'}</div>
                <div className="pl-8 bg-blue-500/15 border-l-2 border-blue-500 flex items-center justify-between pr-2">
                  <span><span className="text-indigo-400">if</span> (typeof value !== <span className="text-emerald-400">'number'</span>) <span className="text-indigo-400">throw</span>;</span>
                  <span className="text-[10px] bg-blue-600 text-white px-1 rounded">Alex</span>
                </div>
                <div className="pl-8 bg-emerald-500/15 border-l-2 border-emerald-500 flex items-center justify-between pr-2 mt-0.5">
                  <span>this.events.push({'{'} name, value, tags {'}'});</span>
                  <span className="text-[10px] bg-emerald-600 text-white px-1 rounded">Maya</span>
                </div>
                <div className="pl-4">{'}'}</div>
                <div>{'}'}</div>
              </div>
              <div className="lg:col-span-4 p-3 bg-nx-chrome flex flex-col justify-between gap-3 font-sans">
                <div>
                  <div className="flex items-center gap-2 border-b border-nx-border pb-2 mb-3 text-[11px] font-medium">
                    <span className="px-2 py-0.5 rounded bg-nx-elevated text-nx-text">Personal AI</span>
                    <span className="px-2 py-0.5 text-nx-muted">Shared AI</span>
                    <span className="px-2 py-0.5 text-nx-muted">Group Chat</span>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    <div className="p-2.5 rounded bg-nx-panel border border-nx-border">
                      <div className="text-[11px] font-medium text-blue-400 mb-1">Alex Rivera</div>
                      <p className="text-nx-muted">@TestingAgent verify metrics.js against rev 4 and run unit tests.</p>
                    </div>
                    <div className="p-2.5 rounded bg-nx-panel border border-indigo-500/30">
                      <div className="text-[11px] font-medium text-violet-400 mb-1 flex items-center justify-between">
                        <span>TestingAgent</span>
                        <span className="font-mono text-[10px] text-emerald-400">tool: run_tests</span>
                      </div>
                      <p className="text-nx-text">Patched <code className="font-mono text-[11px]">tests/metrics.test.js</code> (rev 1 → 2) with zero conflicts. All assertions passed in 142ms.</p>
                    </div>
                  </div>
                </div>
                <div className="px-2.5 py-1.5 rounded bg-nx-bg border border-nx-border text-[11px] text-nx-subtle font-mono">
                  $ npm test → ALL METRICS TESTS PASSED (exit 0)
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="border-t border-nx-border bg-nx-chrome/40 py-16">
          <div className="max-w-7xl mx-auto px-6">
            <h2 className="text-2xl font-semibold tracking-tight mb-2">Engineered for real teams and autonomous agents</h2>
            <p className="text-sm text-nx-muted mb-10 max-w-2xl">
              Every primitive is backed by real infrastructure: PostgreSQL persistence, Yjs CRDT documents, conflict-checked patches, Git snapshots, and sandboxed command execution.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                {
                  icon: Users,
                  title: 'True CRDT Multiplayer Editing',
                  desc: 'Edit the same files in Monaco simultaneously via Yjs with live collaborator cursors, presence, and automatic offline reconnection.',
                },
                {
                  icon: Bot,
                  title: 'Personal + Shared + Specialized AI',
                  desc: 'Every developer has a private Personal AI alongside a Shared Project AI and role-specific agents (Testing, Reviewer, Security, Docs).',
                },
                {
                  icon: Code2,
                  title: 'Conflict-Safe Revision Patching',
                  desc: 'AI edits validate base revisions and detect overlapping changes instead of silently overwriting a teammate’s work.',
                },
                {
                  icon: MessageSquare,
                  title: 'Unified Team & Agent Chat',
                  desc: 'Chat in real time with teammates and @mention @AlexAI, @SharedAI, or @TestingAgent directly in threads with server-side RBAC.',
                },
                {
                  icon: Terminal,
                  title: 'Isolated Cloud & Hybrid Execution',
                  desc: 'Run builds and tests inside Docker or confined sandboxes, or pair your own workstation via the Local Workspace Agent & Tauri desktop app.',
                },
                {
                  icon: Shield,
                  title: 'Zero-Trust Tool Gateway',
                  desc: 'AES-256-GCM encrypted API keys, path traversal guards, secret redaction, audit logs, and explicit human approval gates.',
                },
              ].map((item) => (
                <div key={item.title} className="p-5 rounded border border-nx-border bg-nx-chrome">
                  <item.icon className="w-4 h-4 text-indigo-400 mb-3" />
                  <h3 className="text-sm font-semibold mb-1.5">{item.title}</h3>
                  <p className="text-xs text-nx-muted leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Supported Providers + Security */}
        <section id="agents" className="max-w-7xl mx-auto px-6 py-16 grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div id="multiplayer" className="p-6 rounded border border-nx-border bg-nx-chrome">
            <div className="flex items-center gap-2 text-xs font-mono text-indigo-400 mb-2">
              <Cpu className="w-3.5 h-3.5" /> PROVIDER-INDEPENDENT MODEL LAYER
            </div>
            <h3 className="text-xl font-semibold mb-3">Bring your preferred models & keys</h3>
            <p className="text-xs text-nx-muted leading-relaxed mb-5">
              Each developer selects their own model per agent. Keys are encrypted at rest with AES-256-GCM and never touch browser code.
            </p>
            <div className="grid grid-cols-2 gap-2.5 text-xs font-mono">
              {['OpenAI (GPT-4.1, GPT-4o)', 'Anthropic (Claude 3.7)', 'Google Gemini (2.5 Pro/Flash)', 'OpenRouter & Custom Endpoints'].map((p) => (
                <div key={p} className="px-3 py-2 rounded bg-nx-panel border border-nx-border text-nx-text">
                  {p}
                </div>
              ))}
            </div>
          </div>

          <div id="security" className="p-6 rounded border border-nx-border bg-nx-chrome">
            <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 mb-2">
              <Lock className="w-3.5 h-3.5" /> SECURITY BY ARCHITECTURE
            </div>
            <h3 className="text-xl font-semibold mb-3">Built for production codebases</h3>
            <ul className="space-y-2 text-xs text-nx-muted">
              {[
                'Server-side RBAC (OWNER, ADMIN, DEVELOPER, REVIEWER, VIEWER) on every REST & WebSocket channel',
                'Private Personal AI history strictly isolated per user account',
                'Explicit human approval gate for destructive tools (delete_file, execute_command, git_commit)',
                'Prompt-injection fencing for repository content & automatic log secret redaction',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="border-t border-nx-border py-16">
          <div className="max-w-7xl mx-auto px-6">
            <h2 className="text-2xl font-semibold tracking-tight mb-2">Transparent developer pricing</h2>
            <p className="text-sm text-nx-muted mb-8">Start free with BYOK (Bring Your Own Key) or upgrade for team cloud sandboxes.</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  name: 'Developer',
                  price: '$0',
                  desc: 'For individuals & open-source pairs.',
                  items: ['Unlimited local/sandbox workspaces', 'Real-time Yjs collaboration', 'Personal & Shared AI (BYOK)', 'Git & Terminal integration'],
                },
                {
                  name: 'Team',
                  price: '$29',
                  suffix: '/seat/mo',
                  featured: true,
                  desc: 'For engineering teams shipping together.',
                  items: ['Dedicated Docker sandboxes', 'Unlimited specialized agents', 'Role-based AI approval policies', 'Audit logs & usage analytics'],
                },
                {
                  name: 'Enterprise',
                  price: 'Custom',
                  desc: 'Self-hosted or VPC deployment.',
                  items: ['Self-hosted Postgres & Redis', 'SSO / SAML & SCIM', 'Custom model gateways', 'Dedicated SLA & security review'],
                },
              ].map((tier) => (
                <div
                  key={tier.name}
                  className={`p-6 rounded border ${
                    tier.featured ? 'border-indigo-500 bg-nx-panel' : 'border-nx-border bg-nx-chrome'
                  } flex flex-col justify-between`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-semibold">{tier.name}</span>
                      {tier.featured && (
                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                          Recommended
                        </span>
                      )}
                    </div>
                    <div className="text-3xl font-semibold tracking-tight mb-1">
                      {tier.price}
                      {tier.suffix && <span className="text-xs font-normal text-nx-muted">{tier.suffix}</span>}
                    </div>
                    <p className="text-xs text-nx-muted mb-5">{tier.desc}</p>
                    <ul className="space-y-2 text-xs text-nx-muted mb-6">
                      {tier.items.map((it) => (
                        <li key={it} className="flex items-center gap-2">
                          <Zap className="w-3 h-3 text-indigo-400 shrink-0" />
                          <span>{it}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Link
                    to="/signup"
                    className={`w-full py-2 rounded text-center text-xs font-medium transition-colors ${
                      tier.featured
                        ? 'bg-nx-accent hover:bg-nx-accentHover text-white'
                        : 'border border-nx-border hover:bg-nx-elevated text-nx-text'
                    }`}
                  >
                    Get Started
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-nx-border py-6 px-6 text-xs text-nx-subtle">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <NexusLogo />
          <span>NEXUS Multiplayer AI-Native IDE · Built for real engineering teams.</span>
        </div>
      </footer>
    </div>
  );
}
