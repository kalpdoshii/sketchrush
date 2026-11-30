import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import DrawingCanvas from './DrawingCanvas.jsx';
import Avatar, { CrownIcon, PencilIcon, CheckIcon } from './Avatar.jsx';
import { socket, useGame, useMsLeft, useOnConnect } from './socket.js';
import { isMuted, setMuted, unlockAudio, playTick, playPop, playStart, playCorrect, playReveal, playFanfare } from './sound.js';

const TOTAL = { WORD_SELECTION: 12, DRAWING: 60 };

export default function TVView() {
  const [s] = useGame();
  const [muted, setMuteUI] = useState(isMuted);
  const [reacts, setReacts] = useState([]);
  const prev = useRef({ phase: null, correct: 0, players: 0, sec: null });
  const ms = useMsLeft(s?.deadline);
  useOnConnect(() => socket.emit('tv:open', { code: sessionStorage.getItem('tvCode') },
    ({ code }) => sessionStorage.setItem('tvCode', code)), []);

  useEffect(() => {
    const onReact = r => {
      playPop();
      const left = 12 + Math.random() * 76;
      setReacts(list => [...list.slice(-14), { ...r, left }]);
      setTimeout(() => setReacts(list => list.filter(x => x.id !== r.id)), 2700);
    };
    socket.on('react', onReact);
    return () => socket.off('react', onReact);
  }, []);

  const secs = s ? Math.ceil(ms / 1000) : 0;
  useEffect(() => {
    if (!s) return;
    const p = prev.current;
    if (s.phase !== p.phase) {
      if (s.phase === 'DRAWING') playStart();
      else if (s.phase === 'TURN_REVEAL') playReveal(s.correct.length > 0);
      else if (s.phase === 'GAME_OVER') playFanfare();
    }
    if (s.phase === 'DRAWING' && s.correct.length > p.correct) playCorrect();
    if (s.phase === 'WAITING' && s.players.length > p.players) playPop();
    if (s.phase === 'DRAWING' && secs > 0 && secs <= 10 && secs !== p.sec) playTick();
    prev.current = { phase: s.phase, correct: s.correct.length, players: s.players.length, sec: secs };
  }, [s, secs]);

  if (!s) return <p className="p-10 text-3xl">Connecting to server…</p>;

  const total = TOTAL[s.phase];
  const pct = total ? Math.min(100, (ms / (total * 1000)) * 100) : 0;
  const urgent = s.phase === 'DRAWING' && secs <= 10;
  const byId = Object.fromEntries(s.players.map(p => [p.id, p]));
  const drawer = byId[s.drawerId];
  const url = `${window.location.origin}/play/${s.code}`;
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const lobby = s.phase === 'WAITING', over = s.phase === 'GAME_OVER';
  const toggleMute = () => { unlockAudio(); const next = !muted; setMuted(next); setMuteUI(next); };

  let stage;
  if (lobby) stage = (
    <div className="h-full flex items-center justify-center gap-[5vw]">
      <div className="bg-white p-[1.2vw] rounded-3xl"><QRCodeSVG value={url} className="w-[20vw] h-[20vw]" /></div>
      <div>
        <h1 className="text-[4.5vw] font-extrabold leading-none">SketchRush</h1>
        <p className="text-[9vw] leading-none font-extrabold tracking-widest text-orange-300">{s.code}</p>
        <p className="text-[1.6vw] break-all">{url}</p>
        <p className="text-[1.8vw] opacity-70">{s.players.length < 2 ? 'Scan to join. 2 players needed.' : 'The host can start the game.'}</p>
      </div>
    </div>);
  else if (over) stage = (
    <div className="h-full flex items-end justify-center gap-[2vw] pb-[1vw]">
      {[1, 0, 2].map(i => ranked[i] && (
        <div key={i} className="pop-in flex flex-col items-center w-[20%]">
          {i === 0 && <CrownIcon className="w-[4vw]" />}
          <Avatar id={ranked[i].avatar} className={i === 0 ? 'w-[9vw] h-[9vw]' : 'w-[7vw] h-[7vw]'} />
          <p className="text-[2.2vw] font-bold max-w-full truncate">{ranked[i].name}</p>
          <div className="w-full rounded-t-2xl bg-linear-to-b from-orange-400/70 to-rose-600/50 border border-white/20 grid place-content-center text-center text-[2.4vw] font-extrabold leading-tight"
            style={{ height: `${[14, 10.5, 7.5][i]}vw` }}>{['1st', '2nd', '3rd'][i]}<br />{ranked[i].score}</div>
        </div>))}
    </div>);
  else stage = (
    <div className="relative flex-1 min-h-0 h-full w-full flex items-center justify-center bg-black/30 p-2">
      <DrawingCanvas fit replay={s.phase === 'TURN_REVEAL'} />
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
                    <span className="w-[2.4vw] opacity-70">#{i + 1}</span>
                    <Avatar id={byId[c.id]?.avatar} className="w-[3vw] h-[3vw]" />
                    <b className="truncate max-w-[12vw]">{c.name}</b>
                    <span className="ml-auto pl-[1vw] text-emerald-300 font-extrabold">+{c.points}</span>
                  </div>))}
              </div>
              {!s.correct.length && <p className="text-[2.2vw]">Nobody guessed it.</p>}
              {drawer && (
                <div className="mt-[1vw] flex items-center gap-[.8vw] text-[1.9vw]">
                  <PencilIcon className="w-[2vw]" /><Avatar id={drawer.avatar} className="w-[3vw] h-[3vw]" />
                  <b>{drawer.name}</b><span className="pl-[1vw] text-orange-300 font-extrabold">+{s.drawerPoints}</span>
                </div>)}
            </>)}
        </div>)}
    </div>);

  return (
    <main className="h-screen w-screen overflow-hidden flex flex-col p-[1vw] gap-[1vw]">
      <header className="relative overflow-hidden shrink-0 rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 flex justify-between items-center px-[1.5vw] py-[.7vw] pb-[1.1vw] text-[1.7vw] font-bold">
        <span>{lobby || over ? 'SketchRush' : `Round ${s.round}/${s.rounds}  ·  Turn ${s.turn}/${s.turns}`}</span>
        <span className="font-mono whitespace-pre tracking-[.3em] text-[2.6vw]">{s.blanks}</span>
        <span className="flex items-center gap-[1.5vw]">
          {total > 0 && <b className={`text-[2.8vw] tabular-nums ${urgent ? 'text-red-400' : 'text-orange-300'}`}>{secs}s</b>}
          <span>Room {s.code}</span>
          <button type="button" onClick={toggleMute} aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[1.4vw] leading-none transition">
            {muted ? '🔇' : '🔊'}
          </button>
        </span>
        {total > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-[.55vw] bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={secs}>
            <div className={`h-full ${urgent ? 'bg-red-500 animate-pulse' : 'bg-linear-to-r from-orange-400 to-rose-500'}`} style={{ width: `${pct}%` }} />
          </div>)}
      </header>

      <div className="flex-1 min-h-0 flex gap-4 relative">
        <section className={`relative min-h-0 flex-1 flex items-center justify-center overflow-hidden rounded-2xl ${over ? 'w-full' : ''}`}>{stage}</section>
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-50">
          {reacts.map(r => (
            <div key={r.id} style={{ left: `${r.left}%` }}
              className="float-up absolute bottom-[14vh] flex items-center gap-1.5 rounded-full bg-black/60 border border-white/20 px-3 py-1 backdrop-blur-md shadow-lg">
              <span className="text-4xl leading-none">{r.emoji}</span>
              <span className="text-sm font-bold text-orange-200">{r.name}</span>
            </div>))}
        </div>
        {lobby && (
          <aside className="w-[30%] shrink-0 min-h-0 overflow-hidden rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 p-[1vw] flex flex-col">
            <h2 className="text-[1.8vw] font-extrabold mb-[.8vw]">Players Joined ({s.players.length}/10)</h2>
            {!s.players.length && <p className="text-[1.5vw] opacity-60">Scan the QR code to join.</p>}
            <div className="grid grid-cols-3 gap-[.7vw] content-start">
              {s.players.map(p => (
                <div key={p.id} className={`pop-in relative flex flex-col items-center rounded-2xl bg-white/10 border border-white/10 py-[.7vw] px-[.3vw] ${p.online ? '' : 'opacity-40'}`}>
                  <Avatar id={p.avatar} className="w-[5vw] h-[5vw]" />
                  {p.id === s.hostId && <CrownIcon className="absolute top-[.2vw] right-[.4vw] w-[1.8vw]" />}
                  <p className="text-[1.25vw] font-bold max-w-full truncate leading-tight mt-[.3vw]">{p.name}</p>
                </div>))}
            </div>
          </aside>)}
        {!lobby && !over && (
          <aside className="w-[30%] shrink-0 min-h-0 overflow-hidden rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 p-[1vw] flex flex-col justify-end gap-[.5vw] text-[1.4vw]">
            {!s.feed.length && <p className="opacity-60">Guesses appear here.</p>}
            {s.feed.map(f => f.ok ? (
              <div key={f.key} className="pop-in shrink-0 self-start max-w-full flex items-center gap-[.6vw] bg-emerald-500 text-white font-bold rounded-full pl-[.4vw] pr-[1.2vw] py-[.3vw]">
                <span className="grid place-items-center shrink-0 w-[2.2vw] h-[2.2vw] rounded-full bg-white/25"><CheckIcon className="w-[1.3vw]" /></span>
                <span className="truncate">{f.name} guessed the word!</span>
              </div>
            ) : (
              <div key={f.key} className="shrink-0 self-start max-w-full flex items-center gap-[.6vw] bg-black/40 border border-white/10 rounded-full pl-[.3vw] pr-[1.2vw] py-[.3vw]">
                <Avatar id={f.avatar} className="w-[2.2vw] h-[2.2vw]" />
                <span className="truncate"><b>{f.name}</b>  {f.text}</span>
              </div>))}
          </aside>)}
      </div>

      {!lobby && (
        <footer className="shrink-0 h-[min(15vh,8.4vw)] rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center gap-[.6vw] px-[.8vw]">
          {s.players.map(p => (
            <div key={p.id} className={`flex-1 min-w-0 max-w-[11vw] flex flex-col items-center text-center ${p.online ? '' : 'opacity-40'}`}>
              <div className="relative">
                <Avatar id={p.avatar} className={`w-[3.6vw] h-[3.6vw] ${p.id === s.drawerId ? 'ring-orange-400 shadow-[0_0_14px_rgba(251,146,60,.9)]' : ''}`} />
                {p.id === s.hostId && <CrownIcon className="absolute top-[-0.9vw] left-[-0.6vw] w-[1.7vw]" />}
                {p.id === s.drawerId && <span className="absolute bottom-[-0.2vw] right-[-0.6vw] grid place-items-center w-[1.7vw] h-[1.7vw] rounded-full bg-orange-500"><PencilIcon className="w-[1vw]" /></span>}
                {p.guessed && <span className="absolute top-[-0.3vw] right-[-0.6vw] grid place-items-center w-[1.7vw] h-[1.7vw] rounded-full bg-emerald-500 text-white"><CheckIcon className="w-[1vw]" /></span>}
              </div>
              <p className="text-[1.1vw] font-bold max-w-full truncate leading-tight mt-[.2vw]">{p.name}</p>
              <p className="text-[1.1vw] text-orange-300 font-extrabold leading-tight">{p.score}</p>
            </div>))}
        </footer>)}
    </main>
  );
}
