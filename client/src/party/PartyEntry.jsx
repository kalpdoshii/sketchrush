import { useState } from 'react';
import { ArrowLeft, KeyRound, Plus, Sparkles, Wifi, WifiOff } from 'lucide-react';
import Avatar from '../Avatar.jsx';
import { Badge, Button, Card, Toast } from '../components/ui.jsx';

const AVATAR_CHOICES = [0, 1, 2, 3, 4, 5, 6, 7];

const MAX_NAME_LENGTH = 14;

function normalizeName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH);
}

export default function PartyEntry({
  initialCode = '',
  connected,
  busy,
  error,
  closedNotice,
  onDismissError,
  onCreate,
  onJoin,
}) {
  const [name, setName] = useState(() => {
    try { return localStorage.getItem('sketchrush_name') || ''; }
    catch { return ''; }
  });
  const [avatar, setAvatar] = useState(0);
  const [code, setCode] = useState(() => initialCode.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase());

  const persistName = value => {
    setName(value);
    try { localStorage.setItem('sketchrush_name', value); } catch {}
  };

  const handleCreate = e => {
    e.preventDefault();
    const cleaned = normalizeName(name);
    if (!cleaned || busy || !connected) return;
    onCreate(cleaned, avatar);
  };

  const handleJoin = e => {
    e.preventDefault();
    const cleaned = normalizeName(name);
    if (!cleaned || code.length !== 4 || busy || !connected) return;
    onJoin(code, cleaned, avatar);
  };

  return (
    <main className="min-h-dvh safe-bottom flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg space-y-4">
        <div className="flex items-center justify-between gap-2">
          <a href="/" className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-white/75 hover:bg-white/10 hover:text-white transition">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Home
          </a>
          <Badge tone={connected ? 'emerald' : 'amber'}>
            {connected ? <Wifi className="h-3 w-3" aria-hidden="true" /> : <WifiOff className="h-3 w-3" aria-hidden="true" />}
            {connected ? 'Connected' : 'Connecting…'}
          </Badge>
        </div>

        <header className="text-center space-y-1.5">
          <Badge tone="indigo" className="mx-auto">
            <Sparkles className="h-3 w-3" aria-hidden="true" /> Unified Party
          </Badge>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Party Lobby</h1>
          <p className="text-sm font-bold text-white/65">
            Gather once. Pick games together with SketchRush &amp; CHASE INDIA.
          </p>
        </header>

        {closedNotice && (
          <Toast message={closedNotice.reason === 'host_closed' ? 'The host closed the party.' : 'The party was closed.'} />
        )}

        <Card className="p-4 sm:p-5 space-y-4">
          <div className="space-y-2">
            <label htmlFor="party-name" className="block text-xs font-extrabold uppercase tracking-wider text-white/60">
              Your Name
            </label>
            <input
              id="party-name"
              name="partyName"
              autoComplete="nickname"
              className="field text-center font-bold"
              placeholder="Enter your display name"
              maxLength={MAX_NAME_LENGTH}
              value={name}
              onChange={e => persistName(e.target.value.slice(0, MAX_NAME_LENGTH))}
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-white/60">Choose Avatar</p>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2" role="radiogroup" aria-label="Choose avatar">
              {AVATAR_CHOICES.map(idx => (
                <button
                  key={idx}
                  type="button"
                  role="radio"
                  aria-checked={avatar === idx}
                  aria-label={`Avatar ${idx + 1}`}
                  onClick={() => setAvatar(idx)}
                  className={`grid place-items-center rounded-2xl border p-1.5 transition active:scale-95 ${
                    avatar === idx
                      ? 'border-orange-300 bg-orange-400/20 shadow-[0_0_0_2px_rgba(251,146,60,0.35)]'
                      : 'border-white/10 bg-white/5 hover:bg-white/10'
                  }`}
                >
                  <Avatar id={idx} className="h-9 w-9" />
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleCreate}>
            <Button
              type="submit"
              className="w-full py-3 text-base inline-flex items-center justify-center gap-2"
              disabled={!name.trim() || busy || !connected}
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
              {busy ? 'Creating party…' : 'Create New Party'}
            </Button>
          </form>

          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-white/40">
            <span className="h-px flex-1 bg-white/10" />
            <span>or join with code</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={handleJoin} className="flex gap-2">
            <input
              id="party-join-code"
              name="partyCode"
              autoComplete="off"
              className="field min-w-0 flex-1 text-center uppercase tracking-[0.22em] font-extrabold tabular-nums"
              aria-label="Party join code"
              placeholder="CODE"
              maxLength={4}
              value={code}
              onChange={e => setCode(e.target.value.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase())}
            />
            <Button
              type="submit"
              variant="secondary"
              className="px-4 inline-flex items-center gap-1.5"
              disabled={!name.trim() || code.length !== 4 || busy || !connected}
            >
              <KeyRound className="h-4 w-4 text-orange-300" aria-hidden="true" />
              Join
            </Button>
          </form>
        </Card>

        <p className="text-center text-[11px] font-bold text-white/45">
          Session credentials stay in memory only — refreshing this tab requires rejoining.
        </p>
        <Toast error={error} onDismiss={onDismissError} />
      </div>
    </main>
  );
}
