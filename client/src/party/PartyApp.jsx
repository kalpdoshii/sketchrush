import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { usePartySocket } from './usePartySocket.js';
import PartyEntry from './PartyEntry.jsx';
import PartyLobby from './PartyLobby.jsx';
import { Button, Card, Toast } from '../components/ui.jsx';

const MobileController = lazy(() => import('../MobileController.jsx'));
const ChaseApp = lazy(() => import('../chase/ChaseApp.jsx'));

export default function PartyApp({ initialCode = '' }) {
  const {
    party,
    connected,
    busy,
    error,
    setError,
    transition,
    handoff,
    closedNotice,
    hostNotice,
    statusNotice,
    createParty,
    joinParty,
    leaveParty,
    closeParty,
    listGames,
    selectGame,
    startGame,
    returnToLobby,
    requestHandoff,
    approveDisplay,
    revokeDisplay,
  } = usePartySocket();

  const [games, setGames] = useState([]);
  const [activeGameView, setActiveGameView] = useState(false);

  useEffect(() => {
    if (!connected || !party) return;
    let active = true;
    listGames().then(res => {
      if (active && res?.ok && Array.isArray(res.games)) {
        setGames(res.games);
      }
    });
    return () => { active = false; };
  }, [connected, party?.partyId, listGames]);

  // Automatically return to lobby view when the active game ends or party leaves GAME_ACTIVE
  useEffect(() => {
    if (!party || party.status !== 'GAME_ACTIVE') {
      setActiveGameView(false);
    }
  }, [party?.status]);

  const handleOpenGame = useCallback(async () => {
    if (!party || party.status !== 'GAME_ACTIVE') return;
    if (!handoff) {
      const res = await requestHandoff();
      if (res?.error) {
        setError(res.error);
        return;
      }
    }
    setActiveGameView(true);
  }, [party?.status, handoff, requestHandoff, setError]);

  const handleBackToParty = useCallback(() => {
    setActiveGameView(false);
  }, []);

  if (!party) {
    return (
      <PartyEntry
        initialCode={initialCode}
        connected={connected}
        busy={busy}
        error={error}
        closedNotice={closedNotice}
        onDismissError={() => setError('')}
        onCreate={createParty}
        onJoin={joinParty}
      />
    );
  }

  // Secure in-app SPA handoff — keeps party credentials & socket alive in memory (no page reload, no URL tokens).
  if (activeGameView && party.status === 'GAME_ACTIVE') {
    if (!handoff?.roomCode || !handoff?.playerId || !handoff?.sessionToken) {
      return (
        <main className="min-h-dvh grid place-items-center p-4">
          <Card className="w-full max-w-md p-6 text-center space-y-4">
            <h1 className="text-xl font-extrabold">Game Seat Unavailable</h1>
            <p className="text-xs text-white/65">
              Your game handoff credentials are not ready or have expired. Return to the party lobby to retry.
            </p>
            <Button variant="secondary" className="inline-flex items-center gap-1.5 px-4 py-2 text-xs" onClick={handleBackToParty}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Party Lobby
            </Button>
          </Card>
        </main>
      );
    }

    const fallback = (
      <main className="grid min-h-dvh place-items-center text-lg font-bold text-orange-200" role="status">
        Loading {handoff.gameId === 'chase' ? 'CHASE INDIA' : 'SketchRush'}…
      </main>
    );

    if (handoff.gameId === 'chase') {
      return (
        <Suspense fallback={fallback}>
          <ChaseApp
            initialCode={handoff.roomCode}
            partyHandoff={handoff}
            onPartyBack={handleBackToParty}
          />
        </Suspense>
      );
    }

    return (
      <Suspense fallback={fallback}>
        <div className="min-h-dvh flex flex-col">
          <div className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-white/10 bg-[#14172b]/95 backdrop-blur px-3 py-2">
            <button
              type="button"
              onClick={handleBackToParty}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/8 px-2.5 py-1 text-xs font-bold text-white/85 hover:bg-white/15 transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Party {party.code}
            </button>
            <span className="text-[11px] font-bold text-white/60">Room {handoff.roomCode}</span>
          </div>
          {statusNotice && <Toast message={statusNotice} />}
          <MobileController
            initialCode={handoff.roomCode}
            partyHandoff={handoff}
            onPartyBack={handleBackToParty}
          />
        </div>
      </Suspense>
    );
  }

  return (
    <PartyLobby
      party={party}
      games={games}
      connected={connected}
      busy={busy}
      error={error}
      hostNotice={hostNotice}
      statusNotice={statusNotice}
      transition={transition}
      onDismissError={() => setError('')}
      onSelectGame={selectGame}
      onStartGame={startGame}
      onOpenGame={handleOpenGame}
      onReturnToLobby={returnToLobby}
      onLeave={leaveParty}
      onClose={closeParty}
      onApproveDisplay={approveDisplay}
      onRevokeDisplay={revokeDisplay}
    />
  );
}
