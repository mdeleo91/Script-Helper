import { useState } from 'react';
import { useAuth } from './AuthProvider';
import type { SyncStatus } from '../sync/useBoardSync';

const STATUS_LABEL: Record<SyncStatus, string> = {
  idle: 'synced',
  loading: 'loading…',
  saving: 'saving…',
  saved: 'saved',
  error: 'offline',
};

/** Fixed top-right account chip: shows the signed-in email, cloud-sync status,
 *  and a sign-out action. Only rendered when Supabase auth is active. */
export default function AccountMenu({ status }: { status: SyncStatus }) {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);

  if (!user) return null;

  return (
    <div className="fixed right-4 top-4 z-50 text-xs" style={{ fontFamily: 'var(--ui-font)' }}>
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5 hover:bg-[var(--bg-hover)]"
        title="Account"
      >
        <span
          className="h-2 w-2 rounded-full"
          style={{
            backgroundColor: status === 'error' ? 'var(--accent)' : 'var(--text-muted)',
          }}
        />
        <span className="max-w-[160px] truncate">{user.email}</span>
      </button>

      {open && (
        <div className="mt-1 min-w-[180px] rounded-sm border border-[var(--border)] bg-[var(--bg-deep)] p-1 shadow-lg">
          <div className="px-3 py-1.5 text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
            cloud: {STATUS_LABEL[status]}
          </div>
          <div className="my-1 h-px bg-[var(--bg-secondary)]" />
          <button
            onClick={async () => {
              setOpen(false);
              await signOut();
            }}
            className="w-full rounded px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
