import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { randomUUID, randomInt } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import WORDS, { EASY, MEDIUM, HARD, WORD_CATEGORIES } from './words.js';

const HOF_FILE = join(import.meta.dirname, 'halloffame.json');
let hallOfFame = { topScores: [], fastestGuess: null };
try {
  const raw = JSON.parse(readFileSync(HOF_FILE, 'utf8'));
  if (raw && Array.isArray(raw.topScores)) hallOfFame = raw;
} catch {}
function saveHallOfFame() {
  try { writeFileSync(HOF_FILE, JSON.stringify(hallOfFame, null, 2)); } catch {}
}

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

const rooms = new Map();
const TIME = { WORD_SELECTION: 12000, DRAWING: 60000, TURN_REVEAL: 5000, ART_VOTE: 12000, SPY_VOTE: 10000, RELAY_DRAW: 35000, RELAY_GUESS: 20000, RELAY_REVEAL: 20000 };
const isBlitz = r => r.rounds > 1 && r.round === r.rounds;
const BOT_NAMES = ['SketchBot', 'DoodleBot', 'PixelBot'];
const BOT_QUIPS = ['Is it a potato?', 'Looks like a UFO!', 'Hmm... pizza?', 'Definitely a cat!', 'Wait... a rocket?', 'Abstract art!!'];
function clearBotTimers(r) { for (const t of r.botTimers || []) clearTimeout(t); r.botTimers = []; }
function createRoom(code, isPublic = false) {
  return { code, isPublic, players: new Map(), phase: 'WAITING', rounds: 2, round: 0, turn: 0, turns: 0, idle: 0,
    queue: [], correct: [], strokes: [], redoStrokes: [], feed: [], hints: new Set(), used: new Set(), customWords: [], word: '', endsAt: 0 };
}
function botStroke(r, color, pts, size = 0.018, delay = 0) {
  const t = setTimeout(() => {
    if (r.phase !== 'DRAWING') return;
    const s = { id: randomUUID(), color, size, shape: 'free', points: pts };
    r.strokes.push(s); io.to(r.code).emit('draw:start', s);
  }, delay);
  (r.botTimers ||= []).push(t);
}
function runBotDraw(r) {
  const cx = 0.5, cy = 0.5;
  const oval = (ox, oy, rx, ry, n = 20) => Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [ox + Math.cos(a) * rx, oy + Math.sin(a) * ry];
  });
  const starPts = (ox, oy, r1, r2) => Array.from({ length: 11 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const d = i % 2 === 0 ? r1 : r2;
    return [ox + Math.cos(a) * d, oy + Math.sin(a) * d];
  });
  const w = norm(r.word);
  const sketches = {
    sun: [['#facc15', oval(0.5, 0.5, 0.16, 0.21)], ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return ['#f97316', [[0.5 + Math.cos(a) * 0.21, 0.5 + Math.sin(a) * 0.27], [0.5 + Math.cos(a) * 0.3, 0.5 + Math.sin(a) * 0.38]]];
    })],
    moon: [['#facc15', Array.from({ length: 15 }, (_, i) => {
      const a = -Math.PI * 0.4 + (i / 14) * Math.PI * 1.4;
      return [0.52 + Math.cos(a) * 0.2, 0.5 + Math.sin(a) * 0.26];
    })], ['#facc15', Array.from({ length: 13 }, (_, i) => {
      const a = -Math.PI * 0.35 + (i / 12) * Math.PI * 1.3;
      return [0.6 + Math.cos(a) * 0.15, 0.5 + Math.sin(a) * 0.2];
    })]],
    house: [['#ef4444', [[0.26, 0.46], [0.5, 0.2], [0.74, 0.46], [0.26, 0.46]]], ['#3b82f6', [[0.3, 0.46], [0.7, 0.46], [0.7, 0.78], [0.3, 0.78], [0.3, 0.46]]], ['#92400e', [[0.46, 0.78], [0.46, 0.6], [0.54, 0.6], [0.54, 0.78]]], ['#facc15', [[0.36, 0.54], [0.42, 0.54], [0.42, 0.62], [0.36, 0.62], [0.36, 0.54]]]],
    tree: [['#92400e', [[0.46, 0.82], [0.46, 0.54], [0.54, 0.54], [0.54, 0.82]]], ['#22c55e', oval(0.5, 0.4, 0.18, 0.22)], ['#22c55e', oval(0.38, 0.44, 0.12, 0.15)], ['#22c55e', oval(0.62, 0.44, 0.12, 0.15)]],
    flower: [['#22c55e', [[0.5, 0.84], [0.5, 0.52]]], ['#22c55e', [[0.5, 0.7], [0.4, 0.62], [0.46, 0.72]]], ['#ec4899', oval(0.5, 0.3, 0.08, 0.1)], ['#ec4899', oval(0.4, 0.4, 0.08, 0.1)], ['#ec4899', oval(0.6, 0.4, 0.08, 0.1)], ['#ec4899', oval(0.5, 0.48, 0.08, 0.1)], ['#facc15', oval(0.5, 0.39, 0.06, 0.08)]],
    cat: [['#f97316', oval(0.5, 0.56, 0.18, 0.22)], ['#f97316', [[0.36, 0.42], [0.34, 0.24], [0.45, 0.36]]], ['#f97316', [[0.64, 0.42], [0.66, 0.24], [0.55, 0.36]]], ['#111111', [[0.43, 0.52], [0.43, 0.54]]], ['#111111', [[0.57, 0.52], [0.57, 0.54]]], ['#ec4899', [[0.48, 0.6], [0.52, 0.6], [0.5, 0.63]]], ['#111111', [[0.38, 0.6], [0.25, 0.58]]], ['#111111', [[0.62, 0.6], [0.75, 0.58]]]],
    fish: [['#3b82f6', oval(0.46, 0.5, 0.2, 0.15)], ['#3b82f6', [[0.66, 0.5], [0.8, 0.36], [0.8, 0.64], [0.66, 0.5]]], ['#111111', [[0.34, 0.47], [0.34, 0.49]]], ['#06b6d4', oval(0.22, 0.38, 0.03, 0.04)]],
    car: [['#ef4444', [[0.22, 0.62], [0.22, 0.48], [0.34, 0.48], [0.42, 0.34], [0.62, 0.34], [0.7, 0.48], [0.78, 0.48], [0.78, 0.62], [0.22, 0.62]]], ['#111111', oval(0.34, 0.66, 0.06, 0.08)], ['#111111', oval(0.66, 0.66, 0.06, 0.08)]],
    star: [['#facc15', starPts(0.5, 0.5, 0.25, 0.11)]],
    heart: [['#ef4444', [[0.5, 0.76], [0.26, 0.5], [0.28, 0.32], [0.42, 0.28], [0.5, 0.38], [0.58, 0.28], [0.72, 0.32], [0.74, 0.5], [0.5, 0.76]]]],
    diya: [['#92400e', [[0.3, 0.55], [0.7, 0.55], [0.62, 0.74], [0.38, 0.74], [0.3, 0.55]]], ['#f97316', [[0.5, 0.55], [0.43, 0.4], [0.5, 0.24], [0.57, 0.4], [0.5, 0.55]]], ['#facc15', [[0.5, 0.5], [0.47, 0.4], [0.5, 0.32], [0.53, 0.4], [0.5, 0.5]]]],
    pizza: [['#facc15', [[0.5, 0.22], [0.28, 0.76], [0.72, 0.76], [0.5, 0.22]]], ['#92400e', [[0.26, 0.76], [0.74, 0.76]]], ['#ef4444', oval(0.5, 0.48, 0.04, 0.05)], ['#ef4444', oval(0.42, 0.64, 0.04, 0.05)], ['#ef4444', oval(0.58, 0.64, 0.04, 0.05)]],
    rocket: [['#3b82f6', [[0.5, 0.16], [0.4, 0.4], [0.4, 0.7], [0.6, 0.7], [0.6, 0.4], [0.5, 0.16]]], ['#ef4444', [[0.4, 0.58], [0.28, 0.74], [0.4, 0.7]]], ['#ef4444', [[0.6, 0.58], [0.72, 0.74], [0.6, 0.7]]], ['#f97316', [[0.44, 0.72], [0.5, 0.88], [0.56, 0.72]]], ['#facc15', oval(0.5, 0.44, 0.05, 0.07)]],
    crown: [['#facc15', [[0.25, 0.7], [0.22, 0.34], [0.38, 0.5], [0.5, 0.28], [0.62, 0.5], [0.78, 0.34], [0.75, 0.7], [0.25, 0.7]]]],
    boat: [['#92400e', [[0.24, 0.62], [0.76, 0.62], [0.66, 0.78], [0.34, 0.78], [0.24, 0.62]]], ['#111111', [[0.5, 0.62], [0.5, 0.24]]], ['#ef4444', [[0.5, 0.24], [0.7, 0.52], [0.5, 0.52]]]],
    apple: [['#ef4444', oval(0.5, 0.56, 0.16, 0.2)], ['#92400e', [[0.5, 0.36], [0.52, 0.24]]], ['#22c55e', [[0.52, 0.3], [0.64, 0.24], [0.58, 0.34]]]],
    cloud: [['#3b82f6', oval(0.38, 0.54, 0.12, 0.13)], ['#3b82f6', oval(0.5, 0.46, 0.14, 0.16)], ['#3b82f6', oval(0.62, 0.54, 0.12, 0.13)]],
    ice: [['#92400e', [[0.4, 0.52], [0.6, 0.52], [0.5, 0.84], [0.4, 0.52]]], ['#ec4899', oval(0.5, 0.42, 0.11, 0.12)], ['#facc15', oval(0.5, 0.28, 0.08, 0.09)]],
    sword: [['#94a3b8', [[0.5, 0.16], [0.46, 0.6], [0.54, 0.6], [0.5, 0.16]]], ['#92400e', [[0.36, 0.6], [0.64, 0.6]]], ['#92400e', [[0.5, 0.6], [0.5, 0.8]]]],
    glasses: [['#111111', oval(0.36, 0.5, 0.1, 0.12)], ['#111111', oval(0.64, 0.5, 0.1, 0.12)], ['#111111', [[0.46, 0.5], [0.54, 0.5]]]],
    guitar: [['#92400e', oval(0.5, 0.64, 0.15, 0.18)], ['#92400e', [[0.5, 0.46], [0.5, 0.18]]], ['#111111', oval(0.5, 0.62, 0.04, 0.05)]],
    bicycle: [['#111111', oval(0.3, 0.66, 0.11, 0.14)], ['#111111', oval(0.7, 0.66, 0.11, 0.14)], ['#ef4444', [[0.3, 0.66], [0.48, 0.46], [0.64, 0.46], [0.7, 0.66], [0.48, 0.66], [0.3, 0.66]]]],
    mountain: [['#64748b', [[0.18, 0.76], [0.44, 0.3], [0.7, 0.76]]], ['#64748b', [[0.46, 0.76], [0.68, 0.38], [0.88, 0.76]]], ['#f8fafc', [[0.38, 0.4], [0.44, 0.3], [0.5, 0.4]]]],
  };
  const key = Object.keys(sketches).find(k => w.includes(k));
  if (key) {
    sketches[key].forEach(([col, pts], i) => botStroke(r, col, pts, 0.018, 600 + i * 850));
    return;
  }
  // Procedural word-seeded sketch for any custom or unmapped word
  let seed = 0;
  for (let i = 0; i < w.length; i++) seed = (seed * 31 + w.charCodeAt(i)) >>> 0;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const cols = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'];
  const strokeCount = 3 + (seed % 3);
  for (let s = 0; s < strokeCount; s++) {
    const col = cols[Math.floor(rng() * cols.length)];
    const px = 0.25 + rng() * 0.5, py = 0.25 + rng() * 0.5;
    const pts = [[px, py]];
    for (let k = 0; k < 4; k++) pts.push([Math.min(0.85, Math.max(0.15, px + (rng() - 0.5) * 0.35)), Math.min(0.85, Math.max(0.15, py + (rng() - 0.5) * 0.35))]);
    botStroke(r, col, pts, 0.018, 600 + s * 850);
  }
}
function runBotGuesses(r) {
  const bots = online(r).filter(p => p.isBot && p.id !== r.drawerId && p.id !== r.coDrawerId);
  const BOT_REACTS = ['🔥', '😂', '👏', '🎨'];
  for (const b of bots) {
    const t0 = setTimeout(() => {
      if (r.phase !== 'DRAWING' || r.players.get(r.drawerId)?.isBot) return;
      if (randomInt(100) < 60) {
        io.to(r.code + ':tv').emit('react', { id: randomUUID(), emoji: BOT_REACTS[randomInt(BOT_REACTS.length)], name: b.name });
      }
    }, 3500 + randomInt(5000));
    const t1 = setTimeout(() => {
      if (r.phase !== 'DRAWING' || guessed(r, b.id)) return;
      addFeed(r, { name: b.name, avatar: b.avatar, text: BOT_QUIPS[randomInt(BOT_QUIPS.length)] });
      sync(r);
    }, 6000 + randomInt(8000));
    const t2 = setTimeout(() => {
      if (r.phase !== 'DRAWING' || guessed(r, b.id)) return;
      if (randomInt(100) < 45) {
        const pts = RANK[Math.min(r.correct.length, 4)] * (isBlitz(r) ? 2 : 1);
        b.score += pts; r.correct.push({ id: b.id, name: b.name, points: pts });
        if (r.stats) {
          r.stats.correctGuesses.set(b.id, (r.stats.correctGuesses.get(b.id) || 0) + 1);
          r.stats.attempts.set(b.id, (r.stats.attempts.get(b.id) || 0) + 1);
        }
        recordPoints(r, b.id, 'guesses', pts);
        addFeed(r, { ok: true, name: b.name, avatar: b.avatar, points: pts });
        sync(r); checkAll(r);
      } else {
        addFeed(r, { name: b.name, avatar: b.avatar, text: BOT_QUIPS[randomInt(BOT_QUIPS.length)] });
        sync(r);
      }
    }, r.speedMode ? 7000 + randomInt(9000) : isBlitz(r) ? 14000 + randomInt(10000) : 24000 + randomInt(16000));
    r.botTimers.push(t0, t1, t2);
  }
}
const RANK = [500, 400, 320, 250, 200];
const AVATAR_COUNT = 24;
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
  const drawing = r.phase === 'DRAWING', mine = Boolean(id) && (id === r.drawerId || id === r.coDrawerId);
  let awards = null;
  if (r.phase === 'GAME_OVER' && r.stats) {
    const topOf = m => {
      let best = null;
      for (const [pid, count] of m) if (!best || count > best.count) best = { pid, count };
      const pl = best && r.players.get(best.pid);
      return pl ? { name: pl.name, count: best.count } : null;
    };
    let mostAccurate = null, mostWrong = null, biggestComeback = null;
    for (const [pid, attempts] of r.stats.attempts || []) {
      if (!attempts) continue;
      const correct = r.stats.correctGuesses.get(pid) || 0;
      const accuracy = correct / attempts;
      const player = r.players.get(pid);
      if (player && !player.isBot && (!mostAccurate || accuracy > mostAccurate.accuracy))
        mostAccurate = { name: player.name, accuracy: Math.round(accuracy * 100), correct, attempts };
    }
    for (const [pid, count] of r.stats.wrong || []) {
      const player = r.players.get(pid);
      if (player && !player.isBot && count > 0 && (!mostWrong || count > mostWrong.count))
        mostWrong = { name: player.name, count };
    }
    for (const [pid, score] of r.stats.midpointScores || []) {
      const player = r.players.get(pid);
      const gain = (player?.score || 0) - score;
      if (player && !player.isBot && gain > 0 && (!biggestComeback || gain > biggestComeback.points))
        biggestComeback = { name: player.name, points: gain };
    }
    awards = {
      fastest: r.stats.fastest ? { name: r.stats.fastest.name, secs: (r.stats.fastest.ms / 1000).toFixed(1) } : null,
      fav: topOf(r.stats.fav),
      close: topOf(r.stats.close),
      mostAccurate,
      mostWrong,
      biggestComeback,
    };
  }
  let relayPrompt = null, relayArt = null, relayDone = false;
  if (r.phase === 'RELAY_DRAW' && id) {
    const ch = r.relayChains?.find(c => c.ownerId === id);
    relayPrompt = ch?.items[0]?.text || null;
    relayDone = Boolean(ch && ch.items.length >= 2);
  } else if (r.phase === 'RELAY_GUESS' && id && r.relayChains?.length) {
    const idx = r.relayChains.findIndex(c => c.ownerId === id);
    if (idx >= 0) {
      const target = r.relayChains[(idx + 1) % r.relayChains.length];
      relayArt = target.items[1] || null;
      relayDone = Boolean(target.items.length >= 3);
    }
  }
  return {
    code: r.code, phase: r.phase, hostId: r.hostId, drawerId: r.drawerId, coDrawerId: r.coDrawerId || null, rounds: r.rounds,
    maxPlayers: r.isPublic ? 8 : 10,
    categories: r.categories || [],
    wallArtist: r.phase === 'WAITING' ? r.strokes.at(-1)?.by || null : null,
    round: r.round, turn: r.turn, turns: r.turns, timeLeft: Math.max(0, r.endsAt - Date.now()),
    players: [...r.players.values()].map(
      ({ id, name, avatar, frame, score, online, streak, team, isBot, mood, matchWins, ready }) =>
        ({ id, name, avatar, frame: frame || 'none', score, online, streak: streak || 0, team: team || null, isBot: Boolean(isBot), mood: mood || '', wins: matchWins || 0, ready: Boolean(ready), bet: Boolean(r.bets?.has(id)), guessed: guessed(r, id) })
    ),
    blanks: drawing ? (r.noBlanksMode ? '???' : [...r.word].map((c, i) => c === ' ' || r.hints.has(i) ? c : '_').join('')) : '',
    word: r.phase === 'TURN_REVEAL' || (drawing && mine) ? r.word : null,
    hints: drawing ? [...(r.hints || [])].map(index => ({ position: index + 1, letter: r.word[index] })) : [],
    choices: r.phase === 'WORD_SELECTION' && id === r.drawerId ? r.choices : null,
    correct: r.correct, drawerPoints: r.drawerPoints, feed: r.feed, you: id,
    chaos: Boolean(r.chaos),
    teamMode: Boolean(r.teamMode),
    coopMode: Boolean(r.coopMode),
    relayMode: Boolean(r.relayMode),
    spyMode: Boolean(r.spyMode),
    inkMode: Boolean(r.inkMode),
    fogMode: Boolean(r.fogMode),
    noBlanksMode: Boolean(r.noBlanksMode),
    oneLineMode: Boolean(r.oneLineMode),
    isSpectator: Boolean(id && r.spectators?.has(id)),
    spectatorCount: r.spectators?.size || 0,
    suddenDeath: Boolean(r.suddenDeath),
    isSpy: Boolean(id && r.spyId === id),
    decoyWord: id && r.spyId === id && drawing ? r.decoyWord : null,
    spyResult: r.phase === 'TURN_REVEAL' ? r.spyResult : null,
    spyVoted: r.phase === 'SPY_VOTE' && id ? Boolean(r.spyVotes?.has(id)) : false,
    betPlaced: Boolean(id && r.bets?.has(id)),
    finalTurn: Boolean(r.round >= r.rounds && !r.queue?.length),
    allInPlaced: Boolean(id && r.allIns?.has(id)),
    relayPrompt, relayArt, relayDone,
    relayChains: r.phase === 'RELAY_REVEAL' ? r.relayChains : null,
    blitz: isBlitz(r),
    mystery2x: Boolean(r.mystery2x),
    locked: Boolean(r.locked),
    wordPack: r.wordPack || 'all',
    speedMode: Boolean(r.speedMode),
    hallOfFame,
    theme: r.theme || 'white',
    hintUsed: Boolean(r.drawerHintUsed),
    customCount: r.customWords?.length || 0,
    customWords: r.phase === 'WAITING' ? [...(r.customWords || [])] : [],
    sabotage: drawing && r.sabotage && r.sabotage.endsAt > Date.now() ? r.sabotage : null,
    gallery: r.phase === 'ART_VOTE' ? r.turnGallery : null,
    voted: r.phase === 'ART_VOTE' && id ? Boolean(r.artVotes?.has(id)) : false,
    crowdWinner: r.phase === 'GAME_OVER' ? r.crowdWinner : null,
    bestTurn: r.phase === 'GAME_OVER' ? r.bestTurn : null,
    matchGallery: r.phase === 'GAME_OVER' ? r.turnGallery : null,
    scoreBreakdown: r.phase === 'GAME_OVER' && r.stats?.pointBreakdown
      ? Object.fromEntries([...r.stats.pointBreakdown].map(([pid, points]) => [pid, points]))
      : null,
    rerollLeft: Boolean(id && !r.players.get(id)?.rerollUsed),
    awards
  };
}
function sync(r) {
  io.to(r.code + ':tv').emit('state:sync', view(r));
  for (const p of r.players.values()) if (p.online) io.to(p.id).emit('state:sync', view(r, p.id));
  for (const sp of r.spectators?.values() || []) io.to(sp.id).emit('state:sync', view(r, sp.id));
}
const strokesOut = r => io.to(r.code).emit('draw:sync', r.strokes);
function phase(r, name, next) {
  clearTimeout(r.timer); clearTimeout(r.hintTimer);
  const dur = name === 'DRAWING'
    ? (r.suddenDeath ? 20000 : r.speedMode ? 25000 : isBlitz(r) ? 30000 : TIME.DRAWING)
    : (TIME[name] || 0);
  r.phase = name; r.endsAt = Date.now() + dur;
  if (next) r.timer = setTimeout(next, dur);
}
function newRound(r) {
  if (r.stats && !r.stats.midpointScores && r.round === Math.ceil(r.rounds / 2))
    r.stats.midpointScores = new Map([...r.players.values()].map(p => [p.id, p.score]));
  r.round++;
  r.queue = online(r).map(p => p.id);
  r.turns = r.queue.length;
  r.turn = 0;
}
function wordPool(r, fallback) {
  const selected = (r.categories || []).flatMap(category => WORD_CATEGORIES[category] || []);
  return selected.length ? [...new Set(selected)] : fallback;
}
function recordPoints(r, playerId, key, amount) {
  const points = r.stats?.pointBreakdown?.get(playerId);
  if (points && amount !== 0) points[key] += amount;
}
function finishArtVote(r) {
  if (r.phase !== 'ART_VOTE') return;
  let winner = null;
  for (const g of r.turnGallery || []) if (g.votes > 0 && (!winner || g.votes > winner.votes)) winner = g;
  if (winner) {
    const d = r.players.get(winner.drawerId);
    if (d) { d.score += 150; recordPoints(r, d.id, 'bonuses', 150); }
    r.crowdWinner = { word: winner.word, drawer: winner.drawer, votes: winner.votes };
  }
  gameOver(r);
}
function startRelay(r) {
  r.round = 1; r.rounds = 1; r.turn = 1; r.turns = 1;
  const humans = online(r).filter(p => !p.isBot);
  const pool = [...EASY, ...MEDIUM];
  r.relayChains = humans.map(p => ({
    ownerId: p.id,
    items: [{ type: 'word', text: pool.splice(randomInt(pool.length), 1)[0], by: p.name }],
  }));
  phase(r, 'RELAY_DRAW', () => advanceRelayGuess(r));
  sync(r);
}
function advanceRelayGuess(r) {
  if (r.phase !== 'RELAY_DRAW') return;
  for (const ch of r.relayChains) if (ch.items.length < 2) ch.items.push({ type: 'draw', strokes: [], by: r.players.get(ch.ownerId)?.name || '' });
  phase(r, 'RELAY_GUESS', () => advanceRelayReveal(r));
  sync(r);
}
function advanceRelayReveal(r) {
  if (r.phase !== 'RELAY_GUESS') return;
  for (const ch of r.relayChains) if (ch.items.length < 3) ch.items.push({ type: 'guess', text: '(no guess)', by: '?' });
  phase(r, 'RELAY_REVEAL', () => gameOver(r));
  sync(r);
}
function nextTurn(r) {
  if (online(r).length < 2) return gameOver(r);
  let id;
  while (!id) {
    if (!r.queue.length) {
      if (r.round >= r.rounds) {
        if ((r.turnGallery?.length || 0) >= 2) {
          r.artVotes = new Set();
          phase(r, 'ART_VOTE', () => finishArtVote(r));
          return sync(r);
        }
        return gameOver(r);
      }
      newRound(r);
    }
    const next = r.queue.shift(); r.turn++;
    if (r.players.get(next)?.online) id = next;
  }
  clearTimeout(r.sabotageTimer); clearBotTimers(r); r.sabotage = null;
  let coDrawerId = null;
  if (r.coopMode && !r.players.get(id)?.isBot) {
    const others = online(r).filter(p => p.id !== id && !p.isBot);
    if (others.length >= 2) coDrawerId = others[randomInt(others.length)].id;
  }
  const mystery2x = r.round >= 2 && !r.mysteryUsed && randomInt(100) < 35;
  if (mystery2x) r.mysteryUsed = true;
  Object.assign(r, { drawerId: id, coDrawerId, spyId: null, decoyWord: null, spyResult: null, bets: new Set(), allIns: new Set(), word: '', correct: [], drawerPoints: 0, strokes: [], redoStrokes: [], hints: new Set(), theme: 'white', drawerHintUsed: false, mystery2x });
  const tier = r.wordPack === 'family' ? EASY : r.wordPack === 'hard' ? HARD : (r.round <= 1 ? EASY : r.round === 2 ? MEDIUM : HARD);
  const availableWords = wordPool(r, tier);
  const customPool = (r.customWords || []).filter(w => !r.used.has(w));
  if (r.customOnly && (r.customWords?.length || 0) >= 3) {
    let pool = customPool;
    if (pool.length < 3) { for (const w of r.customWords) r.used.delete(w); pool = [...r.customWords]; }
    r.choices = [0, 1, 2].map(() => pool.splice(randomInt(pool.length), 1)[0]);
  } else {
    let pool = availableWords.filter(w => !r.used.has(w));
    if (pool.length < 3) { for (const w of availableWords) r.used.delete(w); pool = [...availableWords]; }
    const picks = [];
    if (customPool.length && !r.categories?.length) picks.push(customPool[randomInt(customPool.length)]);
    while (picks.length < 3) {
      const w = pool.splice(randomInt(pool.length), 1)[0];
      if (!picks.includes(w)) picks.push(w);
    }
    r.choices = picks;
  }
  phase(r, 'WORD_SELECTION', () => startDrawing(r, r.choices[randomInt(3)]));
  if (r.players.get(id)?.isBot) {
    const t = setTimeout(() => { if (r.phase === 'WORD_SELECTION') startDrawing(r, r.choices[randomInt(3)]); }, 1200);
    (r.botTimers ||= []).push(t);
  }
  strokesOut(r); sync(r);
}
function startDrawing(r, word) {
  r.word = word; r.used.add(word);
  if (r.spyMode) {
    const cands = online(r).filter(p => !p.isBot && p.id !== r.drawerId && p.id !== r.coDrawerId);
    if (cands.length >= 2) {
      r.spyId = cands[randomInt(cands.length)].id;
      const tier = r.wordPack === 'family' ? EASY : r.wordPack === 'hard' ? HARD : (r.round <= 1 ? EASY : r.round === 2 ? MEDIUM : HARD);
      r.decoyWord = tier.find(w => w !== word) || 'Mystery';
    }
  }
  phase(r, 'DRAWING', () => endDrawing(r));
  r.hintTimer = setTimeout(() => {
    const idx = [...word].map((c, i) => c === ' ' ? -1 : i).filter(i => i >= 0);
    r.hints.add(idx[randomInt(idx.length)]); sync(r);
  }, r.speedMode ? 12000 : isBlitz(r) ? 15000 : 30000);
  clearBotTimers(r);
  if (r.players.get(r.drawerId)?.isBot) runBotDraw(r);
  runBotGuesses(r);
  sync(r);
}
function finishSpyVote(r) {
  if (r.phase !== 'SPY_VOTE') return;
  const counts = new Map();
  for (const tid of r.spyVotes.values()) counts.set(tid, (counts.get(tid) || 0) + 1);
  let topId = null, topC = 0;
  for (const [tid, c] of counts) if (c > topC) { topId = tid; topC = c; }
  const caught = topId === r.spyId;
  const spy = r.players.get(r.spyId);
  if (caught) {
    for (const p of r.players.values()) if (p.online && p.id !== r.spyId) { p.score += 100; recordPoints(r, p.id, 'bonuses', 100); }
  } else if (spy) { spy.score += 150; recordPoints(r, spy.id, 'bonuses', 150); }
  r.spyResult = { spyName: spy?.name || '?', caught };
  reveal(r);
}
function endDrawing(r) {
  if (r.phase !== 'DRAWING') return;
  clearBotTimers(r);
  if (r.spyMode && r.spyId) {
    r.spyVotes = new Map();
    phase(r, 'SPY_VOTE', () => finishSpyVote(r));
    return sync(r);
  }
  reveal(r);
}
function reveal(r) {
  if (!['DRAWING', 'SPY_VOTE'].includes(r.phase)) return;
  clearBotTimers(r);
  for (const p of r.players.values()) {
    if (p.id !== r.drawerId && p.id !== r.coDrawerId && !guessed(r, p.id)) {
      p.streak = 0;
      if (r.allIns?.has(p.id)) {
        const reducedScore = Math.floor(p.score / 2);
        recordPoints(r, p.id, 'bonuses', reducedScore - p.score);
        p.score = reducedScore;
      }
    }
  }
  if (r.strokes.length) {
    const d1 = r.players.get(r.drawerId)?.name || '';
    const d2 = r.coDrawerId ? r.players.get(r.coDrawerId)?.name : '';
    const entry = { id: randomUUID(), word: r.word, drawerId: r.drawerId, drawer: d2 ? `${d1} & ${d2}` : d1, guesses: r.correct.length, theme: r.theme || 'white', strokes: r.strokes, votes: 0 };
    r.turnGallery = [...(r.turnGallery || []), entry].sort((a, b) => b.guesses - a.guesses).slice(0, 4);
    if (!r.bestTurn || r.correct.length >= r.bestTurn.guesses) r.bestTurn = entry;
  }
  phase(r, 'TURN_REVEAL', () => nextTurn(r)); sync(r);
}
function checkAll(r) {
  const g = online(r).filter(p => p.id !== r.drawerId && p.id !== r.coDrawerId);
  if (r.phase !== 'DRAWING' || !g.length || !g.every(p => guessed(r, p.id))) return;
  const d = r.players.get(r.drawerId), d2 = r.coDrawerId && r.players.get(r.coDrawerId);
  const mult = (isBlitz(r) ? 2 : 1) * (r.mystery2x ? 2 : 1);
  if (d) { d.score += 100 * mult; r.drawerPoints += 100 * mult; recordPoints(r, d.id, 'drawer', 100 * mult); }
  if (d2) { d2.score += 100 * mult; recordPoints(r, d2.id, 'drawer', 100 * mult); }
  endDrawing(r);
}
function gameOver(r) {
  clearBotTimers(r);
  const ranked = online(r).sort((a, b) => b.score - a.score);
  if (!r.suddenDeathDone && ranked.length >= 2 && ranked[0].score > 0 && ranked[0].score === ranked[1].score) {
    r.suddenDeathDone = true;
    r.suddenDeath = true;
    const tied = new Set([ranked[0].id, ranked[1].id]);
    const drw = online(r).find(p => !p.isBot && !tied.has(p.id)) || online(r).find(p => !p.isBot) || ranked[0];
    Object.assign(r, { drawerId: drw.id, coDrawerId: null, spyId: null, correct: [], drawerPoints: 0, strokes: [], redoStrokes: [], hints: new Set(), theme: 'white', bets: new Set() });
    const w = HARD[randomInt(HARD.length)];
    strokesOut(r);
    return startDrawing(r, w);
  }
  r.suddenDeath = false;
  if (ranked[0] && ranked[0].score > 0) {
    ranked[0].matchWins = (ranked[0].matchWins || 0) + 1;
    if (!ranked[0].frame || ranked[0].frame === 'none') ranked[0].frame = 'gold';
    if (!ranked[0].isBot) {
      hallOfFame.topScores = [...hallOfFame.topScores, { name: ranked[0].name, score: ranked[0].score, date: Date.now() }]
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
    }
  }
  if (r.stats?.fastest && (!hallOfFame.fastestGuess || r.stats.fastest.ms < hallOfFame.fastestGuess.ms)) {
    hallOfFame.fastestGuess = { name: r.stats.fastest.name, ms: r.stats.fastest.ms, secs: (r.stats.fastest.ms / 1000).toFixed(1) };
  }
  saveHallOfFame();
  phase(r, 'GAME_OVER'); r.drawerId = null; r.coDrawerId = null; sync(r);
}
const addFeed = (r, item) => { r.feed = [...r.feed, { key: randomUUID(), ...item }].slice(-14); };

io.on('connection', socket => {
  const ctx = () => {
    const r = rooms.get(socket.data.code);
    return [r, r?.players.get(socket.data.id) || r?.spectators?.get(socket.data.id)];
  };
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
      r = createRoom(code);
      rooms.set(code, r);
    }
    socket.data = { code }; socket.join([code, code + ':tv']);
    ack({ code }); socket.emit('draw:sync', r.strokes); socket.emit('state:sync', view(r));
  });
  on('room:info', ({ code }, ack) => {
    const r = rooms.get(String(code).toUpperCase());
    ack(r ? { taken: [...r.players.values()].map(q => q.avatar) } : { error: 'Room not found' });
  });
  on('player:join', ({ code, name, avatar, frame, spectate }, ack) => {
    const r = rooms.get(String(code).toUpperCase());
    name = String(name || '').trim().slice(0, 14);
    if (!r) return ack({ error: 'Room not found. Check the code on the TV.' });
    if (!name) return ack({ error: 'Enter your name.' });
    if (r.locked) return ack({ error: 'Room is locked by the host.' });
    if (spectate || r.players.size >= (r.isPublic ? 8 : 10) || r.phase !== 'WAITING') {
      r.spectators ||= new Map();
      const sp = { id: randomUUID(), name, avatar: Number.isInteger(avatar) ? avatar : 0, isSpectator: true };
      r.spectators.set(sp.id, sp);
      socket.data = { code: r.code, id: sp.id }; socket.join([r.code, sp.id]);
      ack({ playerId: sp.id }); socket.emit('draw:sync', r.strokes); sync(r);
      return;
    }
    const used = new Set([...r.players.values()].map(q => q.avatar));
    if (Number.isInteger(avatar) && avatar >= 0 && avatar < AVATAR_COUNT) {
      if (used.has(avatar)) return ack({ error: 'That character was just taken. Pick another.' });
    } else avatar = [...Array(AVATAR_COUNT).keys()].find(i => !used.has(i));
    const FRAMES = new Set(['none', 'gold', 'neon', 'fire', 'frost']);
    const p = { id: randomUUID(), name, avatar, frame: FRAMES.has(frame) ? frame : 'none', score: 0, ready: false };
    r.players.set(p.id, p); ack({ playerId: p.id }); attach(r, p);
  });
  on('quick:join', ({ name }, ack) => {
    name = String(name || '').trim().slice(0, 14);
    if (!name) return ack({ error: 'Enter your name.' });
    let r = [...rooms.values()].find(room => room.isPublic && room.phase === 'WAITING'
      && room.players.size < 8 && online(room).length < 8);
    if (!r) {
      let code;
      do code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[randomInt(24)]).join('');
      while (rooms.has(code));
      r = createRoom(code, true);
      rooms.set(code, r);
    }
    const used = new Set([...r.players.values()].map(q => q.avatar));
    const avatar = [...Array(AVATAR_COUNT).keys()].find(i => !used.has(i));
    const p = { id: randomUUID(), name, avatar, frame: 'none', score: 0, ready: false };
    r.players.set(p.id, p);
    attach(r, p);
    ack({ code: r.code, playerId: p.id });
  });
  on('player:ready', ({ ready }, ack) => {
    const [r, p] = ctx();
    if (!p || !r.players.has(p.id) || r.phase !== 'WAITING' || p.isBot) return ack({ error: 'Cannot change ready status now.' });
    p.ready = Boolean(ready);
    ack({ ok: true });
    sync(r);
  });
  on('player:rejoin', ({ code, playerId }, ack) => {
    const r = rooms.get(code), p = r?.players.get(playerId);
    if (!p) return ack({ error: 'Session expired. Join again.' });
    ack({ playerId }); attach(r, p);
  });
  on('word:submit', ({ word }, ack) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'WAITING') return;
    const w = String(word || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (w.length < 2) return ack({ error: 'Too short' });
    r.customWords ||= [];
    if (r.customWords.length >= 30) return ack({ error: 'Word limit reached' });
    if (r.customWords.some(x => x.toLowerCase() === w.toLowerCase())) return ack({ error: 'Already added' });
    r.customWords.push(w);
    ack({ ok: true }); sync(r);
  });
  on('word:remove', ({ word }, ack) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'WAITING') return ack({ error: 'Only the host can remove words in the lobby.' });
    const index = (r.customWords || []).findIndex(entry => entry.toLowerCase() === String(word || '').toLowerCase());
    if (index < 0) return ack({ error: 'Word not found.' });
    r.customWords.splice(index, 1);
    ack({ ok: true });
    sync(r);
  });
  on('bot:add', () => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'WAITING' || r.players.size >= (r.isPublic ? 8 : 10)) return;
    const bots = [...r.players.values()].filter(q => q.isBot).length;
    const used = new Set([...r.players.values()].map(q => q.avatar));
    const av = [...Array(AVATAR_COUNT).keys()].find(i => !used.has(i)) ?? 0;
    const b = { id: 'bot-' + randomUUID(), name: BOT_NAMES[bots % BOT_NAMES.length], avatar: av, score: 0, online: true, isBot: true, streak: 0 };
    r.players.set(b.id, b);
    sync(r);
  });
  on('game:start', ({ rounds, wordPack, chaos, speedMode, customOnly, teamMode, coopMode, relayMode, spyMode, inkMode, fogMode, noBlanksMode, oneLineMode, categories }) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'WAITING' || online(r).length < 2
      || online(r).some(player => !player.isBot && player.id !== r.hostId && !player.ready)) return;
    r.rounds = [1, 2, 3].includes(rounds) ? rounds : 2;
    r.wordPack = ['all', 'family', 'hard'].includes(wordPack) ? wordPack : 'all';
    r.categories = Array.isArray(categories) ? [...new Set(categories.filter(category => Object.hasOwn(WORD_CATEGORIES, category)))].slice(0, 4) : [];
    r.chaos = Boolean(chaos);
    r.speedMode = Boolean(speedMode);
    r.customOnly = Boolean(customOnly);
    r.teamMode = Boolean(teamMode);
    r.coopMode = Boolean(coopMode);
    r.relayMode = Boolean(relayMode);
    r.spyMode = Boolean(spyMode);
    r.inkMode = Boolean(inkMode);
    r.fogMode = Boolean(fogMode);
    r.noBlanksMode = Boolean(noBlanksMode);
    r.oneLineMode = Boolean(oneLineMode);
    let ti = 0;
    for (const q of r.players.values()) { q.streak = 0; q.rerollUsed = false; q.team = r.teamMode ? (ti++ % 2 === 0 ? 'orange' : 'blue') : null; }
    r.stats = {
      fastest: null, close: new Map(), fav: new Map(), attempts: new Map(), correctGuesses: new Map(), wrong: new Map(),
      midpointScores: r.rounds === 1 ? new Map([...r.players.values()].map(q => [q.id, q.score])) : null,
      pointBreakdown: new Map([...r.players.values()].map(q => [q.id, { guesses: 0, bonuses: 0, drawer: 0 }]))
    };
    r.round = 0; r.mysteryUsed = false; r.mystery2x = false; r.feed = []; r.bestTurn = null; r.turnGallery = []; r.crowdWinner = null; r.strokes = []; r.suddenDeath = false; r.suddenDeathDone = false; strokesOut(r);
    if (r.relayMode && online(r).filter(q => !q.isBot).length >= 2) return startRelay(r);
    newRound(r); nextTurn(r);
  });
  on('relay:draw', ({ strokes: st }) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'RELAY_DRAW') return;
    const ch = r.relayChains?.find(c => c.ownerId === p.id);
    if (!ch || ch.items.length >= 2) return;
    ch.items.push({ type: 'draw', strokes: Array.isArray(st) ? st.slice(0, 500) : [], by: p.name });
    if (r.relayChains.every(c => c.items.length >= 2)) advanceRelayGuess(r);
    else sync(r);
  });
  on('relay:guess', ({ text }) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'RELAY_GUESS') return;
    const idx = r.relayChains?.findIndex(c => c.ownerId === p.id);
    if (idx < 0) return;
    const target = r.relayChains[(idx + 1) % r.relayChains.length];
    if (target.items.length >= 3) return;
    target.items.push({ type: 'guess', text: norm(text).slice(0, 40) || '?', by: p.name });
    if (r.relayChains.every(c => c.items.length >= 3)) advanceRelayReveal(r);
    else sync(r);
  });
  on('relay:done', () => {
    const [r, p] = ctx();
    if (p && p.id === r.hostId && r.phase === 'RELAY_REVEAL') gameOver(r);
  });
  on('game:again', () => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'GAME_OVER') return;
    for (const q of r.players.values()) { q.score = 0; q.streak = 0; q.rerollUsed = false; q.team = null; if (!q.online) r.players.delete(q.id); }
    r.used.clear();
    clearTimeout(r.sabotageTimer);
    Object.assign(r, { correct: [], strokes: [], redoStrokes: [], feed: [], bestTurn: null, turnGallery: [], crowdWinner: null, sabotage: null, stats: null });
    phase(r, 'WAITING'); strokesOut(r); sync(r);
  });
  on('art:vote', ({ artId }) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'ART_VOTE' || r.artVotes?.has(p.id)) return;
    const art = r.turnGallery?.find(g => g.id === artId);
    if (!art) return;
    r.artVotes.add(p.id);
    art.votes++;
    const humans = online(r).filter(q => !q.isBot).length;
    if (r.artVotes.size >= humans) finishArtVote(r);
    else sync(r);
  });
  on('word:choose', ({ word }) => {
    const [r, p] = ctx();
    if (p && r.phase === 'WORD_SELECTION' && p.id === r.drawerId && r.choices.includes(word)) startDrawing(r, word);
  });
  on('word:reroll', () => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'WORD_SELECTION' || p.id !== r.drawerId || p.rerollUsed) return;
    p.rerollUsed = true;
    const tier = r.wordPack === 'family' ? EASY : r.wordPack === 'hard' ? HARD : (r.round <= 1 ? EASY : r.round === 2 ? MEDIUM : HARD);
    const availableWords = r.customOnly && (r.customWords?.length || 0) >= 3 ? r.customWords : wordPool(r, tier);
    let pool = availableWords.filter(w => !r.used.has(w) && !r.choices.includes(w));
    if (pool.length < 3) pool = availableWords.filter(w => !r.choices.includes(w));
    r.choices = [0, 1, 2].map(() => pool.splice(randomInt(pool.length), 1)[0]);
    sync(r);
  });
  on('room:lock', ({ locked }, ack) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId) return ack({ error: 'Only host can lock room.' });
    r.locked = Boolean(locked);
    ack({ ok: true, locked: r.locked });
    sync(r);
  });
  on('player:kick', ({ targetId }, ack) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || !targetId || targetId === r.hostId) return ack({ error: 'Cannot kick player.' });
    const target = r.players.get(targetId);
    if (!target) return ack({ error: 'Player not found.' });
    clearTimeout(target.dropTimer);
    r.players.delete(targetId);
    r.queue = r.queue.filter(id => id !== targetId);
    io.to(targetId).emit('kicked', { reason: 'Removed by host' });
    ack({ ok: true });
    if (r.drawerId === targetId && r.phase === 'DRAWING') reveal(r);
    else if (r.drawerId === targetId && r.phase === 'WORD_SELECTION') nextTurn(r);
    else { sync(r); checkAll(r); }
  });
  on('turn:skip', () => {
    const [r, p] = ctx();
    if (p && r.phase === 'DRAWING' && (p.id === r.drawerId || p.id === r.coDrawerId || p.id === r.hostId)) reveal(r);
    else if (p && r.phase === 'WORD_SELECTION' && p.id === r.hostId) nextTurn(r);
  });
  const MOODS = new Set(['', '😎', '🤯', '😴', '🔥']);
  on('mood:set', ({ mood }) => {
    const [r, p] = ctx();
    if (p && MOODS.has(mood)) { p.mood = mood; sync(r); }
  });
  const PLAYER_FRAMES = new Set(['none', 'gold', 'neon', 'fire', 'frost']);
  on('frame:set', ({ frame }) => {
    const [r, p] = ctx();
    if (p && PLAYER_FRAMES.has(frame)) { p.frame = frame; sync(r); }
  });
  const drawer = () => {
    const [r, p] = ctx();
    if (!p) return null;
    if (r.phase === 'WAITING') return r;
    return r.phase === 'DRAWING' && (p.id === r.drawerId || p.id === r.coDrawerId) ? r : null;
  };
  const points = a => (Array.isArray(a) ? a.slice(0, 100) : [])
    .filter(q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite))
    .map(q => q.map(v => Math.min(1, Math.max(0, v))));
  on('draw:start', ({ id, color, size, pts, mirror, shape, brushType }) => {
    const r = drawer(), [, p] = ctx();
    if (!r || r.strokes.length >= 1000 || (color !== 'rainbow' && !/^#[0-9a-f]{6}$/i.test(color))) return;
    const sh = ['free', 'line', 'circle', 'box'].includes(shape) ? shape : 'free';
    const bt = ['pen', 'spray', 'marker'].includes(brushType) ? brushType : 'pen';
    const s = { id: String(id), color, size: Math.min(0.08, Math.max(0.002, +size || 0.01)), mirror: Boolean(mirror), shape: sh, brushType: bt, points: points(pts), ...(r.phase === 'WAITING' ? { by: p?.name } : {}) };
    r.strokes.push(s); r.redoStrokes = []; socket.to(r.code).emit('draw:start', s);
    if (r.phase === 'WAITING') sync(r);
  });
  on('draw:move', ({ id, pts, replaceEnd }) => {
    const r = drawer(), s = r?.strokes.find(st => st.id === id); if (!s || s.points.length > 3000) return;
    const clean = points(pts);
    if (!clean.length) return;
    if (replaceEnd && s.shape && s.shape !== 'free') {
      if (s.points.length > 1) s.points[1] = clean[0]; else s.points.push(clean[0]);
    } else s.points.push(...clean);
    socket.to(r.code).emit('draw:move', { id, pts: clean, replaceEnd: Boolean(replaceEnd) });
  });
  const STAMPS = new Set(['👀', '⭐', '💥', '❤️', '👑']);
  on('draw:stamp', ({ id, emoji, size, x, y, mirror }) => {
    const r = drawer(), [, p] = ctx();
    if (!r || r.strokes.length >= 1000 || !STAMPS.has(emoji) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const st = { id: String(id), type: 'stamp', emoji, size: Math.min(0.08, Math.max(0.005, +size || 0.02)), mirror: Boolean(mirror), x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)), ...(r.phase === 'WAITING' ? { by: p?.name } : {}) };
    r.strokes.push(st); r.redoStrokes = []; socket.to(r.code).emit('draw:stamp', st);
    if (r.phase === 'WAITING') sync(r);
  });
  on('draw:fill', ({ id, color, x, y }) => {
    const r = drawer(), [, p] = ctx();
    if (!r || r.strokes.length >= 1000 || !/^#[0-9a-f]{6}$/i.test(color)) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const f = { id: String(id), type: 'fill', color, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)), ...(r.phase === 'WAITING' ? { by: p?.name } : {}) };
    r.strokes.push(f); r.redoStrokes = []; socket.to(r.code).emit('draw:fill', f);
    if (r.phase === 'WAITING') sync(r);
  });
  on('draw:theme', ({ theme }) => {
    const r = drawer();
    if (r && r.phase === 'DRAWING' && ['white', 'chalk', 'neon'].includes(theme)) { r.theme = theme; sync(r); }
  });
  on('hint:reveal', () => {
    const r = drawer();
    if (!r || r.phase !== 'DRAWING' || r.drawerHintUsed) return;
    const unrevealed = [...r.word].map((c, i) => (c !== ' ' && !r.hints.has(i) ? i : -1)).filter(i => i >= 0);
    if (!unrevealed.length) return;
    r.hints.add(unrevealed[randomInt(unrevealed.length)]);
    r.drawerHintUsed = true;
    sync(r);
  });
  on('draw:undo', () => { const r = drawer(); if (r?.strokes.length) { r.redoStrokes ||= []; r.redoStrokes.push(r.strokes.pop()); strokesOut(r); if (r.phase === 'WAITING') sync(r); } });
  on('draw:redo', () => { const r = drawer(); if (r?.redoStrokes?.length) { r.strokes.push(r.redoStrokes.pop()); strokesOut(r); if (r.phase === 'WAITING') sync(r); } });
  on('draw:clear', () => { const r = drawer(); if (r) { r.strokes = []; r.redoStrokes = []; strokesOut(r); if (r.phase === 'WAITING') sync(r); } });
  on('turn:continue', () => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'TURN_REVEAL') return;
    clearTimeout(r.timer);
    nextTurn(r);
  });
  on('player:leave', (_, ack) => {
    const [r, p] = ctx();
    if (!r || !p) return ack({ error: 'Player session not found.' });
    if (r.spectators?.has(p.id)) {
      r.spectators.delete(p.id);
      socket.leave(p.id);
      socket.leave(r.code);
      socket.data = {};
      ack({ ok: true });
      sync(r);
      return;
    }
    if (!r.players.has(p.id)) return ack({ error: 'Player session not found.' });
    clearTimeout(p.dropTimer);
    r.players.delete(p.id);
    r.queue = r.queue.filter(id => id !== p.id);
    if (r.hostId === p.id) r.hostId = online(r).find(q => !q.isBot)?.id || null;
    socket.leave(p.id);
    socket.leave(r.code);
    socket.data = {};
    ack({ ok: true });
    if (r.drawerId === p.id && r.phase === 'DRAWING') reveal(r);
    else if (r.drawerId === p.id && r.phase === 'WORD_SELECTION') nextTurn(r);
    else { sync(r); checkAll(r); }
  });
  const REACTIONS = new Set(['😂', '🔥', '👏', '🤯', '❤️', '🎨']);
  on('react', ({ emoji }) => {
    const [r, p] = ctx();
    if (!p || !REACTIONS.has(emoji)) return;
    const now = Date.now();
    if (now - (socket.data.lastReact || 0) < 250) return;
    socket.data.lastReact = now;
    if (r.stats && r.drawerId && ['DRAWING', 'TURN_REVEAL'].includes(r.phase))
      r.stats.fav.set(r.drawerId, (r.stats.fav.get(r.drawerId) || 0) + 1);
    io.to(r.code + ':tv').emit('react', { id: randomUUID(), emoji, name: p.name });
  });
  on('sabotage', ({ type }) => {
    const [r, p] = ctx();
    if (!r?.chaos || r.phase !== 'DRAWING' || !p || p.id === r.drawerId || p.score < 50 || r.sabotage) return;
    if (!['flip', 'blind', 'tiny', 'gray'].includes(type)) return;
    p.score -= 50;
    recordPoints(r, p.id, 'bonuses', -50);
    r.sabotage = { type, by: p.name, endsAt: Date.now() + 5500 };
    clearTimeout(r.sabotageTimer);
    r.sabotageTimer = setTimeout(() => { r.sabotage = null; sync(r); }, 5500);
    sync(r);
  });
  on('bet:place', () => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'WORD_SELECTION' || p.id === r.drawerId || p.score < 50 || r.bets?.has(p.id)) return;
    p.score -= 50;
    recordPoints(r, p.id, 'bonuses', -50);
    r.bets.add(p.id);
    sync(r);
  });
  on('allin:place', () => {
    const [r, p] = ctx();
    const isFinal = r?.round >= r?.rounds && !r?.queue?.length;
    if (!p || r.phase !== 'DRAWING' || !isFinal || p.id === r.drawerId || p.id === r.coDrawerId || guessed(r, p.id) || p.score <= 0) return;
    r.allIns ||= new Set();
    if (r.allIns.has(p.id)) return;
    r.allIns.add(p.id);
    sync(r);
  });
  on('spy:vote', ({ targetId }) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'SPY_VOTE' || r.spyVotes?.has(p.id) || !r.players.has(targetId)) return;
    r.spyVotes.set(p.id, targetId);
    const humans = online(r).filter(q => !q.isBot).length;
    if (r.spyVotes.size >= humans) finishSpyVote(r);
    else sync(r);
  });
  const TAUNTS = new Set(['drum', 'rimshot', 'buzzer']);
  on('taunt', ({ kind }) => {
    const [r, p] = ctx();
    if (!p || !TAUNTS.has(kind)) return;
    const now = Date.now();
    if (now - (socket.data.lastTaunt || 0) < 2000) return;
    socket.data.lastTaunt = now;
    io.to(r.code + ':tv').emit('taunt', { id: randomUUID(), kind, name: p.name });
  });
  const QUICK_CHATS = new Set(['Picasso! 🎨', 'What is that?! 😂', 'No way! 😱', 'Big brain 🧠']);
  on('chat:quick', ({ text }) => {
    const [r, p] = ctx();
    if (!p || !QUICK_CHATS.has(text)) return;
    const now = Date.now();
    if (now - (socket.data.lastQuick || 0) < 2000) return;
    socket.data.lastQuick = now;
    addFeed(r, { name: p.name, avatar: p.avatar, text });
    sync(r);
  });
  on('guess', ({ text }, ack) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'DRAWING' || p.id === r.drawerId || p.id === r.coDrawerId || guessed(r, p.id)) return;
    const g = norm(text).slice(0, 40), gs = squash(g), ws = squash(r.word); if (!gs) return;
    if (r.stats) r.stats.attempts.set(p.id, (r.stats.attempts.get(p.id) || 0) + 1);
    if (gs === ws) { // 'autorickshaw' matches 'Auto Rickshaw'
      const mult = (isBlitz(r) ? 2 : 1) * (r.noBlanksMode ? 1.5 : 1) * (r.mystery2x ? 2 : 1);
      p.streak = (p.streak || 0) + 1;
      const bonus = p.streak >= 2 ? 50 : 0;
      const turnDur = r.suddenDeath ? 20000 : r.speedMode ? 25000 : isBlitz(r) ? 30000 : TIME.DRAWING;
      const elapsed = Math.max(0, turnDur - Math.max(0, r.endsAt - Date.now()));
      const betWin = r.bets?.has(p.id) && elapsed <= 20000 ? 150 : 0;
      const lightning = elapsed <= 8000 ? 50 : 0;
      const basePts = Math.round(RANK[Math.min(r.correct.length, 4)] * mult);
      const beforeAllIn = basePts + bonus + betWin + lightning;
      const allInBonus = r.allIns?.has(p.id) ? beforeAllIn : 0;
      const pts = beforeAllIn + allInBonus;
      p.score += pts; r.correct.push({ id: p.id, name: p.name, points: pts });
      if (r.stats) r.stats.correctGuesses.set(p.id, (r.stats.correctGuesses.get(p.id) || 0) + 1);
      recordPoints(r, p.id, 'guesses', basePts);
      recordPoints(r, p.id, 'bonuses', bonus + betWin + lightning + allInBonus);
      if (lightning) io.to(r.code + ':tv').emit('lightning', { id: randomUUID(), name: p.name });
      if (r.stats && (!r.stats.fastest || elapsed < r.stats.fastest.ms)) r.stats.fastest = { name: p.name, ms: elapsed };
      const d = r.players.get(r.drawerId); if (d) { d.score += 100 * mult; r.drawerPoints += 100 * mult; recordPoints(r, d.id, 'drawer', 100 * mult); }
      const d2 = r.coDrawerId && r.players.get(r.coDrawerId); if (d2) { d2.score += 100 * mult; recordPoints(r, d2.id, 'drawer', 100 * mult); }
      addFeed(r, { ok: true, name: p.name, avatar: p.avatar, streak: p.streak, points: pts, fastest: r.correct.length === 1 });
      ack({ correct: true, streak: p.streak }); sync(r); checkAll(r);
    } else if (gs.includes(ws) || lev(gs, ws) <= (ws.length <= 4 ? 1 : 2)) {
      if (r.stats) r.stats.close.set(p.id, (r.stats.close.get(p.id) || 0) + 1);
      if (r.stats) r.stats.wrong.set(p.id, (r.stats.wrong.get(p.id) || 0) + 1);
      ack({ close: true, temp: 'hot' }); // kept off the TV so it can't leak the answer
    }
    else {
      const temp = lev(gs, ws) <= 4 ? 'warm' : 'cold';
      if (r.stats) r.stats.wrong.set(p.id, (r.stats.wrong.get(p.id) || 0) + 1);
      addFeed(r, { name: p.name, avatar: p.avatar, text: g }); ack({ temp }); sync(r);
    }
  });
  socket.on('disconnect', async () => {
    const [r, p] = ctx(); if (!p) return;
    if (p.isSpectator) { r.spectators?.delete(p.id); sync(r); return; }
    if ((await io.in(p.id).fetchSockets()).length) return;
    p.online = false; sync(r); checkAll(r);
    clearTimeout(p.dropTimer);
    p.dropTimer = setTimeout(() => {
      if (r.phase === 'WAITING') r.players.delete(p.id);
      if (r.hostId === p.id) r.hostId = online(r).find(q => !q.isBot)?.id || null;
      if (r.drawerId === p.id && r.phase === 'DRAWING') reveal(r);
      else if (r.drawerId === p.id && r.phase === 'WORD_SELECTION') nextTurn(r);
      else sync(r);
    }, 10500);
  });
});
setInterval(() => { // delete rooms left empty for 10 minutes
  for (const [code, r] of rooms) {
    r.idle = io.sockets.adapter.rooms.has(code) ? 0 : r.idle + 1;
    if (r.idle >= 10) { clearTimeout(r.timer); clearTimeout(r.hintTimer); clearTimeout(r.sabotageTimer); clearBotTimers(r); rooms.delete(code); }
  }
}, 60000);
const PORT = process.env.PORT || 3001;
http.listen(PORT, '0.0.0.0', () => console.log(`SketchRush server on :${PORT}`));
