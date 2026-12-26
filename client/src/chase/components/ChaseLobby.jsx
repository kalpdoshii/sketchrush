import { useState } from 'react';
import { Check, Copy, Crown, LogOut, Play, Settings, Tv, Users } from 'lucide-react';
import Avatar from '../../Avatar.jsx';
import GameChat from './GameChat.jsx';

export default function ChaseLobby({
  state, chat, connected, onReady, onConfig, onStart, onLeave, onSendChat,
  onApproveDisplay, onRevokeDisplay, onRevokeAllDisplays,
}) {
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);
  const [msg, setMsg] = useState('');

  const me = state.players.find(p => p.id === state.viewerId);
  const isHost = state.viewerId === state.hostId;
  const minPlayers = state.config?.minPlayers || 3;
  const maxPlayers = state.config?.maxPlayers || 8;
  const allReady = state.players.every(p => p.ready || p.isHost);
  const canStart = isHost && state.players.length >= minPlayers && allReady && connected;

  const copyCode = () => {
    navigator.clipboard?.writeText(state.roomCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  const handleStart = async () => {
    setStarting(true);
    setMsg('');
    const res = await onStart?.();
    setStarting(false);
    if (res?.error) setMsg(res.error);
  };

  return (
    <div className="max-w-4xl mx-auto p-4 space-y-4">
      <div className="ci-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-widest text-[#ea580c]">Private Room</p>
          <div className="flex items-center gap-2 mt-0.5">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-[0.18em] text-[#14213d] tabular-nums">
              {state.roomCode}
            </h2>
            <button type="button" onClick={copyCode} className="ci-btn-outline px-2.5 py-1.5 text-xs inline-flex items-center gap-1" aria-label="Copy room code">
              {copied ? <Check className="h-3.5 w-3.5 text-[#0d9488]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d8ccb8] bg-[#faf5ea] px-3 py-1 text-xs font-extrabold text-[#14213d] tabular-nums">
            <Users className="h-3.5 w-3.5 text-[#0d9488]" aria-hidden="true" /> {state.players.length}/{maxPlayers}
          </span>
          <button type="button" onClick={onLeave} className="ci-btn-outline px-3 py-1.5 text-xs inline-flex items-center gap-1 text-[#be123c]">
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Leave
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="md:col-span-2 space-y-4">
          <div className="ci-card p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4b5568]">Players ({state.players.length}/{maxPlayers})</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.players.map(p => (
                <div key={p.id} className="flex items-center gap-2.5 rounded-xl border border-[#d8ccb8] bg-[#faf5ea] p-2.5">
                  <Avatar id={p.avatar} className="w-10 h-10 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-[#14213d] truncate flex items-center gap-1">
                      {p.name}
                      {p.isHost && <Crown className="h-3.5 w-3.5 text-[#ea580c] shrink-0" aria-label="Host" />}
                    </p>
                    <p className="text-[11px] font-bold text-[#4b5568]">
                      {p.online ? (p.ready || p.isHost ? 'Ready' : 'Waiting…') : 'Disconnected'}
                    </p>
                  </div>
                  <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${p.online ? (p.ready || p.isHost ? 'bg-[#0d9488]' : 'bg-[#f59e0b]') : 'bg-[#94a3b8]'}`} aria-hidden="true" />
                </div>
              ))}
            </div>
            {state.players.length < minPlayers && (
              <p className="rounded-xl bg-[#ffedd5] border border-[#fdba74] px-3 py-2 text-xs font-bold text-[#9a3412]">
                Waiting for at least {minPlayers} players to start CHASE INDIA.
              </p>
            )}
          </div>

          {isHost ? (
            <div className="ci-card p-4 space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4b5568] inline-flex items-center gap-1.5">
                <Settings className="h-3.5 w-3.5" aria-hidden="true" /> Host Game Settings
              </h3>
              <div className="grid grid-cols-2 gap-3 text-xs font-bold">
                <label className="space-y-1">
                  <span className="text-[#4b5568]">Max Rounds</span>
                  <select
                    id="chase-max-rounds"
                    name="chaseMaxRounds"
                    value={state.config.maxRounds}
                    onChange={e => onConfig?.({ maxRounds: Number(e.target.value) })}
                    className="ci-input w-full py-1.5 text-xs"
                  >
                    {[10, 12, 15].map(r => <option key={r} value={r}>{r} rounds</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#4b5568]">Escape Unlock</span>
                  <select
                    id="chase-escape-unlock"
                    name="chaseEscapeUnlock"
                    value={state.config.escapeUnlockRound}
                    onChange={e => onConfig?.({ escapeUnlockRound: Number(e.target.value) })}
                    className="ci-input w-full py-1.5 text-xs"
                  >
                    {[6, 8, 10].map(r => <option key={r} value={r}>Round {r}</option>)}
                  </select>
                </label>
              </div>
              <button
                type="button"
                disabled={!canStart || starting}
                onClick={handleStart}
                className="ci-btn-saffron w-full py-2.5 text-sm inline-flex items-center justify-center gap-1.5"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {starting ? 'Starting…' : state.players.length < minPlayers ? `Need ${minPlayers}+ Players` : !allReady ? 'Waiting for Ready' : 'Start Chase'}
              </button>
              {msg && <p role="alert" className="text-xs font-bold text-[#be123c]">{msg}</p>}

              {/* Minimal Host-Only TV Display Pairing Panel */}
              <div className="border-t border-[#d8ccb8] pt-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-extrabold text-[#14213d] inline-flex items-center gap-1">
                    <Tv className="h-3.5 w-3.5 text-[#0d9488]" aria-hidden="true" /> TV Displays ({state.displaySummary?.displays?.length || 0}/3)
                  </span>
                  <a
                    href={`/chase/display/${state.roomCode}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-[#ea580c] underline"
                  >
                    Open TV ↗
                  </a>
                </div>
                {state.displaySummary?.pendingPairings?.map(req => (
                  <div key={req.pairingCode} className="flex items-center justify-between gap-2 rounded-lg bg-[#ffedd5] border border-[#fdba74] px-2.5 py-1.5 text-xs">
                    <span className="font-extrabold text-[#9a3412] tabular-nums">Code: {req.pairingCode}</span>
                    <button
                      type="button"
                      onClick={() => onApproveDisplay?.(req.pairingCode)}
                      className="ci-btn-primary px-2.5 py-1 text-[11px]"
                    >
                      Approve
                    </button>
                  </div>
                ))}
                {state.displaySummary?.displays?.map(d => (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#faf5ea] border border-[#d8ccb8] px-2.5 py-1 text-xs">
                    <span className="font-bold text-[#14213d]">{d.label}</span>
                    <button type="button" onClick={() => onRevokeDisplay?.(d.id)} className="text-[#be123c] font-bold">
                      Disconnect
                    </button>
                  </div>
                ))}
                {(state.displaySummary?.displays?.length || 0) > 1 && (
                  <button type="button" onClick={() => onRevokeAllDisplays?.()} className="ci-btn-outline w-full py-1 text-[11px] text-[#be123c]">
                    Disconnect All TVs
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="ci-card p-4">
              <button
                type="button"
                disabled={!connected}
                onClick={() => onReady?.(!me?.ready)}
                className={`w-full py-2.5 text-sm ${me?.ready ? 'ci-btn-outline' : 'ci-btn-primary'}`}
              >
                {me?.ready ? 'Ready! (Tap to cancel)' : 'Mark Ready'}
              </button>
            </div>
          )}
        </div>

        <GameChat messages={chat} onSend={onSendChat} connected={connected} />
      </div>
    </div>
  );
}
