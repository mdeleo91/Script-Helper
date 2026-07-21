import { useState } from 'react';

/** Shown once per browser: after the first visit is dismissed, the flag in
 *  localStorage keeps it from ever appearing again. */
const WELCOME_KEY = 'script-dunk.welcomed';

function alreadyWelcomed(): boolean {
  try {
    return localStorage.getItem(WELCOME_KEY) !== null;
  } catch {
    return true; // storage unavailable — don't nag on every load
  }
}

export default function WelcomeModal() {
  const [open, setOpen] = useState(() => !alreadyWelcomed());

  if (!open) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(WELCOME_KEY, '1');
    } catch {
      // ignore
    }
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onMouseDown={dismiss}
    >
      <div
        className="mx-4 max-w-sm rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] px-6 py-7 text-center text-[var(--text-primary)] shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 text-sm font-bold tracking-widest">WELCOME TO SCRIPT DUNK</div>
        <p className="mb-6 text-sm leading-relaxed">
          Hey beautiful, you&rsquo;re brilliant and your husband is definitely thinking about you
          right now. :)
        </p>
        <button
          onClick={dismiss}
          className="rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] px-4 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
        >
          let&rsquo;s write
        </button>
      </div>
    </div>
  );
}
