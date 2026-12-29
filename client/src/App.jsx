import { lazy, Suspense, useEffect, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { Calendar, Compass, Home as HomeIcon, KeyRound, Palette, Sparkles, Trophy, Users, Zap } from 'lucide-react';
import { socket } from './socket.js';
import { Badge, Button, Card, Toast } from './components/ui.jsx';

const TVView = lazy(() => import('./TVView.jsx'));
const MobileController = lazy(() => import('./MobileController.jsx'));
const PlayerHub = lazy(() => import('./components/PlayerHub.jsx'));
const ChaseApp = lazy(() => import('./chase/ChaseApp.jsx'));
const ChaseDisplay = lazy(() => import('./chase/ChaseDisplay.jsx'));
const PartyApp = lazy(() => import('./party/PartyApp.jsx'));
const PartyDisplay = lazy(() => import('./party/PartyDisplay.jsx'));
const PartyController = lazy(() => import('./party/PartyController.jsx'));

const MODES = [
  ['Classic', 'Draw & guess'],
  ['Speed', '25s rush'],
  ['Copycat', 'Match the sketch'],
  ['Blind', 'No preview'],
  ['Royale', 'Elimination'],
  ['Relay', 'Pass & draw'],
];

const API_BASE = import.meta.env.VITE_USE_API_PROXY === 'true'
  ? '/api'
  : `${import.meta.env.VITE_SERVER_URL ? import.meta.env.VITE_SERVER_URL.replace(/\/$/, '') : ''}/api`;

function Home() {
  const [name, setName] = useState(() => {
    try { return localStorage.getItem('sketchrush_name') || ''; }
    catch { return ''; }
  });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [daily, setDaily] = useState(null);

  useEffect(() => {
    fetch(`${API_BASE}/daily`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.daily) setDaily(d.daily); })
      .catch(() => {});
  }, []);

  const quickPlay = e => {
    e.preventDefault();
    setError('');
    setBusy(true);
    socket.emit('quick:join', { name }, result => {
      setBusy(false);
      if (result.error) return setError(result.error);
      sessionStorage.setItem('player', JSON.stringify({ code: result.code, playerId: result.playerId, sessionToken: result.sessionToken }));
      window.location.assign(`/play/${result.code}`);
    });
  };

  const joinRoom = e => {
    e.preventDefault();
    if (code.length === 4) window.location.assign(`/play/${code}`);
  };

  return (
    <main className="min-h-dvh safe-bottom flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg space-y-4 text-center">
        <header className="space-y-2">
          <Badge tone="amber" className="mx-auto">
            <Sparkles className="h-3 w-3" aria-hidden="true" /> SketchRush 2.0
          </Badge>
          <h1 className="flex items-center justify-center gap-3 text-5xl sm:text-6xl font-extrabold tracking-tight">
            <span className="grid h-13 w-13 place-items-center rounded-2xl bg-linear-to-br from-orange-400 to-rose-500 shadow-[0_8px_24px_-4px_rgba(249,115,22,0.55)]">
              <Palette className="h-8 w-8 text-white" aria-hidden="true" />
            </span>
            <span className="bg-linear-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-transparent">
              SketchRush
            </span>
          </h1>
          <p className="text-sm sm:text-base font-bold text-white/70">
            Draw it. Guess it. Outscore your friends on TV and mobile.
          </p>
        </header>

        <Card className="p-4 sm:p-5 space-y-3">
          <form onSubmit={quickPlay} className="flex flex-col gap-3">
            <input
              id="lobby-nickname"
              name="nickname"
              autoComplete="nickname"
              className="field text-center font-bold"
              aria-label="Your nickname"
              placeholder="Enter your nickname"
              maxLength={14}
              value={name}
              onChange={e => {
                const value = e.target.value;
                setName(value);
                try { localStorage.setItem('sketchrush_name', value); } catch {}
              }}
            />
            <Button type="submit" className="flex items-center justify-center gap-2 text-xl py-3" disabled={!name.trim() || busy}>
              <Zap className="h-5 w-5" aria-hidden="true" />
              {busy ? 'Finding players…' : 'Quick Play'}
            </Button>
          </form>

          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-white/40 py-0.5">
            <span className="h-px flex-1 bg-white/10" />
            <span>or join a room</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={joinRoom} className="flex gap-2">
            <input
              id="lobby-room-code"
              name="roomCode"
              autoComplete="off"
              className="field min-w-0 flex-1 text-center uppercase tracking-[0.22em] font-extrabold tabular-nums"
              aria-label="Room code"
              placeholder="CODE"
              maxLength={4}
              value={code}
              onChange={e => setCode(e.target.value.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase())}
            />
            <Button type="submit" variant="secondary" className="flex items-center gap-1.5 px-4" disabled={code.length !== 4}>
              <KeyRound className="h-4 w-4 text-orange-300" aria-hidden="true" />
              Join
            </Button>
          </form>
        </Card>

        <div className="grid grid-cols-2 gap-2.5">
          <a href="/tv" className="glass card-hover flex flex-col items-center gap-1 p-3.5 text-center">
            <HomeIcon className="h-5 w-5 text-orange-300" aria-hidden="true" />
            <span className="text-sm font-extrabold">Create Private Room</span>
            <span className="text-[11px] text-white/55">Host on TV / desktop</span>
          </a>
          <a href="/hub" className="glass card-hover flex flex-col items-center gap-1 p-3.5 text-center">
            <Trophy className="h-5 w-5 text-indigo-300" aria-hidden="true" />
            <span className="text-sm font-extrabold">Player Hub</span>
            <span className="text-[11px] text-white/55 inline-flex items-center gap-1">
              <Users className="h-3 w-3" aria-hidden="true" /> Profile &amp; rankings
            </span>
          </a>
        </div>

        <a
          href="/party"
          className="glass card-hover flex items-center justify-between gap-3 px-4 py-3 text-left border-indigo-300/30"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-400/20 text-indigo-200">
              <Users className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-indigo-100">Unified Party Lobby</p>
              <p className="text-xs text-white/65 truncate">Create once · Switch between SketchRush &amp; CHASE INDIA</p>
            </div>
          </div>
          <Badge tone="indigo">Open →</Badge>
        </a>

        <a
          href="/chase"
          className="glass card-hover flex items-center justify-between gap-3 px-4 py-3 text-left border-teal-300/30"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-teal-400/20 text-teal-200">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-teal-100">CHASE INDIA — Ahmedabad Edition</p>
              <p className="text-xs text-white/65 truncate">3–8 players · Hidden-movement detective game</p>
            </div>
          </div>
          <Badge tone="emerald">Play →</Badge>
        </a>

        {daily && (
          <a
            href="/hub"
            className="glass card-hover flex items-center justify-between gap-3 px-4 py-2.5 text-left border-amber-300/25"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-400/20 text-amber-200">
                <Calendar className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-amber-200 uppercase tracking-wide">Daily Challenge · {daily.date}</p>
                <p className="text-xs text-white/70 truncate">Claim your daily UTC XP reward in Player Hub</p>
              </div>
            </div>
            <Badge tone="amber">+75 XP</Badge>
          </a>
        )}

        <section aria-label="Available game modes" className="flex flex-wrap justify-center gap-1.5 pt-1">
          {MODES.map(([label, desc]) => (
            <span
              key={label}
              title={desc}
              className="rounded-full border border-white/12 bg-white/6 px-2.5 py-1 text-[11px] font-bold text-white/75"
            >
              {label}
            </span>
          ))}
        </section>

        <button
          type="button"
          onClick={() => setShowHowToPlay(open => !open)}
          aria-expanded={showHowToPlay}
          className="mx-auto text-sm font-bold text-orange-200 hover:text-orange-100 underline underline-offset-4"
        >
          {showHowToPlay ? 'Hide how to play ↑' : 'How to play →'}
        </button>

        {showHowToPlay && (
          <ol className="grid gap-2 text-left sm:grid-cols-3 pop-in">
            {[
              ['1', 'Join a room', 'Quick Play or host a private TV lobby.'],
              ['2', 'Draw the word', 'Take turns sketching with rich brushes.'],
              ['3', 'Guess & rank', 'Guess fast, keep streaks, earn XP.'],
            ].map(([step, title, description]) => (
              <li key={step} className="glass p-3">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-orange-400/20 text-xs font-extrabold text-orange-200">
                  {step}
                </span>
                <h2 className="mt-2 text-sm font-extrabold">{title}</h2>
                <p className="text-xs text-white/65">{description}</p>
              </li>
            ))}
          </ol>
        )}

        <Toast error={error} onDismiss={() => setError('')} />
      </div>
      <Analytics />
    </main>
  );
}

export default function App() {
  const [, page, code, subCode] = location.pathname.split('/');
  const fallback = (
    <main className="grid min-h-dvh place-items-center text-xl font-bold text-orange-200" role="status">
      Loading SketchRush…
    </main>
  );
  if (page === 'tv') return <Suspense fallback={fallback}><TVView initialCode={(code || '').toUpperCase()} /><Analytics /></Suspense>;
  if (page === 'play') return <Suspense fallback={fallback}><MobileController initialCode={(code || '').toUpperCase()} /><Analytics /></Suspense>;
  if (page === 'hub') return <Suspense fallback={fallback}><PlayerHub /><Analytics /></Suspense>;
  if (page === 'party' && code === 'display') {
    return <Suspense fallback={fallback}><PartyDisplay code={(subCode || '').toUpperCase()} /><Analytics /></Suspense>;
  }
  if (page === 'party' && code === 'controller') {
    return <Suspense fallback={fallback}><PartyController code={(subCode || '').toUpperCase()} /><Analytics /></Suspense>;
  }
  if (page === 'party') return <Suspense fallback={fallback}><PartyApp initialCode={(code || '').toUpperCase()} /><Analytics /></Suspense>;
  if (page === 'chase' && code === 'display') {
    return <Suspense fallback={fallback}><ChaseDisplay code={(subCode || '').toUpperCase()} /><Analytics /></Suspense>;
  }
  if (page === 'chase' && code === 'join') {
    return <Suspense fallback={fallback}><ChaseApp initialCode={(subCode || '').toUpperCase()} /><Analytics /></Suspense>;
  }
  if (page === 'chase') return <Suspense fallback={fallback}><ChaseApp initialCode={(code || '').toUpperCase()} /><Analytics /></Suspense>;
  return <Home />;
}
