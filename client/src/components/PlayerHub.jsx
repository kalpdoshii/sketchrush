import { useEffect, useState } from 'react';
import {
  Award, Ban, Calendar, Check, Flag, History, LogOut, Search, Shield, Trophy, User, UserPlus, Users, X,
} from 'lucide-react';
import Avatar from '../Avatar.jsx';
import {
  AchievementCard, Badge, Button, Card, EmptyState, ErrorState, LoadingState, Modal, StatCard, Toast, XPProgress,
} from './ui.jsx';

const API_BASE = import.meta.env.VITE_USE_API_PROXY === 'true'
  ? '/api'
  : `${import.meta.env.VITE_SERVER_URL ? import.meta.env.VITE_SERVER_URL.replace(/\/$/, '') : ''}/api`;

async function api(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export default function PlayerHub() {
  const [user, setUser] = useState(null);
  const [progression, setProgression] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('profile');
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register' | 'guest' | 'upgrade'
  const [upgrading, setUpgrading] = useState(false);
  const [form, setForm] = useState({ username: '', displayName: '', password: '' });
  const [bioDraft, setBioDraft] = useState('');
  const [privacyDraft, setPrivacyDraft] = useState('public');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [friends, setFriends] = useState({ friends: [], incoming: [], outgoing: [] });
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [history, setHistory] = useState([]);
  const [achievements, setAchievements] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [lbFilter, setLbFilter] = useState({ scope: 'global', metric: 'xp', period: 'all' });
  const [tabLoading, setTabLoading] = useState(false);
  const [daily, setDaily] = useState(null);
  const [tournaments, setTournaments] = useState([]);
  const [tourneyName, setTourneyName] = useState('');
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState('inappropriate');

  const flash = (text, isErr = false) => {
    if (isErr) { setErr(text); setMsg(''); }
    else { setMsg(text); setErr(''); }
    setTimeout(() => { setMsg(''); setErr(''); }, 4000);
  };

  const loadMe = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await api('/auth/me');
      setUser(data.user);
      setProgression(data.progression || null);
      if (data.user) {
        setBioDraft(data.user.bio || '');
        setPrivacyDraft(data.user.privacy || 'public');
      }
      const d = await api('/daily').catch(() => null);
      if (d?.daily) setDaily(d.daily);
    } catch (e) {
      setLoadError(e.message || 'Could not reach the SketchRush server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadMe(); }, []);

  const refreshFriends = async () => {
    const data = await api('/friends');
    setFriends(data);
  };

  useEffect(() => {
    if (!user) return;
    let active = true;
    const load = async () => {
      if (['friends', 'history', 'achievements', 'tournaments'].includes(tab)) setTabLoading(true);
      try {
        if (tab === 'friends') { const d = await api('/friends'); if (active) setFriends(d); }
        if (tab === 'history') { const d = await api('/history'); if (active) setHistory(d.matches || []); }
        if (tab === 'achievements') { const d = await api('/achievements'); if (active) setAchievements(d.achievements || []); }
        if (tab === 'tournaments') { const d = await api('/tournaments'); if (active) setTournaments(d.tournaments || []); }
      } catch (e) {
        if (active) flash(e.message, true);
      } finally {
        if (active) setTabLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [user, tab]);

  useEffect(() => {
    if (tab !== 'leaderboards') return;
    let active = true;
    setTabLoading(true);
    const qs = new URLSearchParams(lbFilter).toString();
    api(`/leaderboards?${qs}`)
      .then(d => { if (active) setLeaderboard(d.entries || []); })
      .catch(e => { if (active) flash(e.message, true); })
      .finally(() => { if (active) setTabLoading(false); });
    return () => { active = false; };
  }, [tab, lbFilter]);

  const handleAuth = async e => {
    e.preventDefault();
    try {
      let data;
      if (authMode === 'guest') {
        data = await api('/auth/guest', { method: 'POST', body: JSON.stringify({ displayName: form.displayName || 'Guest' }) });
      } else if (authMode === 'register') {
        data = await api('/auth/register', { method: 'POST', body: JSON.stringify(form) });
      } else if (authMode === 'upgrade') {
        data = await api('/auth/upgrade', { method: 'POST', body: JSON.stringify(form) });
      } else {
        data = await api('/auth/login', { method: 'POST', body: JSON.stringify({ username: form.username, password: form.password }) });
      }
      setUser(data.user);
      setProgression(data.progression || null);
      setBioDraft(data.user.bio || '');
      setPrivacyDraft(data.user.privacy || 'public');
      setForm({ username: '', displayName: '', password: '' });
      setUpgrading(false);
      setAuthMode('login');
      flash(authMode === 'upgrade' ? 'Account upgraded — all progress preserved!' : 'Signed in!');
    } catch (e) {
      flash(e.message, true);
    }
  };

  const saveProfile = async e => {
    e.preventDefault();
    try {
      const data = await api('/profile', { method: 'PATCH', body: JSON.stringify({ bio: bioDraft, privacy: privacyDraft }) });
      setUser(data.user);
      flash('Profile updated!');
    } catch (e) { flash(e.message, true); }
  };

  const claimDaily = async () => {
    try {
      const data = await api('/daily/claim', { method: 'POST' });
      flash(`Claimed +${data.xpEarned} XP! Streak: ${data.dailyStreak} day(s)`);
      loadMe();
    } catch (e) { flash(e.message, true); }
  };

  const doSearch = async e => {
    e.preventDefault();
    if (!searchQ.trim()) return;
    try {
      const d = await api(`/users/search?q=${encodeURIComponent(searchQ.trim())}`);
      setSearchResults(d.users || []);
    } catch (e) { flash(e.message, true); }
  };

  const submitReport = async () => {
    if (!reportTarget) return;
    try {
      await api('/reports', { method: 'POST', body: JSON.stringify({ userId: reportTarget.id, reason: reportReason }) });
      flash(`Report submitted for ${reportTarget.displayName}.`);
      setReportTarget(null);
    } catch (e) { flash(e.message, true); }
  };

  const tabs = [
    ['profile', 'Profile', User],
    ['friends', 'Friends', Users],
    ['leaderboards', 'Rankings', Trophy],
    ['history', 'History', History],
    ['achievements', 'Badges', Award],
    ['tournaments', 'Tourneys', Shield],
  ];

  const unlockedCount = achievements.filter(a => a.unlocked).length;

  return (
    <main className="min-h-dvh safe-bottom p-4 md:p-6 max-w-4xl mx-auto space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <a href="/" className="font-extrabold text-xl bg-linear-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-transparent">
          ← SketchRush Hub
        </a>
        {user && (
          <div className="flex items-center gap-2">
            <Avatar id={user.avatar} frame={user.frame} className="w-8 h-8" />
            <span className="text-sm font-extrabold truncate max-w-32">{user.displayName}</span>
            <Badge tone="amber" className="tabular-nums">Lv.{progression?.level ?? user.level}</Badge>
            <Button
              variant="ghost"
              className="p-2"
              aria-label="Log out"
              onClick={async () => {
                try { await api('/auth/logout', { method: 'POST' }); } catch {}
                setUser(null); setProgression(null); setUpgrading(false);
                flash('Logged out.');
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </Card>

      <Toast message={msg} error={err} onDismiss={() => { setMsg(''); setErr(''); }} />

      {loading ? (
        <Card className="p-5"><LoadingState label="Loading Player Hub…" /></Card>
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={loadMe} />
      ) : !user || upgrading ? (
        <Card className="p-5 sm:p-6 max-w-md mx-auto space-y-4 pop-in">
          {upgrading ? (
            <div className="text-center space-y-1">
              <h1 className="text-xl font-extrabold text-indigo-200">Upgrade Guest Account</h1>
              <p className="text-xs text-white/65">Keep your {user?.xp ?? 0} XP, level, achievements, and match history.</p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-black/30 p-1 border border-white/10" role="tablist" aria-label="Account access">
              {[['login', 'Login'], ['register', 'Register'], ['guest', 'Guest']].map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={authMode === m}
                  onClick={() => setAuthMode(m)}
                  className={`rounded-xl py-2 text-xs font-extrabold transition ${authMode === m ? 'bg-orange-500 text-white shadow' : 'text-white/65 hover:text-white'}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleAuth} className="space-y-3">
            {authMode !== 'guest' && (
              <input id="hub-username" name="username" autoComplete="username" className="field w-full text-base" placeholder="Username (lowercase, 3-20 chars)"
                aria-label="Username" value={form.username} onChange={e => setForm(f => ({ ...f, username: e.target.value }))} required />
            )}
            {(authMode === 'register' || authMode === 'guest' || authMode === 'upgrade') && (
              <input id="hub-display-name" name="displayName" autoComplete="nickname" className="field w-full text-base" placeholder="Display name"
                aria-label="Display name" value={form.displayName} onChange={e => setForm(f => ({ ...f, displayName: e.target.value }))} />
            )}
            {authMode !== 'guest' && (
              <input id="hub-password" name="password" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} className="field w-full text-base" type="password" placeholder="Password (min 8 chars)"
                aria-label="Password" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} required />
            )}
            <Button type="submit" className="w-full py-2.5 text-base">
              {authMode === 'upgrade' ? 'Upgrade Account' : authMode === 'login' ? 'Sign In' : authMode === 'register' ? 'Create Account' : 'Continue as Guest'}
            </Button>
            {upgrading && (
              <Button variant="secondary" className="w-full py-2 text-xs" onClick={() => { setUpgrading(false); setAuthMode('login'); }}>
                Cancel
              </Button>
            )}
          </form>
        </Card>
      ) : (
        <>
          <nav className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1" role="tablist" aria-label="Player Hub sections">
            {tabs.map(([id, label, Icon]) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition ${
                    active ? 'border-orange-400 bg-orange-500/25 text-white shadow-[0_0_16px_-6px_rgba(251,146,60,0.8)]' : 'border-white/12 bg-white/6 text-white/70 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
                  {id === 'friends' && friends.incoming?.length > 0 && (
                    <span className="ml-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-amber-400 px-1 text-[10px] text-amber-950 font-extrabold">
                      {friends.incoming.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {tab === 'profile' && (
            <div className="grid gap-3 md:grid-cols-2">
              <Card className="p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-3.5">
                  <Avatar id={user.avatar} frame={user.frame} className="w-16 h-16 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div>
                      <h1 className="text-xl font-extrabold truncate leading-tight">{user.displayName}</h1>
                      <p className="text-xs text-white/60">
                        @{user.username} {user.isGuest ? '· Guest Account' : ''}
                      </p>
                    </div>
                    <XPProgress
                      level={progression?.level ?? user.level}
                      currentXp={progression?.currentLevelXp ?? 0}
                      nextXp={progression?.nextLevelXp ?? 100}
                      percent={progression?.percent ?? 0}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <StatCard label="Matches" value={user.matchesPlayed} tone="text-orange-300" />
                  <StatCard label="Wins" value={user.wins} sub={`${user.winRate}% rate`} tone="text-emerald-300" />
                  <StatCard label="Losses" value={user.losses} tone="text-rose-300" />
                  <StatCard label="Guesses" value={user.correctGuesses} tone="text-indigo-300" />
                  <StatCard label="Daily Streak" value={user.dailyStreak} sub="days" tone="text-amber-300" />
                  <StatCard label="Favourite" value={String(user.favouriteMode || 'classic').toUpperCase()} tone="text-white" />
                </div>

                {daily && (() => {
                  const claimedToday = user.lastDailyDate === daily.date;
                  return (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-300/30 bg-amber-500/12 p-3 text-xs">
                      <span className="flex items-center gap-2 font-bold text-amber-100 min-w-0">
                        <Calendar className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                        <span className="truncate">Daily UTC: “{daily.word}” ({daily.date})</span>
                      </span>
                      <button
                        type="button"
                        disabled={claimedToday}
                        onClick={claimDaily}
                        className={`shrink-0 rounded-xl font-extrabold px-3 py-1.5 transition ${
                          claimedToday
                            ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 cursor-default'
                            : 'bg-amber-400 hover:bg-amber-300 text-amber-950'
                        }`}
                      >
                        {claimedToday ? 'Claimed ✓' : '+75 XP'}
                      </button>
                    </div>
                  );
                })()}
              </Card>

              <Card className="p-4 sm:p-5 space-y-3">
                <h2 className="font-extrabold text-xs uppercase tracking-wider text-white/65">Profile &amp; Privacy</h2>
                <form onSubmit={saveProfile} className="space-y-3">
                  <textarea
                    className="field w-full text-sm min-h-24"
                    maxLength={160}
                    aria-label="Biography"
                    placeholder="Write a short bio (max 160 chars)…"
                    value={bioDraft}
                    onChange={e => setBioDraft(e.target.value)}
                  />
                  <label className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-white/75">Profile Privacy</span>
                    <select
                      value={privacyDraft}
                      onChange={e => setPrivacyDraft(e.target.value)}
                      className="rounded-xl border border-white/15 bg-black/35 px-3 py-2 font-bold text-white"
                    >
                      <option value="public">Public</option>
                      <option value="friends">Friends Only</option>
                      <option value="private">Private</option>
                    </select>
                  </label>
                  <Button type="submit" className="w-full py-2.5 text-sm">Save Profile</Button>
                </form>
                {user.isGuest && (
                  <Button
                    variant="indigo"
                    className="w-full py-2.5 text-xs"
                    onClick={() => { setForm({ username: '', displayName: user.displayName || '', password: '' }); setAuthMode('upgrade'); setUpgrading(true); }}
                  >
                    Upgrade Guest to Permanent Account
                  </Button>
                )}
              </Card>
            </div>
          )}

          {tab === 'friends' && (
            <Card className="p-4 sm:p-5 space-y-4">
              <form onSubmit={doSearch} className="flex gap-2">
                <input
                  className="field flex-1 text-sm py-2.5"
                  aria-label="Search username"
                  placeholder="Search player by username…"
                  value={searchQ}
                  onChange={e => setSearchQ(e.target.value)}
                />
                <Button type="submit" className="py-2 px-4 text-sm inline-flex items-center gap-1.5">
                  <Search className="h-4 w-4" aria-hidden="true" /> Find
                </Button>
              </form>

              {searchResults !== null && (
                <div className="space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-white/55">Search Results</p>
                  {searchResults.length === 0 ? (
                    <EmptyState icon="🔎" title="No players found" description="Try another username. Private and blocked profiles are hidden." />
                  ) : searchResults.map(u => (
                    <div key={u.id} className="flex items-center gap-2.5 rounded-2xl bg-white/6 border border-white/10 px-3 py-2 text-sm">
                      <Avatar id={u.avatar} frame={u.frame} className="w-9 h-9 shrink-0" />
                      <span className="flex-1 min-w-0 font-bold truncate">
                        {u.displayName} <span className="text-xs text-white/50">@{u.username}</span>
                      </span>
                      <Button
                        variant="secondary"
                        className="px-3 py-1.5 text-xs inline-flex items-center gap-1 text-emerald-200 border-emerald-400/35"
                        onClick={async () => {
                          try {
                            await api('/friends/request', { method: 'POST', body: JSON.stringify({ username: u.username }) });
                            flash('Friend request sent!');
                            refreshFriends();
                          } catch (e) { flash(e.message, true); }
                        }}
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> Add
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {friends.incoming?.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">Incoming Requests</p>
                  {friends.incoming.map(u => (
                    <div key={u.id} className="flex items-center gap-2.5 rounded-2xl bg-amber-500/12 border border-amber-300/30 px-3 py-2 text-sm">
                      <Avatar id={u.avatar} className="w-9 h-9 shrink-0" />
                      <span className="flex-1 font-bold truncate">{u.displayName} <span className="text-xs text-white/50">@{u.username}</span></span>
                      <button type="button" aria-label={`Accept ${u.displayName}`}
                        onClick={async () => { await api('/friends/respond', { method: 'POST', body: JSON.stringify({ requesterId: u.id, action: 'accept' }) }); flash('Friend request accepted!'); refreshFriends(); }}
                        className="rounded-xl bg-emerald-500/30 hover:bg-emerald-500/45 p-2"><Check className="h-4 w-4" /></button>
                      <button type="button" aria-label={`Reject ${u.displayName}`}
                        onClick={async () => { await api('/friends/respond', { method: 'POST', body: JSON.stringify({ requesterId: u.id, action: 'reject' }) }); flash('Friend request rejected.'); refreshFriends(); }}
                        className="rounded-xl bg-rose-500/30 hover:bg-rose-500/45 p-2"><X className="h-4 w-4" /></button>
                    </div>
                  ))}
                </div>
              )}

              {friends.outgoing?.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-white/55">Outgoing Requests</p>
                  {friends.outgoing.map(u => (
                    <div key={u.id} className="flex items-center gap-2.5 rounded-2xl bg-white/5 border border-white/10 px-3 py-2 text-sm">
                      <Avatar id={u.avatar} className="w-8 h-8 shrink-0" />
                      <span className="flex-1 font-bold truncate">{u.displayName} <span className="text-xs text-white/50">Pending</span></span>
                      <Button variant="ghost" className="px-2.5 py-1 text-xs text-rose-300"
                        onClick={async () => { await api(`/friends/request/${u.id}`, { method: 'DELETE' }); flash('Request canceled.'); refreshFriends(); }}>
                        Cancel
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-white/60">Friends ({friends.friends?.length || 0})</p>
                  <span className="text-[10px] text-white/45">Live presence &amp; invites coming later</span>
                </div>
                {tabLoading ? (
                  <LoadingState label="Loading friends…" />
                ) : !friends.friends?.length ? (
                  <EmptyState icon="🤝" title="No friends yet" description="Search for a username above to send a friend request." />
                ) : friends.friends.map(f => (
                  <div key={f.id} className="flex items-center gap-2.5 rounded-2xl bg-white/6 border border-white/10 px-3 py-2 text-sm">
                    <Avatar id={f.avatar} frame={f.frame} className="w-9 h-9 shrink-0" />
                    <span className="flex-1 min-w-0 font-bold truncate">
                      {f.displayName} <span className="text-xs text-white/50">Lv.{f.level}</span>
                    </span>
                    <button type="button" aria-label={`Report ${f.displayName}`} title="Report"
                      onClick={() => setReportTarget(f)} className="rounded-lg p-1.5 hover:bg-white/10 text-white/50 hover:text-amber-300">
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" aria-label={`Block ${f.displayName}`} title="Block"
                      onClick={async () => {
                        try { await api('/blocks', { method: 'POST', body: JSON.stringify({ userId: f.id }) }); flash(`${f.displayName} blocked.`); refreshFriends(); }
                        catch (e) { flash(e.message, true); }
                      }}
                      className="rounded-lg p-1.5 hover:bg-white/10 text-white/50 hover:text-rose-300">
                      <Ban className="h-3.5 w-3.5" />
                    </button>
                    <Button variant="ghost" className="px-2 py-1 text-xs text-rose-300"
                      onClick={async () => { await api(`/friends/${f.id}`, { method: 'DELETE' }); flash('Friend removed.'); refreshFriends(); }}>
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {tab === 'leaderboards' && (
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap gap-2 text-xs font-bold">
                <select aria-label="Leaderboard scope" value={lbFilter.scope} onChange={e => setLbFilter(f => ({ ...f, scope: e.target.value }))} className="rounded-xl bg-black/35 border border-white/15 px-3 py-2">
                  <option value="global">Global</option>
                  <option value="friends">Friends</option>
                </select>
                <select aria-label="Leaderboard period" value={lbFilter.period} onChange={e => setLbFilter(f => ({ ...f, period: e.target.value }))} className="rounded-xl bg-black/35 border border-white/15 px-3 py-2">
                  <option value="all">All-Time</option>
                  <option value="monthly">Monthly</option>
                  <option value="weekly">Weekly</option>
                </select>
                <select aria-label="Leaderboard metric" value={lbFilter.metric} onChange={e => setLbFilter(f => ({ ...f, metric: e.target.value }))} className="rounded-xl bg-black/35 border border-white/15 px-3 py-2">
                  <option value="xp">By XP</option>
                  <option value="wins">By Wins</option>
                </select>
              </div>
              {tabLoading ? (
                <LoadingState label="Loading rankings…" />
              ) : !leaderboard.length ? (
                <EmptyState icon="🏆" title="No ranked players yet" description="Finish matches while signed in to climb the leaderboard." />
              ) : (
                <div className="space-y-1.5">
                  {leaderboard.map(e => (
                    <div key={e.id} className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2 text-sm ${e.rank <= 3 ? 'border-amber-300/30 bg-amber-500/10' : 'border-white/10 bg-white/6'}`}>
                      <span className="w-7 text-center font-extrabold tabular-nums text-amber-300">#{e.rank}</span>
                      <Avatar id={e.avatar} frame={e.frame} className="w-8 h-8 shrink-0" />
                      <span className="flex-1 font-bold truncate">{e.displayName}</span>
                      <Badge tone={e.rank === 1 ? 'amber' : 'neutral'} className="tabular-nums">
                        {lbFilter.metric === 'wins' ? `${e.wins} wins` : `${e.xp} XP`}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {tab === 'history' && (
            <Card className="p-4 sm:p-5 space-y-2">
              {tabLoading ? (
                <LoadingState label="Loading match history…" />
              ) : !history.length ? (
                <EmptyState icon="📜" title="No matches recorded yet" description="Play a match while signed in to save your history and earn XP." />
              ) : history.map(m => (
                <div key={m.id} className="flex items-center justify-between gap-2 rounded-2xl bg-white/6 border border-white/10 px-3.5 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-extrabold uppercase text-xs text-orange-300">{m.mode} · Room {m.roomCode}</p>
                    <p className="text-xs text-white/65 tabular-nums">#{m.placement} of {m.playerCount} · {m.score} pts · {m.correctGuesses} guesses</p>
                  </div>
                  <Badge tone="emerald" className="tabular-nums">+{m.xpEarned} XP</Badge>
                </div>
              ))}
            </Card>
          )}

          {tab === 'achievements' && (
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-extrabold">
                <span className="uppercase tracking-wider text-white/65">Achievement Showcase</span>
                <Badge tone="amber" className="tabular-nums">{unlockedCount} / {achievements.length} Unlocked</Badge>
              </div>
              {tabLoading ? (
                <LoadingState label="Loading badges…" />
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {achievements.map(a => <AchievementCard key={a.id} achievement={a} />)}
                </div>
              )}
            </Card>
          )}

          {tab === 'tournaments' && (
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="rounded-2xl border border-indigo-400/25 bg-indigo-500/10 p-3 text-xs text-indigo-100">
                <strong>Tournament Foundation:</strong> Create and join single-elimination brackets. Match advancement is currently creator-controlled and not yet automatically linked to in-game rooms.
              </div>
              <form onSubmit={async e => {
                e.preventDefault();
                if (!tourneyName.trim()) return;
                try {
                  await api('/tournaments', { method: 'POST', body: JSON.stringify({ name: tourneyName }) });
                  setTourneyName('');
                  const d = await api('/tournaments');
                  setTournaments(d.tournaments || []);
                  flash('Tournament created!');
                } catch (e) { flash(e.message, true); }
              }} className="flex gap-2">
                <input className="field flex-1 text-sm py-2.5" aria-label="Tournament name" placeholder="New tournament name…" value={tourneyName} onChange={e => setTourneyName(e.target.value)} />
                <Button type="submit" className="py-2 px-4 text-sm">Create</Button>
              </form>
              {tabLoading ? (
                <LoadingState label="Loading tournaments…" />
              ) : !tournaments.length ? (
                <EmptyState icon="🛡️" title="No tournaments yet" description="Create the first bracket above to invite players." />
              ) : tournaments.map(t => (
                <div key={t.id} className="flex items-center justify-between gap-2 rounded-2xl bg-white/6 border border-white/10 px-3.5 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-extrabold truncate">{t.name}</p>
                    <p className="text-xs text-white/60 uppercase tabular-nums">
                      {t.status} · {t.entryCount} {t.entryCount === 1 ? 'player' : 'players'}
                    </p>
                  </div>
                  {t.status === 'open' && (
                    <Button variant="indigo" className="px-3 py-1.5 text-xs"
                      onClick={async () => {
                        try {
                          await api(`/tournaments/${t.id}/join`, { method: 'POST' });
                          const d = await api('/tournaments');
                          setTournaments(d.tournaments || []);
                          flash('Joined tournament!');
                        } catch (e) { flash(e.message, true); }
                      }}>
                      Join
                    </Button>
                  )}
                </div>
              ))}
            </Card>
          )}
        </>
      )}

      <Modal open={Boolean(reportTarget)} title={`Report ${reportTarget?.displayName || 'Player'}`} onClose={() => setReportTarget(null)}>
        <p className="text-xs text-white/65">Select a reason. Reports are saved privately for moderation review.</p>
        <select value={reportReason} onChange={e => setReportReason(e.target.value)} className="field w-full text-sm">
          <option value="inappropriate">Inappropriate name or behavior</option>
          <option value="spam">Spam or harassment</option>
          <option value="cheating">Cheating or exploiting</option>
        </select>
        <div className="flex gap-2 justify-end pt-1">
          <Button variant="secondary" className="px-4 py-2 text-xs" onClick={() => setReportTarget(null)}>Cancel</Button>
          <Button variant="danger" className="px-4 py-2 text-xs" onClick={submitReport}>Submit Report</Button>
        </div>
      </Modal>
    </main>
  );
}
