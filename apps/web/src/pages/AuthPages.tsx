import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, KeyRound, Mail, User } from 'lucide-react';
import { NexusLogo } from '../components/NexusLogo';
import { apiRequest } from '../lib/api';
import { useAuthStore } from '../store/auth';

function GoogleGlyph() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function GoogleAuthButton({ onError }: { onError: (msg: string) => void }) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const apiBase = import.meta.env.VITE_API_URL ?? '';

  useEffect(() => {
    void apiRequest<{ configured: boolean }>('/api/auth/google/status')
      .then((res) => setConfigured(res.configured))
      .catch(() => setConfigured(false));
  }, []);

  const handleClick = () => {
    if (configured === false) {
      onError(
        'Google OAuth is not configured on this server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your server environment.',
      );
      return;
    }
    const redirect = encodeURIComponent(window.location.origin);
    window.location.href = `${apiBase}/api/auth/google?redirect=${redirect}`;
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className="w-full py-2 px-3 rounded border border-nx-border bg-nx-panel hover:bg-nx-elevated text-nx-text text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
    >
      <GoogleGlyph />
      <span>Continue with Google</span>
    </button>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(searchParams.get('error') ?? '');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSession(res.accessToken, res.refreshToken, res.user);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-nx-bg flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Link to="/">
            <NexusLogo />
          </Link>
        </div>
        <div className="rounded border border-nx-border bg-nx-chrome p-6 shadow-xl">
          <h1 className="text-lg font-semibold mb-1">Sign in to NEXUS</h1>
          <p className="text-xs text-nx-muted mb-5">Access your collaborative workspaces and AI agents.</p>

          {error && (
            <div className="mb-4 p-2.5 rounded bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3">
            <GoogleAuthButton onError={setError} />
            <div className="flex items-center gap-3 text-[11px] text-nx-subtle">
              <div className="h-px flex-1 bg-nx-border" />
              <span>or continue with email</span>
              <div className="h-px flex-1 bg-nx-border" />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5 mt-3">
            <div>
              <label className="block text-xs font-medium text-nx-muted mb-1">Email</label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-nx-subtle absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded bg-nx-bg border border-nx-border text-xs text-nx-text focus:outline-none focus:border-nx-accent"
                  placeholder="you@company.com"
                  autoComplete="email"
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-nx-muted">Password</label>
                <Link to="/forgot-password" className="text-[11px] text-indigo-400 hover:underline">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <KeyRound className="w-3.5 h-3.5 text-nx-subtle absolute left-3 top-2.5" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded bg-nx-bg border border-nx-border text-xs text-nx-text focus:outline-none focus:border-nx-accent"
                  placeholder="••••••••"
                  autoComplete="current-password"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 rounded bg-nx-accent hover:bg-nx-accentHover disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-nx-muted">
            New to NEXUS?{' '}
            <Link to="/signup" className="text-indigo-400 hover:underline font-medium">
              Create account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      setSession(res.accessToken, res.refreshToken, res.user);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-nx-bg flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Link to="/">
            <NexusLogo />
          </Link>
        </div>
        <div className="rounded border border-nx-border bg-nx-chrome p-6 shadow-xl">
          <h1 className="text-lg font-semibold mb-1">Create your NEXUS account</h1>
          <p className="text-xs text-nx-muted mb-5">Get your own personal AI agent and collaborative IDE.</p>

          {error && (
            <div className="mb-4 p-2.5 rounded bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3">
            <GoogleAuthButton onError={setError} />
            <div className="flex items-center gap-3 text-[11px] text-nx-subtle">
              <div className="h-px flex-1 bg-nx-border" />
              <span>or register with email</span>
              <div className="h-px flex-1 bg-nx-border" />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5 mt-3">
            <div>
              <label className="block text-xs font-medium text-nx-muted mb-1">Full name</label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-nx-subtle absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded bg-nx-bg border border-nx-border text-xs text-nx-text focus:outline-none focus:border-nx-accent"
                  placeholder="Jordan Lee"
                  autoComplete="name"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-nx-muted mb-1">Work email</label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-nx-subtle absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded bg-nx-bg border border-nx-border text-xs text-nx-text focus:outline-none focus:border-nx-accent"
                  placeholder="jordan@company.com"
                  autoComplete="email"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-nx-muted mb-1">Password (min 8 chars)</label>
              <div className="relative">
                <KeyRound className="w-3.5 h-3.5 text-nx-subtle absolute left-3 top-2.5" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded bg-nx-bg border border-nx-border text-xs text-nx-text focus:outline-none focus:border-nx-accent"
                  placeholder="Create a strong password"
                  autoComplete="new-password"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 rounded bg-nx-accent hover:bg-nx-accentHover disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {submitting ? 'Creating account...' : 'Create account'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-nx-muted">
            Already have an account?{' '}
            <Link to="/login" className="text-indigo-400 hover:underline font-medium">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [error, setError] = useState('');

  useEffect(() => {
    const rawHash = window.location.hash.startsWith('#')
      ? window.location.hash.slice(1)
      : window.location.hash;
    const params = new URLSearchParams(rawHash);
    const accessToken = params.get('accessToken');
    const refreshToken = params.get('refreshToken');

    // Strip tokens from browser URL history immediately
    window.history.replaceState(null, '', window.location.pathname);

    if (!accessToken || !refreshToken) {
      setError('Missing authentication tokens from OAuth callback.');
      return;
    }

    sessionStorage.setItem('nexus_access_token', accessToken);
    sessionStorage.setItem('nexus_refresh_token', refreshToken);
    localStorage.setItem('nexus_access_token', accessToken);
    localStorage.setItem('nexus_refresh_token', refreshToken);

    void apiRequest('/api/auth/me')
      .then((user) => {
        setSession(accessToken, refreshToken, user);
        navigate('/dashboard', { replace: true });
      })
      .catch((err: any) => {
        setError(err.message || 'Failed to complete Google sign-in.');
      });
  }, [navigate, setSession]);

  return (
    <div className="min-h-screen bg-nx-bg flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm rounded border border-nx-border bg-nx-chrome p-6 text-center space-y-3">
        <div className="flex justify-center">
          <NexusLogo />
        </div>
        {error ? (
          <>
            <p className="text-xs text-red-400">{error}</p>
            <Link
              to="/login"
              className="inline-block px-4 py-2 rounded bg-nx-accent text-white text-xs font-medium"
            >
              Return to sign in
            </Link>
          </>
        ) : (
          <p className="text-xs text-nx-muted font-mono">Completing Google sign-in...</p>
        )}
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setInfo(res.message);
      if (res.devResetToken) {
        setToken(res.devResetToken);
        setStep('reset');
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      setStep('done');
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="min-h-screen bg-nx-bg flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Link to="/">
            <NexusLogo />
          </Link>
        </div>
        <div className="rounded border border-nx-border bg-nx-chrome p-6 shadow-xl">
          <h1 className="text-lg font-semibold mb-1">Recover your password</h1>
          <p className="text-xs text-nx-muted mb-5">Reset access to your NEXUS developer account.</p>

          {error && (
            <div className="mb-4 p-2.5 rounded bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
              {error}
            </div>
          )}
          {info && step !== 'done' && (
            <div className="mb-4 p-2.5 rounded bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs">
              {info}
            </div>
          )}

          {step === 'request' && (
            <form onSubmit={handleRequest} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-nx-muted mb-1">Account email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded bg-nx-bg border border-nx-border text-xs text-nx-text focus:outline-none focus:border-nx-accent"
                  placeholder="you@company.com"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium"
              >
                Issue recovery token
              </button>
            </form>
          )}

          {step === 'reset' && (
            <form onSubmit={handleReset} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-nx-muted mb-1">Recovery token</label>
                <input
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="w-full px-3 py-2 rounded bg-nx-bg border border-nx-border text-xs font-mono text-nx-text"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-nx-muted mb-1">New password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded bg-nx-bg border border-nx-border text-xs text-nx-text"
                  placeholder="At least 8 characters"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium"
              >
                Update password
              </button>
            </form>
          )}

          {step === 'done' && (
            <div className="space-y-4 text-center py-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
              <p className="text-xs text-nx-text">Your password has been updated.</p>
              <Link
                to="/login"
                className="block w-full py-2 rounded bg-nx-accent hover:bg-nx-accentHover text-white text-xs font-medium"
              >
                Return to Sign in
              </Link>
            </div>
          )}

          <p className="mt-5 text-center text-xs text-nx-muted">
            <Link to="/login" className="text-indigo-400 hover:underline">
              Back to sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
