import { useRef, useState, type FormEvent } from 'react';
import type { AuthResponse } from '../../../server/src/shared/types';
import { login, signup } from '../api/client';
import { EyeIcon } from './Icons';
import { PillButton } from './PillButton';

interface AuthPageProps {
  onAuthSuccess: (auth: AuthResponse) => void;
  onContinueAsGuest: () => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthPage({ onAuthSuccess, onContinueAsGuest }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
  }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  function switchMode(next: 'login' | 'signup') {
    setMode(next);
    setFieldErrors({});
    setServerError(null);
  }

  function validate(): boolean {
    const errors: { name?: string; email?: string; password?: string } = {};

    if (mode === 'signup' && !name.trim()) {
      errors.name = 'Name is required.';
    }
    if (!EMAIL_RE.test(email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }

    setFieldErrors(errors);

    if (errors.name) {
      nameRef.current?.focus();
      return false;
    }
    if (errors.email) {
      emailRef.current?.focus();
      return false;
    }
    if (errors.password) {
      passwordRef.current?.focus();
      return false;
    }
    return true;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    if (!validate()) return;

    setSubmitting(true);
    try {
      const result =
        mode === 'login'
          ? await login(email.trim(), password)
          : await signup(email.trim(), password, name.trim());
      onAuthSuccess(result);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[#121110] text-white lg:grid lg:grid-cols-12">
      {/* Left branded panel (desktop) + top logo (mobile) */}
      <div className="relative flex flex-col justify-between overflow-hidden px-6 pt-8 pb-6 lg:col-span-6 lg:bg-gradient-to-br lg:from-[#C4161C] lg:via-[#5e1013] lg:to-[#121110] lg:p-12">
        <div>
          <div className="text-lg font-bold tracking-tight text-white">
            Krikbuzz <span className="text-[#F2F25A]">Live</span>
          </div>
          <p className="mt-4 hidden text-4xl font-bold leading-tight tracking-tight text-white lg:block">
            Every ball. Every fan.{' '}
            <span className="rounded-xl bg-[#F2F25A] px-2 text-[#121110]">Live.</span>
          </p>
        </div>

        <ul className="mt-8 hidden space-y-4 text-sm text-white/85 lg:block">
          <li className="flex items-center gap-3">
            <span className="h-2 w-2 rounded-full bg-[#F2F25A]" />
            Real-time ball-by-ball scoreboard &amp; AI commentary
          </li>
          <li className="flex items-center gap-3">
            <span className="h-2 w-2 rounded-full bg-[#F2F25A]" />
            Over-by-over predictions &amp; live fan leaderboard
          </li>
          <li className="flex items-center gap-3">
            <span className="h-2 w-2 rounded-full bg-[#F2F25A]" />
            Moderated fan chat &amp; verified Ask-the-match Q&amp;A
          </li>
        </ul>
      </div>

      {/* Right form / Mobile bottom-sheet card */}
      <div className="flex flex-1 items-end lg:col-span-6 lg:items-center lg:justify-center lg:p-8">
        <main className="w-full rounded-t-[28px] bg-[#232120] p-6 shadow-2xl ring-1 ring-white/[0.08] lg:max-w-md lg:rounded-[28px] lg:p-8">
          <h1 className="text-[28px] font-bold tracking-tight text-white">
            {mode === 'login' ? 'Welcome back' : 'Join the action'}
          </h1>
          <p className="mt-1 text-xs text-white/60">
            {mode === 'login'
              ? 'Sign in to predict overs and join fan chat.'
              : 'Create your free fan account in seconds.'}
          </p>

          {/* Segmented tabs */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mt-5 grid grid-cols-2 gap-1 rounded-full bg-[#1a1816] p-1 ring-1 ring-white/[0.06]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`rounded-full py-2 text-xs font-bold transition ${
                mode === 'login' ? 'bg-[#F2F25A] text-[#121110]' : 'text-white/70 hover:text-white'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`rounded-full py-2 text-xs font-bold transition ${
                mode === 'signup' ? 'bg-[#F2F25A] text-[#121110]' : 'text-white/70 hover:text-white'
              }`}
            >
              Create account
            </button>
          </div>

          {serverError && (
            <div
              role="alert"
              className="mt-4 rounded-[14px] bg-rose-950/60 px-3.5 py-2.5 text-xs font-medium text-rose-200 ring-1 ring-rose-500/40"
            >
              {serverError}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-5 space-y-4">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-white/80">
                  Name
                </label>
                <input
                  ref={nameRef}
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.name)}
                  className="mt-1.5 w-full rounded-[14px] bg-[#1a1816] px-3.5 py-2.5 text-sm text-white ring-1 ring-white/10"
                />
                {fieldErrors.name && (
                  <p role="alert" className="mt-1 text-xs text-rose-300">
                    {fieldErrors.name}
                  </p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-white/80">
                Email
              </label>
              <input
                ref={emailRef}
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                className="mt-1.5 w-full rounded-[14px] bg-[#1a1816] px-3.5 py-2.5 text-sm text-white ring-1 ring-white/10"
              />
              {fieldErrors.email && (
                <p role="alert" className="mt-1 text-xs text-rose-300">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-white/80">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  ref={passwordRef}
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.password)}
                  className="w-full rounded-[14px] bg-[#1a1816] px-3.5 py-2.5 pr-11 text-sm text-white ring-1 ring-white/10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-white/60 hover:text-white"
                >
                  <EyeIcon off={showPassword} className="h-4 w-4" />
                </button>
              </div>
              {fieldErrors.password && (
                <p role="alert" className="mt-1 text-xs text-rose-300">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <PillButton type="submit" variant="yellow" disabled={submitting} className="w-full">
              {submitting ? (
                <span className="inline-flex items-center gap-2">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#121110] border-t-transparent" />
                  {mode === 'login' ? 'Signing in…' : 'Creating account…'}
                </span>
              ) : mode === 'login' ? (
                'Sign in'
              ) : (
                'Create account'
              )}
            </PillButton>
          </form>

          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="text-xs font-semibold text-white/60 underline-offset-4 hover:text-white hover:underline"
            >
              Continue as guest
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
