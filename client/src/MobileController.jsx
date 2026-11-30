import { useEffect, useState } from 'react';
import DrawingCanvas from './DrawingCanvas.jsx';
import Avatar, { AVATAR_COUNT, CheckIcon } from './Avatar.jsx';
import { socket, useGame, useSeconds, useOnConnect } from './socket.js';

const COLORS = ['#111111', '#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#92400e'];
const SIZES = [0.008, 0.02, 0.045];
const REACTIONS = ['😂', '🔥', '👏', '🤯', '❤️', '🎨'];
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
  const [rounds, setRounds] = useState(2);
  const secs = useSeconds(s?.deadline);
  const turnKey = s ? `${s.round}-${s.turn}` : '';

  useOnConnect(() => {
    const saved = JSON.parse(sessionStorage.getItem('player') || 'null');
    if (saved && (!initialCode || saved.code === initialCode))
      socket.emit('player:rejoin', saved, r => {
        if (r.error) { sessionStorage.removeItem('player'); setState(null); setError(r.error); }
      });
  }, []);
  useEffect(() => { setMine([]); setToast(null); setText(''); }, [turnKey]);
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
      setMine(m => [...m, { t, status }].slice(-8));
      if (status === 'correct') flash({ kind: 'ok', text: 'Correct!' });
      if (status === 'close') flash({ kind: 'close', text: '🔥 So close!' });
    });
    setText('');
  };

  if (!s) return (
    <form onSubmit={join} className="h-dvh overflow-y-auto flex flex-col justify-center gap-3 p-5">
      <h1 className="text-5xl font-extrabold">SketchRush</h1>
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
  const host = s.hostId === s.you, drawing = s.drawerId === s.you;
  const drawer = s.players.find(p => p.id === s.drawerId);
  const count = s.players.filter(p => p.online).length;
  const rank = [...s.players].sort((a, b) => b.score - a.score).findIndex(p => p.id === s.you) + 1;
  const myHit = s.correct.find(c => c.id === s.you);
  const wait = (title, sub) => (
    <div className="m-auto text-center flex flex-col items-center gap-3">
      <Avatar id={me?.avatar} className="w-24 h-24" />
      <h2 className="text-4xl font-extrabold">{title}</h2><p className="text-xl">{sub}</p>
    </div>);

  let body;
  if (s.phase === 'WAITING') body = host ? (
    <div className="m-auto w-full text-center space-y-4">
      <Avatar id={me?.avatar} className="w-20 h-20 mx-auto" />
      <h2 className="text-3xl font-bold">You’re the host</h2>
      <p>Rounds</p>
      <div className="flex gap-2">{[1, 2, 3].map(n => (
        <button key={n} onClick={() => setRounds(n)} className={`flex-1 text-3xl rounded-2xl border py-1 ${rounds === n ? `${GLOW} bg-orange-500/25` : 'border-white/15 bg-white/10'}`}>{n}</button>))}</div>
      <button className="btn w-full text-2xl" disabled={count < 2} onClick={() => socket.emit('game:start', { rounds })}>Start Game</button>
      <p>{count} of 10 players joined</p>
    </div>
  ) : wait('You’re in!', 'Waiting for the host to start.');
  else if (s.phase === 'GAME_OVER') body = (
    <div className="m-auto flex flex-col items-center gap-4 text-center">
      {wait('Game over', `You finished #${rank} with ${me?.score} pts.`)}
      {host && <button className="btn" onClick={() => socket.emit('game:again')}>Play Again</button>}
    </div>);
  else if (s.phase === 'TURN_REVEAL') body = (
    <div className="m-auto w-full flex flex-col items-center gap-4 text-center">
      {wait(s.word, drawing ? `You earned +${s.drawerPoints} as the drawer` : myHit ? `You earned +${myHit.points}` : 'No points this turn')}
      <div className="flex gap-2 justify-center flex-wrap">
        {REACTIONS.map(em => (
          <button key={em} type="button" onClick={() => socket.emit('react', { emoji: em })}
            className="w-11 h-11 rounded-full bg-white/10 border border-white/15 text-2xl active:scale-90 transition">
            {em}
          </button>))}
      </div>
    </div>);
  else if (s.phase === 'WORD_SELECTION') body = drawing ? (
    <div className="m-auto w-full space-y-3">
      <h2 className="text-2xl font-bold text-center">Pick a word to draw</h2>
      {s.choices?.map(w => <button key={w} className="btn w-full text-2xl" onClick={() => socket.emit('word:choose', { word: w })}>{w}</button>)}
    </div>
  ) : wait('Get ready', `${drawer?.name} is choosing a word.`);
  else if (drawing) body = (
    <div className="flex-1 min-h-0 flex flex-col justify-center gap-2">
      <div className="flex items-center justify-between rounded-2xl bg-white/10 border border-white/15 px-3 py-1">
        <span className="text-xs text-white/60">Word Blanks</span>
        <span className="font-mono text-lg tracking-[.25em] whitespace-pre">{s.blanks}</span>
      </div>
      <p className="text-center text-xl">Draw: <b>{s.word}</b></p>
      <DrawingCanvas className="w-full max-w-[46dvh] mx-auto" fillMode={fillMode} brush={{ color: eraser ? '#ffffff' : color, size }} />
      <div className="grid grid-cols-8 gap-1.5 px-1">{COLORS.map(c => (
        <button key={c} aria-label={`Color ${c}`} aria-pressed={!eraser && color === c} onClick={() => { setColor(c); setEraser(false); }}
          style={{ background: c }} className={`aspect-square rounded-full border-2 ${!eraser && color === c ? `${GLOW} scale-110` : 'border-white/25'}`} />))}</div>
      <div className="grid grid-cols-4 gap-2">
        {SIZES.map((z, i) => (
          <button key={z} aria-label={['Small', 'Medium', 'Large'][i] + ' brush'} aria-pressed={!fillMode && size === z}
            onClick={() => { setSize(z); setFillMode(false); }} className={tool(!fillMode && size === z)}>
            <span className="rounded-full bg-white" style={{ width: 6 + i * 7, height: 6 + i * 7 }} /></button>))}
        <button className={tool(fillMode)} onClick={() => { setFillMode(f => !f); setEraser(false); }}>Fill</button>
        <button className={tool(eraser)} onClick={() => { setEraser(e => !e); setFillMode(false); }}>Eraser</button>
        <button className={tool(false)} onClick={() => socket.emit('draw:undo')}>Undo</button>
        <button className={`${tool(false)} col-span-2`} onClick={() => socket.emit('draw:clear')}>Clear</button>
      </div>
    </div>);
  else body = (
    <div className="flex-1 min-h-0 flex flex-col gap-3 text-center">
      <div>
        <p className="text-white/70">{drawer?.name} is drawing. Watch the TV.</p>
        <p className="font-mono text-3xl whitespace-pre-wrap tracking-[.25em]">{s.blanks}</p>
      </div>
      <ul aria-label="Your guesses" className="flex-1 min-h-0 overflow-y-auto flex flex-col-reverse gap-1.5 items-center">
        {!mine.length && <li className="text-white/50 my-auto">Your guesses show up here.</li>}
        {[...mine].reverse().map((g, i) => (
          <li key={mine.length - i} className={`rounded-full px-4 py-1 border text-lg max-w-full truncate ${g.status === 'correct'
            ? 'bg-emerald-500 border-emerald-300' : g.status === 'close' ? 'bg-amber-400/20 border-amber-300 text-amber-200' : 'bg-white/10 border-white/15'}`}>
            {g.t}{g.status === 'close' && '  (close)'}</li>))}
      </ul>
      <div role="status" className="h-10 grid place-items-center">
        {toast && <span className={`px-4 py-1.5 rounded-full text-xl font-extrabold ${toast.kind === 'ok' ? 'bg-emerald-500 text-white' : 'bg-amber-400 text-black'}`}>{toast.text}</span>}
      </div>
      <div className="flex gap-2 justify-center">
        {REACTIONS.map(em => (
          <button key={em} type="button" onClick={() => socket.emit('react', { emoji: em })}
            className="w-10 h-10 rounded-full bg-white/10 border border-white/15 text-xl active:scale-90 transition">
            {em}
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
        <span className="flex items-center gap-2 min-w-0"><Avatar id={me?.avatar} className="w-9 h-9" /><span className="truncate">{me?.name}</span></span>
        <span className="shrink-0">{['DRAWING', 'WORD_SELECTION'].includes(s.phase) && `${secs}s  |  `}{me?.score} pts</span>
      </header>
      {body}
    </main>);
}
