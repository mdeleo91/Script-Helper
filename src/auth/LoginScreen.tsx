import React, { useState } from 'react';
import { supabase } from '../lib/supabase';

type Mode = 'signin' | 'signup';

export default function LoginScreen() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        // When email confirmation is on, there's no active session yet.
        if (!data.session) {
          setNotice('Check your email to confirm your account, then sign in.');
          setMode('signin');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const input =
    'w-full rounded-sm border border-[var(--border)] bg-[var(--bg-deep)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--text-muted)]';

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[var(--bg-deep)] px-4 text-[var(--text-primary)]">
      <div
        className="w-full max-w-[380px] rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] shadow-lg"
        style={{ fontFamily: 'var(--ui-font)' }}
      >
        {/* Header styled like an index card */}
        <div className="border-b border-[var(--border)] px-5 py-4">
          <div className="text-sm font-bold tracking-widest">SCRIPT HELPER</div>
          <div className="mt-0.5 h-[2px] w-14" style={{ backgroundColor: 'var(--accent)' }} />
          <div className="mt-2 text-xs text-[var(--text-muted)]">
            {mode === 'signin' ? 'Sign in to your boards' : 'Create an account'}
          </div>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3 px-5 py-5">
          <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
            Email
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              className={input}
              placeholder="you@example.com"
            />
          </label>

          <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
            Password
            <input
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              minLength={6}
              value={password}
              onChange={e => setPassword(e.target.value)}
              className={input}
              placeholder="••••••••"
            />
          </label>

          {error && (
            <div className="rounded-sm border border-[var(--accent)] bg-[var(--bg-deep)] px-3 py-2 text-xs text-[var(--accent)]">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-sm border border-[var(--border)] bg-[var(--bg-deep)] px-3 py-2 text-xs text-[var(--text-muted)]">
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-1 rounded-sm border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm font-bold hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            {busy ? '…' : mode === 'signin' ? 'Sign in' : 'Sign up'}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode(m => (m === 'signin' ? 'signup' : 'signin'));
              setError(null);
              setNotice(null);
            }}
            className="text-center text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            {mode === 'signin'
              ? "No account? Sign up"
              : 'Already have an account? Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
