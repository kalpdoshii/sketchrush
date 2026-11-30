import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { randomUUID, randomInt } from 'crypto';
import os from 'os';
import WORDS, { EASY, MEDIUM, HARD } from './words.js';

const app = express();
const http = createServer(app);
const io = new Server(http, {
  cors: {
    origin: process.env.CLIENT_URL ? process.env.CLIENT_URL.split(',') : '*',
    methods: ['GET', 'POST'],
  },
  connectionStateRecovery: { maxDisconnectionDuration: 120000 },
});
app.get('/', (_, res) => res.send('OK'));
app.get('/api/ip', (_, res) => res.json({ ip: Object.values(os.networkInterfaces()).flat()
  .find(n => n.family === 'IPv4' && !n.internal)?.address }));

const rooms = new Map();
const TIME = { WORD_SELECTION: 12000, DRAWING: 60000, TURN_REVEAL: 5000 };
const RANK = [500, 400, 320, 250, 200];
const AVATAR_COUNT = 12; // avatar ids are 0..11, drawn client-side in Avatar.jsx
const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const online = r => [...r.players.values()].filter(p => p.online);
const guessed = (r, id) => r.correct.some(c => c.id === id);

const squash = s => norm(s).replace(/[^a-z0-9]/g, ''); // ignores spaces, hyphens, punctuation
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// The only place state leaves the server: the secret word is filtered here.
function view(r, id) {
  const drawing = r.phase === 'DRAWING', mine = Boolean(id) && id === r.drawerId;
  return {
    code: r.code, phase: r.phase, hostId: r.hostId, drawerId: r.drawerId, rounds: r.rounds,
    round: r.round, turn: r.turn, turns: r.turns, timeLeft: Math.max(0, r.endsAt - Date.now()),
    players: [...r.players.values()].map(({ id, name, avatar, score, online }) =>
      ({ id, name, avatar, score, online, guessed: guessed(r, id) })),
    blanks: drawing ? [...r.word].map((c, i) => c === ' ' || r.hints.has(i) ? c : '_').join('') : '',
    word: r.phase === 'TURN_REVEAL' || (drawing && mine) ? r.word : null,
    choices: r.phase === 'WORD_SELECTION' && mine ? r.choices : null,
    correct: r.correct, drawerPoints: r.drawerPoints, feed: r.feed, you: id
  };
}
function sync(r) {
  io.to(r.code + ':tv').emit('state:sync', view(r));
  for (const p of r.players.values()) if (p.online) io.to(p.id).emit('state:sync', view(r, p.id));
}
const strokesOut = r => io.to(r.code).emit('draw:sync', r.strokes);
function phase(r, name, next) {
  clearTimeout(r.timer); clearTimeout(r.hintTimer);
  r.phase = name; r.endsAt = Date.now() + (TIME[name] || 0);
  if (next) r.timer = setTimeout(next, TIME[name]);
}
function newRound(r) { r.round++; r.queue = online(r).map(p => p.id); r.turns = r.queue.length; r.turn = 0; }
function nextTurn(r) {
  if (online(r).length < 2) return gameOver(r);
  let id;
  while (!id) {
    if (!r.queue.length) { if (r.round >= r.rounds) return gameOver(r); newRound(r); }
    const next = r.queue.shift(); r.turn++;
    if (r.players.get(next)?.online) id = next;
  }
  Object.assign(r, { drawerId: id, word: '', correct: [], drawerPoints: 0, strokes: [], hints: new Set() });
  const tier = r.round <= 1 ? EASY : r.round === 2 ? MEDIUM : HARD;
  let pool = tier.filter(w => !r.used.has(w));
  if (pool.length < 3) {
    for (const w of tier) r.used.delete(w);
    pool = [...tier];
  }
  r.choices = [0, 1, 2].map(() => pool.splice(randomInt(pool.length), 1)[0]);
  phase(r, 'WORD_SELECTION', () => startDrawing(r, r.choices[randomInt(3)]));
  strokesOut(r); sync(r);
}
function startDrawing(r, word) {
  r.word = word; r.used.add(word);
  phase(r, 'DRAWING', () => reveal(r));
  r.hintTimer = setTimeout(() => {
    const idx = [...word].map((c, i) => c === ' ' ? -1 : i).filter(i => i >= 0);
    r.hints.add(idx[randomInt(idx.length)]); sync(r);
  }, 30000);
  sync(r);
}
function reveal(r) {
  if (r.phase !== 'DRAWING') return;
  phase(r, 'TURN_REVEAL', () => nextTurn(r)); sync(r);
}
function checkAll(r) {
  const g = online(r).filter(p => p.id !== r.drawerId);
  if (r.phase !== 'DRAWING' || !g.length || !g.every(p => guessed(r, p.id))) return;
  const d = r.players.get(r.drawerId);
  if (d) { d.score += 100; r.drawerPoints += 100; }
  reveal(r);
}
function gameOver(r) { phase(r, 'GAME_OVER'); r.drawerId = null; sync(r); }
const addFeed = (r, item) => { r.feed = [...r.feed, { key: randomUUID(), ...item }].slice(-14); };

io.on('connection', socket => {
  const ctx = () => { const r = rooms.get(socket.data.code); return [r, r?.players.get(socket.data.id)]; };
  const on = (ev, fn) => socket.on(ev, (data, ack) => fn(data || {}, typeof ack === 'function' ? ack : () => {}));
  function attach(r, p) {
    clearTimeout(p.dropTimer); p.online = true;
    socket.data = { code: r.code, id: p.id }; socket.join([r.code, p.id]);
    if (!r.players.has(r.hostId)) r.hostId = p.id;
    socket.emit('draw:sync', r.strokes); sync(r);
  }
  on('tv:open', ({ code }, ack) => {
    let r = rooms.get(code);
    if (!r) {
      do code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[randomInt(24)]).join('');
      while (rooms.has(code));
      r = { code, players: new Map(), phase: 'WAITING', rounds: 2, round: 0, turn: 0, turns: 0, idle: 0,
        queue: [], correct: [], strokes: [], feed: [], hints: new Set(), used: new Set(), word: '', endsAt: 0 };
      rooms.set(code, r);
    }
    socket.data = { code }; socket.join([code, code + ':tv']);
    ack({ code }); socket.emit('draw:sync', r.strokes); socket.emit('state:sync', view(r));
  });
  on('room:info', ({ code }, ack) => {
    const r = rooms.get(String(code).toUpperCase());
    ack(r ? { taken: [...r.players.values()].map(q => q.avatar) } : { error: 'Room not found' });
  });
  on('player:join', ({ code, name, avatar }, ack) => {
    const r = rooms.get(String(code).toUpperCase());
    name = String(name || '').trim().slice(0, 14);
    if (!r) return ack({ error: 'Room not found. Check the code on the TV.' });
    if (!name) return ack({ error: 'Enter your name.' });
    if (r.players.size >= 10) return ack({ error: 'This room is full.' });
    const used = new Set([...r.players.values()].map(q => q.avatar));
    if (Number.isInteger(avatar) && avatar >= 0 && avatar < AVATAR_COUNT) {
      if (used.has(avatar)) return ack({ error: 'That character was just taken. Pick another.' });
    } else avatar = [...Array(AVATAR_COUNT).keys()].find(i => !used.has(i));
    const p = { id: randomUUID(), name, avatar, score: 0 };
    r.players.set(p.id, p); ack({ playerId: p.id }); attach(r, p);
  });
  on('player:rejoin', ({ code, playerId }, ack) => {
    const r = rooms.get(code), p = r?.players.get(playerId);
    if (!p) return ack({ error: 'Session expired. Join again.' });
    ack({ playerId }); attach(r, p);
  });
  on('game:start', ({ rounds }) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'WAITING' || online(r).length < 2) return;
    r.rounds = [1, 2, 3].includes(rounds) ? rounds : 2;
    r.round = 0; r.feed = []; newRound(r); nextTurn(r);
  });
  on('game:again', () => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'GAME_OVER') return;
    for (const q of r.players.values()) { q.score = 0; if (!q.online) r.players.delete(q.id); }
    r.used.clear();
    Object.assign(r, { correct: [], strokes: [], feed: [] });
    phase(r, 'WAITING'); strokesOut(r); sync(r);
  });
  on('word:choose', ({ word }) => {
    const [r, p] = ctx();
    if (p && r.phase === 'WORD_SELECTION' && p.id === r.drawerId && r.choices.includes(word)) startDrawing(r, word);
  });
  const drawer = () => { const [r, p] = ctx(); return p && r.phase === 'DRAWING' && p.id === r.drawerId ? r : null; };
  const points = a => (Array.isArray(a) ? a.slice(0, 100) : [])
    .filter(q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite))
    .map(q => q.map(v => Math.min(1, Math.max(0, v))));
  on('draw:start', ({ id, color, size, pts }) => {
    const r = drawer(); if (!r || r.strokes.length >= 1000 || !/^#[0-9a-f]{6}$/i.test(color)) return;
    const s = { id: String(id), color, size: Math.min(0.08, Math.max(0.002, +size || 0.01)), points: points(pts) };
    r.strokes.push(s); socket.to(r.code).emit('draw:start', s);
  });
  on('draw:move', ({ id, pts }) => {
    const r = drawer(), s = r?.strokes.at(-1); if (!s || s.id !== id || s.points.length > 3000) return;
    const clean = points(pts); s.points.push(...clean); socket.to(r.code).emit('draw:move', { id, pts: clean });
  });
  on('draw:fill', ({ id, color, x, y }) => {
    const r = drawer();
    if (!r || r.strokes.length >= 1000 || !/^#[0-9a-f]{6}$/i.test(color)) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const f = { id: String(id), type: 'fill', color, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
    r.strokes.push(f); socket.to(r.code).emit('draw:fill', f);
  });
  on('draw:undo', () => { const r = drawer(); if (r) { r.strokes.pop(); strokesOut(r); } });
  on('draw:clear', () => { const r = drawer(); if (r) { r.strokes = []; strokesOut(r); } });
  const REACTIONS = new Set(['😂', '🔥', '👏', '🤯', '❤️', '🎨']);
  on('react', ({ emoji }) => {
    const [r, p] = ctx();
    if (!p || !REACTIONS.has(emoji)) return;
    const now = Date.now();
    if (now - (socket.data.lastReact || 0) < 250) return;
    socket.data.lastReact = now;
    io.to(r.code + ':tv').emit('react', { id: randomUUID(), emoji, name: p.name });
  });
  on('guess', ({ text }, ack) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'DRAWING' || p.id === r.drawerId || guessed(r, p.id)) return;
    const g = norm(text).slice(0, 40), gs = squash(g), ws = squash(r.word); if (!gs) return;
    if (gs === ws) { // 'autorickshaw' matches 'Auto Rickshaw'
      const pts = RANK[Math.min(r.correct.length, 4)];
      p.score += pts; r.correct.push({ id: p.id, name: p.name, points: pts });
      const d = r.players.get(r.drawerId); if (d) { d.score += 100; r.drawerPoints += 100; }
      addFeed(r, { ok: true, name: p.name, avatar: p.avatar });
      ack({ correct: true }); sync(r); checkAll(r);
    } else if (gs.includes(ws) || lev(gs, ws) <= (ws.length <= 4 ? 1 : 2)) ack({ close: true }); // kept off the TV so it can't leak the answer
    else { addFeed(r, { name: p.name, avatar: p.avatar, text: g }); ack({}); sync(r); }
  });
  socket.on('disconnect', async () => {
    const [r, p] = ctx(); if (!p) return;
    if ((await io.in(p.id).fetchSockets()).length) return;
    p.online = false; sync(r); checkAll(r);
    clearTimeout(p.dropTimer);
    p.dropTimer = setTimeout(() => {
      if (r.phase === 'WAITING') r.players.delete(p.id);
      if (r.hostId === p.id) r.hostId = online(r)[0]?.id || null;
      if (r.drawerId === p.id && r.phase === 'DRAWING') reveal(r);
      else if (r.drawerId === p.id && r.phase === 'WORD_SELECTION') nextTurn(r);
      else sync(r);
    }, 10500);
  });
});
setInterval(() => { // delete rooms left empty for 10 minutes
  for (const [code, r] of rooms) {
    r.idle = io.sockets.adapter.rooms.has(code) ? 0 : r.idle + 1;
    if (r.idle >= 10) { clearTimeout(r.timer); clearTimeout(r.hintTimer); rooms.delete(code); }
  }
}, 60000);
const PORT = process.env.PORT || 3001;
http.listen(PORT, '0.0.0.0', () => console.log(`SketchRush server on :${PORT}`));
