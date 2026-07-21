import CardCanvas from './components/CardCanvas';
import WelcomeModal from './components/WelcomeModal';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import LoginScreen from './auth/LoginScreen';
import AccountMenu from './auth/AccountMenu';
import { useBoardSync } from './sync/useBoardSync';

/** The canvas plus its cloud-sync wiring. Sync + account chip are inert in
 *  local-only mode, so this same tree serves both configurations. */
function Board() {
  const status = useBoardSync();
  const { configured, user } = useAuth();
  return (
    <>
      <CardCanvas />
      {configured && user && <AccountMenu status={status} />}
      <WelcomeModal />
    </>
  );
}

function Gate() {
  const { configured, loading, user } = useAuth();

  // Local-only mode: no auth, straight to the board.
  if (!configured) return <Board />;

  if (loading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[var(--bg-deep)] text-xs text-[var(--text-muted)]">
        loading…
      </div>
    );
  }

  if (!user) return <LoginScreen />;
  return <Board />;
}

function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}

export default App;
