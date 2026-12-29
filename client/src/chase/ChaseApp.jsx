import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Clock, Compass, Eye, LogOut, Map as MapIcon, MessageSquare, Navigation, ShieldAlert, Sparkles, Wifi, WifiOff } from 'lucide-react';
import { useSeconds } from '../socket.js';
import './styles/chase.css';
import { useChaseSocket } from './hooks/useChaseSocket.js';
import { cleanCodeInput, nodeName } from './utils/chaseFormatters.js';
import { getDisplayReachableOptions } from './utils/mapData.js';
import ChaseLobby from './components/ChaseLobby.jsx';
import AhmedabadMap from './components/AhmedabadMap.jsx';
import MovementPanel from './components/MovementPanel.jsx';
import AbilityPanel from './components/AbilityPanel.jsx';
import ClueTimeline from './components/ClueTimeline.jsx';
import GameChat from './components/GameChat.jsx';
import ChaseResults from './components/ChaseResults.jsx';

export default function ChaseApp({ initialCode = '', partyHandoff = null, onPartyBack = null }) {
  const chase = useChaseSocket();
  const consumedHandoffRef = useRef(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState(cleanCodeInput(initialCode));
  const [tab, setTab] = useState(initialCode ? 'join' : 'create');
  const [mapMode, setMapMode] = useState('board');
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [localError, setLocalError] = useState('');
  const [mobileTab, setMobileTab] = useState('map'); // 'map' | 'move' | 'abilities' | 'clues'
  const [unreadChat, setUnreadChat] = useState(false);
  const prevChatLen = useRef(0);

  useEffect(() => {
    if (!partyHandoff?.roomCode || !partyHandoff?.playerId || !partyHandoff?.sessionToken) return;
    const key = partyHandoff.handoffId || `${partyHandoff.roomCode}:${partyHandoff.playerId}`;
    if (consumedHandoffRef.current === key) return;
    consumedHandoffRef.current = key;
    chase.rejoinWithHandoff(partyHandoff);
  }, [partyHandoff, chase.rejoinWithHandoff]);

  useEffect(() => {
    setSelectedNodeId(null);
  }, [chase.state?.round, chase.state?.activePlayerId, chase.state?.phase]);

  useEffect(() => {
    if (chase.state?.phase === 'ENDED' || chase.state?.phase === 'WAITING') {
      setMobileTab('map');
    }
  }, [chase.state?.phase]);

  useEffect(() => {
    if (chase.chat.length > prevChatLen.current && mobileTab !== 'clues') {
      setUnreadChat(true);
    }
    prevChatLen.current = chase.chat.length;
  }, [chase.chat.length, mobileTab]);

  const reachableOptions = useMemo(
    () => (chase.state?.phase === 'ACTIVE' && chase.state?.activePlayerId === chase.state?.viewerId
      ? getDisplayReachableOptions(chase.state?.self)
      : new Map()),
    [chase.state?.phase, chase.state?.activePlayerId, chase.state?.viewerId, chase.state?.self]
  );

  const handleCreate = async e => {
    e.preventDefault();
    if (!name.trim()) return setLocalError('Enter your display name.');
    setLocalError('');
    await chase.createRoom(name.trim(), 0);
  };

  const handleJoin = async e => {
    e.preventDefault();
    if (!name.trim()) return setLocalError('Enter your display name.');
    if (code.length !== 4) return setLocalError('Enter a 4-letter room code.');
    setLocalError('');
    await chase.joinRoom(code, name.trim(), 1);
  };

  const s = chase.state;
  const secsLeft = useSeconds(s?.phase === 'ACTIVE' ? (s?.turnDeadline || 0) : 0);
  const activePlayerName = s?.phase === 'ACTIVE'
    ? (s.playersMeta?.find(p => p.id === s.activePlayerId)?.name || 'Active player')
    : '';
  const isFugitive = s?.viewerRole === 'fugitive';

  return (
    <div className="chase-root pb-6">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[#d8ccb8] bg-[#fffdf8]/95 backdrop-blur-sm px-4 py-2.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onPartyBack ? (
              <button type="button" onClick={onPartyBack} className="ci-btn-outline px-2.5 py-1 text-xs inline-flex items-center gap-1 shrink-0">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Party
              </button>
            ) : (
              <a href="/" className="ci-btn-outline px-2.5 py-1 text-xs inline-flex items-center gap-1 shrink-0">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Home
              </a>
            )}
            <div className="min-w-0">
              <p className="font-extrabold text-sm sm:text-base leading-none text-[#14213d] flex items-center gap-1.5">
                <Compass className="h-4 w-4 text-[#ea580c] shrink-0" aria-hidden="true" />
                <span>CHASE INDIA</span>
                <span className="hidden sm:inline text-[11px] font-bold text-[#0d9488]">· AHMEDABAD EDITION</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs font-bold">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 border ${
              chase.connected ? 'bg-[#ccfbf1] border-[#5eead4] text-[#0f766e]' : 'bg-[#ffe4e6] border-[#fda4af] text-[#9f1239]'
            }`}>
              {chase.connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {chase.connected ? 'Online' : 'Reconnecting'}
            </span>
          </div>
        </div>
      </header>

      {(chase.error || localError || chase.rejoinNotice) && (
        <div className="max-w-4xl mx-auto px-4 pt-3">
          <p
            role={chase.error || localError ? 'alert' : 'status'}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold text-center ${
              chase.error || localError
                ? 'bg-[#ffe4e6] border-[#fda4af] text-[#9f1239]'
                : 'bg-[#ccfbf1] border-[#5eead4] text-[#0f766e]'
            }`}
          >
            {localError || chase.error || chase.rejoinNotice}
          </p>
        </div>
      )}

      {/* Entry Screen */}
      {!s && (
        <main className="max-w-lg mx-auto p-4 sm:p-6 pt-8 space-y-5">
          <div className="text-center space-y-1.5">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#ea580c]">
              {initialCode ? `Joining Room ${cleanCodeInput(initialCode)}` : 'Ahmedabad Edition'}
            </p>
            <h1 className="text-4xl sm:text-5xl font-extrabold text-[#14213d] tracking-tight">CHASE INDIA</h1>
            <p className="text-sm font-bold text-[#4b5568]">
              {initialCode ? 'Enter your display name to join on your phone.' : 'One city. One fugitive. A city full of clues.'}
            </p>
          </div>

          <div className="ci-card p-5 space-y-4">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#efe6d5] p-1 border border-[#d8ccb8]" role="tablist">
              {[['create', 'Create Room'], ['join', 'Join Room']].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => { setTab(id); setLocalError(''); chase.setError(''); }}
                  className={`rounded-lg py-2 text-xs font-extrabold transition ${
                    tab === id ? 'bg-[#14213d] text-white' : 'text-[#4b5568] hover:text-[#14213d]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={tab === 'create' ? handleCreate : handleJoin} className="space-y-3">
              <label className="block space-y-1 text-xs font-bold text-[#4b5568]">
                <span>Display Name</span>
                <input
                  id="chase-name"
                  name="displayName"
                  className="ci-input w-full text-base"
                  placeholder="Enter your name"
                  maxLength={14}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                />
              </label>

              {tab === 'join' && (
                <label className="block space-y-1 text-xs font-bold text-[#4b5568]">
                  <span>4-Letter Room Code</span>
                  <input
                    id="chase-code"
                    name="roomCode"
                    className="ci-input w-full text-base uppercase tracking-[0.22em] text-center tabular-nums"
                    placeholder="ABCD"
                    maxLength={4}
                    value={code}
                    onChange={e => setCode(cleanCodeInput(e.target.value))}
                    required
                  />
                </label>
              )}

              <button type="submit" disabled={chase.busy || !chase.connected} className="ci-btn-saffron w-full py-2.5 text-base">
                {chase.busy ? 'Please wait…' : tab === 'create' ? 'Create Private Room' : 'Join Private Room'}
              </button>
            </form>
          </div>

          <div className="ci-card p-4 text-xs text-[#4b5568] space-y-1">
            <p className="font-extrabold text-[#14213d]">3–8 Players · Hidden Movement</p>
            <p>One player plays as the Fugitive moving secretly across 45 Ahmedabad locations using Walk, Bus, and Metro tickets. Detectives coordinate to capture before escape or final round!</p>
          </div>
        </main>
      )}

      {/* Lobby */}
      {s?.phase === 'WAITING' && (
        <ChaseLobby
          state={s}
          chat={chase.chat}
          connected={chase.connected}
          onReady={chase.setReady}
          onConfig={chase.updateConfig}
          onStart={chase.startGame}
          onLeave={chase.leaveRoom}
          onSendChat={chase.sendChat}
          onApproveDisplay={chase.approveDisplay}
          onRevokeDisplay={chase.revokeDisplay}
          onRevokeAllDisplays={chase.revokeAllDisplays}
        />
      )}

      {/* Active Game or Ended */}
      {(s?.phase === 'ACTIVE' || s?.phase === 'ENDED') && (
        <main className="max-w-7xl mx-auto p-3 sm:p-4 space-y-3">
          {/* Status Strip */}
          <div className="ci-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-3 py-1 font-extrabold ${
                isFugitive ? 'bg-[#ffe4e6] text-[#be123c] border border-[#fda4af]' : 'bg-[#e2e8f0] text-[#14213d] border border-[#cbd5e1]'
              }`}>
                {isFugitive ? 'ROLE: FUGITIVE' : 'ROLE: DETECTIVE'}
              </span>
              <span className="font-extrabold text-[#14213d] tabular-nums">
                Round {Math.min(s.round, s.maxRounds)} / {s.maxRounds}
              </span>
              <span className="text-[#4b5568] font-bold">
                Room {s.roomCode}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {s.phase === 'ACTIVE' && s.turnDeadline && (
                <span
                  aria-label={`${secsLeft} seconds remaining`}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-extrabold tabular-nums border ${
                    secsLeft <= 10 ? 'bg-[#ffe4e6] border-[#fda4af] text-[#9f1239]' : 'bg-[#faf5ea] border-[#d8ccb8] text-[#14213d]'
                  }`}
                >
                  <Clock className="h-3 w-3" aria-hidden="true" /> {secsLeft}s
                </span>
              )}
              {s.phase === 'ACTIVE' && (
                <span className={`rounded-full px-2.5 py-1 font-extrabold ${
                  s.activePlayerId === s.viewerId ? 'bg-[#ffedd5] text-[#c2410c]' : 'bg-[#efe6d5] text-[#4b5568]'
                }`}>
                  {s.activePlayerId === s.viewerId ? 'Your Turn!' : `${activePlayerName}'s Turn`}
                </span>
              )}
              <button type="button" onClick={chase.leaveRoom} className="ci-btn-outline px-2.5 py-1 inline-flex items-center gap-1 text-[#be123c]">
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Leave
              </button>
            </div>
          </div>

          {s.lastRevealedFugitive && s.phase === 'ACTIVE' && (
            <div className="rounded-xl border border-[#fda4af] bg-[#ffe4e6] px-3.5 py-2 text-xs font-extrabold text-[#9f1239] flex items-center gap-2">
              <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
              Last spotted at <u>{nodeName(s.lastRevealedFugitive.nodeId)}</u> (Round {s.lastRevealedFugitive.round})
            </div>
          )}

          {s.phase === 'ACTIVE' && s.round >= s.escapeUnlockRound && (
            <div className="rounded-xl border border-[#fcd34d] bg-[#fef3c7] px-3.5 py-2 text-xs font-extrabold text-[#92400e] flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              Escape points unlocked! (Science City, Motera, Naroda, Vatva)
            </div>
          )}

          {s.phase === 'ENDED' && (
            <ChaseResults state={s} onRematch={chase.rematch} onLeave={chase.leaveRoom} />
          )}

          <div className="grid gap-3 lg:grid-cols-12 items-start pb-20 lg:pb-0">
            <div className={`min-w-0 lg:col-span-8 space-y-2.5 ${mobileTab === 'map' ? 'block' : 'hidden lg:block'}`}>
              <AhmedabadMap
                state={s}
                mapMode={mapMode}
                onMapModeChange={setMapMode}
                selectedNodeId={selectedNodeId}
                onSelectNode={nodeId => {
                  setSelectedNodeId(nodeId);
                  // On mobile, jump straight to Move tab when selecting a reachable destination on own turn
                  if (s.phase === 'ACTIVE' && s.activePlayerId === s.viewerId && reachableOptions.has(nodeId) && window.innerWidth < 1024) {
                    setMobileTab('move');
                  }
                }}
                reachableOptions={reachableOptions}
              />
              {/* Private Fugitive route strip (only exists in authorized Fugitive payload) */}
              {isFugitive && Array.isArray(s.self?.routeHistory) && s.self.routeHistory.length > 0 && (
                <div className="ci-card px-3 py-2 space-y-1">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#be123c]">Your Private Route</p>
                  <div className="flex flex-wrap gap-1 text-[10px] font-bold">
                    {s.self.routeHistory.slice(-8).map((h, i) => (
                      <span key={i} className="rounded-full bg-[#ffe4e6] border border-[#fda4af] text-[#9f1239] px-2 py-0.5">
                        R{h.round}: {nodeName(h.nodeId)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className={`min-w-0 lg:col-span-4 space-y-3 ${mobileTab === 'map' ? 'hidden lg:block' : 'block'}`}>
              {s.phase === 'ACTIVE' && (
                <>
                  <div className={mobileTab === 'move' ? 'block' : 'hidden lg:block'}>
                    <MovementPanel
                      state={s}
                      selectedNodeId={selectedNodeId}
                      reachableOptions={reachableOptions}
                      connected={chase.connected}
                      onMove={chase.sendMove}
                      onClearSelection={() => setSelectedNodeId(null)}
                    />
                  </div>
                  <div className={mobileTab === 'abilities' ? 'block' : 'hidden lg:block'}>
                    <AbilityPanel
                      state={s}
                      selectedNodeId={selectedNodeId}
                      connected={chase.connected}
                      onUseAbility={chase.useAbility}
                    />
                  </div>
                </>
              )}
              <div className={`space-y-3 ${mobileTab === 'clues' ? 'block' : 'hidden lg:block'}`}>
                <ClueTimeline clues={s.clues || []} revealRounds={s.revealRounds || []} />
                <GameChat messages={chase.chat} onSend={chase.sendChat} connected={chase.connected} />
              </div>
            </div>
          </div>

          {/* Mobile Thumb-Reach Controller Bar (< lg only) */}
          {(s.phase === 'ACTIVE' || s.phase === 'ENDED') && (
            <nav
              aria-label="Mobile controller navigation"
              className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#d8ccb8] bg-[#fffdf8]/95 backdrop-blur-md ci-safe-bottom px-2 pt-1.5"
            >
              <div className={`grid ${s.phase === 'ACTIVE' ? 'grid-cols-4' : 'grid-cols-2'} gap-1 max-w-md mx-auto`}>
                {(s.phase === 'ACTIVE'
                  ? [
                      ['map', 'Map', MapIcon],
                      ['move', 'Move', Navigation],
                      ['abilities', 'Abilities', Sparkles],
                      ['clues', 'Clues', MessageSquare],
                    ]
                  : [
                      ['map', 'Map', MapIcon],
                      ['clues', 'Clues', MessageSquare],
                    ]
                ).map(([id, label, Icon]) => {
                  const active = mobileTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => { setMobileTab(id); if (id === 'clues') setUnreadChat(false); }}
                      className={`ci-touch-btn relative rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-extrabold transition ${
                        active ? 'bg-[#14213d] text-white' : 'text-[#4b5568] hover:bg-[#efe6d5]'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>{label}</span>
                      {id === 'clues' && unreadChat && (
                        <span className="absolute top-1.5 right-3 h-2 w-2 rounded-full bg-[#ea580c]" aria-label="New chat message" />
                      )}
                    </button>
                  );
                })}
              </div>
            </nav>
          )}
        </main>
      )}
    </div>
  );
}
