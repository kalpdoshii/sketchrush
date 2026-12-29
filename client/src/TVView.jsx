import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Flame, Link2, Maximize2, Mic, MicOff, Music, Palette, Plus, Settings, Share2, Snowflake, Trophy, Tv, Volume2, VolumeX, Zap } from 'lucide-react';
import DrawingCanvas from './DrawingCanvas.jsx';
import Avatar, { CrownIcon, PencilIcon, CheckIcon } from './Avatar.jsx';
import { socket, useGame, useMsLeft, useOnConnect } from './socket.js';
import { isMuted, setMuted, unlockAudio, playTick, playPop, playStart, playCorrect, playReveal, playFanfare, isMusicMuted, setMusicMuted, startMusic, stopMusic, playDrumroll, playRimshot, playBuzzer, playStreak, playSabotage, playRoundSplash, speak } from './sound.js';

const TOTAL = { WORD_SELECTION: 12, DRAWING: 60, ART_VOTE: 12, SPY_VOTE: 10, RELAY_DRAW: 35, RELAY_GUESS: 20, RELAY_REVEAL: 20, COPYCAT_MEMORIZE: 5, COPYCAT_DRAW: 25, COPYCAT_REVEAL: 8 };

export default function TVView({ initialCode = '' }) {
  const [s] = useGame();
  const [tvError, setTvError] = useState('');
  const [muted, setMuteUI] = useState(isMuted);
  const [musicOff, setMusicUI] = useState(isMusicMuted);
  const [reacts, setReacts] = useState([]);
  const [lightningBy, setLightningBy] = useState('');
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [voiceOn, setVoiceOn] = useState(true);
  const [tvMode, setTvMode] = useState(() => localStorage.getItem('sketchrush_tv_mode') === 'true');
  const [showSettings, setShowSettings] = useState(false);
  const [roomActionMessage, setRoomActionMessage] = useState('');
  const [correctAnnouncement, setCorrectAnnouncement] = useState(null);
  const [showCelebration, setShowCelebration] = useState(true);
  const [scoreDeltas, setScoreDeltas] = useState({});
  const [roundSplash, setRoundSplash] = useState(null);
  const [bestReplayKey, setBestReplayKey] = useState(0);
  const [typingBy, setTypingBy] = useState('');
  const typingTimer = useRef(null);
  const announcementCount = useRef(0);
  const prevScores = useRef(new Map());
  const prev = useRef({ phase: null, correct: 0, players: 0, sec: null, round: 0, sab: null });
  const ms = useMsLeft(s?.deadline);
  useOnConnect(() => {
    const requested = initialCode ? initialCode.trim().toUpperCase() : '';
    const payload = requested ? { code: requested, mustExist: true } : { code: sessionStorage.getItem('tvCode') };
    setTvError('');
    socket.emit('tv:open', payload, res => {
      if (res?.error) {
        setTvError(res.error);
        return;
      }
      if (res?.code && !requested) sessionStorage.setItem('tvCode', res.code);
    });
  }, [initialCode]);

  useEffect(() => {
    const onReact = r => {
      playPop();
      const left = 12 + Math.random() * 76;
      setReacts(list => [...list.slice(-14), { ...r, left }]);
      setTimeout(() => setReacts(list => list.filter(x => x.id !== r.id)), 2700);
    };
    const onTaunt = ({ id, kind, name }) => {
      if (kind === 'drum') playDrumroll();
      else if (kind === 'rimshot') playRimshot();
      else playBuzzer();
      const emoji = kind === 'drum' ? '🥁' : kind === 'rimshot' ? '😂' : '🚨';
      const left = 20 + Math.random() * 60;
      setReacts(list => [...list.slice(-14), { id, emoji, name, left }]);
      setTimeout(() => setReacts(list => list.filter(x => x.id !== id)), 2700);
    };
    const onLightning = ({ name }) => {
      setLightningBy(name);
      setTimeout(() => setLightningBy(''), 2500);
    };
    const onTyping = ({ name }) => {
      setTypingBy(name);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTypingBy(''), 2200);
    };
    socket.on('react', onReact);
    socket.on('taunt', onTaunt);
    socket.on('lightning', onLightning);
    socket.on('guess:typing', onTyping);
    return () => {
      socket.off('react', onReact);
      socket.off('taunt', onTaunt);
      socket.off('lightning', onLightning);
      socket.off('guess:typing', onTyping);
      clearTimeout(typingTimer.current);
    };
  }, []);

  const secs = s ? Math.ceil(ms / 1000) : 0;
  useEffect(() => {
    if (!s) return;
    const p = prev.current;
    if (s.phase !== p.phase) {
      if (s.phase === 'WORD_SELECTION' && s.round > p.round) {
        playRoundSplash();
        setRoundSplash({ round: s.round, rounds: s.rounds, blitz: s.blitz });
        setTimeout(() => setRoundSplash(null), 2200);
      }
      if (s.phase === 'DRAWING') playStart();
      else if (s.phase === 'TURN_REVEAL') {
        playReveal(s.correct.length > 0);
        if (voiceOn && s.word) speak(`The word was ${s.word}`);
      }
      else if (s.phase === 'GAME_OVER') {
        setShowCelebration(true);
        setBestReplayKey(0);
        playFanfare();
        const win = [...s.players].sort((a, b) => b.score - a.score)[0];
        if (voiceOn && win) speak(`${win.name} wins the game with ${win.score} points!`);
      }
    }
    if (s.phase === 'DRAWING' && s.correct.length > p.correct) {
      const latest = s.correct[s.correct.length - 1];
      const pl = s.players.find(q => q.id === latest?.id);
      if (pl?.streak >= 2) playStreak();
      else playCorrect();
    }
    if (s.phase === 'DRAWING' && s.sabotage?.type && s.sabotage.type !== p.sab) playSabotage();
    if (s.phase === 'WAITING' && s.players.length > p.players) playPop();
    if (s.phase === 'DRAWING' && secs > 0 && secs <= 10 && secs !== p.sec) playTick();
    if (s.phase === 'DRAWING' || s.phase === 'ART_VOTE') startMusic(Boolean(s.blitz || (secs > 0 && secs <= 10)));
    else stopMusic();
    prev.current = { phase: s.phase, correct: s.correct.length, players: s.players.length, sec: secs, round: s.round, sab: s.sabotage?.type || null };
  }, [s, secs]);
  useEffect(() => () => stopMusic(), []);
  useEffect(() => {
    if (!s || s.phase !== 'DRAWING') {
      announcementCount.current = 0;
      setCorrectAnnouncement(null);
      return;
    }
    if (s.correct.length <= announcementCount.current) return;
    announcementCount.current = s.correct.length;
    const guess = s.correct[s.correct.length - 1];
    setCorrectAnnouncement({ ...guess, id: `${s.code}-${s.round}-${s.turn}-${s.correct.length}` });
    const timer = setTimeout(() => setCorrectAnnouncement(null), 2800);
    return () => clearTimeout(timer);
  }, [s]);
  useEffect(() => {
    if (!s?.players) return;
    const gained = {};
    for (const p of s.players) {
      const old = prevScores.current.get(p.id);
      if (old !== undefined && p.score > old) gained[p.id] = { diff: p.score - old, key: Date.now() + Math.random() };
      prevScores.current.set(p.id, p.score);
    }
    if (Object.keys(gained).length) {
      setScoreDeltas(d => ({ ...d, ...gained }));
      const t = setTimeout(() => setScoreDeltas(d => {
        const next = { ...d };
        for (const id of Object.keys(gained)) if (next[id]?.key === gained[id].key) delete next[id];
        return next;
      }), 2000);
      return () => clearTimeout(t);
    }
  }, [s?.players]);

  if (tvError) return (
    <main className="min-h-dvh grid place-items-center p-6 text-center">
      <div className="glass max-w-md w-full p-8 space-y-4">
        <h1 className="text-2xl font-extrabold text-rose-300">Room Unavailable</h1>
        <p className="text-sm text-white/75">{tvError}</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <a href="/party" className="btn px-4 py-2 text-sm">Back to Party</a>
          <a href="/tv" className="rounded-xl border border-white/20 bg-white/10 hover:bg-white/15 px-4 py-2 text-sm font-bold transition">Create New TV Room</a>
        </div>
      </div>
    </main>
  );
  if (!s) return <p className="p-10 text-3xl">Connecting to server…</p>;

  const total = s.phase === 'DRAWING' ? (s.suddenDeath ? 20 : s.speedMode ? 25 : s.blitz ? 30 : 60) : TOTAL[s.phase];
  const pct = total ? Math.min(100, (ms / (total * 1000)) * 100) : 0;
  const urgent = s.phase === 'DRAWING' && secs <= 10;
  const byId = Object.fromEntries(s.players.map(p => [p.id, p]));
  const drawer = byId[s.drawerId];
  const coDrawer = s.coDrawerId ? byId[s.coDrawerId] : null;
  const drawerLabel = coDrawer ? `${drawer?.name} & ${coDrawer.name}` : drawer?.name;
  const url = `${window.location.origin}/play/${s.code}`;
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const leaderId = ranked[0]?.score > 0 ? ranked[0].id : null;
  const lobby = s.phase === 'WAITING', over = s.phase === 'GAME_OVER', voting = s.phase === 'ART_VOTE', spyVote = s.phase === 'SPY_VOTE', relay = s.phase.startsWith('RELAY_'), copycat = s.phase.startsWith('COPYCAT_');
  const toggleMute = () => { unlockAudio(); const next = !muted; setMuted(next); setMuteUI(next); if (next) stopMusic(); };
  const toggleMusic = () => { unlockAudio(); const next = !musicOff; setMusicMuted(next); setMusicUI(next); };
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const toggleTvMode = () => {
    const next = !tvMode;
    setTvMode(next);
    localStorage.setItem('sketchrush_tv_mode', String(next));
    if (next && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const copyRoomValue = async value => {
    try {
      await navigator.clipboard.writeText(value);
      setRoomActionMessage(value === s.code ? 'Room code copied!' : 'Invite link copied!');
      setTimeout(() => setRoomActionMessage(''), 1800);
    } catch {
      setRoomActionMessage('Clipboard unavailable — share the QR code instead.');
      setTimeout(() => setRoomActionMessage(''), 3000);
    }
  };
  const shareRoom = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Join my SketchRush room', text: `Room code: ${s.code}`, url });
      else await copyRoomValue(url);
    } catch (e) {
      if (e.name !== 'AbortError') setRoomActionMessage('Could not share the invite. Use the room code or QR.');
    }
  };
  const blazeScore = s.teamMode ? s.players.filter(p => p.team === 'orange').reduce((a, b) => a + b.score, 0) : 0;
  const frostScore = s.teamMode ? s.players.filter(p => p.team === 'blue').reduce((a, b) => a + b.score, 0) : 0;

  let stage;
  if (lobby) stage = (
    <div className="h-full w-full flex items-center justify-center gap-[1.6vw] px-[1vw]">
      <div className="w-[29%] shrink-0 rounded-3xl bg-black/40 border border-orange-300/25 shadow-[0_0_40px_rgba(251,146,60,.18)] p-[1.5vw] flex flex-col items-center gap-[.8vw] text-center">
        <div className="bg-white p-[.85vw] rounded-2xl shadow-xl"><QRCodeSVG value={url} className="w-[12.5vw] h-[12.5vw]" /></div>
        <p className="text-[1.4vw] font-extrabold tracking-wide text-white uppercase">Scan to Join</p>
        <p className="text-[1.05vw] font-bold text-orange-300 truncate max-w-full">{window.location.host}/play/{s.code}</p>
        <p className="text-[.95vw] text-white/65">
          {s.players.length < 2 ? 'Scan to join. 2 players needed.' : 'Host can start when everyone is ready'}
        </p>
        <div className="flex flex-wrap justify-center gap-[.4vw]">
          <button type="button" onClick={() => copyRoomValue(s.code)} className="inline-flex items-center gap-[.35vw] rounded-full border border-white/15 bg-white/10 hover:bg-white/15 px-[.8vw] py-[.35vw] text-[.9vw] font-bold transition"><Copy className="w-[.9vw] h-[.9vw]" /> {s.code}</button>
          <button type="button" onClick={() => copyRoomValue(url)} className="inline-flex items-center gap-[.35vw] rounded-full border border-white/15 bg-white/10 hover:bg-white/15 px-[.8vw] py-[.35vw] text-[.9vw] font-bold transition"><Link2 className="w-[.9vw] h-[.9vw]" /> Copy link</button>
          <button type="button" onClick={shareRoom} className="inline-flex items-center gap-[.35vw] rounded-full border border-white/15 bg-white/10 hover:bg-white/15 px-[.8vw] py-[.35vw] text-[.9vw] font-bold transition"><Share2 className="w-[.9vw] h-[.9vw]" /> Share</button>
        </div>
        {roomActionMessage && <p role="status" className="text-[.85vw] text-emerald-300 font-bold">{roomActionMessage}</p>}
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-[.6vw] rounded-3xl bg-black/40 border border-white/15 p-[1.1vw] shadow-2xl">
        <div className="flex items-center justify-between px-[.4vw]">
          <span className="flex items-center gap-[.5vw] text-[1.2vw] font-extrabold text-white"><Palette className="w-[1.3vw] h-[1.3vw] text-orange-300" /> Lobby Graffiti Wall</span>
          <span className="text-[.95vw] font-bold text-emerald-300">{s.wallArtist ? `Latest doodle by ${s.wallArtist}` : 'Draw together while you wait'}</span>
        </div>
        <div className="aspect-4/3 rounded-2xl overflow-hidden bg-white shadow-inner">
          <DrawingCanvas fit />
        </div>
      </div>
    </div>);
  else if (spyVote) stage = (
    <div className="w-full h-full flex flex-col items-center justify-center gap-[1vw] p-[2vw] rounded-2xl bg-black/35 border border-white/10 text-center">
      <h1 className="text-[3.5vw] font-extrabold text-amber-300">🕵️ Who is the Undercover Spy?</h1>
      <p className="text-[1.8vw] text-white/75">Vote on your phone! Catch the Spy for +100 pts each.</p>
    </div>
  );
  else if (copycat) stage = (
    <div className="w-full h-full flex flex-col items-center justify-center gap-[1.2vw] p-[1.5vw] rounded-3xl bg-black/35 border border-white/10">
      {s.phase === 'COPYCAT_MEMORIZE' && (
        <>
          <h1 className="text-[2.6vw] font-extrabold text-sky-300">Memorize this drawing! ({secs}s)</h1>
          <div className="w-[46vw] max-h-[58vh] aspect-4/3 rounded-2xl overflow-hidden bg-white shadow-2xl">
            <DrawingCanvas fit strokes={s.copycatRef?.strokes || []} />
          </div>
        </>
      )}
      {s.phase === 'COPYCAT_DRAW' && (
        <div className="text-center space-y-[.8vw]">
          <h1 className="text-[3.5vw] font-extrabold text-sky-300">Copycat Challenge</h1>
          <p className="text-[1.8vw] text-white/75">Players are recreating the sketch from memory… ({secs}s)</p>
        </div>
      )}
      {s.phase === 'COPYCAT_REVEAL' && (
        <>
          <h1 className="text-[2.4vw] font-extrabold text-sky-300 leading-none">Copycat Reveal — “{s.copycatRef?.label}”</h1>
          <p className="text-[.95vw] text-white/55">Scored using heuristic geometric similarity (0–500 pts)</p>
          <div className="w-full flex-1 min-h-0 grid grid-cols-2 md:grid-cols-4 gap-[1vw] overflow-y-auto items-center">
            <div className="rounded-2xl bg-sky-500/15 border-2 border-sky-400/50 p-[.7vw] flex flex-col gap-[.4vw]">
              <span className="text-[1vw] font-extrabold text-sky-200 text-center">Reference</span>
              <div className="aspect-4/3 rounded-xl overflow-hidden bg-white">
                <DrawingCanvas fit strokes={s.copycatRef?.strokes || []} />
              </div>
            </div>
            {(s.copycatResults || []).map((res, idx) => (
              <div key={res.playerId} className="rounded-2xl bg-black/45 border border-white/15 p-[.7vw] flex flex-col gap-[.4vw]">
                <div className="flex items-center justify-between text-[1vw] font-bold">
                  <span className="truncate">#{idx + 1} {res.name}</span>
                  <span className="text-amber-300 shrink-0">{res.similarity}%</span>
                </div>
                <div className="aspect-4/3 rounded-xl overflow-hidden bg-white">
                  <DrawingCanvas fit strokes={res.strokes || []} />
                </div>
                <span className="text-center text-[.95vw] font-extrabold text-emerald-300">+{res.points} pts</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
  else if (relay) stage = (
    <div className="w-full h-full flex flex-col items-center justify-center gap-[1.2vw] p-[1.5vw] rounded-2xl bg-black/30 border border-white/10">
      {s.phase === 'RELAY_DRAW' && (
        <div className="text-center space-y-[.8vw]">
          <h1 className="text-[3.5vw] font-extrabold text-orange-300">🎭 Relay Mode: Draw!</h1>
          <p className="text-[1.8vw] text-white/75">Everyone is drawing their secret word on their phone…</p>
        </div>
      )}
      {s.phase === 'RELAY_GUESS' && (
        <div className="text-center space-y-[.8vw]">
          <h1 className="text-[3.5vw] font-extrabold text-amber-300">🎭 Drawings Rotated!</h1>
          <p className="text-[1.8vw] text-white/75">Look at your phone and guess what the previous player drew!</p>
        </div>
      )}
      {s.phase === 'RELAY_REVEAL' && (
        <>
          <h1 className="text-[2.6vw] font-extrabold text-orange-300 leading-none">🎭 Relay Chains</h1>
          <div className="w-full flex-1 min-h-0 grid grid-cols-2 md:grid-cols-3 gap-[1vw] overflow-y-auto items-center">
            {s.relayChains?.map((ch, idx) => (
              <div key={idx} className="rounded-2xl bg-black/45 border border-white/15 p-[.8vw] flex flex-col gap-[.5vw]">
                <div className="text-[1.1vw] flex items-center justify-between">
                  <span className="text-white/60">Prompt by {ch.items[0]?.by}</span>
                  <span className="font-extrabold text-emerald-300">“{ch.items[0]?.text}”</span>
                </div>
                <div className="aspect-4/3 rounded-xl overflow-hidden bg-white">
                  <DrawingCanvas fit strokes={ch.items[1]?.strokes || []} />
                </div>
                <div className="text-[1.15vw] text-center font-bold">
                  Guessed: <span className="text-orange-300">“{ch.items[2]?.text}”</span> <span className="text-white/50 text-[.95vw]">({ch.items[2]?.by})</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
  else if (voting) stage = (
    <div className="w-full h-full flex flex-col items-center justify-center gap-[1.2vw] p-[1.5vw] rounded-2xl bg-black/30 border border-white/10">
      <div className="text-center">
        <h1 className="text-[2.8vw] font-extrabold text-orange-300 leading-none">🗳️ Crowd Choice Art Vote!</h1>
        <p className="text-[1.3vw] text-white/70 mt-[.3vw]">Vote on your phone for your favorite drawing (+150 bonus pts)</p>
      </div>
      <div className="w-full flex-1 min-h-0 grid grid-cols-2 md:grid-cols-4 gap-[1.2vw] items-center">
        {s.gallery?.map(g => (
          <div key={g.id} className="h-full max-h-[48vh] rounded-2xl bg-black/45 border border-white/15 p-[.8vw] flex flex-col gap-[.5vw]">
            <div className="flex-1 min-h-0 flex items-center justify-center rounded-xl overflow-hidden bg-white">
              <DrawingCanvas fit theme={g.theme} strokes={g.strokes} />
            </div>
            <div className="flex items-center justify-between gap-2 text-[1.15vw]">
              <div className="min-w-0">
                <p className="font-extrabold truncate">“{g.word}”</p>
                <p className="text-white/60 text-[.95vw] truncate">by {g.drawer}</p>
              </div>
              <span className="shrink-0 rounded-full bg-orange-500/25 border border-orange-400/50 px-[.7vw] py-[.2vw] font-extrabold text-orange-200">
                {g.votes} 🗳️
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
  else if (over) {
    const podium = [
      { idx: 1, label: '2ND', h: 'h-[11vw]', av: 'w-[6.8vw] h-[6.8vw]', ring: 'ring-4 ring-slate-200 shadow-[0_0_24px_rgba(226,232,240,.4)]', bar: 'from-slate-200/85 via-slate-400/80 to-slate-600/90 border-slate-100/70 text-slate-900' },
      { idx: 0, label: '1ST', h: 'h-[14.5vw]', av: 'w-[9vw] h-[9vw]', ring: 'ring-4 ring-amber-300 shadow-[0_0_40px_rgba(251,191,36,.75)]', bar: 'from-amber-200 via-amber-400 to-amber-700 border-amber-100/80 text-amber-950' },
      { idx: 2, label: '3RD', h: 'h-[8.5vw]', av: 'w-[6.2vw] h-[6.2vw]', ring: 'ring-4 ring-amber-600/90 shadow-[0_0_20px_rgba(217,119,6,.4)]', bar: 'from-amber-500/85 via-orange-700/85 to-amber-950/90 border-amber-300/60 text-amber-50' },
    ];
    const dots = ['#fbbf24', '#fde047', '#fb7185', '#34d399', '#60a5fa', '#fb923c'];
    stage = (
      <div className="relative w-full h-full flex gap-[1.5vw] p-[1.4vw] items-stretch overflow-hidden rounded-3xl bg-linear-to-b from-[#171232] via-[#1c153d] to-[#110c26] border border-indigo-300/20 shadow-2xl">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute top-[-18%] left-[10%] w-[26vw] h-[75%] rotate-22 bg-linear-to-b from-amber-300/18 via-amber-400/6 to-transparent blur-2xl" />
          <div className="absolute top-[-18%] right-[36%] w-[26vw] h-[75%] rotate-[-22deg] bg-linear-to-b from-amber-300/18 via-amber-400/6 to-transparent blur-2xl" />
        </div>
        {showCelebration && <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {Array.from({ length: 22 }, (_, i) => (
            <span key={i} className="confetti absolute top-0 w-2.5 h-4 rounded-sm"
              style={{ left: `${(i * 4.7) % 100}%`, background: dots[i % dots.length], '--dur': `${3.6 + (i % 4) * 0.65}s`, '--delay': `${(i % 6) * -0.55}s` }} />
          ))}
        </div>}

        <div className="relative flex-1 min-w-0 flex flex-col items-center justify-between">
          <div className="text-center mt-[.2vw] flex flex-col items-center gap-[.45vw]">
            <div className="inline-flex items-center gap-[.7vw] rounded-full border border-amber-200/70 bg-linear-to-r from-amber-500 via-yellow-400 to-amber-500 px-[1.8vw] py-[.35vw] text-[1.25vw] font-extrabold tracking-widest text-amber-950 shadow-[0_0_28px_rgba(251,191,36,.45)]">
              <Trophy className="w-[1.3vw] h-[1.3vw]" />
              <span>MATCH COMPLETED</span>
              <Trophy className="w-[1.3vw] h-[1.3vw]" />
            </div>
            <div className="flex items-center justify-center gap-2.5">
              <p className="text-[1.15vw] text-indigo-100/75 font-semibold">Rematch or change modes from the lobby</p>
              {showCelebration && <button type="button" onClick={() => setShowCelebration(false)}
                className="rounded-full border border-white/20 bg-white/10 hover:bg-white/20 px-3 py-0.5 text-[.85vw] font-bold transition">Skip celebration →</button>}
            </div>
            {s.awards && (s.awards.fastest || s.awards.fav || s.awards.close || s.awards.mostAccurate || s.awards.mostWrong || s.awards.biggestComeback) && (
              <div className="flex flex-wrap justify-center gap-[.55vw]">
                {s.awards.fav && (
                  <span className="rounded-full bg-rose-500/20 border border-rose-300/45 px-[.9vw] py-[.2vw] text-[1vw] font-bold text-rose-100 shadow-sm">
                    👑 Crowd Favorite: {s.awards.fav.name} ({s.awards.fav.count} reactions)
                  </span>
                )}
                {s.awards.close && (
                  <span className="rounded-full bg-sky-500/20 border border-sky-300/45 px-[.9vw] py-[.2vw] text-[1vw] font-bold text-sky-100 shadow-sm">
                    🔥 Close Call: {s.awards.close.name} ({s.awards.close.count}x)
                  </span>
                )}
                {s.awards.fastest && (
                  <span className="rounded-full bg-amber-400/20 border border-amber-300/45 px-[.9vw] py-[.2vw] text-[1vw] font-bold text-amber-100 shadow-sm">
                    ⚡ Speed Demon: {s.awards.fastest.name} ({s.awards.fastest.secs}s)
                  </span>
                )}
                {s.crowdWinner && (
                  <span className="rounded-full bg-purple-400/20 border border-purple-300/45 px-[.9vw] py-[.2vw] text-[1vw] font-bold text-purple-100 shadow-sm">
                    🗳️ Crowd Choice: {s.crowdWinner.drawer} (+150)
                  </span>
                )}
              </div>
            )}
            {s.teamMode && (
              <p className="text-[1.3vw] font-extrabold text-amber-200">
                {blazeScore === frostScore ? '⚔️ Team Tie!' : blazeScore > frostScore ? `🔥 Team Blaze Wins (${blazeScore} - ${frostScore})` : `❄️ Team Frost Wins (${frostScore} - ${blazeScore})`}
              </p>
            )}
          </div>

          <div className="w-full max-w-[48vw] flex items-end justify-center gap-[1.4vw] pt-[1vw]">
            {podium.map(({ idx, label, h, av, ring, bar }) => ranked[idx] && (
              <div key={idx} className="podium-rise flex-1 min-w-0 flex flex-col items-center" style={{ animationDelay: `${idx * 120}ms` }}>
                {idx === 0 && <CrownIcon className="w-[4vw] mb-[-0.5vw] z-10 drop-shadow-[0_4px_14px_rgba(251,191,36,.85)]" />}
                <div className={`relative rounded-full p-[.3vw] ${idx === 0 ? 'bg-linear-to-b from-amber-300/40 to-amber-500/10' : ''}`}>
                  <Avatar id={ranked[idx].avatar} frame={ranked[idx].frame} className={`${av} ${ring}`} />
                </div>
                {idx === 0 && (
                  <span className="mt-[-0.9vw] z-10 inline-flex items-center gap-[.25vw] rounded-full border border-amber-100/80 bg-linear-to-r from-amber-400 via-yellow-300 to-amber-400 px-[.8vw] py-[.12vw] text-[.85vw] font-extrabold tracking-wider text-amber-950 shadow-lg">
                    👑 CHAMPION
                  </span>
                )}
                <p className="text-[1.75vw] font-extrabold max-w-full truncate px-2 mt-[.35vw] text-white drop-shadow">{ranked[idx].name}</p>
                <div className={`relative w-full ${h} mt-[.35vw] rounded-t-2xl bg-linear-to-b ${bar} border-t-4 border-x shadow-[0_-8px_30px_rgba(0,0,0,.35)] flex flex-col items-center justify-center text-center`}>
                  <span className="text-[1.2vw] uppercase tracking-widest font-extrabold opacity-80">{label}</span>
                  <span className="text-[2.6vw] font-extrabold leading-none mt-[.15vw] tabular-nums drop-shadow-sm">{ranked[idx].score.toLocaleString()}</span>
                  <span className="text-[.95vw] font-bold opacity-75">pts</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className="relative w-[30%] shrink-0 min-h-0 flex flex-col gap-[1vw]">
          {s.bestTurn && (
            <div className="rounded-3xl bg-linear-to-b from-[#332316]/90 to-[#21170f]/95 border-2 border-amber-400/50 shadow-[0_0_28px_rgba(251,191,36,.16)] p-[1vw] flex flex-col gap-[.5vw] shrink-0">
              <div className="flex items-center justify-between text-[1.05vw] gap-2">
                <span className="inline-flex items-center gap-[.35vw] font-extrabold uppercase tracking-wider text-amber-300 truncate">
                  <Trophy className="w-[1.1vw] h-[1.1vw] shrink-0" /> Drawing of the Match
                </span>
                <button type="button" onClick={() => setBestReplayKey(k => k + 1)}
                  className="shrink-0 rounded-full border border-amber-300/40 bg-amber-400/20 hover:bg-amber-400/35 px-[.65vw] py-[.12vw] text-[.85vw] font-extrabold text-amber-200 transition">
                  ▶ Replay
                </button>
              </div>
              <div className="w-full aspect-4/3 flex items-center justify-center rounded-2xl overflow-hidden bg-white shadow-inner">
                <DrawingCanvas key={bestReplayKey} fit replay={bestReplayKey > 0} theme={s.bestTurn.theme} strokes={s.bestTurn.strokes} />
              </div>
              <div className="flex items-center justify-between px-1">
                <p className="text-[1.25vw] font-extrabold text-white tracking-wide truncate">“{s.bestTurn.word}”</p>
                <span className="text-[.95vw] text-amber-100/70 font-semibold shrink-0">by {s.bestTurn.drawer}</span>
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 rounded-3xl bg-[#181233]/90 border border-indigo-300/20 p-[1vw] flex flex-col overflow-hidden shadow-xl">
            <h2 className="text-[1.25vw] font-extrabold text-white/90 mb-[.55vw] shrink-0">Leaderboard</h2>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-[.45vw]">
              {ranked.map((p, i) => (
                <div key={p.id}>
                  <div className={`flex items-center gap-[.6vw] rounded-2xl px-[.75vw] py-[.45vw] text-[1.15vw] border ${i === 0 ? 'bg-linear-to-r from-amber-500/25 to-amber-900/10 border-amber-300/45' : 'bg-white/6 border-white/10'}`}>
                    <span className={`grid place-items-center w-[1.8vw] h-[1.8vw] rounded-full text-[.85vw] font-extrabold shrink-0 ${i === 0 ? 'bg-amber-400 text-amber-950' : i === 1 ? 'bg-slate-300 text-slate-900' : i === 2 ? 'bg-amber-600 text-white' : 'bg-white/10 text-white/70'}`}>
                      #{i + 1}
                    </span>
                    <Avatar id={p.avatar} className="w-[2.2vw] h-[2.2vw] shrink-0" />
                    <span className="font-bold truncate flex-1">{p.name}</span>
                    <span className="font-extrabold text-amber-300 tabular-nums">{p.score.toLocaleString()} pts</span>
                    {p.isBot && <span className="rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 text-[.75vw] font-extrabold text-white/75">BOT</span>}
                  </div>
                  {s.scoreBreakdown?.[p.id] && (
                    <p className="ml-[3.8vw] text-[.8vw] text-white/50 mt-[.1vw]">
                      Guesses {s.scoreBreakdown[p.id].guesses >= 0 ? '+' : ''}{s.scoreBreakdown[p.id].guesses} · Bonuses {s.scoreBreakdown[p.id].bonuses >= 0 ? '+' : ''}{s.scoreBreakdown[p.id].bonuses} · Drawing {s.scoreBreakdown[p.id].drawer >= 0 ? '+' : ''}{s.scoreBreakdown[p.id].drawer}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    );
  }
  else stage = (
    <div className="relative flex-1 min-h-0 h-full w-full flex items-center justify-center rounded-3xl bg-black/35 border border-white/10 p-3">
      <DrawingCanvas fit theme={s.theme} fog={Boolean(s.fogMode && s.phase === 'DRAWING')} replay={s.phase === 'TURN_REVEAL'} replaySpeed={replaySpeed} />
      {s.phase === 'DRAWING' && (
        <div className="absolute top-4 left-4 z-10 flex items-center gap-2.5 rounded-2xl bg-slate-950/85 border border-white/15 backdrop-blur-md px-3 py-1.5 shadow-xl">
          {drawer && <Avatar id={drawer.avatar} className="w-[2.1vw] h-[2.1vw] ring-2 ring-orange-400/70" />}
          <span className="text-[.95vw] font-bold text-white/70">{drawerLabel || 'Drawing'}</span>
          {s.blanks && (
            <div className="flex items-center gap-[.28vw] pl-[.2vw]">
              {s.blanks === '???' ? (
                <span className="rounded-lg bg-purple-500/30 border border-purple-300/40 px-[.6vw] py-[.1vw] font-mono text-[1.2vw] font-extrabold text-purple-200">???</span>
              ) : [...s.blanks].map((ch, idx) => ch === ' ' ? (
                <span key={idx} className="w-[.6vw]" />
              ) : (
                <span key={`${idx}-${ch}`}
                  className={`grid place-items-center min-w-[1.65vw] h-[2vw] rounded-lg px-[.2vw] font-mono text-[1.25vw] font-extrabold uppercase ${ch === '_' ? 'bg-white/10 border border-white/15 text-white/40' : 'tile-flip bg-amber-400/20 border border-amber-300/50 text-amber-200 shadow-sm'}`}>
                  {ch === '_' ? '' : ch}
                </span>
              ))}
            </div>
          )}
          {s.smartClue && (
            <span className="rounded-full border border-indigo-300/30 bg-indigo-500/20 px-[.65vw] py-[.12vw] text-[.85vw] font-bold text-indigo-200">
              {s.smartClue}
            </span>
          )}
        </div>
      )}
      {s.phase === 'DRAWING' && correctAnnouncement && (
        <div key={correctAnnouncement.id} className="pop-in absolute inset-x-0 top-[22%] z-20 mx-auto w-fit rounded-3xl border border-emerald-200/50 bg-emerald-600/95 px-[3vw] py-[1.2vw] text-center text-white shadow-2xl">
          <p className="text-[2.6vw] font-extrabold">🎉 {correctAnnouncement.name} GOT IT!</p>
          <p className="text-[1.8vw] font-extrabold text-emerald-100">+{correctAnnouncement.points} POINTS</p>
        </div>
      )}
      {s.phase === 'DRAWING' && lightningBy && (
        <div className="pop-in absolute bottom-4 left-1/2 -translate-x-1/2 z-20 rounded-full bg-linear-to-r from-amber-300 to-orange-500 text-black font-extrabold px-5 py-1.5 text-[1.4vw] shadow-xl">
          ⚡ LIGHTNING GUESS by {lightningBy}! (+50)
        </div>
      )}
      {s.phase === 'DRAWING' && s.sabotage && (
        <div className="pop-in absolute top-4 left-1/2 -translate-x-1/2 z-20 rounded-full bg-amber-500 text-black font-extrabold px-5 py-1.5 text-[1.4vw] shadow-xl">
          ⚡ {s.sabotage.by} triggered {s.sabotage.type === 'flip' ? '🙃 Flip Canvas!' : s.sabotage.type === 'blind' ? '🕶️ Blind Ink!' : s.sabotage.type === 'gray' ? '🩶 Grayscale!' : '🤏 Tiny Brush!'}
        </div>
      )}
      {s.phase !== 'DRAWING' && (
        <div className={`absolute inset-0 grid place-content-center justify-items-center text-center p-[1vw] ${s.phase === 'TURN_REVEAL' ? 'bg-[#170b16]/60 backdrop-blur-[2px]' : 'bg-[#170b16]/90'}`}>
          {s.phase === 'WORD_SELECTION' ? (
            <div className="flex flex-col items-center gap-[1vw]">
              <Avatar id={drawer?.avatar} className="w-[9vw] h-[9vw]" />
              <p className="text-[3.6vw] font-bold">{drawer?.name} is choosing a word…</p>
            </div>
          ) : (
            <>
              <p className="text-[2vw]">The word was</p>
              <p className="text-[6vw] leading-none font-extrabold text-orange-300">{s.word}</p>
              <div className={`mt-[1vw] grid gap-x-[3vw] gap-y-[.5vw] ${s.correct.length > 4 ? 'grid-cols-2' : ''}`}>
                {s.correct.map((c, i) => (
                  <div key={c.id} className="flex items-center gap-[.8vw] text-[1.9vw]">
                    <span className={`w-[2.4vw] text-[1.1vw] font-extrabold ${i === 0 ? 'text-amber-300' : 'opacity-70'}`}>{i === 0 ? '⚡' : `#${i + 1}`}</span>
                    <Avatar id={byId[c.id]?.avatar} className="w-[3vw] h-[3vw]" />
                    <b className="truncate max-w-[12vw]">{c.name}</b>
                    <span className="ml-auto pl-[1vw] text-emerald-300 font-extrabold">+{c.points}</span>
                  </div>))}
              </div>
              {s.correct[0] && <p className="mt-[.5vw] text-[1.3vw] font-extrabold text-amber-200">⚡ Fastest guesser: {s.correct[0].name}</p>}
              {!s.correct.length && <p className="text-[2.2vw]">Nobody guessed it.</p>}
              {s.spyResult && (
                <p className={`mt-[.6vw] text-[1.8vw] font-extrabold ${s.spyResult.caught ? 'text-emerald-300' : 'text-rose-300'}`}>
                  🕵️ Spy ({s.spyResult.spyName}) was {s.spyResult.caught ? 'CAUGHT! (+100 each)' : 'NOT caught! (+150 Spy)'}
                </p>
              )}
              {drawer && (
                <div className="mt-[1vw] flex items-center gap-[.8vw] text-[1.9vw]">
                  <PencilIcon className="w-[2vw]" /><Avatar id={drawer.avatar} className="w-[3vw] h-[3vw]" />
                  <b>{drawerLabel}</b><span className="pl-[1vw] text-orange-300 font-extrabold">+{s.drawerPoints}</span>
                </div>)}
              <div className="mt-[1vw] flex gap-[.5vw]">
                {[[0.5, '🐢 0.5x'], [1, '▶ 1x'], [2, '⚡ 2x']].map(([sp, lbl]) => (
                  <button key={sp} type="button" onClick={() => setReplaySpeed(sp)}
                    className={`rounded-full px-[.9vw] py-[.25vw] text-[1vw] font-bold border ${replaySpeed === sp ? 'bg-orange-500 text-black border-orange-300' : 'bg-white/10 border-white/20 text-white/80'}`}>
                    {lbl}
                  </button>
                ))}
              </div>
            </>)}
        </div>)}
    </div>);

  return (
    <main className={`relative h-screen w-screen overflow-hidden flex flex-col p-[1vw] gap-[1vw] ${tvMode ? 'tv-display-mode' : ''}`}>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className={`orb-drift absolute top-[-12vh] left-[-8vw] w-[42vw] h-[42vw] rounded-full blur-[90px] transition-colors duration-1000 ${urgent ? 'bg-rose-600/25' : s.blitz ? 'bg-orange-500/25' : over ? 'bg-amber-400/20' : 'bg-orange-600/15'}`} />
        <div className={`orb-drift absolute bottom-[-15vh] right-[-8vw] w-[45vw] h-[45vw] rounded-full blur-[100px] transition-colors duration-1000 ${urgent ? 'bg-red-700/25' : s.teamMode ? 'bg-sky-500/20' : 'bg-fuchsia-700/15'}`} style={{ animationDelay: '-5s' }} />
      </div>
      <header className="relative overflow-hidden shrink-0 rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 flex justify-between items-center px-[1.5vw] py-[.7vw] pb-[1.1vw] text-[1.5vw] font-bold">
        <span className="flex items-center gap-[.8vw] min-w-0">
          {lobby || over ? (
            <span className="flex items-center gap-[.6vw] text-[2vw] font-extrabold">
              <Palette className="w-[2.1vw] h-[2.1vw] text-orange-400" />
              <span className="bg-linear-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-transparent">SketchRush</span>
            </span>
          ) : (
            <span className="tracking-wide text-white/90">{relay ? 'RELAY MODE' : `ROUND ${s.round}/${s.rounds}  •  TURN ${s.turn}/${s.turns}`}</span>
          )}
          {!lobby && !over && s.noBlanksMode && (
            <span className="rounded-full bg-purple-500/80 px-[.7vw] py-[.15vw] text-[.95vw] font-extrabold">
              NO BLANKS
            </span>
          )}
          {!lobby && !over && s.suddenDeath && (
            <span className="inline-flex items-center gap-[.3vw] rounded-full bg-linear-to-r from-amber-400 to-red-600 px-[.8vw] py-[.15vw] text-[1vw] font-extrabold animate-pulse">
              <Zap className="w-[1vw] h-[1vw]" /> SUDDEN DEATH
            </span>
          )}
          {!lobby && !over && !s.suddenDeath && s.blitz && (
            <span className="inline-flex items-center gap-[.3vw] rounded-full bg-linear-to-r from-orange-500 to-rose-600 px-[.8vw] py-[.15vw] text-[1vw] font-extrabold animate-pulse">
              <Flame className="w-[1vw] h-[1vw]" /> 2X BLITZ
            </span>
          )}
          {!lobby && !over && s.mystery2x && (
            <span className="inline-flex items-center gap-[.3vw] rounded-full bg-linear-to-r from-amber-400 to-yellow-500 text-amber-950 px-[.8vw] py-[.15vw] text-[1vw] font-extrabold animate-pulse">
              🎲 MYSTERY 2X
            </span>
          )}
          {!lobby && !over && s.blindMode && (
            <span className="rounded-full bg-emerald-500/25 border border-emerald-300/40 px-[.7vw] py-[.12vw] text-[.9vw] font-extrabold text-emerald-200">
              BLIND ARTIST
            </span>
          )}
          {!lobby && !over && s.royaleMode && (
            <span className="rounded-full bg-red-500/25 border border-red-300/40 px-[.7vw] py-[.12vw] text-[.9vw] font-extrabold text-red-200">
              BATTLE ROYALE
            </span>
          )}
          {!lobby && !over && s.adaptiveMode && s.difficultyTier && (
            <span title={s.difficultyReason || 'Adaptive difficulty'} className="rounded-full border border-indigo-300/35 bg-indigo-500/20 px-[.7vw] py-[.12vw] text-[.9vw] font-extrabold text-indigo-200">
              AI: {s.difficultyTier}
            </span>
          )}
        </span>
        <span className="flex items-center justify-center">
          {over ? (
            <span className="text-[2.2vw] leading-none font-extrabold tracking-wider bg-linear-to-r from-amber-200 via-yellow-300 to-amber-200 bg-clip-text text-transparent drop-shadow">
              ★ FINAL STANDINGS ★
            </span>
          ) : (
            total > 0 && <b className={`text-[2.6vw] leading-none tabular-nums ${urgent ? 'text-red-400 animate-pulse' : 'text-amber-300'}`}>{secs}s</b>
          )}
        </span>
        <span className="flex items-center gap-[.6vw]">
          {s.spectatorCount > 0 && <span className="text-[1.1vw] text-amber-200">🍿{s.spectatorCount}</span>}
          {s.locked && <span className="rounded-xl border border-rose-400/40 bg-rose-500/20 px-[.7vw] py-[.2vw] text-[1vw] font-extrabold text-rose-200">🔒 LOCKED</span>}
          <span className="rounded-xl border border-white/15 bg-white/10 px-[.9vw] py-[.25vw] text-[1.2vw] font-extrabold tracking-wider">ROOM {s.code}</span>
          <button type="button" onClick={toggleMute} aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className={`rounded-xl bg-white/10 hover:bg-white/20 p-2 leading-none transition ${muted ? 'text-rose-300' : 'text-white'}`}>
            {muted ? <VolumeX className="w-[1.3vw] h-[1.3vw]" /> : <Volume2 className="w-[1.3vw] h-[1.3vw]" />}
          </button>
          {!tvMode && <button type="button" onClick={toggleFull} aria-label="Toggle fullscreen"
            className="rounded-xl bg-white/10 hover:bg-white/20 p-2 leading-none transition">
            <Maximize2 className="w-[1.3vw] h-[1.3vw]" />
          </button>}
          <button type="button" onClick={() => setShowSettings(v => !v)} aria-expanded={showSettings} aria-label="TV settings"
            className={`rounded-xl p-2 leading-none transition ${showSettings ? 'bg-orange-500/30 text-orange-200 ring-1 ring-orange-400/50' : 'bg-white/10 hover:bg-white/20 text-white'}`}>
            <Settings className="w-[1.3vw] h-[1.3vw]" />
          </button>
        </span>
        {total > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-[.45vw] bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={secs}>
            <div className={`h-full ${urgent ? 'bg-red-500 animate-pulse' : 'bg-linear-to-r from-orange-400 to-rose-500'}`} style={{ width: `${pct}%` }} />
          </div>)}
      </header>

      {showSettings && (
        <div className="fixed top-[5.2vw] right-[1.5vw] z-50 w-[19vw] glass p-[1vw] space-y-[.5vw] text-[1vw] font-bold">
          <div className="flex items-center justify-between border-b border-white/10 pb-[.4vw]">
            <span className="text-white/70 uppercase tracking-wider text-[.85vw]">TV Settings</span>
            <button type="button" onClick={() => setShowSettings(false)} className="text-white/50 hover:text-white text-[.9vw]">✕</button>
          </div>
          <button type="button" onClick={toggleTvMode} className="w-full flex items-center justify-between rounded-xl bg-white/8 hover:bg-white/15 px-[.8vw] py-[.5vw] transition">
            <span className="flex items-center gap-[.5vw]"><Tv className="w-[1.1vw] h-[1.1vw] text-orange-300" /> TV Display Mode</span>
            <span className={tvMode ? 'text-emerald-300' : 'text-white/40'}>{tvMode ? 'ON' : 'OFF'}</span>
          </button>
          <button type="button" onClick={() => setVoiceOn(v => !v)} className="w-full flex items-center justify-between rounded-xl bg-white/8 hover:bg-white/15 px-[.8vw] py-[.5vw] transition">
            <span className="flex items-center gap-[.5vw]">{voiceOn ? <Mic className="w-[1.1vw] h-[1.1vw] text-orange-300" /> : <MicOff className="w-[1.1vw] h-[1.1vw] text-white/40" />} Voice Announcer</span>
            <span className={voiceOn ? 'text-emerald-300' : 'text-white/40'}>{voiceOn ? 'ON' : 'OFF'}</span>
          </button>
          <button type="button" onClick={toggleMusic} className="w-full flex items-center justify-between rounded-xl bg-white/8 hover:bg-white/15 px-[.8vw] py-[.5vw] transition">
            <span className="flex items-center gap-[.5vw]"><Music className="w-[1.1vw] h-[1.1vw] text-orange-300" /> Background Music</span>
            <span className={!musicOff ? 'text-emerald-300' : 'text-white/40'}>{!musicOff ? 'ON' : 'OFF'}</span>
          </button>
          <button type="button" onClick={toggleMute} className="w-full flex items-center justify-between rounded-xl bg-white/8 hover:bg-white/15 px-[.8vw] py-[.5vw] transition">
            <span className="flex items-center gap-[.5vw]">{muted ? <VolumeX className="w-[1.1vw] h-[1.1vw] text-rose-300" /> : <Volume2 className="w-[1.1vw] h-[1.1vw] text-orange-300" />} Sound Effects</span>
            <span className={!muted ? 'text-emerald-300' : 'text-white/40'}>{!muted ? 'ON' : 'OFF'}</span>
          </button>
        </div>
      )}

      {s.teamMode && !lobby && !over && (
        <div className="shrink-0 flex items-center gap-[.8vw] px-[.2vw] text-[1.1vw] font-extrabold">
          <div className="flex-1 flex items-center justify-between rounded-xl bg-linear-to-r from-orange-500/80 to-amber-500/40 border border-orange-300/30 px-[1vw] py-[.3vw]">
            <span className="inline-flex items-center gap-[.4vw] text-white"><Flame className="w-[1.2vw] h-[1.2vw]" /> TEAM BLAZE</span>
            <span className="text-[1.4vw] tabular-nums text-white">{blazeScore}</span>
          </div>
          <span className="text-white/60 text-[1vw] px-[.3vw]">VS</span>
          <div className="flex-1 flex items-center justify-between rounded-xl bg-linear-to-l from-sky-500/80 to-blue-500/40 border border-sky-300/30 px-[1vw] py-[.3vw]">
            <span className="text-[1.4vw] tabular-nums text-white">{frostScore}</span>
            <span className="inline-flex items-center gap-[.4vw] text-white">TEAM FROST <Snowflake className="w-[1.2vw] h-[1.2vw]" /></span>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 flex gap-4 relative">
        {roundSplash && (
          <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-black/55 backdrop-blur-sm">
            <div className="pop-in text-center rounded-3xl border-2 border-amber-300/60 bg-linear-to-b from-[#2b1f4d] to-[#17102e] px-[4vw] py-[2vw] shadow-[0_0_60px_rgba(251,191,36,.35)]">
              <p className="text-[1.4vw] font-extrabold uppercase tracking-[.3em] text-amber-300">
                {roundSplash.blitz ? '🔥 Final Round — 2X Blitz' : 'Get Ready'}
              </p>
              <h2 className="text-[5vw] font-extrabold leading-none mt-[.4vw] bg-linear-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-transparent">
                ROUND {roundSplash.round} / {roundSplash.rounds}
              </h2>
            </div>
          </div>
        )}
        <section className={`relative min-h-0 flex-1 flex items-center justify-center overflow-hidden rounded-2xl ${over || voting || relay || copycat || spyVote || tvMode ? 'w-full' : ''}`}>{stage}</section>
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-50">
          {reacts.map(r => (
            <div key={r.id} style={{ left: `${r.left}%` }}
              className="float-up absolute bottom-[14vh] flex items-center gap-1.5 rounded-full bg-black/60 border border-white/20 px-3 py-1 backdrop-blur-md shadow-lg">
              <span className="text-4xl leading-none">{r.emoji}</span>
              <span className="text-sm font-bold text-orange-200">{r.name}</span>
            </div>))}
        </div>
        {lobby && (
          <aside className="w-[31%] shrink-0 min-h-0 overflow-hidden rounded-3xl bg-black/45 backdrop-blur-md border border-white/10 p-[1.1vw] flex flex-col">
            <div className="mb-[.8vw]">
              <h2 className="text-[1.6vw] font-extrabold leading-tight">Players Joined ({s.players.length}/{s.maxPlayers})</h2>
              <p className="text-[1vw] text-white/60">Scan the QR code to join.</p>
            </div>
            <div className="grid grid-cols-3 gap-[.65vw] content-start overflow-y-auto flex-1">
              {s.players.map(p => (
                <div key={p.id} className={`pop-in relative flex flex-col items-center rounded-2xl bg-white/8 border border-white/12 py-[.65vw] px-[.3vw] ${p.online ? '' : 'opacity-40'}`}>
                  <Avatar id={p.avatar} frame={p.frame} className="w-[4.2vw] h-[4.2vw]" />
                  {p.mood && <span className="absolute top-[.25vw] left-[.4vw] text-[1.3vw] leading-none">{p.mood}</span>}
                  {p.id === s.hostId && <CrownIcon className="absolute top-[.25vw] right-[.4vw] w-[1.6vw]" />}
                  <p className="text-[1.15vw] font-bold max-w-full truncate leading-tight mt-[.3vw]">{p.name}</p>
                  <span className={`mt-[.2vw] rounded-full px-[.6vw] py-[.1vw] text-[.8vw] font-extrabold ${!p.online ? 'bg-white/10 text-white/40' : p.ready || p.isBot ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' : 'bg-amber-500/20 text-amber-200 border border-amber-400/30'}`}>
                    {!p.online ? 'Offline' : p.ready || p.isBot ? 'READY' : 'WAITING'}
                  </span>
                  {p.wins > 0 && <span className="inline-flex items-center gap-[.2vw] text-[.85vw] font-extrabold text-amber-300 mt-[.15vw]"><Trophy className="w-[.85vw] h-[.85vw]" /> {p.wins}</span>}
                </div>))}
              {Array.from({ length: Math.max(0, s.maxPlayers - s.players.length) }, (_, i) => (
                <div key={`open-${i}`} className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-white/3 py-[.65vw] px-[.3vw] text-[.85vw] text-white/35">
                  <span className="grid h-[4.2vw] w-[4.2vw] place-items-center rounded-full bg-white/5"><Plus className="w-[1.6vw] h-[1.6vw]" /></span>
                  <span className="mt-[.3vw]">Open Seat</span>
                </div>))}
            </div>
            {s.hallOfFame?.topScores?.length > 0 && (
              <div className="mt-[.6vw] pt-[.6vw] border-t border-white/10 shrink-0">
                <p className="text-[.85vw] font-extrabold uppercase tracking-wider text-amber-300 mb-[.3vw] flex items-center gap-[.3vw]">
                  <Trophy className="w-[.9vw] h-[.9vw]" /> Hall of Fame
                  {s.hallOfFame.fastestGuess && <span className="ml-auto text-white/55 font-bold normal-case">⚡ {s.hallOfFame.fastestGuess.name} ({s.hallOfFame.fastestGuess.secs}s)</span>}
                </p>
                <div className="flex flex-wrap gap-[.35vw]">
                  {s.hallOfFame.topScores.slice(0, 3).map((entry, idx) => (
                    <span key={idx} className="rounded-full bg-amber-400/10 border border-amber-300/25 px-[.6vw] py-[.15vw] text-[.85vw] font-bold text-amber-100">
                      #{idx + 1} {entry.name} · {entry.score.toLocaleString()}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </aside>)}
        {!tvMode && !lobby && !over && !voting && !relay && !copycat && !spyVote && (
          <aside className="relative w-[29%] shrink-0 min-h-0 overflow-hidden rounded-3xl bg-black/45 backdrop-blur-md border border-white/10 p-[1vw] flex flex-col gap-[.6vw] text-[1.25vw]">
            <h2 className="text-[1vw] font-extrabold uppercase tracking-wider text-white/60 border-b border-white/10 pb-[.4vw] shrink-0">
              Live Guesses &amp; Reactions
            </h2>
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col justify-end gap-[.5vw] pr-[2.2vw]">
              {!s.feed.length && <p className="opacity-50 text-center my-auto text-[1.1vw]">Guesses appear here.</p>}
              {s.feed.map(f => f.ok ? (
                <div key={f.key} className="pop-in shrink-0 self-start max-w-full flex items-center gap-[.6vw] bg-emerald-500/90 text-white font-bold rounded-2xl pl-[.4vw] pr-[1vw] py-[.35vw] shadow-md">
                  <span className="grid place-items-center shrink-0 w-[2vw] h-[2vw] rounded-full bg-white/25"><CheckIcon className="w-[1.2vw]" /></span>
                  <span className="truncate">{f.fastest ? '⚡ ' : '🎉 '}{f.name} guessed it! +{f.points}</span>
                </div>
              ) : (
                <div key={f.key} className="shrink-0 self-start max-w-full flex items-center gap-[.6vw] bg-white/8 border border-white/10 rounded-2xl pl-[.35vw] pr-[1vw] py-[.35vw]">
                  <Avatar id={f.avatar} className="w-[2vw] h-[2vw]" />
                  <span className="truncate"><b className="text-orange-200">{f.name}</b> <span className="text-white/90">{f.text}</span></span>
                </div>))}
              {typingBy && s.phase === 'DRAWING' && (
                <div className="shrink-0 self-start flex items-center gap-[.45vw] rounded-full bg-white/8 border border-white/15 px-[.85vw] py-[.2vw] text-[.95vw] font-bold text-amber-200 animate-pulse">
                  <span>✍️ {typingBy} is guessing…</span>
                </div>
              )}
            </div>
            {reacts.length > 0 && (
              <div className="pointer-events-none absolute right-[.6vw] bottom-[1vw] flex flex-col items-center gap-[.35vw]">
                {reacts.slice(-5).map(r => (
                  <span key={r.id} className="pop-in text-[1.7vw] leading-none drop-shadow">{r.emoji}</span>
                ))}
              </div>
            )}
          </aside>)}
      </div>

      {!lobby && !over && !voting && !relay && !copycat && !spyVote && (
        <footer className="shrink-0 h-[min(15vh,8.4vw)] rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center gap-[.6vw] px-[.8vw]">
          {s.players.map(p => (
            <div key={p.id} className={`relative flex-1 min-w-0 max-w-[11vw] flex flex-col items-center text-center rounded-2xl py-[.25vw] px-[.2vw] transition ${p.id === s.drawerId || p.id === s.coDrawerId ? 'bg-orange-500/12 ring-1 ring-orange-400/40' : ''} ${!p.online || p.eliminated ? 'opacity-35 grayscale' : ''}`}>
              {p.eliminated && <span className="absolute -top-[.8vw] z-20 rounded-full bg-red-600 px-[.45vw] text-[.7vw] font-extrabold text-white">OUT</span>}
              {scoreDeltas[p.id] && (
                <span key={scoreDeltas[p.id].key} className="score-delta pointer-events-none absolute top-[-1.6vw] z-20 rounded-full bg-emerald-500 px-[.55vw] py-[.08vw] text-[.95vw] font-extrabold text-white shadow-lg">
                  +{scoreDeltas[p.id].diff}
                </span>
              )}
              <div className="relative">
                <Avatar id={p.avatar} frame={p.frame} className={`w-[3.6vw] h-[3.6vw] ${p.id === s.drawerId || p.id === s.coDrawerId ? 'ring-orange-400 shadow-[0_0_14px_rgba(251,146,60,.9)]' : p.id === leaderId ? 'ring-amber-300 shadow-[0_0_16px_rgba(251,191,36,.75)]' : ''}`} />
                {p.id === leaderId && <span className="absolute top-[-1.1vw] left-1/2 -translate-x-1/2 text-[1.1vw] leading-none">👑</span>}
                {p.id === s.hostId && <CrownIcon className="absolute top-[-0.9vw] left-[-0.6vw] w-[1.7vw]" />}
                {(p.id === s.drawerId || p.id === s.coDrawerId) && <span className="absolute bottom-[-0.2vw] right-[-0.6vw] grid place-items-center w-[1.7vw] h-[1.7vw] rounded-full bg-orange-500"><PencilIcon className="w-[1vw]" /></span>}
                {p.guessed && <span className="absolute top-[-0.3vw] right-[-0.6vw] grid place-items-center w-[1.7vw] h-[1.7vw] rounded-full bg-emerald-500 text-white"><CheckIcon className="w-[1vw]" /></span>}
                {p.streak >= 2 && <span className="absolute bottom-[-0.3vw] left-[-0.7vw] rounded-full bg-rose-500 px-[.35vw] text-[.85vw] font-extrabold leading-tight">🔥{p.streak}</span>}
                {p.bet && !p.guessed && <span className="absolute top-[-0.3vw] left-[-0.7vw] text-[1.1vw] leading-none">🎯</span>}
                {p.mood && !p.bet && <span className="absolute top-[-0.4vw] left-[-0.7vw] text-[1.2vw] leading-none">{p.mood}</span>}
              </div>
              <p className="text-[1.05vw] font-bold max-w-full truncate leading-tight mt-[.2vw]">{p.name}</p>
              <p className="text-[1.05vw] text-orange-300 font-extrabold leading-tight">{p.score} pts{p.wins > 0 ? ` · 🏆${p.wins}` : ''}</p>
            </div>))}
        </footer>)}
    </main>
  );
}
