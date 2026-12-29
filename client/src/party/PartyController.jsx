import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Compass, Gamepad2, Palette, Play, Wifi, WifiOff } from 'lucide-react';
import { usePartySocket } from './usePartySocket.js';
import PartyEntry from './PartyEntry.jsx';
import { Badge, Button, Card, Toast } from '../components/ui.jsx';

const MobileController = lazy(() => import('../MobileController.jsx'));
const ChaseApp = lazy(() => import('../chase/ChaseApp.jsx'));

/**
 * Mobile-first Unified Party Controller (`/party/controller/:code`).
 * Reuses the existing Socket.IO singleton via `usePartySocket()` and performs
 * secure in-memory SPA handoff into SketchRush or CHASE INDIA (no full reload, no URL tokens).
 */
export default function PartyController({ code: initialCode = '' }) {
  const {
    party,
    role,
    connected,
    busy,
    error,
    setError,
    handoff,
    closedNotice,
    statusNotice,
    createParty,
    joinParty,
    leaveParty,
    requestHandoff,
  } = usePartySocket();

  const [activeGameView, setActiveGameView] = useState(false);

  useEffect(() => {
    if (!party || party.status !== 'GAME_ACTIVE' || handoff) return;
    requestHandoff();
  }, [party?.status, party?.partyId, handoff, requestHandoff]);

  useEffect(() => {
    if (!party || party.status !== 'GAME_ACTIVE') {
      setActiveGameView(false);
    }
  }, [party?.status]);

  const handleOpenController = useCallback(async () => {
    if (!party || party.status !== 'GAME_ACTIVE') return;
    if (!handoff) {
      const res = await requestHandoff();
      if (res?.error) { setError(res.error); return; }
    }
    setActiveGameView(true);
  }, [party?.status, handoff, requestHandoff, setError]);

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

  if (activeGameView && party.status === 'GAME_ACTIVE' && handoff?.roomCode && handoff?.playerId && handoff?.sessionToken) {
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
            onPartyBack={() => setActiveGameView(false)}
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
              onClick={() => setActiveGameView(false)}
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
            onPartyBack={() => setActiveGameView(false)}
          />
        </div>
      </Suspense>
    );
  }

  return (
    <main className="min-h-dvh safe-bottom flex flex-col p-4 max-w-md mx-auto gap-4">
      <header className="flex items-center justify-between gap-2">
        <a href={`/party/${party.code}`} className="inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-bold text-white/75 hover:bg-white/10">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Lobby
        </a>
        <div className="flex items-center gap-1.5">
          <Badge tone={role === 'host' ? 'amber' : 'indigo'}>{role || 'player'}</Badge>
          <Badge tone={connected ? 'emerald' : 'amber'}>
            {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {connected ? 'Live' : 'Offline'}
          </Badge>
        </div>
      </header>

      {statusNotice && <Toast message={statusNotice} />}
      <Toast error={error} onDismiss={() => setError('')} />

      <Card className="p-5 flex-1 flex flex-col items-center justify-center text-center gap-4">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-orange-400/20 text-orange-200">
          {handoff?.gameId === 'chase'
            ? <Compass className="h-8 w-8 text-teal-200" aria-hidden="true" />
            : handoff?.gameId === 'sketchrush'
              ? <Palette className="h-8 w-8 text-orange-200" aria-hidden="true" />
              : <Gamepad2 className="h-8 w-8" aria-hidden="true" />}
        </span>

        <div className="space-y-1">
          <p className="text-xs font-extrabold uppercase tracking-widest text-white/55">Party {party.code}</p>
          <h1 className="text-2xl font-extrabold">
            {party.status === 'GAME_ACTIVE' && handoff
              ? `${handoff.gameId === 'chase' ? 'CHASE INDIA' : 'SketchRush'} Ready`
              : party.selectedGameId
                ? `Selected: ${party.selectedGameId === 'chase' ? 'CHASE INDIA' : 'SketchRush'}`
                : 'Waiting in Lobby'}
          </h1>
          <p className="text-xs font-bold text-white/60">
            {party.status === 'GAME_ACTIVE' && handoff
              ? `Assigned seat in room ${handoff.roomCode}. Open your controller below.`
              : 'Your phone will switch to the game controller as soon as the host starts.'}
          </p>
        </div>

        {party.status === 'GAME_ACTIVE' && handoff?.roomCode && (
          <Button className="w-full py-3.5 text-base inline-flex items-center justify-center gap-2" onClick={handleOpenController} disabled={busy}>
            <Play className="h-5 w-5" aria-hidden="true" /> Open {handoff.gameId === 'chase' ? 'CHASE' : 'SketchRush'} Controller
          </Button>
        )}
      </Card>

      <Button variant="secondary" className="w-full py-3 text-xs" onClick={leaveParty} disabled={busy}>
        Leave Party
      </Button>
    </main>
  );
}
