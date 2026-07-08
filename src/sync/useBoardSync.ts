import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useBoardStore } from '../store/useBoardStore';
import { useAuth } from '../auth/AuthProvider';

export type SyncStatus = 'idle' | 'loading' | 'saving' | 'saved' | 'error';

const SAVE_DEBOUNCE_MS = 800;

/**
 * Two-way bridge between the local board store and the user's `boards` row in
 * Supabase. On sign-in it loads the cloud copy into the store; thereafter it
 * debounce-saves every change back. A no-op in local-only mode.
 */
export function useBoardSync(): SyncStatus {
  const { user, configured } = useAuth();
  const [status, setStatus] = useState<SyncStatus>('idle');

  // Guards so the hydrate-triggered store update doesn't immediately echo back
  // to the server, and so a stale save from a previous user can't land.
  const hydratedForUser = useRef<string | null>(null);
  const saveTimer = useRef<number | null>(null);

  // Load the cloud board when a user signs in
  useEffect(() => {
    if (!configured || !supabase || !user) {
      hydratedForUser.current = null;
      // In cloud mode the board is server-owned, so drop any cached copy while
      // signed out. This keeps one account's board from flashing under another.
      if (configured) useBoardStore.getState().clearBoard();
      return;
    }

    let active = true;
    setStatus('loading');
    hydratedForUser.current = null;

    supabase
      .from('boards')
      .select('cards, edges')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setStatus('error');
          return;
        }
        useBoardStore
          .getState()
          .hydrate(data?.cards ?? {}, data?.edges ?? {});
        hydratedForUser.current = user.id;
        setStatus('idle');
      });

    return () => {
      active = false;
    };
  }, [configured, user]);

  // Persist changes back to the cloud (debounced)
  useEffect(() => {
    if (!configured || !supabase || !user) return;

    const unsubscribe = useBoardStore.subscribe(() => {
      // Ignore changes until this user's board has finished hydrating
      if (hydratedForUser.current !== user.id) return;

      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      setStatus('saving');
      saveTimer.current = window.setTimeout(async () => {
        const { cards, edges } = useBoardStore.getState();
        const { error } = await supabase!.from('boards').upsert(
          {
            user_id: user.id,
            cards,
            edges,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        );
        setStatus(error ? 'error' : 'saved');
      }, SAVE_DEBOUNCE_MS);
    });

    return () => {
      unsubscribe();
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [configured, user]);

  return status;
}
