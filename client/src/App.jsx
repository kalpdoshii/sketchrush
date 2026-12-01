import { useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import TVView from './TVView.jsx';
import MobileController from './MobileController.jsx';
import { socket } from './socket.js';

function Home() {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
        <h1 className="mt-2 text-6xl font-extrabold">🎨 SketchRush</h1>
        <p className="mt-2 text-white/70">The drawing party game to play with your friends.</p>
      </div>
      <form onSubmit={quickPlay} className="mx-auto flex w-full max-w-md flex-col gap-3">
        <input className="field text-center" aria-label="Your nickname" placeholder="Enter your nickname" maxLength={14}
          value={name} onChange={e => setName(e.target.value)} />
        <button className="btn text-xl" disabled={!name.trim() || busy}>
          {busy ? 'Finding players…' : '⚡ Quick Play'}
        </button>
      </form>
      <a className="glass mx-auto w-full max-w-md p-3 font-extrabold" href="/tv">🏠 Create Private Room</a>
      <form onSubmit={joinRoom} className="mx-auto flex w-full max-w-md gap-2">
        <input className="field min-w-0 flex-1 text-center uppercase tracking-widest" aria-label="Room code"
          placeholder="Room code" maxLength={4} value={code}
          onChange={e => setCode(e.target.value.toUpperCase())} />
        <button className="glass px-4 font-extrabold disabled:opacity-40" disabled={code.length !== 4}>
          🔑 Join Room
        </button>
      </form>
      <p role="alert" className="min-h-6 text-amber-300">{error}</p>
      <Analytics />
    </main>
  );
}

export default function App() {
  const [, page, code] = location.pathname.split('/');
  if (page === 'tv') return <><TVView /><Analytics /></>;
  if (page === 'play') return <><MobileController initialCode={(code || '').toUpperCase()} /><Analytics /></>;
  return <Home />;
}
