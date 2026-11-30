import { Analytics } from '@vercel/analytics/react';
import TVView from './TVView.jsx';
import MobileController from './MobileController.jsx';
export default function App() {
  const [, page, code] = location.pathname.split('/');
  if (page === 'tv') return <><TVView /><Analytics /></>;
  if (page === 'play') return <><MobileController initialCode={(code || '').toUpperCase()} /><Analytics /></>;
  return (
    <main className="h-dvh grid place-content-center gap-4 text-center">
      <h1 className="text-6xl font-extrabold">SketchRush</h1>
      <a className="btn" href="/tv">Open the TV screen</a>
      <a className="glass p-3" href="/play">Join as a player</a>
      <Analytics />
    </main>
  );
}
