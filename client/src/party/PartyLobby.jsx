import { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Compass,
  Copy,
  Crown,
  LogOut,
  Palette,
  Play,
  QrCode,
  RotateCcw,
  Share2,
  Trash2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import Avatar from '../Avatar.jsx';
import { Badge, Button, Card, EmptyState, Modal, Toast } from '../components/ui.jsx';

const GAME_META = {
  sketchrush: {
    description: 'Fast drawing & guessing party game for TV and mobile.',
    icon: Palette,
    accent: 'text-orange-300',
  },
  chase: {
    description: 'Hidden-movement detective chase across Ahmedabad.',
    icon: Compass,
    accent: 'text-teal-300',
  },
};

export default function PartyLobby({
  party,
  games = [],
  connected,
  busy,
  error,
  hostNotice,
  statusNotice,
  transition,
  onDismissError,
  onSelectGame,
  onStartGame,
  onOpenGame,
  onReturnToLobby,
  onLeave,
  onClose,
  onApproveDisplay,
  onRevokeDisplay,
}) {
  const [copied, setCopied] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const isHost = party.viewerRole === 'host';
  const participants = Array.isArray(party.participants) ? party.participants : [];
  const emptySlots = Math.max(0, (party.maxPlayers || 10) - participants.length);
  const inviteUrl = useMemo(() => `${location.origin}/party/${party.code}`, [party.code]);
  const inviteText = `Join my SketchRush Party! Code: ${party.code} — ${inviteUrl}`;

  const selectedGame = games.find(g => g.id === party.selectedGameId) || null;
  const canStartSelected = Boolean(
    isHost &&
    party.status === 'LOBBY' &&
    selectedGame &&
    selectedGame.available &&
    participants.length >= selectedGame.minPlayers &&
    participants.length <= selectedGame.maxPlayers &&
    !busy
  );

  const copyText = async (label, value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setCopied('Copy unavailable');
      setTimeout(() => setCopied(''), 2000);
    }
  };

  const shareInvite = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Join my SketchRush Party', text: inviteText, url: inviteUrl });
        return;
      } catch {}
    }
    copyText('Invite link copied!', inviteText);
  };

  const activeGame = transition || party.activeGame;
  const displayActiveCount = party.displays?.active?.length || 0;
  const displayMax = Number.isInteger(party.displays?.maxDisplays) && party.displays.maxDisplays > 0
    ? party.displays.maxDisplays
    : null;

  return (
    <main className="min-h-dvh safe-bottom px-4 py-5 sm:p-6">
      <div className="mx-auto w-full max-w-4xl space-y-4">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Badge tone={connected ? 'emerald' : 'amber'}>
              {connected ? <Wifi className="h-3 w-3" aria-hidden="true" /> : <WifiOff className="h-3 w-3" aria-hidden="true" />}
              {connected ? 'Live' : 'Reconnecting…'}
            </Badge>
            <Badge tone="indigo">{party.status.replace(/_/g, ' ')}</Badge>
          </div>
          <Button variant="ghost" className="px-3 py-1.5 text-xs inline-flex items-center gap-1.5" onClick={onLeave} disabled={busy}>
            <LogOut className="h-4 w-4" aria-hidden="true" /> Leave Party
          </Button>
        </header>

        {/* Join code & sharing card */}
        <Card className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1 text-center sm:text-left">
            <p className="text-[11px] font-extrabold uppercase tracking-widest text-white/55">Party Join Code</p>
            <p className="text-4xl sm:text-5xl font-extrabold tracking-[0.22em] tabular-nums text-amber-200 select-all">
              {party.code}
            </p>
            <p className="text-xs font-bold text-white/60">
              Share this code so friends can join on phone or desktop.
            </p>
          </div>
          <div className="flex flex-wrap justify-center sm:justify-end gap-2">
            <Button variant="secondary" className="px-3.5 py-2 text-xs inline-flex items-center gap-1.5" onClick={() => copyText('Code copied!', party.code)}>
              {copied === 'Code copied!' ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
              Copy Code
            </Button>
            <Button variant="secondary" className="px-3.5 py-2 text-xs inline-flex items-center gap-1.5" onClick={shareInvite}>
              <Share2 className="h-4 w-4" aria-hidden="true" /> Invite
            </Button>
            <Button variant="secondary" className="px-3.5 py-2 text-xs inline-flex items-center gap-1.5" onClick={() => setShowQr(true)}>
              <QrCode className="h-4 w-4" aria-hidden="true" /> QR
            </Button>
          </div>
        </Card>

        {copied && <Toast message={copied} />}
        {hostNotice && <Toast message={hostNotice} />}
        {statusNotice && <Toast message={statusNotice} />}
        <Toast error={error} onDismiss={onDismissError} />

        {party.status === 'RETURNING_TO_LOBBY' && (
          <Card className="p-4 border-amber-300/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-amber-100">
              {party.lastError || 'Returning everyone to the lobby…'}
            </p>
            {isHost && (
              <Button variant="secondary" className="px-3.5 py-1.5 text-xs" onClick={() => onReturnToLobby?.()} disabled={busy}>
                Retry Return
              </Button>
            )}
          </Card>
        )}

        {/* Active game transition notice */}
        {party.status === 'GAME_ACTIVE' && activeGame && (
          <Card className="p-4 sm:p-5 border-emerald-300/35 bg-emerald-500/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">Game Session Ready</p>
                <p className="text-lg font-extrabold">
                  {activeGame.gameId === 'chase' ? 'CHASE INDIA' : 'SketchRush'}
                  {activeGame.roomCode ? ` · Room ${activeGame.roomCode}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {onOpenGame && (
                  <Button className="px-4 py-2 text-sm inline-flex items-center gap-1.5" onClick={onOpenGame} disabled={busy}>
                    <Play className="h-4 w-4" aria-hidden="true" /> Open Game
                  </Button>
                )}
                {isHost && (
                  <Button variant="secondary" className="px-3.5 py-2 text-xs inline-flex items-center gap-1.5" onClick={() => onReturnToLobby?.()} disabled={busy}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" /> Return to Lobby
                  </Button>
                )}
              </div>
            </div>
          </Card>
        )}

        <div className="grid gap-4 lg:grid-cols-5">
          {/* Participants */}
          <Card className="p-4 sm:p-5 space-y-3 lg:col-span-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-white/80 inline-flex items-center gap-1.5">
                <Users className="h-4 w-4 text-orange-300" aria-hidden="true" />
                Players ({participants.length}/{party.maxPlayers})
              </h2>
              {party.displayCount > 0 && (
                <Badge tone="neutral">{party.displayCount} TV</Badge>
              )}
            </div>
            <ul className="space-y-2" aria-label="Party participants">
              {participants.map(p => {
                const isSelf = p.id === party.viewerId;
                return (
                  <li
                    key={p.id}
                    className={`flex items-center gap-3 rounded-2xl border px-3 py-2 ${
                      p.isHost ? 'border-amber-300/35 bg-amber-500/10' : 'border-white/10 bg-black/20'
                    }`}
                  >
                    <Avatar id={p.avatar} className="h-9 w-9" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold truncate flex items-center gap-1.5">
                        <span>{p.name}</span>
                        {isSelf && <span className="text-[10px] font-bold text-white/55">(You)</span>}
                      </p>
                      <p className="text-[11px] font-bold text-white/55 inline-flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${p.online ? 'bg-emerald-400' : 'bg-white/30'}`} aria-hidden="true" />
                        {p.online ? 'Online' : 'Reconnecting…'}
                      </p>
                    </div>
                    {p.isHost && (
                      <Badge tone="amber">
                        <Crown className="h-3 w-3" aria-hidden="true" /> Host
                      </Badge>
                    )}
                  </li>
                );
              })}
              {Array.from({ length: Math.min(emptySlots, 4) }).map((_, i) => (
                <li key={`empty-${i}`} className="rounded-2xl border border-dashed border-white/12 px-3 py-2.5 text-center text-xs font-bold text-white/35">
                  Open player slot
                </li>
              ))}
            </ul>
          </Card>

          {/* Game selection & host controls */}
          <Card className="p-4 sm:p-5 space-y-3 lg:col-span-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-white/80">
                {isHost ? 'Choose a Game' : 'Selected Game'}
              </h2>
              {!isHost && <Badge tone="neutral">Waiting for host</Badge>}
            </div>

            {games.length === 0 ? (
              <EmptyState icon="🎮" title="Loading games…" description="Fetching available games from the server." />
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {games.map(g => {
                  const meta = GAME_META[g.id] || { description: 'Multiplayer party game.', icon: Play, accent: 'text-orange-300' };
                  const Icon = meta.icon;
                  const isSelected = party.selectedGameId === g.id;
                  const meetsCount = participants.length >= g.minPlayers && participants.length <= g.maxPlayers;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={!isHost || !g.available || party.status !== 'LOBBY' || busy}
                      onClick={() => isHost && onSelectGame(g.id)}
                      className={`text-left rounded-2xl border p-3.5 transition space-y-2 ${
                        isSelected
                          ? 'border-orange-300/70 bg-orange-400/15 shadow-[0_0_0_2px_rgba(251,146,60,0.25)]'
                          : 'border-white/12 bg-black/20 hover:bg-white/8'
                      } ${!isHost || !g.available || party.status !== 'LOBBY' ? 'cursor-default opacity-90' : 'cursor-pointer active:scale-[0.98]'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className={`grid h-9 w-9 place-items-center rounded-xl bg-white/10 ${meta.accent}`}>
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <Badge tone={!g.available ? 'rose' : meetsCount ? 'emerald' : 'amber'}>
                          {!g.available ? 'Unavailable' : meetsCount ? 'Ready' : `Need ${g.minPlayers}+`}
                        </Badge>
                      </div>
                      <div>
                        <p className="text-base font-extrabold">{g.name}</p>
                        <p className="text-xs text-white/65 leading-snug mt-0.5">{meta.description}</p>
                      </div>
                      <p className="text-[11px] font-bold text-white/55 tabular-nums">
                        {g.minPlayers}–{g.maxPlayers} players
                        {isSelected ? ' · Selected' : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {isHost ? (
              <div className="pt-2 flex flex-col sm:flex-row gap-2">
                <Button
                  className="flex-1 py-3 text-base inline-flex items-center justify-center gap-2"
                  disabled={!canStartSelected}
                  onClick={() => onStartGame(party.selectedGameId)}
                >
                  <Play className="h-5 w-5" aria-hidden="true" />
                  {party.status === 'STARTING_GAME'
                    ? 'Starting game…'
                    : selectedGame
                      ? `Start ${selectedGame.name}`
                      : 'Select a Game'}
                </Button>
                <Button
                  variant="danger"
                  className="px-4 py-3 text-xs inline-flex items-center justify-center gap-1.5"
                  disabled={busy}
                  onClick={() => setConfirmClose(true)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Close Party
                </Button>
              </div>
            ) : (
              <p className="rounded-2xl border border-white/10 bg-black/20 px-3.5 py-2.5 text-center text-xs font-bold text-white/65">
                {party.status === 'STARTING_GAME'
                  ? 'The host is starting the game…'
                  : selectedGame
                    ? `Selected: ${selectedGame.name} — waiting for the host to start.`
                    : 'Waiting for the host to choose a game.'}
              </p>
            )}
          </Card>
        </div>

        {/* Host-only Display Pairing & Management */}
        {isHost && (
          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-white/80">
                Shared TV Displays ({displayMax ? `${displayActiveCount}/${displayMax}` : displayActiveCount})
              </h2>
              <a
                href={`/party/display/${party.code}`}
                className="rounded-xl border border-indigo-300/35 bg-indigo-500/15 px-3 py-1.5 text-xs font-extrabold text-indigo-100 hover:bg-indigo-500/25 transition"
              >
                Open TV Display →
              </a>
            </div>
            {(party.displays?.pending || []).length > 0 && (
              <div className="space-y-2">
                {party.displays.pending.map(req => (
                  <div key={req.pairingCode} className="flex items-center justify-between gap-2 rounded-2xl border border-amber-300/35 bg-amber-500/10 px-3 py-2">
                    <span className="text-xs font-extrabold text-amber-100">
                      Pending TV · Code <span className="tracking-[0.2em] tabular-nums">{req.pairingCode}</span>
                    </span>
                    <Button className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => onApproveDisplay?.(req.pairingCode)}>
                      Approve
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {(party.displays?.active || []).length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-3">
                {party.displays.active.map(d => (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-2xl border border-white/12 bg-black/20 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold truncate">{d.label}</p>
                      <p className="text-[10px] font-bold text-white/55">{d.online ? 'Online' : 'Offline'}</p>
                    </div>
                    <Button variant="danger" className="px-2.5 py-1 text-[11px]" disabled={busy} onClick={() => onRevokeDisplay?.(d.id)}>
                      Revoke
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs font-bold text-white/50">
                No TV displays paired yet. Open <span className="text-white/80">/party/display/{party.code}</span> on a TV or computer to pair.
              </p>
            )}
          </Card>
        )}
      </div>

      <Modal open={showQr} title={`Join Party ${party.code}`} onClose={() => setShowQr(false)}>
        <div className="flex flex-col items-center gap-3 py-2">
          <div className="rounded-2xl bg-white p-3">
            <QRCodeSVG value={inviteUrl} size={184} />
          </div>
          <p className="text-xs font-bold text-white/65 text-center break-all">{inviteUrl}</p>
        </div>
      </Modal>

      <Modal open={confirmClose} title="Close Party?" onClose={() => setConfirmClose(false)}>
        <p className="text-sm text-white/75">
          Closing the party will disconnect all participants from party <span className="font-extrabold text-amber-200">{party.code}</span>.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" className="px-4 py-2 text-xs" onClick={() => setConfirmClose(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            className="px-4 py-2 text-xs"
            onClick={() => { setConfirmClose(false); onClose(); }}
          >
            Close Party
          </Button>
        </div>
      </Modal>
    </main>
  );
}
