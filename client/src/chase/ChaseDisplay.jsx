import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Clock, Compass, Eye, ShieldAlert, Tv, Wifi, WifiOff } from 'lucide-react';
import { socket, useSeconds } from '../socket.js';
import Avatar from '../Avatar.jsx';
import './styles/chase.css';
import { cleanCodeInput, nodeName } from './utils/chaseFormatters.js';
import AhmedabadMap from './components/AhmedabadMap.jsx';
import ClueTimeline from './components/ClueTimeline.jsx';
import ChaseResults from './components/ChaseResults.jsx';

/**
 * Read-only shared TV Display for CHASE INDIA — Ahmedabad Edition.
 * - Never occupies a player seat.
 * - Uses host-approved pairing (display credential kept STRICTLY in memory — never localStorage/sessionStorage/URL).
 * - QR code encodes ONLY `/chase/join/<CODE>` (no tokens or secrets).
 */
export default function ChaseDisplay({ code = '' }) {
  const roomCode = cleanCodeInput(code);
  const [status, setStatus] = useState(roomCode ? 'connecting' : 'invalid'); // connecting | pending | expired | authorized | revoked | error
  const [pairingCode, setPairingCode] = useState('');
  const [displayState, setDisplayState] = useState(null);
  const [mapMode, setMapMode] = useState('board');
  const [connected, setConnected] = useState(socket.connected);
  const [message, setMessage] = useState('');

  // Kept strictly in memory — page reload requires new host approval
  const credRef = useRef(null); // { code, displayId, displayToken }
  const secsLeft = useSeconds(displayState?.phase === 'ACTIVE' ? (displayState?.turnDeadline || 0) : 0);

  useEffect(() => {
    if (!roomCode || roomCode.length !== 4) {
      setStatus('invalid');
      return;
    }

    const requestPairing = () => {
      setStatus('connecting');
      setMessage('');
      socket.emit('chase:display:pair:request', { code: roomCode }, res => {
        if (res?.error) {
          setStatus('error');
          setMessage(res.error);
        }
      });
    };

    const onConnect = () => {
      setConnected(true);
      const cred = credRef.current;
      if (cred) {
        socket.emit('chase:display:rejoin', cred, res => {
          if (res?.ok) {
            setStatus('authorized');
          } else {
            credRef.current = null;
            setDisplayState(null);
            setStatus('revoked');
            setMessage(res?.error || 'Display session expired or revoked.');
          }
        });
      } else {
        requestPairing();
      }
    };

    const onDisconnect = () => setConnected(false);
    const onPending = payload => {
      setPairingCode(payload?.pairingCode || '');
      setStatus('pending');
    };
    const onApproved = payload => {
      if (!payload?.displayId || !payload?.displayToken) return;
      credRef.current = {
        code: payload.roomCode || roomCode,
        displayId: payload.displayId,
        displayToken: payload.displayToken,
      };
      setPairingCode('');
      setStatus('authorized');
    };
    const onExpired = () => {
      setPairingCode('');
      setStatus('expired');
    };
    const onState = next => {
      setDisplayState(next);
      setStatus('authorized');
    };
    const onRevoked = payload => {
      credRef.current = null;
      setDisplayState(null);
      setPairingCode('');
      setStatus('revoked');
      setMessage(
        payload?.reason === 'room_closed'
          ? 'This room has closed.'
          : 'This TV display was disconnected by the host.'
      );
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('chase:display:pair:pending', onPending);
    socket.on('chase:display:pair:approved', onApproved);
    socket.on('chase:display:pair:expired', onExpired);
    socket.on('chase:display:state', onState);
    socket.on('chase:display:revoked', onRevoked);

    if (socket.connected) onConnect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('chase:display:pair:pending', onPending);
      socket.off('chase:display:pair:approved', onApproved);
      socket.off('chase:display:pair:expired', onExpired);
      socket.off('chase:display:state', onState);
      socket.off('chase:display:revoked', onRevoked);
      if (!credRef.current) socket.emit('chase:display:pair:cancel', {});
    };
  }, [roomCode]);

  const joinUrl = `${window.location.origin}/chase/join/${roomCode}`;

  const retryPair = () => {
    credRef.current = null;
    setDisplayState(null);
    setStatus('connecting');
    setMessage('');
    socket.emit('chase:display:pair:request', { code: roomCode }, res => {
      if (res?.error) {
        setStatus('error');
        setMessage(res.error);
      }
    });
  };

  return (
    <div className="chase-root min-h-dvh flex flex-col">
      {/* Header */}
      <header className="border-b border-[#d8ccb8] bg-[#fffdf8]/95 px-5 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Compass className="h-6 w-6 text-[#ea580c]" aria-hidden="true" />
          <span className="text-xl font-extrabold text-[#14213d] tracking-tight">CHASE INDIA</span>
          <span className="rounded-full bg-[#e2e8f0] px-2.5 py-0.5 text-xs font-extrabold text-[#14213d] inline-flex items-center gap-1">
            <Tv className="h-3.5 w-3.5" aria-hidden="true" /> TV DISPLAY · {roomCode || '—'}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs font-extrabold">
          {displayState?.phase === 'ACTIVE' && (
            <>
              <span className="text-[#14213d] tabular-nums">Round {Math.min(displayState.round, displayState.maxRounds)} / {displayState.maxRounds}</span>
              {displayState.turnDeadline && (
                <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 tabular-nums border ${
                  secsLeft <= 10 ? 'bg-[#ffe4e6] border-[#fda4af] text-[#9f1239]' : 'bg-[#faf5ea] border-[#d8ccb8] text-[#14213d]'
                }`}>
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {secsLeft}s
                </span>
              )}
            </>
          )}
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 border ${
            connected ? 'bg-[#ccfbf1] border-[#5eead4] text-[#0f766e]' : 'bg-[#ffe4e6] border-[#fda4af] text-[#9f1239]'
          }`}>
            {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {connected ? 'Live' : 'Reconnecting'}
          </span>
        </div>
      </header>

      {/* Non-authorized pairing / error states */}
      {status !== 'authorized' && (
        <main className="flex-1 grid place-items-center p-6">
          <div className="ci-card max-w-md w-full p-8 text-center space-y-4">
            <Tv className="h-12 w-12 mx-auto text-[#ea580c]" aria-hidden="true" />
            {status === 'invalid' && (
              <>
                <h1 className="text-2xl font-extrabold text-[#14213d]">Invalid Room Code</h1>
                <p className="text-sm text-[#4b5568]">Open this display using a valid 4-letter CHASE INDIA room code.</p>
              </>
            )}
            {status === 'connecting' && (
              <>
                <h1 className="text-2xl font-extrabold text-[#14213d]">Requesting Pairing…</h1>
                <p className="text-sm text-[#4b5568]">Connecting read-only display to room <strong>{roomCode}</strong>.</p>
              </>
            )}
            {status === 'pending' && (
              <>
                <h1 className="text-2xl font-extrabold text-[#14213d]">Approve on Host Phone</h1>
                <p className="text-sm text-[#4b5568]">Ask the room host to approve this one-time pairing code:</p>
                <p className="text-4xl font-extrabold tracking-[0.28em] text-[#ea580c] bg-[#ffedd5] border border-[#fdba74] rounded-2xl py-4 tabular-nums">
                  {pairingCode}
                </p>
                <p className="text-xs text-[#4b5568]">Read-only display · Does not occupy a player seat</p>
              </>
            )}
            {(status === 'expired' || status === 'revoked' || status === 'error') && (
              <>
                <h1 className="text-2xl font-extrabold text-[#be123c]">
                  {status === 'expired' ? 'Pairing Expired' : status === 'revoked' ? 'Display Disconnected' : 'Unavailable'}
                </h1>
                <p className="text-sm text-[#4b5568]">{message || 'Request a new pairing code to connect this TV.'}</p>
                {status !== 'invalid' && (
                  <button type="button" onClick={retryPair} className="ci-btn-saffron px-5 py-2.5 text-sm">
                    Request New Pairing
                  </button>
                )}
              </>
            )}
          </div>
        </main>
      )}

      {/* Authorized Lobby Display */}
      {status === 'authorized' && displayState?.phase === 'WAITING' && (
        <main className="flex-1 max-w-6xl w-full mx-auto p-6 grid gap-6 md:grid-cols-12 items-center">
          <div className="md:col-span-5 ci-card p-6 text-center space-y-4">
            <p className="text-xs font-extrabold uppercase tracking-widest text-[#ea580c]">Scan to Join on Your Phone</p>
            <div className="inline-block rounded-2xl bg-white p-4 border-2 border-[#d8ccb8]">
              <QRCodeSVG value={joinUrl} size={210} level="M" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#4b5568]">Or enter room code</p>
              <p className="text-5xl font-extrabold tracking-[0.2em] text-[#14213d] tabular-nums">{displayState.roomCode}</p>
            </div>
          </div>
          <div className="md:col-span-7 ci-card p-6 space-y-4">
            <h1 className="text-2xl font-extrabold text-[#14213d]">
              Players Joined ({displayState.players.length}/8)
            </h1>
            <div className="grid gap-3 sm:grid-cols-2">
              {displayState.players.map(p => (
                <div key={p.id} className="flex items-center gap-3 rounded-2xl border border-[#d8ccb8] bg-[#faf5ea] p-3">
                  <Avatar id={p.avatar} className="w-12 h-12 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-extrabold text-[#14213d] truncate">{p.name}</p>
                    <p className="text-xs font-bold text-[#4b5568]">
                      {p.isHost ? 'Host · ' : ''}{p.online ? (p.ready || p.isHost ? 'Ready' : 'Waiting…') : 'Offline'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-sm font-bold text-[#4b5568]">
              {displayState.players.length < 3 ? 'Waiting for 3+ players. Host starts from their phone.' : 'Host starts the match from their phone when everyone is ready.'}
            </p>
          </div>
        </main>
      )}

      {/* Authorized Active or Ended Display */}
      {status === 'authorized' && (displayState?.phase === 'ACTIVE' || displayState?.phase === 'ENDED') && (
        <main className="flex-1 max-w-[1600px] w-full mx-auto p-4 grid gap-4 lg:grid-cols-12 items-start">
          <div className="lg:col-span-9 space-y-3">
            {displayState.lastRevealedFugitive && displayState.phase === 'ACTIVE' && (
              <div className="rounded-xl border border-[#fda4af] bg-[#ffe4e6] px-4 py-2 text-sm font-extrabold text-[#9f1239] flex items-center gap-2">
                <Eye className="h-5 w-5 shrink-0" aria-hidden="true" />
                Last spotted at <u>{nodeName(displayState.lastRevealedFugitive.nodeId)}</u> (Round {displayState.lastRevealedFugitive.round})
              </div>
            )}
            {displayState.phase === 'ACTIVE' && displayState.round >= displayState.escapeUnlockRound && (
              <div className="rounded-xl border border-[#fcd34d] bg-[#fef3c7] px-4 py-2 text-sm font-extrabold text-[#92400e] flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
                Escape points unlocked!
              </div>
            )}
            <AhmedabadMap
              state={displayState}
              mapMode={mapMode}
              onMapModeChange={setMapMode}
              reachableOptions={new Map()}
            />
          </div>
          <div className="lg:col-span-3 space-y-3">
            {displayState.phase === 'ACTIVE' && (
              <div className="ci-card p-4 text-center space-y-1">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#4b5568]">Active Turn</p>
                <p className="text-xl font-extrabold text-[#ea580c] truncate">{displayState.activePlayerName || '—'}</p>
              </div>
            )}
            {displayState.phase === 'ENDED' && (
              <ChaseResults state={displayState} onRematch={() => {}} onLeave={() => {}} />
            )}
            <div className="ci-card p-3 space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4b5568]">Players</h3>
              <div className="space-y-1.5">
                {displayState.players.map(p => (
                  <div key={p.id} className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs border ${
                    p.id === displayState.activePlayerId ? 'bg-[#ffedd5] border-[#fdba74]' : 'bg-[#faf5ea] border-[#d8ccb8]'
                  }`}>
                    <Avatar id={p.avatar} className="w-7 h-7 shrink-0" />
                    <span className="font-extrabold text-[#14213d] flex-1 truncate">{p.name}</span>
                    <span className={`h-2 w-2 rounded-full ${p.online ? 'bg-[#0d9488]' : 'bg-[#94a3b8]'}`} />
                  </div>
                ))}
              </div>
            </div>
            <ClueTimeline clues={displayState.clues || []} revealRounds={displayState.revealRounds || []} />
          </div>
        </main>
      )}
    </div>
  );
}
