import { useState, type FormEvent } from 'react';
import type { AuthResponse, AuthUser } from '../../../server/src/shared/types';
import { login, signup } from '../api/client';

interface AuthBarProps {
  user: AuthUser | null;
  onAuthSuccess: (auth: AuthResponse) => void;
  onLogout: () => void;
}

export function AuthBar({ user, onAuthSuccess, onLogout }: AuthBarProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result =
        mode === 'login'
          ? await login(email, password)
          : await signup(email, password, name);
      onAuthSuccess(result);
      setOpen(false);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold tracking-tight text-white">
            Krikbuzz <span className="text-emerald-400">Live</span>
          </h1>
        </div>

        {user ? (
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 ring-1 ring-white/10">
              {user.name || user.email}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-white/20"
            >
              Sign out
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            className="rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            {open ? 'Close' : 'Sign in / Join'}
          </button>
        )}
      </div>

      {!user && open && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          aria-label="Account authentication"
          className="space-y-3 rounded-3xl bg-slate-900/90 p-4 ring-1 ring-white/10"
        >
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 rounded-xl py-1.5 text-xs font-bold ${
                mode === 'login' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`flex-1 rounded-xl py-1.5 text-xs font-bold ${
                mode === 'signup' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Create fan account
            </button>
          </div>

          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-xl bg-slate-950 px-3 py-2 text-sm text-white ring-1 ring-white/10"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl bg-slate-950 px-3 py-2 text-sm text-white ring-1 ring-white/10"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl bg-slate-950 px-3 py-2 text-sm text-white ring-1 ring-white/10"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-rose-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-2xl bg-emerald-500 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {submitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Sign up'}
          </button>
        </form>
      )}
    </div>
  );
}
