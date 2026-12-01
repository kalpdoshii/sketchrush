import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import DrawingCanvas from './DrawingCanvas.jsx';
import Avatar, { CrownIcon, PencilIcon, CheckIcon } from './Avatar.jsx';
import { socket, useGame, useMsLeft, useOnConnect } from './socket.js';
import { isMuted, setMuted, unlockAudio, playTick, playPop, playStart, playCorrect, playReveal, playFanfare, isMusicMuted, setMusicMuted, startMusic, stopMusic, playDrumroll, playRimshot, playBuzzer, speak } from './sound.js';

const TOTAL = { WORD_SELECTION: 12, DRAWING: 60, ART_VOTE: 12, SPY_VOTE: 10, RELAY_DRAW: 35, RELAY_GUESS: 20, RELAY_REVEAL: 20 };

export default function TVView() {
  const [s] = useGame();
  const [muted, setMuteUI] = useState(isMuted);
  const [musicOff, setMusicUI] = useState(isMusicMuted);
  const [reacts, setReacts] = useState([]);
  const [lightningBy, setLightningBy] = useState('');
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [voiceOn, setVoiceOn] = useState(true);
  const [tvMode, setTvMode] = useState(() => localStorage.getItem('sketchrush_tv_mode') === 'true');
  const [roomActionMessage, setRoomActionMessage] = useState('');
  const [correctAnnouncement, setCorrectAnnouncement] = useState(null);
  const [showCelebration, setShowCelebration] = useState(true);
  const announcementCount = useRef(0);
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
    socket.on('react', onReact);
    socket.on('taunt', onTaunt);
    socket.on('lightning', onLightning);
    return () => { socket.off('react', onReact); socket.off('taunt', onTaunt); socket.off('lightning', onLightning); };
  }, []);

  const secs = s ? Math.ceil(ms / 1000) : 0;
  useEffect(() => {
    if (!s) return;
    const p = prev.current;
    if (s.phase !== p.phase) {
      if (s.phase === 'DRAWING') playStart();
      else if (s.phase === 'TURN_REVEAL') {
        playReveal(s.correct.length > 0);
        if (voiceOn && s.word) speak(`The word was ${s.word}`);
      }
      else if (s.phase === 'GAME_OVER') {
        setShowCelebration(true);
        playFanfare();
        const win = [...s.players].sort((a, b) => b.score - a.score)[0];
        if (voiceOn && win) speak(`${win.name} wins the game with ${win.score} points!`);
      }
    }
    if (s.phase === 'DRAWING' && s.correct.length > p.correct) playCorrect();
    if (s.phase === 'WAITING' && s.players.length > p.players) playPop();
    if (s.phase === 'DRAWING' && secs > 0 && secs <= 10 && secs !== p.sec) playTick();
    if (s.phase === 'DRAWING' || s.phase === 'ART_VOTE') startMusic(Boolean(s.blitz || (secs > 0 && secs <= 10)));
    else stopMusic();
    prev.current = { phase: s.phase, correct: s.correct.length, players: s.players.length, sec: secs };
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
  const lobby = s.phase === 'WAITING', over = s.phase === 'GAME_OVER', voting = s.phase === 'ART_VOTE', spyVote = s.phase === 'SPY_VOTE', relay = s.phase.startsWith('RELAY_');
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
    <div className="h-full w-full flex items-center justify-center gap-[2vw] px-[1.5vw]">
      <div className="w-[25%] shrink-0 flex flex-col items-center gap-[.6vw] text-center">
        <div className="bg-white p-[.8vw] rounded-3xl"><QRCodeSVG value={url} className="w-[12vw] h-[12vw]" /></div>
        <p className="text-[1.35vw] font-extrabold text-orange-200">📱 Scan to join with your phone</p>
        <p className="text-[1vw] text-white/65">No app installation required</p>
        <div className="flex flex-wrap justify-center gap-[.4vw]">
          <button type="button" onClick={() => copyRoomValue(s.code)} className="rounded-full border border-white/15 bg-white/10 px-[.8vw] py-[.35vw] text-[.9vw] font-bold">📋 Copy code</button>
          <button type="button" onClick={() => copyRoomValue(url)} className="rounded-full border border-white/15 bg-white/10 px-[.8vw] py-[.35vw] text-[.9vw] font-bold">🔗 Copy link</button>
          <button type="button" onClick={shareRoom} className="rounded-full border border-white/15 bg-white/10 px-[.8vw] py-[.35vw] text-[.9vw] font-bold">Share</button>
        </div>
        {roomActionMessage && <p role="status" className="text-[.85vw] text-emerald-200">{roomActionMessage}</p>}
      </div>
      <div className="w-[35%] min-w-0 text-center">
          <h1 className="text-[4vw] font-extrabold leading-none">SketchRush</h1>
          <p className="text-[6vw] leading-none font-extrabold tracking-widest text-orange-300">{s.code}</p>
          <p className="mt-[.5vw] text-[1.2vw]">{s.players.length < 2 ? 'Scan to join. 2 players needed.' : 'The host can start when everyone is ready.'}</p>
          {s.players.length < 2 && <p className="text-[1vw] text-white/60">Invite a friend to start the party.</p>}
      </div>
      <div className="w-[40%] shrink-0 flex flex-col gap-[.5vw] rounded-2xl bg-black/40 border border-white/15 p-[.8vw]">
        <span className="text-[1.1vw] font-extrabold text-emerald-300 text-center">🎨 Lobby Graffiti Wall</span>
        <span className="text-center text-[.95vw] text-white/70">{s.wallArtist ? `Latest doodle by ${s.wallArtist}` : 'Draw together while you wait'}</span>
        <div className="aspect-4/3 rounded-xl overflow-hidden bg-white">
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
      { idx: 1, label: '2nd', h: 'h-[12vw]', av: 'w-[7vw] h-[7vw]', ring: 'ring-slate-300/70', bar: 'from-slate-300/35 to-slate-600/25 border-slate-300/40 text-slate-100' },
      { idx: 0, label: '1st', h: 'h-[16vw]', av: 'w-[9.5vw] h-[9.5vw]', ring: 'ring-amber-300 shadow-[0_0_40px_rgba(251,191,36,.45)]', bar: 'from-amber-300/45 via-amber-500/30 to-orange-700/25 border-amber-300/60 text-amber-100' },
      { idx: 2, label: '3rd', h: 'h-[9vw]', av: 'w-[6.5vw] h-[6.5vw]', ring: 'ring-orange-400/70', bar: 'from-orange-400/35 to-rose-800/25 border-orange-400/45 text-orange-100' },
    ];
    const dots = ['#fbbf24', '#fb7185', '#34d399', '#60a5fa', '#c084fc', '#fb923c'];
    stage = (
      <div className="relative w-full h-full flex gap-[1.5vw] p-[1.5vw] items-stretch overflow-hidden rounded-2xl bg-black/25 border border-white/10">
        {showCelebration && <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {Array.from({ length: 18 }, (_, i) => (
            <span key={i} className="confetti absolute top-0 w-2.5 h-4 rounded-sm"
              style={{ left: `${(i * 5.7) % 100}%`, background: dots[i % dots.length], '--dur': `${3.8 + (i % 4) * 0.7}s`, '--delay': `${(i % 6) * -0.6}s` }} />
          ))}
        </div>}

        <div className="relative flex-1 min-w-0 flex flex-col items-center justify-between">
          <div className="text-center mt-[.5vw]">
            <h1 className="text-[3vw] font-extrabold tracking-tight leading-none bg-linear-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-transparent">
              Final Standings
            </h1>
            <div className="mt-[.3vw] flex items-center justify-center gap-2">
              <p className="text-[1.25vw] text-white/60">Rematch or change modes from the lobby</p>
              {showCelebration && <button type="button" onClick={() => setShowCelebration(false)}
                className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[.9vw] font-bold">Skip celebration →</button>}
            </div>
            {s.awards && (s.awards.fastest || s.awards.fav || s.awards.close || s.awards.mostAccurate || s.awards.mostWrong || s.awards.biggestComeback) && (
              <div className="flex flex-wrap justify-center gap-[.6vw] mt-[.6vw]">
                {s.awards.fastest && (
                  <span className="rounded-full bg-amber-400/15 border border-amber-300/30 px-[.9vw] py-[.25vw] text-[1.05vw] font-bold text-amber-200">
                    ⚡ Speed Demon: {s.awards.fastest.name} ({s.awards.fastest.secs}s)
                  </span>
                )}
                {s.awards.fav && (
                  <span className="rounded-full bg-rose-400/15 border border-rose-300/30 px-[.9vw] py-[.25vw] text-[1.05vw] font-bold text-rose-200">
                    🎨 Crowd Favorite: {s.awards.fav.name} ({s.awards.fav.count} reactions)
                  </span>
                )}
                {s.awards.close && (
                  <span className="rounded-full bg-sky-400/15 border border-sky-300/30 px-[.9vw] py-[.25vw] text-[1.05vw] font-bold text-sky-200">
                    🎯 Close Call: {s.awards.close.name} ({s.awards.close.count}x)
                  </span>
                )}
                {s.crowdWinner && (
                  <span className="rounded-full bg-purple-400/15 border border-purple-300/30 px-[.9vw] py-[.25vw] text-[1.05vw] font-bold text-purple-200">
                    🗳️ Crowd Choice: {s.crowdWinner.drawer} (+150)
                  </span>
                )}
              </div>
            )}
            {s.teamMode && (
              <p className="text-[1.4vw] font-extrabold mt-[.5vw]">
                {blazeScore === frostScore ? '⚔️ Team Tie!' : blazeScore > frostScore ? `🔥 Team Blaze Wins (${blazeScore} - ${frostScore})` : `❄️ Team Frost Wins (${frostScore} - ${blazeScore})`}
              </p>
            )}
          </div>

          <div className="w-full max-w-[52vw] flex items-end justify-center gap-[2vw] pb-[.5vw]">
            {podium.map(({ idx, label, h, av, ring, bar }) => ranked[idx] && (
              <div key={idx} className="pop-in flex-1 min-w-0 flex flex-col items-center">
                {idx === 0 && <CrownIcon className="w-[4.2vw] mb-[-0.4vw] drop-shadow-[0_4px_12px_rgba(251,191,36,.6)]" />}
                <div className={`rounded-full p-[.25vw] ${idx === 0 ? 'bg-amber-400/20' : ''}`}>
                  <Avatar id={ranked[idx].avatar} className={`${av} ${ring}`} />
                </div>
                <p className="text-[1.9vw] font-extrabold max-w-full truncate px-2 mt-[.5vw]">{ranked[idx].name}</p>
                <div className={`w-full ${h} mt-[.4vw] rounded-t-3xl bg-linear-to-b ${bar} border backdrop-blur-md flex flex-col items-center justify-center text-center shadow-xl`}>
                  <span className="text-[1.5vw] uppercase tracking-widest opacity-80 font-bold">{label}</span>
                  <span className="text-[2.8vw] font-extrabold leading-none mt-[.2vw] tabular-nums">{ranked[idx].score}</span>
                  <span className="text-[1vw] opacity-65">pts</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className="relative w-[30%] shrink-0 min-h-0 flex flex-col gap-[1vw]">
          {s.bestTurn && (
            <div className="rounded-2xl bg-black/45 border border-white/15 p-[1vw] flex flex-col gap-[.5vw] shrink-0">
              <div className="flex items-center justify-between text-[1.15vw]">
                <span className="font-extrabold text-orange-300">🎨 Drawing of the Match</span>
                <span className="text-white/60 truncate ml-2">by {s.bestTurn.drawer}</span>
              </div>
              <div className="w-full aspect-4/3 flex items-center justify-center rounded-xl overflow-hidden bg-white">
                <DrawingCanvas fit theme={s.bestTurn.theme} strokes={s.bestTurn.strokes} />
              </div>
              <p className="text-center text-[1.4vw] font-extrabold text-white tracking-wide">“{s.bestTurn.word}”</p>
            </div>
          )}

          <div className="flex-1 min-h-0 rounded-2xl bg-black/45 border border-white/15 p-[1vw] flex flex-col overflow-hidden">
            <h2 className="text-[1.3vw] font-extrabold text-white/80 mb-[.5vw] shrink-0">Leaderboard</h2>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-[.45vw]">
              {ranked.map((p, i) => (
                <div key={p.id}>
                  <div className={`flex items-center gap-[.6vw] rounded-xl px-[.7vw] py-[.35vw] text-[1.2vw] ${i === 0 ? 'bg-amber-400/15 border border-amber-300/30' : 'bg-white/5'}`}>
                    <span className="w-[1.8vw] font-extrabold text-white/60">#{i + 1}</span>
                    <Avatar id={p.avatar} className="w-[2.2vw] h-[2.2vw] shrink-0" />
                    <span className="font-bold truncate flex-1">{p.name}</span>
                    <span className="font-extrabold text-orange-300 tabular-nums">{p.score}</span>
                    {p.isBot && <span className="rounded-full bg-sky-500/20 px-1.5 py-0.5 text-[.8vw] font-extrabold text-sky-200">BOT</span>}
                  </div>
                  {s.scoreBreakdown?.[p.id] && (
                    <p className="ml-[3.8vw] text-[.85vw] text-white/55">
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
    <div className="relative flex-1 min-h-0 h-full w-full flex items-center justify-center bg-black/30 p-2">
      <DrawingCanvas fit theme={s.theme} fog={Boolean(s.fogMode && s.phase === 'DRAWING')} replay={s.phase === 'TURN_REVEAL'} replaySpeed={replaySpeed} />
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
    <main className={`h-screen w-screen overflow-hidden flex flex-col p-[1vw] gap-[1vw] ${tvMode ? 'tv-display-mode' : ''}`}>
      <header className="relative overflow-hidden shrink-0 rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 flex justify-between items-center px-[1.5vw] py-[.7vw] pb-[1.1vw] text-[1.7vw] font-bold">
        <span className="flex items-center gap-[1vw]">
          {lobby || over ? 'SketchRush' : `Round ${s.round}/${s.rounds}  ·  Turn ${s.turn}/${s.turns}`}
          {!lobby && !over && s.noBlanksMode && (
            <span className="rounded-full bg-purple-500/80 px-[.7vw] py-[.15vw] text-[1.05vw] font-extrabold">
              🙈 NO BLANKS
            </span>
          )}
          {!lobby && !over && s.suddenDeath && (
            <span className="rounded-full bg-linear-to-r from-amber-400 to-red-600 px-[.8vw] py-[.15vw] text-[1.15vw] font-extrabold animate-pulse">
              ⚡ SUDDEN DEATH
            </span>
          )}
          {!lobby && !over && !s.suddenDeath && s.blitz && (
            <span className="rounded-full bg-linear-to-r from-orange-500 to-rose-600 px-[.8vw] py-[.15vw] text-[1.15vw] font-extrabold animate-pulse">
              🔥 2X BLITZ
            </span>
          )}
        </span>
        <span className="font-mono whitespace-pre tracking-[.3em] text-[2.6vw]">{s.blanks}</span>
        <span className="flex items-center gap-[1.5vw]">
          {total > 0 && <b className={`text-[2.8vw] tabular-nums ${urgent ? 'text-red-400' : 'text-orange-300'}`}>{secs}s</b>}
          {s.spectatorCount > 0 && <span className="text-[1.2vw] text-amber-200">🍿{s.spectatorCount}</span>}
          <span>Room {s.code}</span>
          <button type="button" onClick={toggleTvMode} aria-pressed={tvMode} aria-label="Toggle TV display mode"
            className="rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[1.2vw] leading-none transition">
            {tvMode ? '📺 TV Mode On' : '📺 TV Mode'}
          </button>
          {!tvMode && <button type="button" onClick={() => setVoiceOn(v => !v)} aria-label="Toggle voice announcer"
            className="rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[1.4vw] leading-none transition">
            {voiceOn ? '🎙️' : '🎙️̸'}
          </button>}
          {!tvMode && <button type="button" onClick={toggleFull} aria-label="Toggle fullscreen"
            className="rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[1.4vw] leading-none transition">
            ⛶
          </button>}
          {!tvMode && <button type="button" onClick={toggleMusic} aria-label={musicOff ? 'Unmute music' : 'Mute music'}
            className="rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[1.4vw] leading-none transition">
            {musicOff ? '🎵̸' : '🎵'}
          </button>}
          {!tvMode && <button type="button" onClick={toggleMute} aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[1.4vw] leading-none transition">
            {muted ? '🔇' : '🔊'}
          </button>}
        </span>
        {total > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-[.55vw] bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={secs}>
            <div className={`h-full ${urgent ? 'bg-red-500 animate-pulse' : 'bg-linear-to-r from-orange-400 to-rose-500'}`} style={{ width: `${pct}%` }} />
          </div>)}
      </header>

      {s.teamMode && !lobby && !over && (
        <div className="shrink-0 flex items-center gap-[1vw] px-[1vw] text-[1.1vw] font-extrabold">
          <span className="text-orange-300">🔥 Blaze {blazeScore}</span>
          <div className="flex-1 h-[.7vw] rounded-full bg-sky-500/40 overflow-hidden flex">
            <div className="h-full bg-linear-to-r from-orange-400 to-rose-500 transition-all duration-300"
              style={{ width: `${blazeScore + frostScore === 0 ? 50 : (blazeScore / (blazeScore + frostScore)) * 100}%` }} />
          </div>
          <span className="text-sky-300">{frostScore} Frost ❄️</span>
        </div>
      )}

      <div className="flex-1 min-h-0 flex gap-4 relative">
        <section className={`relative min-h-0 flex-1 flex items-center justify-center overflow-hidden rounded-2xl ${over || voting || relay || spyVote || tvMode ? 'w-full' : ''}`}>{stage}</section>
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
            <h2 className="text-[1.8vw] font-extrabold mb-[.8vw]">Players Joined ({s.players.length}/{s.maxPlayers})</h2>
            {!s.players.length && <p className="text-[1.5vw] opacity-60">Scan the QR code to join.</p>}
            <div className="grid grid-cols-3 gap-[.7vw] content-start">
              {s.players.map(p => (
                <div key={p.id} className={`pop-in relative flex flex-col items-center rounded-2xl bg-white/10 border border-white/10 py-[.7vw] px-[.3vw] ${p.online ? '' : 'opacity-40'}`}>
                  <Avatar id={p.avatar} className="w-[5vw] h-[5vw]" />
                  {p.mood && <span className="absolute top-[.2vw] left-[.4vw] text-[1.5vw] leading-none">{p.mood}</span>}
                  {p.id === s.hostId && <CrownIcon className="absolute top-[.2vw] right-[.4vw] w-[1.8vw]" />}
                  <p className="text-[1.25vw] font-bold max-w-full truncate leading-tight mt-[.3vw]">{p.name}</p>
                  <span className={`text-[.9vw] font-extrabold ${!p.online ? 'text-white/40' : p.ready || p.isBot ? 'text-emerald-300' : 'text-amber-200'}`}>
                    {!p.online ? 'Offline' : p.ready || p.isBot ? '✓ Ready' : '⌛ Waiting'}
                  </span>
                  {p.wins > 0 && <span className="text-[.9vw] font-extrabold text-amber-300">🏆 {p.wins}</span>}
                </div>))}
              {Array.from({ length: Math.max(0, s.maxPlayers - s.players.length) }, (_, i) => (
                <div key={`open-${i}`} className="animate-pulse flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 py-[.7vw] px-[.3vw] text-[.9vw] text-white/35">
                  <span className="grid h-[5vw] w-[5vw] place-items-center rounded-full bg-white/5 text-[2vw]">+</span>
                  <span className="mt-[.3vw]">Open seat</span>
                </div>))}
            </div>
          </aside>)}
        {!tvMode && !lobby && !over && !voting && !relay && !spyVote && (
          <aside className="w-[30%] shrink-0 min-h-0 overflow-hidden rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 p-[1vw] flex flex-col justify-end gap-[.5vw] text-[1.4vw]">
            {!s.feed.length && <p className="opacity-60">Guesses appear here.</p>}
            {s.feed.map(f => f.ok ? (
              <div key={f.key} className="pop-in shrink-0 self-start max-w-full flex items-center gap-[.6vw] bg-emerald-500 text-white font-bold rounded-full pl-[.4vw] pr-[1.2vw] py-[.3vw]">
                <span className="grid place-items-center shrink-0 w-[2.2vw] h-[2.2vw] rounded-full bg-white/25"><CheckIcon className="w-[1.3vw]" /></span>
                <span className="truncate">{f.fastest ? '⚡ ' : '🎉 '}{f.name} guessed it! +{f.points}</span>
              </div>
            ) : (
              <div key={f.key} className="shrink-0 self-start max-w-full flex items-center gap-[.6vw] bg-black/40 border border-white/10 rounded-full pl-[.3vw] pr-[1.2vw] py-[.3vw]">
                <Avatar id={f.avatar} className="w-[2.2vw] h-[2.2vw]" />
                <span className="truncate"><b>{f.name}</b>  {f.text}</span>
              </div>))}
          </aside>)}
      </div>

      {!lobby && !over && !voting && !relay && !spyVote && (
        <footer className="shrink-0 h-[min(15vh,8.4vw)] rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center gap-[.6vw] px-[.8vw]">
          {s.players.map(p => (
            <div key={p.id} className={`flex-1 min-w-0 max-w-[11vw] flex flex-col items-center text-center ${p.online ? '' : 'opacity-40'}`}>
              <div className="relative">
                <Avatar id={p.avatar} className={`w-[3.6vw] h-[3.6vw] ${p.id === s.drawerId || p.id === s.coDrawerId ? 'ring-orange-400 shadow-[0_0_14px_rgba(251,146,60,.9)]' : p.id === leaderId ? 'ring-amber-300 shadow-[0_0_16px_rgba(251,191,36,.75)]' : ''}`} />
                {p.id === leaderId && <span className="absolute -top-[1.1vw] left-1/2 -translate-x-1/2 text-[1.1vw] leading-none">👑</span>}
                {p.id === s.hostId && <CrownIcon className="absolute top-[-0.9vw] left-[-0.6vw] w-[1.7vw]" />}
                {(p.id === s.drawerId || p.id === s.coDrawerId) && <span className="absolute bottom-[-0.2vw] right-[-0.6vw] grid place-items-center w-[1.7vw] h-[1.7vw] rounded-full bg-orange-500"><PencilIcon className="w-[1vw]" /></span>}
                {p.guessed && <span className="absolute top-[-0.3vw] right-[-0.6vw] grid place-items-center w-[1.7vw] h-[1.7vw] rounded-full bg-emerald-500 text-white"><CheckIcon className="w-[1vw]" /></span>}
                {p.streak >= 2 && <span className="absolute bottom-[-0.3vw] left-[-0.7vw] rounded-full bg-rose-500 px-[.35vw] text-[.85vw] font-extrabold leading-tight">🔥{p.streak}</span>}
                {p.bet && !p.guessed && <span className="absolute -top-[.3vw] -left-[.7vw] text-[1.1vw] leading-none">🎯</span>}
                {p.mood && !p.bet && <span className="absolute -top-[.4vw] -left-[.7vw] text-[1.2vw] leading-none">{p.mood}</span>}
              </div>
              <p className="text-[1.1vw] font-bold max-w-full truncate leading-tight mt-[.2vw]">{p.name}</p>
              <p className="text-[1.1vw] text-orange-300 font-extrabold leading-tight">{p.score}{p.wins > 0 ? ` · 🏆${p.wins}` : ''}</p>
            </div>))}
        </footer>)}
    </main>
  );
}
