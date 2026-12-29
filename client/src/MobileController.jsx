import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, Bot, Check, CheckCircle2, Circle, Clock, Copy, Download, Eraser, Eye, Flag, FlipHorizontal2, Flame,
  Gamepad2, Grid3x3, Highlighter, KeyRound, Lightbulb, Lock, LogOut, Minus, PaintBucket, Palette, Pencil, Pipette,
  Redo2, Rocket, Send, Share2, Shapes, SlidersHorizontal, Sparkles, SprayCan, Square, Star,
  Timer, Trash2, Triangle, Trophy, Undo2, Unlock, Users, Video, X, Zap,
} from 'lucide-react';
import DrawingCanvas, { THEMES, downloadDrawingPng, downloadCollagePng, downloadReplayVideo } from './DrawingCanvas.jsx';
import Avatar, { AVATAR_COUNT, CheckIcon, CrownIcon } from './Avatar.jsx';
import { socket, useGame, useSeconds, useOnConnect } from './socket.js';
import { playThemeSwitch } from './sound.js';

const COLORS = ['#111111', '#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#92400e'];
const SIZES = [0.008, 0.02, 0.045];
const REACTIONS = ['😂', '🔥', '👏', '🤯', '❤️', '🎨'];
const STAMPS = ['👀', '⭐', '💥', '❤️', '👑', '🔥', '🎉', '💡'];
const MOODS = ['', '😎', '🤯', '😴', '🔥'];
const WORD_CATEGORIES = ['Animals', 'Food', 'Technology', 'Indian Culture', 'Cricket', 'Nature', 'Sports', 'Countries', 'Movies', 'Games', 'Memes'];
const GLOW = 'border-orange-400 shadow-[0_0_14px_rgba(251,146,60,.95)]';
const tool = on => `h-10 min-h-10 rounded-2xl border bg-white/10 hover:bg-white/15 active:scale-95 transition grid place-items-center text-sm font-bold ${on ? `${GLOW} bg-orange-500/25` : 'border-white/15'}`;

export default function MobileController({ initialCode, partyHandoff = null, onPartyBack = null }) {
  const [s, setState] = useGame();
  const consumedHandoffRef = useRef(null);
  const partyCredsRef = useRef(null);
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(() => {
    try { return localStorage.getItem('sketchrush_name') || ''; }
    catch { return ''; }
  });
  const [avatar, setAvatar] = useState(() => {
    try {
      const saved = localStorage.getItem('sketchrush_avatar');
      const value = Number(saved);
      if (saved !== null && Number.isInteger(value) && value >= 0 && value < AVATAR_COUNT) return value;
    } catch {}
    return Math.floor(Math.random() * AVATAR_COUNT);
  });
  const [frame, setFrame] = useState('none');
  const [taken, setTaken] = useState([]);
  const [spectate, setSpectate] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [toast, setToast] = useState(null);
  const [mine, setMine] = useState([]);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [eraser, setEraser] = useState(false);
  const [fillMode, setFillMode] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [grid, setGrid] = useState(false);
  const [recentColors, setRecentColors] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('sketchrush_recent_colors') || '[]');
      return Array.isArray(saved) ? saved.filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 4) : [];
    } catch { return []; }
  });
  const recordRecentColor = hex => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    setRecentColors(prev => {
      const next = [hex.toLowerCase(), ...prev.filter(c => c.toLowerCase() !== hex.toLowerCase())].slice(0, 4);
      try { localStorage.setItem('sketchrush_recent_colors', JSON.stringify(next)); } catch {}
      return next;
    });
  };
  const [eyedropper, setEyedropper] = useState(false);
  const [temp, setTemp] = useState(null);
  const [shape, setShape] = useState('free');
  const [brushType, setBrushType] = useState('pen');
  const [stamp, setStamp] = useState(null);
  const [categories, setCategories] = useState([]);
  const [showAdvancedTools, setShowAdvancedTools] = useState(false);
  const [showMoreReactions, setShowMoreReactions] = useState(false);
  const [rounds, setRounds] = useState(2);
  const [wordPack, setWordPack] = useState('all');
  const [adaptiveMode, setAdaptiveMode] = useState(false);
  const [botPersonality, setBotPersonality] = useState('artist');
  const [aiResult, setAiResult] = useState(null);
  const [savingVideo, setSavingVideo] = useState(false);
  const [chaos, setChaos] = useState(false);
  const [speedMode, setSpeedMode] = useState(false);
  const [teamMode, setTeamMode] = useState(false);
  const [coopMode, setCoopMode] = useState(false);
  const [relayMode, setRelayMode] = useState(false);
  const [spyMode, setSpyMode] = useState(false);
  const [inkMode, setInkMode] = useState(false);
  const [fogMode, setFogMode] = useState(false);
  const [noBlanksMode, setNoBlanksMode] = useState(false);
  const [oneLineMode, setOneLineMode] = useState(false);
  const [blindMode, setBlindMode] = useState(false);
  const [royaleMode, setRoyaleMode] = useState(false);
  const [copycatMode, setCopycatMode] = useState(false);
  const copycatRef = useRef([]);
  const [showModes, setShowModes] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [toolTray, setToolTray] = useState(null); // 'stamps' | 'shapes' | null
  const [graffiti, setGraffiti] = useState(false);
  const [inkLeft, setInkLeft] = useState(1);
  const [copied, setCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [socketConnected, setSocketConnected] = useState(socket.connected);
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

  useEffect(() => {
    if (!partyHandoff?.roomCode || !partyHandoff?.playerId || !partyHandoff?.sessionToken) return;
    const key = partyHandoff.handoffId || `${partyHandoff.roomCode}:${partyHandoff.playerId}`;
    if (consumedHandoffRef.current === key) return;
    consumedHandoffRef.current = key;
    const creds = {
      code: partyHandoff.roomCode,
      playerId: partyHandoff.playerId,
      sessionToken: partyHandoff.sessionToken,
    };
    partyCredsRef.current = creds;
    setError('');
    socket.emit('player:rejoin', creds, r => {
      if (r?.error) {
        partyCredsRef.current = null;
        setState(null);
        setError(r.error);
      }
    });
  }, [partyHandoff]);

  useOnConnect(() => {
    if (partyHandoff) {
      const creds = partyCredsRef.current;
      if (creds) {
        socket.emit('player:rejoin', creds, r => {
          if (r?.error) { partyCredsRef.current = null; setState(null); setError(r.error); }
        });
      }
      return;
    }
    const saved = JSON.parse(sessionStorage.getItem('player') || 'null');
    if (saved && (!initialCode || saved.code === initialCode))
      socket.emit('player:rejoin', saved, r => {
        if (r.error) { sessionStorage.removeItem('player'); setState(null); setError(r.error); }
      });
  }, [Boolean(partyHandoff)]);
  useEffect(() => {
    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    const onKicked = ({ reason } = {}) => {
      sessionStorage.removeItem('player');
      setState(null);
      setError(reason || 'Removed from room by host.');
    };
    const onAuthRevoked = () => {
      setToast('Session ended — continuing as guest.');
      setTimeout(() => setToast(null), 3500);
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('kicked', onKicked);
    socket.on('auth:revoked', onAuthRevoked);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('kicked', onKicked);
      socket.off('auth:revoked', onAuthRevoked);
    };
  }, []);
  useEffect(() => { setMine([]); setToast(null); setText(''); setInkLeft(1); setTemp(null); setAiResult(null); }, [turnKey]);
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
    const player = s?.players?.find(p => p.id === s.you);
    if (!player) return;
    try {
      localStorage.setItem('sketchrush_name', player.name);
      localStorage.setItem('sketchrush_avatar', String(player.avatar));
    } catch {}
  }, [s?.you, s?.players]);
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
    socket.emit('player:join', { code, name, avatar, frame, spectate }, r => {
      if (r.error) return setError(r.error);
      sessionStorage.setItem('player', JSON.stringify({ code, playerId: r.playerId, sessionToken: r.sessionToken }));
      try {
        localStorage.setItem('sketchrush_name', name);
        localStorage.setItem('sketchrush_avatar', String(avatar));
      } catch {}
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
    <div className="h-dvh overflow-y-auto flex flex-col justify-center p-4">
      <form onSubmit={join} className="glass mx-auto w-full max-w-md p-5 flex flex-col gap-3.5">
        <div className="text-center space-y-1">
          <div className="inline-flex items-center justify-center gap-2">
            <Palette className="h-8 w-8 text-orange-400" />
            <h1 className="text-4xl font-extrabold bg-linear-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-transparent">SketchRush</h1>
          </div>
          {stats.games > 0 && (
            <div className="flex justify-center">
              <p className="inline-flex items-center gap-2 text-xs font-bold text-orange-200/90 bg-white/8 border border-white/15 rounded-full px-3 py-1">
                <Trophy className="h-3.5 w-3.5 text-amber-300" /> {stats.wins} Wins
                <span className="opacity-40">·</span>
                <Gamepad2 className="h-3.5 w-3.5 text-orange-300" /> {stats.games} Games
                <span className="opacity-40">·</span>
                Best {stats.best}
              </p>
            </div>
          )}
        </div>
        <div className="grid grid-cols-5 gap-2">
          <div className="col-span-2 relative">
            <KeyRound className="h-4 w-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input className="field w-full pl-9 text-center uppercase tracking-widest text-base" aria-label="Room code" placeholder="CODE" maxLength={4} value={code}
              onChange={e => setCode(e.target.value.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase())} />
          </div>
          <input className="field col-span-3 text-base" aria-label="Your name" placeholder="Your nickname" maxLength={14} value={name} onChange={e => setName(e.target.value)} />
        </div>
        <label className="flex items-center justify-between rounded-2xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-sm text-white/80 cursor-pointer">
          <span className="flex items-center gap-2 font-bold"><Eye className="h-4 w-4 text-amber-300" /> Join as spectator</span>
          <input type="checkbox" checked={spectate} onChange={e => setSpectate(e.target.checked)} className="h-4 w-4 accent-orange-400" />
        </label>
        <div>
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-white/55">Choose your character</p>
          <div className="grid grid-cols-4 gap-2.5">
            {Array.from({ length: AVATAR_COUNT }, (_, i) => (
              <button type="button" key={i} aria-label={`Character ${i + 1}`} aria-pressed={avatar === i} disabled={taken.includes(i)}
                onClick={() => { navigator.vibrate?.(10); setAvatar(i); }}
                className={`mx-auto w-full max-w-14 aspect-square rounded-full transition ${avatar === i
                  ? 'ring-3 ring-orange-400 shadow-[0_0_20px_rgba(251,146,60,.85)] scale-105' : 'opacity-80 hover:opacity-100'} ${taken.includes(i) ? 'opacity-20' : ''}`}>
                <Avatar id={i} className="w-full h-full" />
              </button>))}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-white/55">Avatar Aura</p>
          <div className="flex gap-1.5">
            {[['none', 'Classic'], ['gold', 'Gold'], ['neon', 'Neon'], ['fire', 'Fire'], ['frost', 'Frost']].map(([f, lbl]) => (
              <button key={f} type="button" onClick={() => setFrame(f)}
                className={`flex-1 rounded-xl border py-1.5 text-[11px] font-bold transition ${frame === f ? `${GLOW} bg-orange-500/20 text-white` : 'border-white/10 bg-black/25 text-white/65'}`}>
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <button className="btn flex items-center justify-center gap-2 py-3 text-lg" disabled={code.length !== 4 || !name.trim()}>
          <Rocket className="h-5 w-5" />
          {spectate ? 'Watch as Spectator' : 'Join Game'}
        </button>
        {error && <p role="alert" className="rounded-xl bg-rose-500/20 border border-rose-400/30 px-3 py-2 text-center text-xs font-bold text-rose-200">{error}</p>}
      </form>
    </div>);

  const me = s.players.find(p => p.id === s.you);
  const host = s.hostId === s.you, drawing = s.drawerId === s.you || s.coDrawerId === s.you;
  const drawer = s.players.find(p => p.id === s.drawerId);
  const count = s.players.filter(p => p.online).length;
  const allReady = s.players.filter(p => p.online && !p.isBot && p.id !== s.hostId).every(p => p.ready);
  const toggleReady = () => {
    if (!socket.connected) return setError('Reconnecting to server…');
    navigator.vibrate?.(12);
    socket.emit('player:ready', { ready: !me?.ready }, res => {
      if (res?.error) setError(res.error);
      else setError('');
    });
  };
  const activeMode = copycatMode ? 'copycat' : royaleMode ? 'royale' : blindMode ? 'blind' : relayMode ? 'relay' : teamMode ? 'team' : chaos ? 'chaos' : speedMode ? 'speed' : 'classic';
  const modeDetails = {
    classic: ['🎨 Classic', 'Draw and guess. Simple, speedy party fun.'],
    speed: ['⚡ Speed Mode', 'Race the 25-second timer for fast, chaotic rounds.'],
    chaos: ['🔥 Party Chaos', 'Random twists and undercover clues keep each round unpredictable.'],
    team: ['🤝 Team Co-Op', 'Draw together and help your team guess the word.'],
    relay: ['🎭 Relay', 'Pass drawings around and see how the story changes.'],
  };
  const rank = [...s.players].sort((a, b) => b.score - a.score).findIndex(p => p.id === s.you) + 1;
  const myHit = s.correct.find(c => c.id === s.you);
  const selectPreset = mode => {
    setChaos(mode === 'chaos');
    setSpeedMode(mode === 'speed');
    setTeamMode(mode === 'team');
    setCoopMode(mode === 'team');
    setRelayMode(mode === 'relay');
    setSpyMode(mode === 'chaos');
    setInkMode(false);
    setFogMode(false);
    setNoBlanksMode(false);
    setOneLineMode(false);
    setBlindMode(mode === 'blind');
    setRoyaleMode(mode === 'royale');
    setCopycatMode(mode === 'copycat');
  };
  const lobbyRoster = (
    <section className="glass p-3 text-left">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-white/70">Players <span className="text-orange-300">{count}/{s.maxPlayers}</span></h3>
        <span className="text-xs font-bold text-white/55">{count < 2 ? 'Need 2+ players' : `${s.players.filter(p => p.online && (p.ready || p.isBot || p.id === s.hostId)).length} ready`}</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {s.players.map(p => {
          const isReady = p.ready || p.isBot || p.id === s.hostId;
          return (
            <div key={p.id} className={`flex min-w-0 items-center gap-2 rounded-xl border px-2 py-1.5 ${p.online ? 'border-white/10 bg-white/6' : 'border-white/5 bg-black/20 opacity-50'}`}>
              <Avatar id={p.avatar} frame={p.frame} className="h-8 w-8" />
              <span className="min-w-0 flex-1 truncate text-xs font-bold">{p.name}{p.isBot && p.personality ? <span className="ml-1 text-[9px] font-bold uppercase text-indigo-300/80">{p.personality}</span> : null}</span>
              {p.id === s.hostId && <CrownIcon className="h-3.5 w-3.5 shrink-0" />}
              <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${!p.online ? 'bg-rose-500/20 text-rose-300' : isReady ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-200'}`}>
                {!p.online ? 'OFF' : isReady ? 'READY' : 'WAIT'}
              </span>
              {host && p.id !== s.hostId && (
                <button type="button" aria-label={`Remove ${p.name}`} title={`Remove ${p.name}`}
                  onClick={() => socket.emit('player:kick', { targetId: p.id })}
                  className="shrink-0 rounded-full p-0.5 text-white/40 hover:bg-rose-500/25 hover:text-rose-200 transition">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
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
      className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/10 py-1.5 px-3 text-xs font-bold text-orange-200">
      {copied ? <><Check className="h-3.5 w-3.5 text-emerald-300" /> Invite Shared!</> : <><Share2 className="h-3.5 w-3.5" /> Share Invite</>}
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
  const leaveRoom = () => {
    const finishLeaving = () => {
      sessionStorage.removeItem('player');
      window.location.assign('/');
    };
    if (!socket.connected) return finishLeaving();
    socket.timeout(1500).emit('player:leave', {}, finishLeaving);
  };
  const secretWordBox = (
    <form onSubmit={submitCustom} className="w-full space-y-1.5 rounded-2xl border border-white/10 bg-black/20 p-2 text-left">
      <p className="text-xs font-extrabold text-orange-200">🔐 Custom words for this room</p>
      <div className="flex gap-2">
        <input className="field flex-1 text-base py-2" placeholder="Add secret word (optional)" maxLength={24}
          value={customWord} onChange={e => setCustomWord(e.target.value)} />
        <button className="btn py-2 px-4 text-base" disabled={customWord.trim().length < 2}>Add</button>
      </div>
      {(customMsg || s.customCount > 0) && (
        <p className="text-xs text-orange-200/80">{customMsg || `${s.customCount} secret word${s.customCount === 1 ? '' : 's'} in pool`}</p>
      )}
      {s.customWords?.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {s.customWords.map(word => (
            <li key={word} className="flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-1 text-xs">
              <span>{word}</span>
              {host && <button type="button" aria-label={`Remove ${word}`} onClick={() => socket.emit('word:remove', { word }, result => {
                if (result?.error) setCustomMsg(result.error);
                else setCustomMsg(`Removed "${word}"`);
              })} className="rounded-full px-1 text-rose-200 hover:bg-rose-500/20">×</button>}
            </li>
          ))}
        </ul>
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
      <button type="button" className="rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold" onClick={leaveRoom}>
        🚪 Leave Spectator Mode
      </button>
    </div>
  );
  else if (s.phase === 'WAITING') body = host ? (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-0.5 pb-1">
        <div className="rounded-3xl border border-indigo-300/20 bg-linear-to-b from-[#2a214c]/90 to-[#1c1538]/90 p-3.5 shadow-xl">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar id={me?.avatar} className="w-11 h-11 shrink-0 ring-2 ring-amber-300 shadow-[0_0_14px_rgba(251,191,36,.45)]" />
              <div className="min-w-0 text-left">
                <p className="text-base font-extrabold leading-tight truncate text-white">{me?.name}</p>
                <p className="flex items-center gap-1 text-[11px] font-extrabold tracking-wider text-amber-300 uppercase">
                  Host <CrownIcon className="w-3.5 h-3.5 inline" />
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button type="button" aria-label={s.locked ? 'Unlock room' : 'Lock room'} title={s.locked ? 'Unlock room' : 'Lock room'}
                onClick={() => socket.emit('room:lock', { locked: !s.locked })}
                className={`flex items-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-extrabold transition active:scale-95 ${s.locked ? 'border-rose-400/50 bg-rose-500/20 text-rose-200' : 'border-white/15 bg-white/8 text-white/75'}`}>
                {s.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>
              <button type="button" onClick={copyRoomCode}
                className="flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-xs font-extrabold text-amber-200 shadow-inner transition active:scale-95">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span>{me?.score ?? 0} pts</span>
              </button>
            </div>
          </div>
          <p className="pt-2 text-center text-[11px] font-bold uppercase tracking-[.18em] text-indigo-200/70">
            Room: {s.code} · Host Lobby
          </p>
        </div>

        <div className="text-left">
          <p className="mb-1.5 flex items-center gap-1.5 px-1 text-xs font-extrabold uppercase tracking-wider text-indigo-100/80">
            <Timer className="h-3.5 w-3.5 text-indigo-300" /> Rounds
          </p>
          <div className="grid grid-cols-3 gap-2">
            {[1, 2, 3].map(n => (
              <button key={n} type="button" onClick={() => { navigator.vibrate?.(10); setRounds(n); }}
                className={`rounded-2xl border py-2 text-sm font-extrabold transition active:scale-95 ${rounds === n
                  ? 'border-amber-300 bg-linear-to-b from-amber-400 to-orange-500 text-white shadow-[0_0_20px_rgba(251,146,60,.55)]'
                  : 'border-indigo-300/20 bg-[#251d47]/80 text-indigo-100/80 hover:bg-[#2f2559]'}`}>
                {n} {n === 1 ? 'Round' : 'Rounds'}
              </button>
            ))}
          </div>
        </div>

        <section className="rounded-3xl border border-indigo-300/20 bg-[#1a1335]/85 p-3 space-y-2.5 text-left shadow-xl">
          <div className="flex items-center justify-between px-0.5">
            <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-indigo-100/85">
              <Gamepad2 className="h-4 w-4 text-indigo-300" /> Game Mode
            </span>
            <button type="button" onClick={() => setShowModes(v => !v)}
              className="rounded-full border border-indigo-300/25 bg-indigo-500/20 px-3 py-1 text-[11px] font-extrabold text-indigo-200 transition hover:bg-indigo-500/30">
              {showModes ? 'Close ▲' : 'Customize ▾'}
            </button>
          </div>

          <div className="space-y-2">
            {[
              ['classic', 'Classic', 'Draw and guess. Simple, speedy party fun.', 'POPULAR', '🎨',
                'border-amber-400/75 bg-linear-to-r from-amber-500/30 via-amber-700/20 to-amber-950/30 shadow-[0_0_18px_rgba(245,158,11,.22)]',
                'border-amber-300/50 bg-amber-400/20 text-amber-200'],
              ['speed', 'Speed Mode', 'Race the 25-second timer for fast, chaotic rounds.', '25s TIMER', '⚡',
                'border-orange-400/60 bg-linear-to-r from-orange-500/25 via-orange-800/20 to-stone-950/30',
                'border-orange-300/45 bg-orange-500/20 text-orange-200'],
              ['chaos', 'Party Chaos', 'Random twists and undercover clues keep each round unpredictable.', 'WILD', '🔥',
                'border-rose-400/60 bg-linear-to-r from-rose-500/25 via-fuchsia-900/20 to-purple-950/30',
                'border-rose-300/45 bg-rose-500/20 text-rose-200'],
              ['team', 'Team Co-Op', 'Draw together and help your team guess the word.', 'CO-OP', '🤝',
                'border-cyan-400/60 bg-linear-to-r from-cyan-500/25 via-teal-900/20 to-slate-950/30',
                'border-cyan-300/45 bg-cyan-500/20 text-cyan-200'],
              ['relay', 'Relay', 'Pass drawings around and see how the story changes.', 'PASS & DRAW', '🎭',
                'border-violet-400/60 bg-linear-to-r from-violet-500/25 via-indigo-900/20 to-slate-950/30',
                'border-violet-300/45 bg-violet-500/20 text-violet-200'],
              ['blind', 'Blind Artist', 'Draw without seeing your own canvas while TV watches!', 'NEW', '🙈',
                'border-emerald-400/60 bg-linear-to-r from-emerald-500/25 via-teal-900/20 to-slate-950/30',
                'border-emerald-300/45 bg-emerald-500/20 text-emerald-200'],
              ['copycat', 'Copycat', 'Memorize a sketch for 5s, then recreate from memory!', 'NEW', '🪞',
                'border-sky-400/60 bg-linear-to-r from-sky-500/25 via-blue-900/20 to-slate-950/30',
                'border-sky-300/45 bg-sky-500/20 text-sky-200'],
              ['royale', 'Battle Royale', 'Lowest scorer is eliminated each round until 1 remains!', 'NEW', '⚔️',
                'border-red-400/60 bg-linear-to-r from-red-500/25 via-rose-900/20 to-slate-950/30',
                'border-red-300/45 bg-red-500/20 text-red-200'],
            ].map(([mode, label, desc, badge, icon, cardTone, badgeTone]) => {
              const on = activeMode === mode;
              return (
                <button key={mode} type="button" onClick={() => { navigator.vibrate?.(10); selectPreset(mode); }} aria-pressed={on}
                  className={`w-full flex items-center gap-3 rounded-2xl border p-2.5 text-left transition active:scale-[.98] ${cardTone} ${on ? 'ring-2 ring-white/80 brightness-110 shadow-lg' : 'opacity-80 hover:opacity-100'}`}>
                  <span className="text-2xl leading-none shrink-0 drop-shadow">{icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-white leading-tight">{label}</span>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-extrabold tracking-wider ${badgeTone}`}>{badge}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-white/75 leading-snug">{desc}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {showModes && (
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  ['Chaos', chaos, () => setChaos(c => !c)],
                  ['Teams', teamMode, () => setTeamMode(t => !t)],
                  ['Co-Op', coopMode, () => setCoopMode(c => !c)],
                  ['Relay', relayMode, () => setRelayMode(r => !r)],
                  ['Spy', spyMode, () => setSpyMode(sp => !sp)],
                  ['Ink Limit', inkMode, () => setInkMode(v => !v)],
                  ['Fog', fogMode, () => setFogMode(v => !v)],
                  ['No Blanks', noBlanksMode, () => setNoBlanksMode(v => !v)],
                  ['One-Line', oneLineMode, () => setOneLineMode(v => !v)],
                  ['Adaptive AI', adaptiveMode, () => setAdaptiveMode(v => !v)],
                ].map(([label, on, toggle]) => (
                  <button key={label} type="button" onClick={() => { navigator.vibrate?.(8); toggle(); }}
                    className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-xs font-bold transition ${label === 'Adaptive AI' ? 'col-span-2' : ''} ${on
                      ? 'border-orange-400/60 bg-orange-500/20 text-orange-100'
                      : 'border-white/10 bg-black/25 text-white/65'}`}>
                    <span>{label}</span>
                    <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${on ? 'bg-orange-400 text-black' : 'bg-white/10 text-white/50'}`}>
                      {on ? 'ON' : 'OFF'}
                    </span>
                  </button>
                ))}
              </div>
              <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
                <p className="mb-1.5 text-[11px] font-extrabold text-orange-200">Word Difficulty</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {[['all', 'Mixed'], ['family', 'Family'], ['hard', 'Pro / Hard']].map(([pk, lbl]) => (
                    <button key={pk} type="button" onClick={() => setWordPack(pk)}
                      className={`rounded-xl border py-1 text-[11px] font-bold transition ${wordPack === pk ? 'border-orange-400 bg-orange-500/25 text-orange-100' : 'border-white/10 bg-white/5 text-white/65'}`}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
                <p className="mb-1.5 text-[11px] font-extrabold text-orange-200">Word Categories <span className="font-normal text-white/50">(max 4)</span></p>
                <div className="flex flex-wrap gap-1.5">
                  {WORD_CATEGORIES.map(category => {
                    const selected = categories.includes(category);
                    const disabled = !selected && categories.length >= 4;
                    return (
                      <button key={category} type="button" disabled={disabled}
                        onClick={() => setCategories(cur => selected ? cur.filter(v => v !== category) : [...cur, category])}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-35 ${selected
                          ? 'border-orange-400 bg-orange-500/25 text-orange-100'
                          : 'border-white/10 bg-white/5 text-white/70'}`}>
                        {category}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>

        {lobbyRoster}

        {s.customCount >= 3 && (
          <button type="button" onClick={() => setCustomOnly(v => !v)}
            className={`w-full rounded-2xl border py-2 px-3 text-xs font-bold transition ${customOnly ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            Words: {customOnly ? 'Custom Only' : 'Mixed (Built-in + Custom)'}
          </button>
        )}

        {graffiti ? (
          <div className="glass p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300"><Palette className="h-4 w-4" /> TV Lobby Wall</span>
              <button type="button" onClick={() => setGraffiti(false)} className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold">Done</button>
            </div>
            <DrawingCanvas className="w-full max-w-[30dvh] mx-auto" brush={{ color, size: SIZES[1] }} />
            <div className="flex justify-center gap-1.5">
              {COLORS.slice(0, 6).map(c => (
                <button key={c} type="button" onClick={() => setColor(c)} style={{ background: c }}
                  className={`w-6 h-6 rounded-full border ${color === c ? GLOW : 'border-white/30'}`} />))}
              <button type="button" onClick={() => socket.emit('draw:clear')} className="px-2 rounded-lg bg-white/10 text-xs font-bold">Clear</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setGraffiti(true)} className="glass flex w-full items-center justify-center gap-2 py-2.5 px-3 text-xs font-bold text-emerald-200">
            <Palette className="h-4 w-4" /> Doodle on TV Lobby Wall
          </button>
        )}
        {secretWordBox}
        {inviteBtn}
        {s.dailyChallenge && (
          <div className="glass p-2.5 flex items-center justify-between text-xs">
            <span className="font-extrabold text-amber-200">Daily Challenge ({s.dailyChallenge.date})</span>
            <button type="button" onClick={() => socket.emit('word:submit', { word: s.dailyChallenge.word })}
              className="rounded-full border border-amber-300/40 bg-amber-400/20 px-2.5 py-0.5 font-bold text-amber-100">
              + Add “{s.dailyChallenge.word}”
            </button>
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-1.5 pt-0.5">
        <div className="flex items-center gap-1.5">
          <select aria-label="Bot personality" value={botPersonality} onChange={e => setBotPersonality(e.target.value)}
            className="rounded-xl border border-indigo-300/30 bg-[#251d47] px-2 py-2.5 text-xs font-bold text-indigo-100 focus:outline-none">
            <option value="artist">Artist</option>
            <option value="speedster">Speedster</option>
            <option value="beginner">Beginner</option>
            <option value="chaotic">Chaotic</option>
            <option value="master">Master</option>
          </select>
          <button type="button" onClick={() => { navigator.vibrate?.(10); socket.emit('bot:add', { personality: botPersonality }); }} disabled={count >= s.maxPlayers}
            className="inline-flex items-center justify-center gap-1 rounded-2xl border border-indigo-300/35 bg-linear-to-b from-indigo-500 to-purple-600 px-3 py-2.5 text-xs font-extrabold text-white shadow-lg disabled:opacity-40 active:scale-95">
            <Bot className="h-4 w-4" /> +BOT
          </button>
          <button type="button"
            className="flex-1 flex items-center justify-center gap-2 rounded-2xl border border-orange-300/40 bg-linear-to-r from-orange-400 via-orange-500 to-rose-500 py-2.5 text-sm font-extrabold tracking-wide uppercase text-white shadow-[0_6px_22px_rgba(249,115,22,.45)] disabled:opacity-40 disabled:shadow-none active:scale-[.98] transition"
            disabled={count < 2 || !allReady}
            onClick={() => { navigator.vibrate?.(20); relayRef.current = []; copycatRef.current = []; socket.emit('game:start', { rounds, wordPack, adaptiveMode, chaos, speedMode, customOnly, teamMode, coopMode, relayMode, spyMode, inkMode, fogMode, noBlanksMode, oneLineMode, blindMode, royaleMode, copycatMode, categories }); }}>
            <Rocket className="h-4 w-4" /> Start
          </button>
        </div>
        <p className={`text-center text-[11px] font-bold ${allReady && count >= 2 ? 'text-emerald-300' : 'text-indigo-200/75'}`}>
          {count < 2
            ? `Invite a friend or tap + BOT · ${count}/${s.maxPlayers} joined`
            : allReady
              ? `All players ready! · ${count}/${s.maxPlayers} joined`
              : `Waiting for every player to be ready · ${count}/${s.maxPlayers} joined`}
        </p>
      </div>
    </div>
  ) : (
    <div className="flex-1 min-h-0 overflow-y-auto w-full text-center space-y-2.5 py-1">
      {graffiti ? (
        <div className="glass p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-300"><Palette className="h-4 w-4" /> TV Lobby Wall</span>
            <button type="button" onClick={() => setGraffiti(false)} className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold">Done</button>
          </div>
          <DrawingCanvas className="w-full max-w-[36dvh] mx-auto" brush={{ color, size: SIZES[1] }} />
          <div className="flex justify-center gap-1.5">
            {COLORS.slice(0, 6).map(c => (
              <button key={c} type="button" onClick={() => setColor(c)} style={{ background: c }}
                className={`w-7 h-7 rounded-full border ${color === c ? GLOW : 'border-white/30'}`} />))}
            <button type="button" onClick={() => socket.emit('draw:clear')} className="px-2.5 rounded-xl bg-white/10 text-xs font-bold">Clear</button>
          </div>
        </div>
      ) : (
        <>
          <div className="glass p-4 flex items-center gap-3 text-left">
            <Avatar id={me?.avatar} className="w-14 h-14 shrink-0 ring-2 ring-orange-400/60" />
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-extrabold leading-tight">You’re in!</h2>
              <p className="text-xs text-white/65">Waiting for the host to start the match.</p>
            </div>
          </div>
          <button type="button" onClick={toggleReady}
            className={`w-full flex items-center justify-center gap-2 rounded-2xl border py-3 text-base font-extrabold transition active:scale-[.98] ${me?.ready
              ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200 shadow-[0_0_24px_rgba(16,185,129,.25)]'
              : 'border-amber-400/60 bg-amber-500/20 text-amber-100 shadow-[0_0_24px_rgba(245,158,11,.2)]'}`}>
            {me?.ready ? <><CheckCircle2 className="h-5 w-5 text-emerald-300" /> Ready! (Tap to undo)</> : <><Clock className="h-5 w-5 text-amber-300" /> Tap to Mark Ready</>}
          </button>
          {lobbyRoster}
          <button type="button" onClick={() => setGraffiti(true)} className="glass flex w-full items-center justify-center gap-2 py-2.5 px-3 text-sm font-bold text-emerald-200">
            <Palette className="h-4 w-4" /> Doodle on TV Lobby Wall
          </button>
        </>
      )}
      {secretWordBox}
      {inviteBtn}
    </div>
  );
  else if (s.phase === 'COPYCAT_MEMORIZE') body = (
    <div className="flex-1 min-h-0 flex flex-col justify-center gap-3 text-center">
      <p className="text-xl font-extrabold text-sky-300">Memorize this sketch! ({secs}s)</p>
      <p className="text-xs text-white/60">It will disappear when drawing starts.</p>
      <div className="w-full max-w-[44dvh] mx-auto aspect-4/3 rounded-2xl overflow-hidden bg-white shadow-xl">
        <DrawingCanvas fit strokes={s.copycatRef?.strokes || []} />
      </div>
    </div>
  );
  else if (s.phase === 'COPYCAT_DRAW') body = s.copycatDone ? wait('Submitted!', 'Waiting for other players to finish…') : (
    <div className="flex-1 min-h-0 flex flex-col justify-between gap-2">
      <p className="text-center text-sm font-extrabold text-sky-200">Recreate it from memory! ({secs}s)</p>
      <div className="flex-1 min-h-0 flex items-center justify-center">
        <DrawingCanvas fit localRef={copycatRef} brush={{ color: color === 'rainbow' ? '#f97316' : color, size }} />
      </div>
      <div className="grid grid-cols-8 gap-1.5 px-1">{COLORS.map(c => (
        <button key={c} type="button" onClick={() => setColor(c)} style={{ background: c }}
          className={`aspect-square rounded-full border-2 ${color === c ? `${GLOW} scale-110` : 'border-white/25'}`} />))}</div>
      <button type="button" className="btn w-full text-base" onClick={() => {
        socket.emit('copycat:submit', { strokes: copycatRef.current });
        copycatRef.current = [];
      }}>
        Submit Copycat Drawing
      </button>
    </div>
  );
  else if (s.phase === 'COPYCAT_REVEAL') body = (
    <div className="m-auto w-full flex flex-col items-center gap-3 text-center">
      {wait('Copycat Results!', 'Scored by heuristic geometric similarity (0–500 pts).')}
      {host && <button type="button" className="btn" onClick={() => socket.emit('copycat:done')}>Finish Match</button>}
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
    <div className="m-auto w-full max-h-full overflow-y-auto flex flex-col items-center gap-3 py-2 text-center">
      <div className="glass w-full max-w-sm p-4 flex flex-col items-center gap-2.5">
        <h2 className="text-2xl font-extrabold tracking-wide text-amber-200">GAME OVER! 🎉</h2>
        <div className="relative">
          <Avatar id={me?.avatar} className="w-20 h-20 ring-4 ring-amber-300/60" />
          {rank === 1 && <CrownIcon className="w-8 h-8 absolute -top-4 left-1/2 -translate-x-1/2" />}
        </div>
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-white/70">You finished #{rank}</p>
          <p className="text-xl font-extrabold text-orange-300">with {me?.score} pts</p>
        </div>
        {s.bestTurn && (
          <button type="button" onClick={() => downloadDrawingPng(s.bestTurn.strokes, s.bestTurn.word, s.bestTurn.drawer, s.bestTurn.theme)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold">
            <Download className="h-4 w-4 text-orange-300" /> Save Drawing of the Match
          </button>
        )}
        {s.bestTurn && (
          <button type="button" disabled={savingVideo}
            onClick={async () => {
              setSavingVideo(true);
              await downloadReplayVideo(s.bestTurn.strokes, s.bestTurn.word, s.bestTurn.drawer, s.bestTurn.theme);
              setSavingVideo(false);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-purple-400/30 bg-purple-500/15 px-4 py-2 text-sm font-bold text-purple-100 disabled:opacity-50">
            <Video className="h-4 w-4 text-purple-300" /> {savingVideo ? 'Recording Replay…' : 'Save Video Replay (.webm)'}
          </button>
        )}
        {s.matchGallery?.length >= 2 && (
          <button type="button" onClick={() => downloadCollagePng(s.matchGallery, [...s.players].sort((a, b) => b.score - a.score))}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold">
            <Download className="h-4 w-4 text-amber-300" /> Save 2x2 Match Collage
          </button>
        )}
        {host && (
          <button className="btn flex w-full items-center justify-center gap-2 py-3 text-lg tracking-wide" onClick={() => socket.emit('game:again')}>
            <Rocket className="h-5 w-5" /> PLAY AGAIN
          </button>
        )}
        {host && <p className="text-[11px] text-white/60">Return to the lobby to choose another mode.</p>}
      </div>
      {s.scoreBreakdown?.[s.you] && (
        <section className="w-full max-w-sm rounded-2xl border border-white/10 bg-black/25 p-3 text-left">
          <h3 className="mb-1 font-extrabold text-orange-200">Your score breakdown</h3>
          <div className="flex justify-between text-sm"><span>Correct guesses</span><b>{s.scoreBreakdown[s.you].guesses >= 0 ? '+' : ''}{s.scoreBreakdown[s.you].guesses}</b></div>
          <div className="flex justify-between text-sm"><span>Bonuses &amp; penalties</span><b>{s.scoreBreakdown[s.you].bonuses >= 0 ? '+' : ''}{s.scoreBreakdown[s.you].bonuses}</b></div>
          <div className="flex justify-between text-sm"><span>Drawer points</span><b>{s.scoreBreakdown[s.you].drawer >= 0 ? '+' : ''}{s.scoreBreakdown[s.you].drawer}</b></div>
          <div className="mt-1 flex justify-between border-t border-white/10 pt-1 font-extrabold"><span>Total</span><b>{me?.score}</b></div>
        </section>
      )}
      {s.awards && (
        <div className="flex flex-wrap justify-center gap-1.5 text-xs">
          {s.awards.mostAccurate && <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-emerald-200">🎯 Most accurate: {s.awards.mostAccurate.name} ({s.awards.mostAccurate.accuracy}%)</span>}
          {s.awards.mostWrong && <span className="rounded-full bg-amber-500/15 px-3 py-1 text-amber-200">😂 Boldest guesser: {s.awards.mostWrong.name} ({s.awards.mostWrong.count} guesses)</span>}
          {s.awards.biggestComeback && <span className="rounded-full bg-sky-500/15 px-3 py-1 text-sky-200">🚀 Biggest comeback: {s.awards.biggestComeback.name} (+{s.awards.biggestComeback.points})</span>}
          {s.awards.fav && <span className="rounded-full bg-pink-500/15 px-3 py-1 text-pink-200">🎨 Crowd favorite: {s.awards.fav.name}</span>}
        </div>
      )}
      <button type="button" className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold" onClick={leaveRoom}>
        <LogOut className="h-4 w-4" /> Leave Room
      </button>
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
    <div className="flex-1 min-h-0 flex flex-col justify-between gap-1.5">
      <div className="shrink-0 flex items-center justify-between gap-2">
        <p className="rounded-xl border border-white/15 bg-white/10 px-3 py-1 text-sm truncate">Draw: <b className="text-orange-200">{s.word}</b></p>
        <div className="flex gap-1 shrink-0">
          {[['white', 'bg-white'], ['chalk', 'bg-[#163024]'], ['neon', 'bg-zinc-950 ring-1 ring-amber-400/70']].map(([t, dot]) => (
            <button key={t} type="button" aria-label={`${t} canvas`} onClick={() => { playThemeSwitch(); socket.emit('draw:theme', { theme: t }); }}
              className={`p-1.5 rounded-lg border flex items-center justify-center ${activeTheme === t ? `${GLOW} bg-orange-500/25` : 'border-white/15 bg-white/10'}`}>
              <span className={`h-3.5 w-3.5 rounded-full border border-white/30 ${dot}`} />
            </button>))}
          <button type="button" title="Check what the local recognizer sees" aria-label="AI sketch check"
            onClick={() => {
              navigator.vibrate?.(10);
              socket.emit('recognize:request', {}, res => {
                if (!res?.error) setAiResult(res);
              });
            }}
            className="p-1.5 rounded-lg border border-indigo-300/30 bg-indigo-500/20 text-indigo-200 flex items-center justify-center">
            <Sparkles className="h-3.5 w-3.5" />
          </button>
          <button type="button" title="Toggle grid guide" aria-label="Toggle grid guide" aria-pressed={grid}
            onClick={() => { navigator.vibrate?.(10); setGrid(v => !v); }}
            className={`p-1.5 rounded-lg border flex items-center justify-center ${grid ? `${GLOW} bg-orange-500/25 text-orange-200` : 'border-white/15 bg-white/10 text-white/70'}`}>
            <Grid3x3 className="h-3.5 w-3.5" />
          </button>
          <button type="button" title="Skip turn" aria-label="Skip turn" onClick={() => socket.emit('turn:skip')}
            className="px-2 py-1 rounded-lg text-xs font-bold border border-rose-400/40 bg-rose-500/20 text-rose-200 flex items-center">
            <Flag className="h-3.5 w-3.5" />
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
      {aiResult && (
        <div className="shrink-0 flex items-center justify-between gap-2 rounded-xl border border-indigo-300/25 bg-indigo-950/60 px-2.5 py-1 text-[11px] font-bold text-indigo-100">
          <span className="truncate">
            <span className="text-indigo-300 uppercase text-[9px] mr-1.5">{aiResult.isML ? 'ML' : 'Heuristic'}:</span>
            {aiResult.predictions?.length
              ? aiResult.predictions.map(p => `${p.label} ${Math.round(p.confidence * 100)}%`).join(' · ')
              : 'Keep drawing for a match…'}
          </span>
          <button type="button" onClick={() => setAiResult(null)} className="text-white/50 hover:text-white shrink-0">✕</button>
        </div>
      )}
      <div className={`relative flex-1 min-h-0 flex items-center justify-center rounded-2xl transition ${secs <= 10 && !s.correct.length ? 'ring-2 ring-rose-500/80 animate-pulse' : ''}`}>
        <DrawingCanvas fit brushType={brushType} theme={activeTheme} fillMode={fillMode} eyedropper={eyedropper}
          onPickColor={hex => { setColor(hex); recordRecentColor(hex); setEyedropper(false); setEraser(false); setStamp(null); }}
          mirror={mirror} grid={grid} shape={shape} stamp={stamp} oneLine={s.oneLineMode}
          maxInk={s.inkMode ? 2.6 : null} onInkChange={s.inkMode ? setInkLeft : null}
          flip={s.sabotage?.type === 'flip'} blind={s.sabotage?.type === 'blind' || Boolean(s.blindMode)}
          brush={{ color: eraser ? eraserColor : activeColor, size: s.sabotage?.type === 'tiny' ? SIZES[0] : size }} />
        {s.blindMode && (
          <div className="pointer-events-none absolute inset-0 rounded-2xl bg-[#120914] border-2 border-emerald-400/50 grid place-items-center text-center p-4">
            <div>
              <p className="text-lg font-extrabold text-emerald-300">Blind Artist Mode</p>
              <p className="text-xs text-white/65 mt-1">Draw here from memory — TV sees your strokes live!</p>
            </div>
          </div>
        )}
      </div>
      <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-1.5 text-xs font-bold text-white/80">
        <span>Brush size</span>
        <input aria-label="Brush size" className="flex-1 accent-orange-400" type="range" min="0.004" max="0.08" step="0.002"
          value={size} onChange={e => setSize(Number(e.target.value))} />
        <span className="grid h-6 w-6 place-items-center shrink-0">
          <span className="rounded-full border border-white/40 transition-all"
            style={{
              width: `${Math.max(4, Math.min(22, Math.round(size * 280)))}px`,
              height: `${Math.max(4, Math.min(22, Math.round(size * 280)))}px`,
              background: eraser ? eraserColor : activeColor === 'rainbow' ? 'conic-gradient(#ef4444,#facc15,#22c55e,#3b82f6,#a855f7,#ef4444)' : activeColor,
            }} />
        </span>
        <span className="w-9 text-right tabular-nums">{Math.round(size * 1200)}px</span>
      </label>
      <section aria-label="Drawing colors" className="space-y-1">
        <div className="grid grid-cols-10 gap-1 px-0.5">{palette.map(c => (
          <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={!eraser && !stamp && activeColor === c} onClick={() => { setColor(c); setEraser(false); setStamp(null); setEyedropper(false); }}
            style={{ background: c === 'rainbow' ? 'conic-gradient(#ef4444,#facc15,#22c55e,#3b82f6,#a855f7,#ef4444)' : c }}
            className={`aspect-square rounded-full border-2 ${!eraser && !stamp && activeColor === c ? `${GLOW} scale-110` : 'border-white/25'}`} />))}
          {!isGray && (
            <label title="Custom color" aria-label="Custom color"
              className={`relative aspect-square rounded-full border-2 overflow-hidden cursor-pointer ${!eraser && !stamp && !palette.includes(activeColor) ? `${GLOW} scale-110` : 'border-white/30'}`}
              style={{ background: !palette.includes(activeColor) ? activeColor : 'radial-gradient(circle, #fff 10%, #fb923c 55%, #a855f7 100%)' }}>
              <input type="color" className="absolute inset-0 opacity-0 cursor-pointer"
                value={activeColor.startsWith('#') ? activeColor : '#fb923c'}
                onChange={e => { setColor(e.target.value); recordRecentColor(e.target.value); setEraser(false); setStamp(null); setEyedropper(false); }} />
            </label>
          )}
        </div>
        {!isGray && recentColors.length > 0 && (
          <div className="flex items-center gap-1.5 px-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-white/45">Recent</span>
            {recentColors.map(rc => (
              <button key={rc} type="button" aria-label={`Recent color ${rc}`} onClick={() => { setColor(rc); setEraser(false); setStamp(null); setEyedropper(false); }}
                style={{ background: rc }}
                className={`h-5 w-5 rounded-full border ${!eraser && !stamp && activeColor.toLowerCase() === rc ? `${GLOW} scale-110` : 'border-white/25'}`} />
            ))}
          </div>
        )}
      </section>
      <section aria-label="Drawing tools" className="relative shrink-0 space-y-1.5">
        {toolTray === 'stamps' && (
          <div className="absolute bottom-full inset-x-0 mb-2 z-30 glass p-2.5 space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/60">Stamps</span>
              <button type="button" onClick={() => setToolTray(null)} className="text-xs text-white/60 hover:text-white px-1">✕</button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {STAMPS.map(em => (
                <button key={em} type="button" aria-label={`Stamp ${em}`} aria-pressed={stamp === em}
                  onClick={() => { navigator.vibrate?.(12); setStamp(value => value === em ? null : em); setFillMode(false); setEraser(false); setEyedropper(false); setToolTray(null); }}
                  className={tool(stamp === em)}>{em}</button>))}
            </div>
          </div>
        )}

        {toolTray === 'shapes' && (
          <div id="advanced-drawing-tools" className="absolute bottom-full inset-x-0 mb-2 z-30 glass p-2.5 space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/60">Shapes &amp; Brushes</span>
              <button type="button" onClick={() => setToolTray(null)} className="text-xs text-white/60 hover:text-white px-1">✕</button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[['free', 'Free', Pencil], ['line', 'Line', Minus], ['circle', 'Circle', Circle], ['box', 'Box', Square], ['triangle', 'Triangle', Triangle], ['star', 'Star', Star], ['arrow', 'Arrow', ArrowUpRight]].map(([sh, label, Icon]) => (
                <button key={sh} type="button" aria-pressed={!fillMode && !eraser && !stamp && shape === sh}
                  onClick={() => { navigator.vibrate?.(12); setShape(sh); setFillMode(false); setEraser(false); setStamp(null); setEyedropper(false); setToolTray(null); }}
                  className={`${tool(!fillMode && !eraser && !stamp && shape === sh)} flex items-center justify-center gap-1 px-1 text-[10px]`}>
                  <Icon className="h-3.5 w-3.5" />{label}
                </button>))}
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[['pen', 'Pen', Pencil], ['spray', 'Spray', SprayCan], ['marker', 'Marker', Highlighter]].map(([bt, label, Icon]) => (
                <button key={bt} type="button" aria-pressed={!fillMode && !stamp && !eraser && !eyedropper && brushType === bt}
                  onClick={() => { navigator.vibrate?.(12); setBrushType(bt); setFillMode(false); setStamp(null); setEraser(false); setEyedropper(false); setToolTray(null); }}
                  className={`${tool(!fillMode && !stamp && !eraser && !eyedropper && brushType === bt)} flex items-center justify-center gap-1 px-1 text-[10px]`}>
                  <Icon className="h-3.5 w-3.5" />{label}
                </button>))}
              <button type="button" aria-pressed={mirror} className={`${tool(mirror)} flex items-center justify-center gap-1 px-1 text-[10px]`}
                onClick={() => { navigator.vibrate?.(12); setMirror(value => !value); }}><FlipHorizontal2 className="h-3.5 w-3.5" />Mirror</button>
              <button type="button" aria-label="Eyedropper" aria-pressed={eyedropper} className={tool(eyedropper)}
                onClick={() => { navigator.vibrate?.(12); setEyedropper(value => !value); setFillMode(false); setStamp(null); setEraser(false); setToolTray(null); }}><Pipette className="h-4 w-4" /></button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-5 gap-1.5">
          <button type="button" aria-label="Pencil" aria-pressed={!fillMode && !stamp && !eraser && !eyedropper && brushType === 'pen' && shape === 'free'}
            onClick={() => { navigator.vibrate?.(10); setBrushType('pen'); setShape('free'); setFillMode(false); setEraser(false); setStamp(null); setEyedropper(false); setToolTray(null); }}
            className={`${tool(!fillMode && !stamp && !eraser && !eyedropper && brushType === 'pen' && shape === 'free')} h-auto min-h-11 gap-0.5 py-1`}>
            <Pencil className="h-4 w-4" /><span className="text-[10px]">Pencil</span>
          </button>
          <button type="button" aria-label="Fill" aria-pressed={fillMode}
            onClick={() => { navigator.vibrate?.(10); setFillMode(value => !value); setEraser(false); setStamp(null); setEyedropper(false); setToolTray(null); }}
            className={`${tool(fillMode)} h-auto min-h-11 gap-0.5 py-1`}>
            <PaintBucket className="h-4 w-4" /><span className="text-[10px]">Fill</span>
          </button>
          <button type="button" aria-label="Eraser" aria-pressed={eraser}
            onClick={() => { navigator.vibrate?.(10); setEraser(value => !value); setFillMode(false); setShape('free'); setStamp(null); setEyedropper(false); setBrushType('pen'); setToolTray(null); }}
            className={`${tool(eraser)} h-auto min-h-11 gap-0.5 py-1`}>
            <Eraser className="h-4 w-4" /><span className="text-[10px]">Eraser</span>
          </button>
          <button type="button" aria-label="Stamps" aria-expanded={toolTray === 'stamps'} aria-pressed={Boolean(stamp) || toolTray === 'stamps'}
            onClick={() => setToolTray(t => t === 'stamps' ? null : 'stamps')}
            className={`${tool(Boolean(stamp) || toolTray === 'stamps')} h-auto min-h-11 gap-0.5 py-1`}>
            <Sparkles className="h-4 w-4" /><span className="text-[10px]">Stamps</span>
          </button>
          <button type="button" aria-label="Shapes and styles" aria-expanded={toolTray === 'shapes'} aria-pressed={shape !== 'free' || brushType !== 'pen' || mirror || eyedropper || toolTray === 'shapes'}
            onClick={() => setToolTray(t => t === 'shapes' ? null : 'shapes')}
            className={`${tool(shape !== 'free' || brushType !== 'pen' || mirror || eyedropper || toolTray === 'shapes')} h-auto min-h-11 gap-0.5 py-1`}>
            <Shapes className="h-4 w-4" /><span className="text-[10px]">Shapes</span>
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
          <button type="button" aria-label="Undo last stroke" onClick={() => { navigator.vibrate?.(10); socket.emit('draw:undo'); }}
            className="flex items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 py-1.5 text-xs font-bold text-white/85 active:scale-95">
            <Undo2 className="h-3.5 w-3.5" /><span>Undo</span>
          </button>
          <button type="button" aria-label="Redo stroke" onClick={() => { navigator.vibrate?.(10); socket.emit('draw:redo'); }}
            className="flex items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 py-1.5 text-xs font-bold text-white/85 active:scale-95">
            <Redo2 className="h-3.5 w-3.5" /><span>Redo</span>
          </button>
          <button type="button" aria-label="Clear canvas" onClick={() => {
            if (window.confirm('Clear the whole drawing?')) { navigator.vibrate?.(20); socket.emit('draw:clear'); }
          }} className="flex items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 py-1.5 text-xs font-bold text-white/85 active:scale-95">
            <Trash2 className="h-3.5 w-3.5" /><span>Clear</span>
          </button>
          <button type="button" aria-label="Reveal a hint" disabled={s.hintUsed}
            onClick={() => { navigator.vibrate?.(15); socket.emit('hint:reveal'); }}
            className="flex items-center justify-center gap-1 rounded-xl border border-amber-400/25 bg-amber-500/15 py-1.5 text-xs font-bold text-amber-200 disabled:opacity-35 active:scale-95">
            <Lightbulb className="h-3.5 w-3.5" /><span>Hint</span>
          </button>
        </div>
      </section>
    </div>);
  }
  else if (me?.eliminated && s.phase !== 'GAME_OVER') body = (
    <div className="m-auto w-full flex flex-col items-center gap-3 text-center">
      {wait('Eliminated!', 'You were eliminated from Battle Royale. Watch the TV to see who wins!')}
    </div>
  );
  else body = (
    <div className="flex-1 min-h-0 flex flex-col gap-3 text-center">
      <div>
        <p className="text-white/70">{drawer?.name} is drawing. Watch the TV.</p>
        {s.isSpy && (
          <p className="text-xs font-extrabold text-amber-300 bg-amber-500/20 border border-amber-400/40 rounded-full py-0.5 px-3 inline-block mt-1">
            🕵️ You’re the SPY! Decoy: {s.decoyWord}
          </p>
        )}
        {s.smartClue && (
          <p className="mt-1 inline-block rounded-full border border-indigo-300/25 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-bold text-indigo-200">
            Clue: {s.smartClue}
          </p>
        )}
        {s.blanks && (
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1">
            {s.blanks === '???' ? (
              <span className="rounded-xl bg-purple-500/30 border border-purple-300/40 px-3 py-1 font-mono text-2xl font-extrabold text-purple-200">???</span>
            ) : [...s.blanks].map((ch, idx) => ch === ' ' ? (
              <span key={idx} className="w-2.5" />
            ) : (
              <span key={`${idx}-${ch}`}
                className={`grid place-items-center min-w-7 h-9 rounded-lg px-1 font-mono text-xl font-extrabold uppercase ${ch === '_' ? 'bg-white/10 border border-white/15 text-white/40' : 'tile-flip bg-amber-400/20 border border-amber-300/50 text-amber-200 shadow-sm'}`}>
                {ch === '_' ? '' : ch}
              </span>
            ))}
          </div>
        )}
          {s.hints?.length > 0 && (
            <p className="text-xs font-bold text-amber-200">
              💡 Hint: {s.hints.map(hint => `letter ${hint.position} is ${hint.letter}`).join(' · ')}
            </p>
          )}
      </div>
      {s.correct.length > 0 && (
        <div role="status" className="pop-in rounded-2xl border border-emerald-300/30 bg-emerald-500/15 px-3 py-2 text-sm font-extrabold text-emerald-100">
          {s.correct.length === 1
            ? `⚡ ${s.correct[0].name} got the first guess! +${s.correct[0].points}`
            : `🔥 ${s.correct.length} players guessed correctly!`}
        </div>
      )}
      <ul aria-label="Room guesses and messages" className="flex-1 min-h-0 overflow-y-auto flex flex-col-reverse gap-1.5 items-center">
        {!mine.length && !s.feed.length && <li className="text-white/50 my-auto">Your guesses show up here.</li>}
        {[...mine].reverse().map((g, i) => (
          <li key={mine.length - i} className={`rounded-full px-4 py-1 border text-lg max-w-full truncate ${g.status === 'correct'
            ? 'bg-emerald-500 border-emerald-300' : g.status === 'close' ? 'bg-amber-400/20 border-amber-300 text-amber-200' : 'bg-white/10 border-white/15'}`}>
            {g.t}{g.status === 'close' && '  (close)'}</li>))}
        {[...s.feed].reverse().map(f => (
          <li key={f.key} className={`max-w-full truncate rounded-xl border px-3 py-1 text-sm ${f.ok
            ? 'border-emerald-300/30 bg-emerald-500/15 text-emerald-100'
            : 'border-white/10 bg-white/5 text-white/75'}`}>
            {f.ok ? `🎉 ${f.name} guessed it! +${f.points}` : <><b>{f.name}:</b> {f.text}</>}
          </li>
        ))}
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
        <button type="button" aria-expanded={showMoreReactions} onClick={() => setShowMoreReactions(open => !open)}
          className="rounded-full border border-white/15 bg-white/10 px-3 text-xs font-bold">
          {showMoreReactions ? 'Less' : 'More'}
        </button>
      </div>
      {showMoreReactions && (
        <div className="flex gap-1.5 justify-center">
        {[['drum', '🥁'], ['rimshot', '😂'], ['buzzer', '🚨']].map(([k, ic]) => (
          <button key={k} type="button" onClick={() => socket.emit('taunt', { kind: k })}
            className="w-9 h-9 rounded-full bg-orange-500/20 border border-orange-400/40 text-lg active:scale-90 transition">
            {ic}
          </button>))}
        </div>
      )}
      {me?.guessed ? (
        <p className="rounded-2xl bg-emerald-600 p-4 text-2xl font-bold flex items-center justify-center gap-2 text-white"><CheckIcon className="w-7" /> You guessed it!</p>
      ) : (
        <form onSubmit={guess} className="flex gap-2">
          <input className="field flex-1 text-base" aria-label="Your guess" placeholder="Type your guess..." autoComplete="off" maxLength={40} value={text}
            onChange={e => { setText(e.target.value); if (e.target.value.trim()) socket.emit('guess:typing'); }} />
          <button className="btn flex items-center justify-center px-4" aria-label="Send guess" disabled={!text.trim()}><Send className="h-5 w-5" /></button>
        </form>)}
    </div>);

  const totalSecs = s.phase === 'WORD_SELECTION' ? 12
    : s.phase === 'DRAWING' ? (s.suddenDeath ? 20 : s.speedMode ? 25 : s.blitz ? 30 : 60)
    : s.phase === 'ART_VOTE' ? 12
    : s.phase === 'SPY_VOTE' ? 10
    : s.phase === 'RELAY_DRAW' ? 35
    : s.phase === 'RELAY_GUESS' || s.phase === 'RELAY_REVEAL' ? 20
    : 0;

  return (
    <main className="h-dvh overflow-hidden flex flex-col p-3 gap-2 select-none">
      <header className="glass flex items-center justify-between px-3 py-2 font-bold">
        <span className="flex items-center gap-2 min-w-0">
          <button type="button" onClick={() => socket.emit('mood:set', { mood: MOODS[(MOODS.indexOf(me?.mood || '') + 1) % MOODS.length] })}
            className="relative shrink-0" aria-label="Cycle mood badge">
            <Avatar id={me?.avatar} frame={me?.frame} className="w-8 h-8" />
            {me?.mood && <span className="absolute -bottom-1 -right-1 text-xs leading-none">{me.mood}</span>}
          </button>
          <span className="truncate text-sm font-extrabold">{me?.name}</span>
          {s.teamMode && me?.team && (
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${me.team === 'orange' ? 'bg-orange-500/30 text-orange-200' : 'bg-sky-500/30 text-sky-200'}`}>
              {me.team === 'orange' ? '🔥' : '❄️'}
            </span>
          )}
        </span>
        <span className="shrink-0 flex items-center gap-1.5 text-xs">
          <span aria-label={socketConnected ? 'Connected' : 'Reconnecting'} title={socketConnected ? 'Connected' : 'Reconnecting'}
            className={`h-2 w-2 rounded-full ${socketConnected ? 'bg-emerald-400' : 'bg-amber-300 animate-pulse'}`} />
          {s.blitz && <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-extrabold">2X</span>}
          {s.mystery2x && <span className="rounded-full bg-amber-400 text-amber-950 px-2 py-0.5 text-[10px] font-extrabold">🎲2X</span>}
          {totalSecs > 0 && (
            <span className={`rounded-full px-2 py-0.5 font-extrabold tabular-nums ${secs <= 10 ? 'bg-rose-500/30 text-rose-200 animate-pulse' : 'bg-white/10 text-amber-200'}`}>
              {secs}s
            </span>
          )}
          <span className="rounded-full bg-orange-500/20 border border-orange-400/30 px-2.5 py-0.5 font-extrabold text-orange-200 tabular-nums">{me?.score} pts</span>
        </span>
      </header>
      {error && <p role="alert" className="rounded-xl bg-rose-500/20 border border-rose-400/30 px-3 py-1.5 text-center text-xs font-bold text-rose-200">{error}</p>}
      {totalSecs > 0 && (
        <div className="h-1.5 shrink-0 overflow-hidden rounded-full bg-white/10" role="progressbar"
          aria-label="Time remaining" aria-valuemin={0} aria-valuemax={totalSecs}
          aria-valuenow={secs}>
          <div className={`h-full transition-[width] duration-300 ${secs <= 10 ? 'bg-rose-500' : secs <= 20 ? 'bg-amber-400' : 'bg-emerald-400'}`}
            style={{ width: `${Math.min(100, Math.max(0, (secs / totalSecs) * 100))}%` }} />
        </div>
      )}
      {!socketConnected && <p role="status" className="rounded-lg bg-amber-500/20 px-3 py-1 text-center text-xs font-bold text-amber-200">Reconnecting…</p>}
      {body}
    </main>);
}
