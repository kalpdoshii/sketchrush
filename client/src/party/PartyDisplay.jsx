import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Compass, Crown, Palette, Tv, Users, Wifi, WifiOff } from 'lucide-react';
import { socket } from '../socket.js';
import { CHASE_ACK_TIMEOUT_MS, emitWithAckWithTimeout } from '../chase/hooks/useChaseSocket.js';
import Avatar from '../Avatar.jsx';
import { Badge, Button, Card, Toast } from '../components/ui.jsx';

/**
 * Shared read-only TV / desktop display for Unified Party (`/party/display/:code`).
 * Reuses the existing Socket.IO singleton and stores display credentials strictly in memory.
 */
export default function PartyDisplay({ code: initialCode = '' }) {
  const [codeInput, setCodeInput] = useState(initialCode.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase());
  const [connected, setConnected] = useState(socket.connected);
  const [pairing, setPairing] = useState(null); // { code, pairingCode, expiresAt }
  const [displayState, setDisplayState] = useState(null);
  const [transition, setTransition] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const credsRef = useRef(null); // { code, displayId, displayToken } — in memory only
  const stateVersionRef = useRef(0);
  const snapshotInFlightRef = useRef(false);

  useEffect(() => {
    let active = true;
    const applyDisplayState = (next, { fromSnapshot = false } = {}) => {
      if (!next) return;
      const nextVersion = Number.isInteger(next.stateVersion) ? next.stateVersion : 0;
      const curVersion = stateVersionRef.current;
      if (nextVersion > 0 && curVersion > 0 && nextVersion < curVersion) return;
      if (!fromSnapshot && nextVersion > 0 && curVersion > 0 && nextVersion > curVersion + 1 && !snapshotInFlightRef.current) {
        snapshotInFlightRef.current = true;
        emitWithAckWithTimeout(socket, 'party:snapshot', {}, CHASE_ACK_TIMEOUT_MS).then(res => {
          snapshotInFlightRef.current = false;
          if (active && res?.ok && res.snapshot) applyDisplayState(res.snapshot, { fromSnapshot: true });
        });
      }
      if (nextVersion > 0) stateVersionRef.current = Math.max(curVersion, nextVersion);
      setDisplayState(next);
    };
    const onConnect = () => {
      if (!active) return;
      setConnected(true);
      const creds = credsRef.current;
      if (creds) {
        setStatusMsg('Reconnecting display…');
        emitWithAckWithTimeout(socket, 'party:display:rejoin', creds, CHASE_ACK_TIMEOUT_MS).then(res => {
          if (!active) return;
          if (res?.error) {
            credsRef.current = null;
            stateVersionRef.current = 0;
            setDisplayState(null);
            setStatusMsg('');
            setError(res.error);
          } else {
            setStatusMsg('Display reconnected.');
            setTimeout(() => { if (active) setStatusMsg(''); }, 3000);
          }
        });
      }
    };
    const onDisconnect = () => {
      if (!active) return;
      setConnected(false);
      if (credsRef.current) setStatusMsg('Connection lost. Reconnecting display…');
    };
    const onPending = payload => { if (active) { setPairing(payload); setError(''); } };
    const onExpired = () => {
      if (!active) return;
      setPairing(null);
      setError('Pairing code expired. Request a new code.');
    };
    const onApproved = payload => {
      if (!active) return;
      credsRef.current = { code: payload.code, displayId: payload.displayId, displayToken: payload.displayToken };
      stateVersionRef.current = 0;
      setPairing(null);
      setError('');
      setStatusMsg(`${payload.label || 'TV Display'} paired!`);
      setTimeout(() => { if (active) setStatusMsg(''); }, 3000);
    };
    const onDisplayState = next => { if (active) applyDisplayState(next); };
    const onTransition = payload => { if (active) setTransition(payload || null); };
    const onCompleted = payload => {
      if (!active) return;
      setStatusMsg(`${payload?.gameId === 'chase' ? 'CHASE INDIA' : 'SketchRush'} finished — returning to lobby.`);
    };
    const onReturned = () => {
      if (!active) return;
      setTransition(null);
      setStatusMsg('Back in the party lobby.');
      setTimeout(() => { if (active) setStatusMsg(''); }, 3000);
    };
    const onRevoked = () => {
      if (!active) return;
      credsRef.current = null;
      stateVersionRef.current = 0;
      setDisplayState(null);
      setTransition(null);
      setPairing(null);
      setStatusMsg('');
      setError('This display was revoked by the host.');
    };
    const onClosed = () => {
      if (!active) return;
      credsRef.current = null;
      stateVersionRef.current = 0;
      setDisplayState(null);
      setTransition(null);
      setPairing(null);
      setStatusMsg('The party has closed.');
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('party:display:pair:pending', onPending);
    socket.on('party:display:pair:expired', onExpired);
    socket.on('party:display:pair:approved', onApproved);
    socket.on('party:display:state', onDisplayState);
    socket.on('party:game:transition', onTransition);
    socket.on('party:game:completed', onCompleted);
    socket.on('party:returned', onReturned);
    socket.on('party:display:revoked', onRevoked);
    socket.on('party:closed', onClosed);

    return () => {
      active = false;
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('party:display:pair:pending', onPending);
      socket.off('party:display:pair:expired', onExpired);
      socket.off('party:display:pair:approved', onApproved);
      socket.off('party:display:state', onDisplayState);
      socket.off('party:game:transition', onTransition);
      socket.off('party:game:completed', onCompleted);
      socket.off('party:returned', onReturned);
      socket.off('party:display:revoked', onRevoked);
      socket.off('party:closed', onClosed);
    };
  }, []);

  const requestPair = async e => {
    e?.preventDefault?.();
    if (codeInput.length !== 4 || !connected) return;
    setError('');
    const res = await emitWithAckWithTimeout(socket, 'party:display:pair:request', { code: codeInput }, CHASE_ACK_TIMEOUT_MS);
    if (res?.error) setError(res.error);
  };

  const cancelPair = async () => {
    await emitWithAckWithTimeout(socket, 'party:display:pair:cancel', {}, CHASE_ACK_TIMEOUT_MS);
    setPairing(null);
  };

  // Unpaired state
  if (!displayState) {
    return (
      <main className="min-h-dvh grid place-items-center p-6">
        <Card className="w-full max-w-lg p-6 sm:p-8 text-center space-y-5">
          <div className="flex justify-center">
            <Badge tone={connected ? 'emerald' : 'amber'}>
              {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {connected ? 'Connected' : 'Connecting…'}
            </Badge>
          </div>
          <div className="space-y-2">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-indigo-500/20 text-indigo-200">
              <Tv className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight">Shared TV Display</h1>
            <p className="text-sm text-white/65">
              Pair this screen with a SketchRush party. Read-only — never occupies a player seat.
            </p>
          </div>

          {pairing ? (
            <div className="space-y-4 rounded-2xl border border-amber-300/35 bg-amber-500/10 p-5">
              <p className="text-xs font-extrabold uppercase tracking-widest text-amber-200">
                Approve This Code on Host Phone
              </p>
              <p className="text-5xl font-extrabold tracking-[0.22em] tabular-nums text-white select-all">
                {pairing.pairingCode}
              </p>
              <p className="text-xs text-white/65">Party {pairing.code} · Waiting for host approval…</p>
              <Button variant="secondary" className="px-4 py-2 text-xs" onClick={cancelPair}>
                Cancel Pairing
              </Button>
            </div>
          ) : (
            <form onSubmit={requestPair} className="flex gap-2">
              <input
                aria-label="Party code"
                className="field flex-1 text-center text-xl uppercase tracking-[0.24em] font-extrabold tabular-nums"
                placeholder="CODE"
                maxLength={4}
                value={codeInput}
                onChange={e => setCodeInput(e.target.value.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase())}
              />
              <Button type="submit" className="px-6 text-base" disabled={codeInput.length !== 4 || !connected}>
                Pair TV
              </Button>
            </form>
          )}

          {statusMsg && <Toast message={statusMsg} />}
          <Toast error={error} onDismiss={() => setError('')} />
        </Card>
      </main>
    );
  }

  const participants = Array.isArray(displayState.participants) ? displayState.participants : [];
  const joinUrl = `${location.origin}/party/${displayState.code}`;
  const activeGame = transition || displayState.activeGame;

  return (
    <main className="min-h-dvh p-6 lg:p-10 flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-indigo-500/20 text-indigo-200">
            <Tv className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-widest text-white/55">SketchRush Shared Display</p>
            <h1 className="text-3xl lg:text-4xl font-extrabold tracking-tight">
              Party <span className="text-amber-200 tracking-[0.18em]">{displayState.code}</span>
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={connected ? 'emerald' : 'amber'} className="text-xs px-3 py-1">
            {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {connected ? 'Live' : 'Reconnecting…'}
          </Badge>
          <Badge tone="indigo" className="text-xs px-3 py-1">{displayState.status.replace(/_/g, ' ')}</Badge>
        </div>
      </header>

      {statusMsg && <Toast message={statusMsg} />}
      <Toast error={error} onDismiss={() => setError('')} />

      <div className="grid flex-1 gap-6 lg:grid-cols-3">
        {/* Participants */}
        <Card className="p-6 lg:col-span-2 space-y-4">
          <h2 className="text-lg font-extrabold inline-flex items-center gap-2">
            <Users className="h-5 w-5 text-orange-300" aria-hidden="true" />
            Players ({participants.length}/{displayState.maxPlayers})
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {participants.map(p => (
              <div
                key={p.id}
                className={`flex items-center gap-3 rounded-2xl border p-4 ${
                  p.isHost ? 'border-amber-300/40 bg-amber-500/12' : 'border-white/12 bg-black/25'
                }`}
              >
                <Avatar id={p.avatar} className="h-12 w-12" />
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-extrabold truncate">{p.name}</p>
                  <p className="text-xs font-bold text-white/60 inline-flex items-center gap-1.5">
                    <span className={`h-2.5 w-2.5 rounded-full ${p.online ? 'bg-emerald-400' : 'bg-white/30'}`} />
                    {p.online ? 'Ready' : 'Reconnecting…'}
                  </p>
                </div>
                {p.isHost && <Crown className="h-5 w-5 text-amber-300 shrink-0" aria-label="Host" />}
              </div>
            ))}
          </div>

          {displayState.status === 'GAME_ACTIVE' && activeGame && (
            <div className="mt-4 rounded-2xl border border-emerald-300/35 bg-emerald-500/12 p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {activeGame.gameId === 'chase'
                  ? <Compass className="h-8 w-8 text-teal-200" aria-hidden="true" />
                  : <Palette className="h-8 w-8 text-orange-200" aria-hidden="true" />}
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">Active Game</p>
                  <p className="text-2xl font-extrabold">
                    {activeGame.gameId === 'chase' ? 'CHASE INDIA' : 'SketchRush'}
                    {activeGame.roomCode ? ` · Room ${activeGame.roomCode}` : ''}
                  </p>
                </div>
              </div>
              {activeGame.displayRoute && (
                <a href={activeGame.displayRoute} className="btn px-5 py-2.5 text-sm">
                  Open Game Display →
                </a>
              )}
            </div>
          )}
        </Card>

        {/* Join QR (public URL only, zero credentials) */}
        <Card className="p-6 flex flex-col items-center justify-center text-center gap-4">
          <p className="text-sm font-extrabold uppercase tracking-widest text-white/65">Scan to Join on Phone</p>
          <div className="rounded-3xl bg-white p-4 shadow-xl">
            <QRCodeSVG value={joinUrl} size={200} />
          </div>
          <p className="text-2xl font-extrabold tracking-[0.2em] text-amber-200 tabular-nums">{displayState.code}</p>
          <p className="text-xs font-bold text-white/55">
            {displayState.selectedGameId
              ? `Selected: ${displayState.selectedGameId === 'chase' ? 'CHASE INDIA' : 'SketchRush'}`
              : 'Waiting for host to select a game'}
          </p>
        </Card>
      </div>
    </main>
  );
}
