import { lazy, Suspense, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { Home as HomeIcon, KeyRound, Palette, Zap } from 'lucide-react';
import { socket } from './socket.js';

const TVView = lazy(() => import('./TVView.jsx'));
const MobileController = lazy(() => import('./MobileController.jsx'));

function Home() {
  const [name, setName] = useState(() => {
    try { return localStorage.getItem('sketchrush_name') || ''; }
    catch { return ''; }
  });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showHowToPlay, setShowHowToPlay] = useState(false);

  const quickPlay = e => {
    e.preventDefault();
    setError('');
    setBusy(true);
    socket.emit('quick:join', { name }, result => {
      setBusy(false);
      if (result.error) return setError(result.error);
      sessionStorage.setItem('player', JSON.stringify({ code: result.code, playerId: result.playerId }));
      window.location.assign(`/play/${result.code}`);
    });
  };

  const joinRoom = e => {
    e.preventDefault();
    if (code.length === 4) window.location.assign(`/play/${code}`);
  };

  return (
    <main className="min-h-dvh grid place-content-center gap-5 p-5 text-center">
      <div>
        <p className="text-sm font-extrabold uppercase tracking-[.25em] text-orange-200">Draw it. Guess it. Laugh about it.</p>
        <h1 className="mt-4 flex items-center justify-center gap-3 text-5xl font-extrabold">
          <Palette className="h-10 w-10 text-orange-400" aria-hidden="true" />
          <span className="bg-linear-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-transparent">SketchRush</span>
        </h1>
        <p className="mt-2 text-white/70">The drawing party game to play with your friends.</p>
      </div>
      <form onSubmit={quickPlay} className="mx-auto flex w-full max-w-md flex-col gap-3">
        <input className="field text-center" aria-label="Your nickname" placeholder="Enter your nickname" maxLength={14}
          value={name} onChange={e => {
            const value = e.target.value;
            setName(value);
            try { localStorage.setItem('sketchrush_name', value); } catch {}
          }} />
        <button className="btn flex items-center justify-center gap-2 text-xl" disabled={!name.trim() || busy}>
          <Zap className="h-5 w-5" aria-hidden="true" />
          {busy ? 'Finding players…' : 'Quick Play'}
        </button>
      </form>
      <a className="glass mx-auto flex w-full max-w-md items-center justify-center gap-2 p-3 font-extrabold hover:bg-white/12 transition" href="/tv">
        <HomeIcon className="h-5 w-5 text-orange-300" aria-hidden="true" />
        Create Private Room
      </a>
      <form onSubmit={joinRoom} className="mx-auto flex w-full max-w-md gap-2">
        <input className="field min-w-0 flex-1 text-center uppercase tracking-widest" aria-label="Room code"
          placeholder="Room code" maxLength={4} value={code}
          onChange={e => setCode(e.target.value.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase())} />
        <button className="glass flex items-center gap-2 px-4 font-extrabold disabled:opacity-40" disabled={code.length !== 4}>
          <KeyRound className="h-4 w-4 text-orange-300" aria-hidden="true" />
          Join Room
        </button>
      </form>
      <button type="button" onClick={() => setShowHowToPlay(open => !open)}
        className="mx-auto text-sm font-bold text-orange-200 underline underline-offset-4">
        {showHowToPlay ? 'Hide how to play ↑' : 'How to play →'}
      </button>
      {showHowToPlay && (
        <ol className="mx-auto grid w-full max-w-md gap-2 text-left sm:grid-cols-3">
          {[
            ['1', 'Join a room', 'Quick Play or invite your friends.'],
            ['2', 'Draw the word', 'Take turns making a sketch.'],
            ['3', 'Guess and score', 'Guess fast to earn more points!'],
          ].map(([step, title, description]) => (
            <li key={step} className="glass p-3">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-orange-400/20 font-extrabold text-orange-200">{step}</span>
              <h2 className="mt-2 font-extrabold">{title}</h2>
              <p className="text-sm text-white/65">{description}</p>
            </li>
          ))}
        </ol>
      )}
      <p role="alert" className="min-h-6 text-amber-300">{error}</p>
      <Analytics />
    </main>
  );
}

export default function App() {
  const [, page, code] = location.pathname.split('/');
  const fallback = <main className="grid min-h-dvh place-items-center text-xl font-bold text-orange-200">Loading SketchRush…</main>;
  if (page === 'tv') return <Suspense fallback={fallback}><TVView /><Analytics /></Suspense>;
  if (page === 'play') return <Suspense fallback={fallback}><MobileController initialCode={(code || '').toUpperCase()} /><Analytics /></Suspense>;
  return <Home />;
}
