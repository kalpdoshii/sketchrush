import { useEffect, useRef, useState } from 'react';
import DrawingCanvas, { THEMES, downloadDrawingPng, downloadCollagePng } from './DrawingCanvas.jsx';
import Avatar, { AVATAR_COUNT, CheckIcon, CrownIcon } from './Avatar.jsx';
import { socket, useGame, useSeconds, useOnConnect } from './socket.js';
import { playThemeSwitch } from './sound.js';

const COLORS = ['#111111', '#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#92400e'];
const SIZES = [0.008, 0.02, 0.045];
const REACTIONS = ['😂', '🔥', '👏', '🤯', '❤️', '🎨'];
const STAMPS = ['👀', '⭐', '💥', '❤️', '👑'];
const MOODS = ['', '😎', '🤯', '😴', '🔥'];
const GLOW = 'border-orange-400 shadow-[0_0_14px_rgba(251,146,60,.95)]';
const tool = on => `h-10 rounded-2xl border bg-white/10 grid place-items-center text-sm font-bold ${on ? `${GLOW} bg-orange-500/25` : 'border-white/15'}`;

export default function MobileController({ initialCode }) {
  const [s, setState] = useGame();
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(() => Math.floor(Math.random() * AVATAR_COUNT));
  const [taken, setTaken] = useState([]);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [toast, setToast] = useState(null);
  const [mine, setMine] = useState([]);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [eraser, setEraser] = useState(false);
  const [fillMode, setFillMode] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [eyedropper, setEyedropper] = useState(false);
  const [temp, setTemp] = useState(null);
  const [shape, setShape] = useState('free');
  const [brushType, setBrushType] = useState('pen');
  const [stamp, setStamp] = useState(null);
  const [rounds, setRounds] = useState(2);
  const [chaos, setChaos] = useState(false);
  const [teamMode, setTeamMode] = useState(false);
  const [coopMode, setCoopMode] = useState(false);
  const [relayMode, setRelayMode] = useState(false);
  const [spyMode, setSpyMode] = useState(false);
  const [inkMode, setInkMode] = useState(false);
  const [fogMode, setFogMode] = useState(false);
  const [noBlanksMode, setNoBlanksMode] = useState(false);
  const [oneLineMode, setOneLineMode] = useState(false);
  const [showModes, setShowModes] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [graffiti, setGraffiti] = useState(false);
  const [inkLeft, setInkLeft] = useState(1);
  const [copied, setCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [stats, setStats] = useState(() => {
    try { return JSON.parse(localStorage.getItem('sketchrush_stats')) || { games: 0, wins: 0, best: 0 }; }
    catch { return { games: 0, wins: 0, best: 0 }; }
  });
  const savedEnd = useRef(false);
  const [customOnly, setCustomOnly] = useState(false);
  const [customWord, setCustomWord] = useState('');
  const [customMsg, setCustomMsg] = useState('');
  const [relayGuessText, setRelayGuessText] = useState('');
  const relayRef = useRef([]);
  const secs = useSeconds(s?.deadline);
  const turnKey = s ? `${s.round}-${s.turn}` : '';

  useOnConnect(() => {
    const saved = JSON.parse(sessionStorage.getItem('player') || 'null');
    if (saved && (!initialCode || saved.code === initialCode))
      socket.emit('player:rejoin', saved, r => {
        if (r.error) { sessionStorage.removeItem('player'); setState(null); setError(r.error); }
      });
  }, []);
  useEffect(() => { setMine([]); setToast(null); setText(''); setInkLeft(1); setTemp(null); }, [turnKey]);
  const prevHaptic = useRef({ phase: null, sab: null, sec10: false });
  useEffect(() => {
    if (!s) return;
    const isDrw = s.drawerId === s.you || s.coDrawerId === s.you;
    if (s.phase !== prevHaptic.current.phase && s.phase === 'WORD_SELECTION' && isDrw) navigator.vibrate?.([40, 40, 40]);
    if (s.sabotage?.type && s.sabotage.type !== prevHaptic.current.sab && isDrw) navigator.vibrate?.([80, 30, 80]);
    if (s.phase === 'DRAWING' && secs === 10 && !prevHaptic.current.sec10) navigator.vibrate?.(35);
    prevHaptic.current = { phase: s.phase, sab: s.sabotage?.type || null, sec10: s.phase === 'DRAWING' && secs === 10 };
  }, [s, secs]);
  useEffect(() => {
    if (s?.phase !== 'GAME_OVER') { savedEnd.current = false; return; }
    if (savedEnd.current) return;
    savedEnd.current = true;
    const meNow = s.players.find(p => p.id === s.you);
    if (!meNow) return;
    const myRank = [...s.players].sort((a, b) => b.score - a.score).findIndex(p => p.id === s.you) + 1;
    setStats(prev => {
      const next = { games: prev.games + 1, wins: prev.wins + (myRank === 1 ? 1 : 0), best: Math.max(prev.best, meNow.score) };
      try { localStorage.setItem('sketchrush_stats', JSON.stringify(next)); } catch {}
      return next;
    });
  }, [s]);
  // Grey out characters already taken in this room.
  useEffect(() => {
    if (code.length !== 4) return setTaken([]);
    socket.emit('room:info', { code }, r => {
      const t = r.taken || [];
      setTaken(t);
      setAvatar(a => t.includes(a) ? [...Array(AVATAR_COUNT).keys()].find(i => !t.includes(i)) ?? a : a);
    });
  }, [code]);

  const join = e => {
    e.preventDefault(); setError('');
    socket.emit('player:join', { code, name, avatar }, r => {
      if (r.error) return setError(r.error);
      sessionStorage.setItem('player', JSON.stringify({ code, playerId: r.playerId }));
    });
  };
  const flash = t => { setToast(t); setTimeout(() => setToast(null), 2200); };
  const guess = e => {
    e.preventDefault();
    const t = text.trim(); if (!t) return;
    socket.emit('guess', { text: t }, r => {
      const status = r.correct ? 'correct' : r.close ? 'close' : 'wrong';
      if (r.correct) navigator.vibrate?.(50);
      if (r.temp) setTemp(r.temp);
      setMine(m => [...m, { t, status }].slice(-8));
      if (status === 'correct') flash({ kind: 'ok', text: 'Correct!' });
      if (status === 'close') flash({ kind: 'close', text: '🔥 So close!' });
    });
    setText('');
  };

  if (!s) return (
    <form onSubmit={join} className="h-dvh overflow-y-auto flex flex-col justify-center gap-3 p-5">
      <h1 className="text-5xl font-extrabold">SketchRush</h1>
      {stats.games > 0 && (
        <p className="text-xs font-bold text-orange-200/80 bg-white/10 border border-white/15 rounded-full px-3 py-1 self-start">
          🏆 {stats.wins} Wins · 🎮 {stats.games} Games · ⭐ Best {stats.best}
        </p>
      )}
      <input className="field uppercase" aria-label="Room code" placeholder="Room code" maxLength={4} value={code} onChange={e => setCode(e.target.value.toUpperCase())} />
      <input className="field" aria-label="Your name" placeholder="Your name" maxLength={14} value={name} onChange={e => setName(e.target.value)} />
      <p className="text-white/70 -mb-1">Choose your character</p>
      <div className="grid grid-cols-4 gap-x-2 gap-y-3 py-1">
        {Array.from({ length: AVATAR_COUNT }, (_, i) => (
          <button type="button" key={i} aria-label={`Character ${i + 1}`} aria-pressed={avatar === i} disabled={taken.includes(i)}
            onClick={() => setAvatar(i)}
            className={`mx-auto w-full max-w-16 aspect-square rounded-full transition ${avatar === i
              ? 'ring-4 ring-orange-400 shadow-[0_0_22px_rgba(251,146,60,.9)] scale-105' : 'opacity-85'} ${taken.includes(i) ? 'opacity-20' : ''}`}>
            <Avatar id={i} className="w-full h-full" />
          </button>))}
      </div>
      <button className="btn text-xl" disabled={code.length !== 4 || !name.trim()}>Join game</button>
      <p role="alert" className="text-amber-300 min-h-6">{error}</p>
    </form>);

  const me = s.players.find(p => p.id === s.you);
  const host = s.hostId === s.you, drawing = s.drawerId === s.you || s.coDrawerId === s.you;
  const drawer = s.players.find(p => p.id === s.drawerId);
  const count = s.players.filter(p => p.online).length;
  const allReady = s.players.filter(p => p.online && !p.isBot).every(p => p.ready);
  const rank = [...s.players].sort((a, b) => b.score - a.score).findIndex(p => p.id === s.you) + 1;
  const myHit = s.correct.find(c => c.id === s.you);
  const lobbyRoster = (
    <section className="rounded-2xl border border-white/10 bg-black/25 p-3 text-left">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-extrabold">Players <span className="text-orange-200">{count}/{s.maxPlayers}</span></h3>
        <span className="text-xs text-white/60">{count < 2 ? 'Waiting for players…' : `${s.players.filter(p => p.online && (p.ready || p.isBot)).length} ready`}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {s.players.map(p => (
          <div key={p.id} className={`flex min-w-0 items-center gap-2 rounded-xl border px-2 py-1.5 ${p.online ? 'border-white/10 bg-white/5' : 'border-white/5 bg-black/20 opacity-50'}`}>
            <Avatar id={p.avatar} className="h-9 w-9" />
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{p.name}</span>
            {p.id === s.hostId && <CrownIcon className="h-4 w-4 shrink-0" />}
            <span className={`shrink-0 text-[11px] font-extrabold ${!p.online ? 'text-white/40' : p.ready || p.isBot ? 'text-emerald-300' : 'text-amber-200'}`}>
              {!p.online ? 'Offline' : p.ready || p.isBot ? 'Ready' : 'Waiting'}
            </span>
          </div>
        ))}
        {count < s.maxPlayers && <div className="col-span-2 animate-pulse py-1 text-center text-xs text-white/40">✨ Waiting for more players to join</div>}
      </div>
    </section>
  );
  const wait = (title, sub) => (
    <div className="m-auto text-center flex flex-col items-center gap-3">
      <Avatar id={me?.avatar} className="w-24 h-24" />
      <h2 className="text-4xl font-extrabold">{title}</h2><p className="text-xl">{sub}</p>
    </div>);

  const submitCustom = e => {
    e.preventDefault();
    if (!customWord.trim()) return;
    socket.emit('word:submit', { word: customWord }, r => {
      if (r.error) setCustomMsg(r.error);
      else { setCustomWord(''); setCustomMsg('Added!'); setTimeout(() => setCustomMsg(''), 1500); }
    });
  };
  const copyInvite = async () => {
    const url = `${window.location.origin}/play/${s.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Join my SketchRush room', text: `Play SketchRush with me! Room ${s.code}`, url });
      else await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (e) {
      if (e.name !== 'AbortError') setError('Could not share the invite. Copy the room code instead.');
    }
  };
  const inviteBtn = (
    <button type="button" onClick={copyInvite}
      className="w-full rounded-2xl border border-white/15 bg-white/10 py-1.5 px-3 text-xs font-bold text-orange-200">
      {copied ? '✅ Invite Shared!' : '🔗 Share Invite'}
    </button>
  );
  const copyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(s.code);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 1600);
    } catch {
      setError('Could not copy the room code. You can share the invite link instead.');
    }
  };
  const secretWordBox = (
    <form onSubmit={submitCustom} className="w-full space-y-1.5 pt-1">
      <div className="flex gap-2">
        <input className="field flex-1 text-base py-2" placeholder="Add secret word (optional)" maxLength={24}
          value={customWord} onChange={e => setCustomWord(e.target.value)} />
        <button className="btn py-2 px-4 text-base" disabled={customWord.trim().length < 2}>Add</button>
      </div>
      {(customMsg || s.customCount > 0) && (
        <p className="text-xs text-orange-200/80">{customMsg || `${s.customCount} secret word${s.customCount === 1 ? '' : 's'} in pool`}</p>
      )}
    </form>
  );

  let body;
  if (s.isSpectator && s.phase !== 'ART_VOTE') body = (
    <div className="m-auto w-full flex flex-col items-center gap-4 text-center">
      <h2 className="text-3xl font-extrabold text-amber-300">🍿 Spectator Lounge</h2>
      <p className="text-white/75">Watch the TV &amp; react live!</p>
      <div className="flex gap-1 justify-center flex-wrap">
        {['Picasso! 🎨', 'What is that?! 😂', 'No way! 😱', 'Big brain 🧠'].map(q => (
          <button key={q} type="button" onClick={() => socket.emit('chat:quick', { text: q })}
            className="rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-bold active:scale-95">
            {q}
          </button>))}
      </div>
      <div className="flex gap-2 justify-center flex-wrap">
        {REACTIONS.map(em => (
          <button key={em} type="button" onClick={() => socket.emit('react', { emoji: em })}
            className="w-11 h-11 rounded-full bg-white/10 border border-white/15 text-2xl active:scale-90 transition">
            {em}
          </button>))}
        {[['drum', '🥁'], ['rimshot', '😂'], ['buzzer', '🚨']].map(([k, ic]) => (
          <button key={k} type="button" onClick={() => socket.emit('taunt', { kind: k })}
            className="w-11 h-11 rounded-full bg-orange-500/20 border border-orange-400/40 text-2xl active:scale-90 transition">
            {ic}
          </button>))}
      </div>
    </div>
  );
  else if (s.phase === 'WAITING') body = host ? (
    <div className="flex-1 min-h-0 overflow-y-auto w-full text-center space-y-2.5 py-2">
      <Avatar id={me?.avatar} className="w-14 h-14 mx-auto" />
      <h2 className="text-2xl font-bold">You’re the host</h2>
      {lobbyRoster}
      <div className="flex gap-2">
        <button type="button" onClick={copyRoomCode} className="glass flex-1 py-2 text-sm font-extrabold">
          {codeCopied ? '✅ Copied!' : `📋 Copy code ${s.code}`}
        </button>
        <button type="button" onClick={() => socket.emit('player:ready', { ready: !me?.ready })}
          className={`rounded-2xl border px-3 py-2 text-sm font-extrabold ${me?.ready ? 'border-emerald-300/50 bg-emerald-500/20 text-emerald-200' : 'border-amber-300/40 bg-amber-500/15 text-amber-100'}`}>
          {me?.ready ? '✓ Ready' : '⌛ Not Ready'}
        </button>
      </div>
      <div className="flex gap-2">{[1, 2, 3].map(n => (
        <button key={n} onClick={() => setRounds(n)} className={`flex-1 text-xl rounded-2xl border py-1 ${rounds === n ? `${GLOW} bg-orange-500/25` : 'border-white/15 bg-white/10'}`}>{n} {n === 1 ? 'Round' : 'Rounds'}</button>))}</div>
      <div className="flex gap-1 justify-center flex-wrap">
        {[
          ['🎯 Classic', () => { setChaos(false); setTeamMode(false); setCoopMode(false); setRelayMode(false); setSpyMode(false); setInkMode(false); setFogMode(false); setNoBlanksMode(false); setOneLineMode(false); }],
          ['🔥 Party Chaos', () => { setChaos(true); setTeamMode(false); setCoopMode(false); setRelayMode(false); setSpyMode(true); setInkMode(false); setFogMode(false); setNoBlanksMode(false); setOneLineMode(false); }],
          ['👥 Team Co-Op', () => { setChaos(false); setTeamMode(true); setCoopMode(true); setRelayMode(false); setSpyMode(false); setInkMode(false); setFogMode(false); setNoBlanksMode(false); setOneLineMode(false); }],
          ['🎭 Relay', () => { setChaos(false); setTeamMode(false); setCoopMode(false); setRelayMode(true); setSpyMode(false); setInkMode(false); setFogMode(false); setNoBlanksMode(false); setOneLineMode(false); }],
        ].map(([label, fn]) => (
          <button key={label} type="button" onClick={fn}
            className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-orange-200 active:scale-95">
            {label}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => setShowModes(v => !v)}
        className="w-full rounded-2xl border border-white/15 bg-white/10 py-1.5 px-3 text-xs font-bold text-white/80">
        {showModes ? '▲ Hide Custom Modes' : '⚙️ Customize Modes'}
      </button>
      {showModes && (
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => setChaos(c => !c)}
            className={`rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${chaos ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            ⚡ Chaos: {chaos ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setTeamMode(t => !t)}
            className={`rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${teamMode ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            ⚔️ Teams: {teamMode ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setCoopMode(c => !c)}
            className={`rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${coopMode ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            🤝 Co-Op: {coopMode ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setRelayMode(r => !r)}
            className={`rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${relayMode ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            🎭 Relay: {relayMode ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setSpyMode(s => !s)}
            className={`rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${spyMode ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            🕵️ Spy: {spyMode ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setInkMode(v => !v)}
            className={`rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${inkMode ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            🖋️ Ink Limit: {inkMode ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setFogMode(v => !v)}
            className={`rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${fogMode ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            🌫️ Fog: {fogMode ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setNoBlanksMode(v => !v)}
            className={`rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${noBlanksMode ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            🙈 No Blanks: {noBlanksMode ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setOneLineMode(v => !v)}
            className={`col-span-2 rounded-2xl border py-1.5 px-2 text-xs font-bold transition ${oneLineMode ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            〰️ One-Line Challenge: {oneLineMode ? 'ON' : 'OFF'}
          </button>
        </div>
      )}
      {s.customCount >= 3 && (
        <button type="button" onClick={() => setCustomOnly(v => !v)}
          className={`w-full rounded-2xl border py-1.5 px-3 text-xs font-bold transition ${customOnly ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
          📝 Words: {customOnly ? 'Custom Only' : 'Mixed (Built-in + Custom)'}
        </button>
      )}
      {graffiti ? (
        <div className="space-y-1.5">
          <DrawingCanvas className="w-full max-w-[30dvh] mx-auto" brush={{ color, size: SIZES[1] }} />
          <div className="flex justify-center gap-1.5">
            {COLORS.slice(0, 6).map(c => (
              <button key={c} type="button" onClick={() => setColor(c)} style={{ background: c }}
                className={`w-6 h-6 rounded-full border ${color === c ? GLOW : 'border-white/30'}`} />))}
            <button type="button" onClick={() => socket.emit('draw:clear')} className="px-2 rounded-lg bg-white/10 text-xs font-bold">Clear</button>
            <button type="button" onClick={() => setGraffiti(false)} className="px-2 rounded-lg bg-white/10 text-xs font-bold">Done</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setGraffiti(true)} className="w-full rounded-2xl border border-white/15 bg-white/10 py-1.5 px-3 text-xs font-bold text-emerald-200">
          🎨 Doodle on TV Lobby Wall
        </button>
      )}
      {secretWordBox}
      {inviteBtn}
      <button type="button" onClick={() => setShowHelp(h => !h)} className="text-xs text-white/60 underline">
        {showHelp ? 'Hide Rules' : '❓ How Modes Work'}
      </button>
      {showHelp && (
        <p className="text-[11px] text-left bg-black/35 border border-white/10 rounded-2xl p-2.5 text-white/75 leading-relaxed">
          <b>⚡ Chaos:</b> Spend 50 pts to prank the drawer. <b>🕵️ Spy:</b> 1 player gets a decoy word. <b>🤝 Co-Op:</b> 2 drawers share 1 canvas. <b>🎭 Relay:</b> Draw → rotate → guess! <b>🖋️ Ink / 〰️ One-Line / 🌫️ Fog / 🙈 No Blanks:</b> Extra drawing twists.
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => socket.emit('bot:add')} disabled={count >= s.maxPlayers}
          className="rounded-2xl border border-white/20 bg-white/10 px-3 py-2 text-sm font-bold disabled:opacity-40">
          🤖 +Bot
        </button>
        <button className="btn flex-1 text-xl" disabled={count < 2 || !allReady} onClick={() => { relayRef.current = []; socket.emit('game:start', { rounds, chaos, customOnly, teamMode, coopMode, relayMode, spyMode, inkMode, fogMode, noBlanksMode, oneLineMode }); }}>Start Game</button>
      </div>
      <p className="text-xs opacity-75">{allReady ? 'Everyone is ready!' : 'Waiting for every player to be ready.'}</p>
    </div>
  ) : (
    <div className="m-auto w-full text-center space-y-3">
      {graffiti ? (
        <div className="space-y-2">
          <p className="text-sm font-bold text-emerald-200">🎨 TV Lobby Graffiti Wall</p>
          <DrawingCanvas className="w-full max-w-[36dvh] mx-auto" brush={{ color, size: SIZES[1] }} />
          <div className="flex justify-center gap-1.5">
            {COLORS.slice(0, 6).map(c => (
              <button key={c} type="button" onClick={() => setColor(c)} style={{ background: c }}
                className={`w-7 h-7 rounded-full border ${color === c ? GLOW : 'border-white/30'}`} />))}
            <button type="button" onClick={() => setGraffiti(false)} className="px-3 rounded-xl bg-white/15 text-xs font-bold">Back</button>
          </div>
        </div>
      ) : (
        <>
          {wait('You’re in!', 'Waiting for the host to start.')}
          {lobbyRoster}
          <button type="button" onClick={() => socket.emit('player:ready', { ready: !me?.ready })}
            className={`w-full rounded-2xl border py-2 text-sm font-extrabold ${me?.ready ? 'border-emerald-300/50 bg-emerald-500/20 text-emerald-200' : 'border-amber-300/40 bg-amber-500/15 text-amber-100'}`}>
            {me?.ready ? '✓ Ready — tap to change' : '⌛ Mark me Ready'}
          </button>
          <button type="button" onClick={() => setGraffiti(true)} className="w-full rounded-2xl border border-white/15 bg-white/10 py-2 px-3 text-sm font-bold text-emerald-200">
            🎨 Doodle on TV Lobby Wall
          </button>
        </>
      )}
      {secretWordBox}
      {inviteBtn}
    </div>
  );
  else if (s.phase === 'RELAY_DRAW') body = s.relayDone ? wait('Submitted!', 'Waiting for other players to finish drawing.') : (
    <div className="flex-1 min-h-0 flex flex-col justify-center gap-2">
      <p className="text-center text-xl">🎭 Draw: <b>{s.relayPrompt}</b></p>
      <DrawingCanvas className="w-full max-w-[44dvh] mx-auto" localRef={relayRef} brush={{ color: color === 'rainbow' ? '#f97316' : color, size }} />
      <div className="grid grid-cols-8 gap-1.5 px-1">{COLORS.map(c => (
        <button key={c} type="button" onClick={() => setColor(c)} style={{ background: c }}
          className={`aspect-square rounded-full border-2 ${color === c ? `${GLOW} scale-110` : 'border-white/25'}`} />))}</div>
      <button className="btn w-full text-lg" onClick={() => { socket.emit('relay:draw', { strokes: relayRef.current }); relayRef.current = []; }}>
        Submit Drawing
      </button>
    </div>
  );
  else if (s.phase === 'RELAY_GUESS') body = s.relayDone ? wait('Guess Locked!', 'Waiting for others…') : (
    <form onSubmit={e => { e.preventDefault(); if (!relayGuessText.trim()) return; socket.emit('relay:guess', { text: relayGuessText }); setRelayGuessText(''); }}
      className="flex-1 min-h-0 flex flex-col justify-center gap-3">
      <p className="text-center text-lg font-bold">🎭 What is this drawing?</p>
      <div className="w-full max-w-[40dvh] mx-auto aspect-4/3 rounded-2xl overflow-hidden bg-white">
        <DrawingCanvas fit strokes={s.relayArt?.strokes || []} />
      </div>
      <div className="flex gap-2">
        <input className="field flex-1" placeholder="Your guess..." maxLength={40} value={relayGuessText} onChange={e => setRelayGuessText(e.target.value)} />
        <button className="btn" disabled={!relayGuessText.trim()}>Send</button>
      </div>
    </form>
  );
  else if (s.phase === 'RELAY_REVEAL') body = (
    <div className="m-auto flex flex-col items-center gap-4 text-center">
      {wait('🎭 Relay Reveal!', 'Watch the TV for the hilarious chains!')}
      {host && <button className="btn" onClick={() => socket.emit('relay:done')}>Finish</button>}
    </div>
  );
  else if (s.phase === 'ART_VOTE') body = (
    <div className="m-auto w-full space-y-3 text-center">
      <h2 className="text-2xl font-extrabold">🗳️ Vote Best Drawing!</h2>
      <p className="text-sm text-orange-200/80">Winner gets +150 bonus pts</p>
      {s.voted ? (
        <p className="rounded-2xl bg-emerald-600/80 p-4 text-xl font-bold">Vote locked in! Watch the TV.</p>
      ) : (
        <div className="space-y-2">
          {s.gallery?.map(g => (
            <button key={g.id} type="button" onClick={() => socket.emit('art:vote', { artId: g.id })}
              className="btn w-full text-lg flex items-center justify-between px-4">
              <span>“{g.word}”</span>
              <span className="text-sm opacity-85">by {g.drawer}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
  else if (s.phase === 'GAME_OVER') body = (
    <div className="m-auto flex flex-col items-center gap-3 text-center">
      {wait('Game over', `You finished #${rank} with ${me?.score} pts.`)}
      {s.bestTurn && (
        <button type="button" onClick={() => downloadDrawingPng(s.bestTurn.strokes, s.bestTurn.word, s.bestTurn.drawer, s.bestTurn.theme)}
          className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2 text-base font-bold">
          🎨 Save Drawing of the Match
        </button>
      )}
      {s.matchGallery?.length >= 2 && (
        <button type="button" onClick={() => downloadCollagePng(s.matchGallery, [...s.players].sort((a, b) => b.score - a.score))}
          className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2 text-base font-bold">
          📸 Save 2x2 Match Collage
        </button>
      )}
      {host && <button className="btn" onClick={() => socket.emit('game:again')}>Play Again</button>}
    </div>);
  else if (s.phase === 'TURN_REVEAL') body = (
    <div className="m-auto w-full flex flex-col items-center gap-4 text-center">
      {wait(s.word, drawing ? `You earned +${s.drawerPoints} as the drawer` : myHit ? `You earned +${myHit.points}` : 'No points this turn')}
      {s.correct[0] && <p className="text-amber-200 font-extrabold">⚡ Fastest guess: {s.correct[0].name} (+{s.correct[0].points})</p>}
      <div className="flex gap-2 justify-center flex-wrap">
        {REACTIONS.map(em => (
          <button key={em} type="button" onClick={() => socket.emit('react', { emoji: em })}
            className="w-11 h-11 rounded-full bg-white/10 border border-white/15 text-2xl active:scale-90 transition">
            {em}
          </button>))}
      </div>
      <button type="button" onClick={() => socket.emit('turn:continue')} className="rounded-full border border-white/20 bg-white/10 px-4 py-2 text-sm font-bold">
        Skip reveal →
      </button>
    </div>);
  else if (s.phase === 'SPY_VOTE') body = (
    <div className="m-auto w-full space-y-3 text-center">
      <h2 className="text-2xl font-extrabold text-amber-300">🕵️ Who is the Spy?</h2>
      {s.spyVoted ? (
        <p className="rounded-2xl bg-emerald-600/80 p-4 text-xl font-bold">Vote locked! Watch the TV.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {s.players.filter(p => !p.isBot && p.id !== s.drawerId && p.id !== s.coDrawerId).map(p => (
            <button key={p.id} type="button" onClick={() => socket.emit('spy:vote', { targetId: p.id })}
              className="btn text-base py-2 truncate">
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  else if (s.phase === 'WORD_SELECTION') body = drawing ? (
    <div className="m-auto w-full space-y-3">
      <h2 className="text-2xl font-bold text-center">Pick a word to draw</h2>
      {s.choices?.map(w => <button key={w} className="btn w-full text-2xl" onClick={() => socket.emit('word:choose', { word: w })}>{w}</button>)}
      {s.rerollLeft && (
        <button type="button" onClick={() => socket.emit('word:reroll')}
          className="w-full rounded-2xl border border-white/20 bg-white/10 py-2 text-sm font-bold text-orange-200">
          🔄 Reroll Words (1 free)
        </button>
      )}
    </div>
  ) : (
    <div className="m-auto w-full flex flex-col items-center gap-4 text-center">
      {wait('Get ready', `${drawer?.name} is choosing a word.`)}
      {(me?.score ?? 0) >= 50 && (
        s.betPlaced ? (
          <p className="rounded-full bg-amber-500/20 border border-amber-400/40 px-4 py-1.5 text-sm font-extrabold text-amber-200">
            🎯 50pt Bet Locked! Guess in &lt;20s for 3x!
          </p>
        ) : (
          <button type="button" onClick={() => socket.emit('bet:place')}
            className="rounded-full bg-amber-500/25 border border-amber-400/60 px-4 py-2 text-sm font-extrabold text-amber-200 active:scale-95 transition">
            🎯 Bet 50 pts (Win +150 if &lt;20s!)
          </button>
        )
      )}
    </div>
  );
  else if (drawing) {
    const activeTheme = s.theme || 'white';
    const isGray = s.sabotage?.type === 'gray';
    const palette = isGray ? ['#111111', '#333333', '#555555', '#777777', '#999999', '#bbbbbb', '#dddddd', '#eeeeee']
      : [...(activeTheme === 'white' ? COLORS : ['#ffffff', ...COLORS.slice(1)]), 'rainbow'];
    const activeColor = isGray ? (palette.includes(color) ? color : '#555555')
      : (activeTheme !== 'white' && color === '#111111' ? '#ffffff' : color);
    const eraserColor = (THEMES[activeTheme] || THEMES.white).bg;
    body = (
    <div className="flex-1 min-h-0 flex flex-col justify-center gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-lg truncate">Draw: <b>{s.word}</b></p>
        <div className="flex gap-1 shrink-0">
          {[['white', '⬜'], ['chalk', '🟩'], ['neon', '✨']].map(([t, ic]) => (
            <button key={t} type="button" onClick={() => { playThemeSwitch(); socket.emit('draw:theme', { theme: t }); }}
              className={`px-2 py-0.5 rounded-lg text-xs font-bold border ${activeTheme === t ? `${GLOW} bg-orange-500/25` : 'border-white/15 bg-white/10'}`}>
              {ic}
            </button>))}
          <button type="button" onClick={() => socket.emit('turn:skip')}
            className="px-2 py-0.5 rounded-lg text-xs font-bold border border-rose-400/40 bg-rose-500/20 text-rose-200">
            🏳️
          </button>
        </div>
      </div>
      {s.sabotage && (
        <p className="text-center text-xs font-extrabold uppercase tracking-wider text-amber-300 bg-amber-500/20 border border-amber-400/40 rounded-full py-1 px-3 mx-auto">
          ⚡ {s.sabotage.by} hit you with {s.sabotage.type === 'flip' ? '🙃 Flip!' : s.sabotage.type === 'blind' ? '🕶️ Blind Ink!' : s.sabotage.type === 'gray' ? '🩶 Grayscale!' : '🤏 Tiny Brush!'}
        </p>
      )}
      {s.inkMode && (
        <div className="flex items-center gap-2 text-xs font-bold">
          <span>🖋️ Ink</span>
          <div className="flex-1 h-2 rounded-full bg-white/15 overflow-hidden">
            <div className={`h-full transition-all ${inkLeft < 0.2 ? 'bg-red-500' : 'bg-emerald-400'}`} style={{ width: `${Math.round(inkLeft * 100)}%` }} />
          </div>
          <span className="tabular-nums w-9 text-right">{Math.round(inkLeft * 100)}%</span>
        </div>
      )}
      {s.oneLineMode && (
        <p className="text-center text-xs font-extrabold text-sky-300">〰️ One-Line Mode: Draw in 1 continuous stroke! (↩ to retry)</p>
      )}
      <DrawingCanvas className="w-full max-w-[34dvh] mx-auto" brushType={brushType} theme={activeTheme} fillMode={fillMode} eyedropper={eyedropper}
        onPickColor={hex => { setColor(hex); setEyedropper(false); setEraser(false); setStamp(null); }}
        mirror={mirror} shape={shape} stamp={stamp} oneLine={s.oneLineMode}
        maxInk={s.inkMode ? 2.6 : null} onInkChange={s.inkMode ? setInkLeft : null}
        flip={s.sabotage?.type === 'flip'} blind={s.sabotage?.type === 'blind'}
        brush={{ color: eraser ? eraserColor : activeColor, size: s.sabotage?.type === 'tiny' ? SIZES[0] : size }} />
      <label className="flex items-center gap-2 px-1 text-xs font-bold text-white/80">
        <span>Brush size</span>
        <input aria-label="Brush size" className="flex-1 accent-orange-400" type="range" min="0.004" max="0.08" step="0.002"
          value={size} onChange={e => setSize(Number(e.target.value))} />
        <span className="w-10 text-right tabular-nums">{Math.round(size * 1200)}px</span>
      </label>
      <div className="grid grid-cols-9 gap-1 px-0.5">{palette.map(c => (
        <button key={c} aria-label={`Color ${c}`} aria-pressed={!eraser && !stamp && activeColor === c} onClick={() => { setColor(c); setEraser(false); setStamp(null); setEyedropper(false); }}
          style={{ background: c === 'rainbow' ? 'conic-gradient(#ef4444,#facc15,#22c55e,#3b82f6,#a855f7,#ef4444)' : c }}
          className={`aspect-square rounded-full border-2 ${!eraser && !stamp && activeColor === c ? `${GLOW} scale-110` : 'border-white/25'}`} />))}</div>
      <div className="grid grid-cols-9 gap-1">
        {STAMPS.map(em => (
          <button key={em} type="button" onClick={() => { setStamp(st => st === em ? null : em); setFillMode(false); setEraser(false); setEyedropper(false); }}
            className={tool(stamp === em)}>{em}</button>))}
        {[['pen', '🖊️'], ['spray', '💨'], ['marker', '🖍️']].map(([bt, ic]) => (
          <button key={bt} type="button" onClick={() => { setBrushType(bt); setFillMode(false); setStamp(null); setEraser(false); setEyedropper(false); }}
            className={tool(!fillMode && !stamp && !eraser && !eyedropper && brushType === bt)}>{ic}</button>))}
        <button type="button" onClick={() => { setEyedropper(v => !v); setFillMode(false); setStamp(null); setEraser(false); }}
          className={tool(eyedropper)} aria-label="Eyedropper">💧</button>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {[['free', '✏️'], ['line', '📏'], ['circle', '⭕'], ['box', '⬜']].map(([sh, ic]) => (
          <button key={sh} type="button" onClick={() => { setShape(sh); setFillMode(false); setEraser(false); setStamp(null); }} className={tool(!fillMode && !eraser && !stamp && shape === sh)}>
            {ic}
          </button>))}
        <button className={tool(fillMode)} onClick={() => { setFillMode(f => !f); setEraser(false); setStamp(null); }}>Fill</button>
        <button className={tool(mirror)} onClick={() => setMirror(m => !m)}>🪞</button>
        <button className={tool(eraser)} onClick={() => { setEraser(e => !e); setFillMode(false); setShape('free'); setStamp(null); }}>Eraser</button>
        <button className={tool(false)} disabled={s.hintUsed} onClick={() => socket.emit('hint:reveal')}>💡 Hint</button>
        <div className="grid grid-cols-3 gap-1">
          <button aria-label="Undo last stroke" className={tool(false)} onClick={() => socket.emit('draw:undo')}>↩ Undo</button>
          <button aria-label="Redo stroke" className={tool(false)} onClick={() => socket.emit('draw:redo')}>↪ Redo</button>
          <button aria-label="Clear canvas" className={tool(false)} onClick={() => {
            if (window.confirm('Clear the whole drawing?')) socket.emit('draw:clear');
          }}>🗑 Clear</button>
        </div>
      </div>
    </div>);
  }
  else body = (
    <div className="flex-1 min-h-0 flex flex-col gap-3 text-center">
      <div>
        <p className="text-white/70">{drawer?.name} is drawing. Watch the TV.</p>
        {s.isSpy && (
          <p className="text-xs font-extrabold text-amber-300 bg-amber-500/20 border border-amber-400/40 rounded-full py-0.5 px-3 inline-block mt-1">
            🕵️ You’re the SPY! Decoy: {s.decoyWord}
          </p>
        )}
        <p className="font-mono text-3xl whitespace-pre-wrap tracking-[.25em]">{s.blanks}</p>
      </div>
      {s.correct.length > 0 && (
        <div role="status" className="pop-in rounded-2xl border border-emerald-300/30 bg-emerald-500/15 px-3 py-2 text-sm font-extrabold text-emerald-100">
          {s.correct.length === 1
            ? `⚡ ${s.correct[0].name} got the first guess! +${s.correct[0].points}`
            : `🔥 ${s.correct.length} players guessed correctly!`}
        </div>
      )}
      <ul aria-label="Your guesses" className="flex-1 min-h-0 overflow-y-auto flex flex-col-reverse gap-1.5 items-center">
        {!mine.length && <li className="text-white/50 my-auto">Your guesses show up here.</li>}
        {[...mine].reverse().map((g, i) => (
          <li key={mine.length - i} className={`rounded-full px-4 py-1 border text-lg max-w-full truncate ${g.status === 'correct'
            ? 'bg-emerald-500 border-emerald-300' : g.status === 'close' ? 'bg-amber-400/20 border-amber-300 text-amber-200' : 'bg-white/10 border-white/15'}`}>
            {g.t}{g.status === 'close' && '  (close)'}</li>))}
      </ul>
      <div role="status" className="h-8 flex items-center justify-center gap-2">
        {toast && <span className={`px-4 py-1 rounded-full text-lg font-extrabold ${toast.kind === 'ok' ? 'bg-emerald-500 text-white' : 'bg-amber-400 text-black'}`}>{toast.text}</span>}
        {!toast && !me?.guessed && temp && (
          <span className={`px-3 py-0.5 rounded-full text-xs font-extrabold border ${temp === 'hot' ? 'bg-rose-500/25 border-rose-400 text-rose-200' : temp === 'warm' ? 'bg-amber-500/25 border-amber-400 text-amber-200' : 'bg-sky-500/20 border-sky-400/40 text-sky-200'}`}>
            {temp === 'hot' ? '🔥 Boiling!' : temp === 'warm' ? '🌡️ Getting Warm' : '🥶 Cold'}
          </span>
        )}
      </div>
      {s.finalTurn && !me?.guessed && (me?.score ?? 0) > 0 && (
        s.allInPlaced ? (
          <p className="text-center text-xs font-extrabold text-amber-300">🎲 ALL-IN ACTIVE! (2x or ½)</p>
        ) : (
          <button type="button" onClick={() => socket.emit('allin:place')}
            className="mx-auto rounded-full bg-rose-500/25 border border-rose-400/50 px-3 py-1 text-xs font-extrabold text-rose-200 active:scale-95">
            🎲 Final Turn All-In (2x or ½!)
          </button>
        )
      )}
      {s.chaos && !s.sabotage && (me?.score ?? 0) >= 50 && (
        <div className="flex gap-1.5 justify-center flex-wrap">
          {[['flip', '🙃 Flip'], ['blind', '🕶️ Blind'], ['tiny', '🤏 Tiny'], ['gray', '🩶 Gray']].map(([type, label]) => (
            <button key={type} type="button" onClick={() => socket.emit('sabotage', { type })}
              className="rounded-full bg-amber-500/20 border border-amber-400/40 px-2.5 py-1 text-xs font-extrabold text-amber-200 active:scale-95 transition">
              {label} (50)
            </button>))}
        </div>
      )}
      <div className="flex gap-1 justify-center flex-wrap">
        {['Picasso! 🎨', 'What is that?! 😂', 'No way! 😱', 'Big brain 🧠'].map(q => (
          <button key={q} type="button" onClick={() => socket.emit('chat:quick', { text: q })}
            className="rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[11px] font-bold active:scale-95">
            {q}
          </button>))}
      </div>
      <div className="flex gap-1.5 justify-center flex-wrap">
        {REACTIONS.map(em => (
          <button key={em} type="button" onClick={() => socket.emit('react', { emoji: em })}
            className="w-9 h-9 rounded-full bg-white/10 border border-white/15 text-lg active:scale-90 transition">
            {em}
          </button>))}
        {[['drum', '🥁'], ['rimshot', '😂'], ['buzzer', '🚨']].map(([k, ic]) => (
          <button key={k} type="button" onClick={() => socket.emit('taunt', { kind: k })}
            className="w-9 h-9 rounded-full bg-orange-500/20 border border-orange-400/40 text-lg active:scale-90 transition">
            {ic}
          </button>))}
      </div>
      {me?.guessed ? (
        <p className="rounded-2xl bg-emerald-600 p-4 text-2xl font-bold flex items-center justify-center gap-2 text-white"><CheckIcon className="w-7" /> You guessed it!</p>
      ) : (
        <form onSubmit={guess} className="flex gap-2">
          <input className="field flex-1" aria-label="Your guess" placeholder="Type your guess" autoComplete="off" maxLength={40} value={text} onChange={e => setText(e.target.value)} />
          <button className="btn" disabled={!text.trim()}>Send</button>
        </form>)}
    </div>);

  return (
    <main className="h-dvh overflow-hidden flex flex-col p-3 gap-2 select-none">
      <header className="glass flex items-center justify-between px-3 py-1.5 font-bold">
        <span className="flex items-center gap-2 min-w-0">
          <button type="button" onClick={() => socket.emit('mood:set', { mood: MOODS[(MOODS.indexOf(me?.mood || '') + 1) % MOODS.length] })}
            className="relative shrink-0" aria-label="Cycle mood badge">
            <Avatar id={me?.avatar} className="w-9 h-9" />
            {me?.mood && <span className="absolute -bottom-1 -right-1 text-sm leading-none">{me.mood}</span>}
          </button>
          <span className="truncate">{me?.name}</span>
          {s.teamMode && me?.team && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${me.team === 'orange' ? 'bg-orange-500/30 text-orange-200' : 'bg-sky-500/30 text-sky-200'}`}>
              {me.team === 'orange' ? '🔥' : '❄️'}
            </span>
          )}
        </span>
        <span className="shrink-0 flex items-center gap-1.5">
          {s.blitz && <span className="rounded-full bg-rose-500 px-2 py-0.5 text-xs font-extrabold">🔥 2X</span>}
          {['DRAWING', 'WORD_SELECTION'].includes(s.phase) && `${secs}s  |  `}{me?.score} pts
        </span>
      </header>
      {body}
    </main>);
}
