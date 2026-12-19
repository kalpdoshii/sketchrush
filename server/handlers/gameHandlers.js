import { randomInt, randomUUID } from 'crypto';
import { WORD_CATEGORIES } from '../words.js';
import { ALLOWED_SABOTAGES, ALLOWED_WORD_PACKS, RANK, ROOM_LIMITS, TIME } from '../config.js';
import { cleanWord, isSynonymMatch, lev, norm, squash, validateRelayPayload } from '../validation.js';
import { createAdaptiveState } from '../adaptiveDifficulty.js';
import { recognizeDrawing } from '../aiRecognizer.js';
import { scoreCopycatSimilarity } from '../modes.js';

export function registerGameHandlers({ io, on, ctx, engine }) {
  on('word:submit', ({ word }, ack) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'WAITING') return ack({ error: 'Can only add words in the lobby.' });
    const w = cleanWord(word);
    if (w.length < 2) return ack({ error: 'Too short' });
    r.customWords ||= [];
    if (r.customWords.length >= ROOM_LIMITS.MAX_CUSTOM_WORDS) return ack({ error: 'Word limit reached' });
    if (r.customWords.some(x => x.toLowerCase() === w.toLowerCase())) return ack({ error: 'Already added' });
    r.customWords.push(w);
    ack({ ok: true });
    engine.sync(r);
  });

  on('word:remove', ({ word }, ack) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'WAITING') {
      return ack({ error: 'Only the host can remove words in the lobby.' });
    }
    const index = (r.customWords || []).findIndex(entry => entry.toLowerCase() === String(word || '').toLowerCase());
    if (index < 0) return ack({ error: 'Word not found.' });
    r.customWords.splice(index, 1);
    ack({ ok: true });
    engine.sync(r);
  });

  on('game:start', ({ rounds, wordPack, adaptiveMode, chaos, speedMode, customOnly, teamMode, coopMode, relayMode, spyMode, inkMode, fogMode, noBlanksMode, oneLineMode, blindMode, royaleMode, copycatMode, categories }) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'WAITING' || engine.online(r).length < 2
      || engine.online(r).some(player => !player.isBot && player.id !== r.hostId && !player.ready)) return;
    r.rounds = [1, 2, 3].includes(rounds) ? rounds : 2;
    r.wordPack = ALLOWED_WORD_PACKS.has(wordPack) ? wordPack : 'all';
    r.adaptiveMode = Boolean(adaptiveMode);
    r.adaptive = r.adaptiveMode ? createAdaptiveState() : null;
    r.categories = Array.isArray(categories)
      ? [...new Set(categories.filter(category => Object.hasOwn(WORD_CATEGORIES, category)))].slice(0, 4)
      : [];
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
    r.blindMode = Boolean(blindMode);
    r.royaleMode = Boolean(royaleMode);
    r.copycatMode = Boolean(copycatMode);
    r.eliminated = new Set();
    r.lastEliminated = null;
    let ti = 0;
    for (const q of r.players.values()) {
      q.streak = 0;
      q.rerollUsed = false;
      q.team = r.teamMode ? (ti++ % 2 === 0 ? 'orange' : 'blue') : null;
    }
    r.stats = {
      fastest: null,
      close: new Map(),
      fav: new Map(),
      attempts: new Map(),
      correctGuesses: new Map(),
      wrong: new Map(),
      midpointScores: r.rounds === 1 ? new Map([...r.players.values()].map(q => [q.id, q.score])) : null,
      pointBreakdown: new Map([...r.players.values()].map(q => [q.id, { guesses: 0, bonuses: 0, drawer: 0 }])),
    };
    r.round = 0;
    r.mysteryUsed = false;
    r.mystery2x = false;
    r.feed = [];
    r.bestTurn = null;
    r.turnGallery = [];
    r.crowdWinner = null;
    r.strokes = [];
    r.suddenDeath = false;
    r.suddenDeathDone = false;
    r.matchId = null;
    engine.strokesOut(r);
    if (r.copycatMode && engine.online(r).filter(q => !q.isBot).length >= 1) return engine.startCopycat(r);
    if (r.relayMode && engine.online(r).filter(q => !q.isBot).length >= 2) return engine.startRelay(r);
    engine.newRound(r);
    engine.nextTurn(r);
  });

  on('copycat:submit', ({ strokes: st }, ack) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'COPYCAT_DRAW') return ack({ error: 'Not in copycat drawing phase.' });
    if (r.copycatSubs?.has(p.id)) return ack({ error: 'Already submitted.' });
    const result = validateRelayPayload(st);
    if (!result.ok) return ack({ error: result.error });
    const score = scoreCopycatSimilarity(r.copycatRef?.strokes || [], result.strokes);
    r.copycatSubs.set(p.id, {
      playerId: p.id,
      name: p.name,
      avatar: p.avatar,
      strokes: result.strokes,
      ...score,
    });
    ack({ ok: true, ...score });
    const humans = engine.online(r).filter(q => !q.isBot).length;
    if (r.copycatSubs.size >= humans) engine.advanceCopycatReveal(r);
    else engine.sync(r);
  });

  on('copycat:done', () => {
    const [r, p] = ctx();
    if (p && p.id === r.hostId && r.phase === 'COPYCAT_REVEAL') engine.gameOver(r);
  });

  on('relay:draw', ({ strokes: st }, ack) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'RELAY_DRAW') return ack({ error: 'Not in relay drawing phase.' });
    const ch = r.relayChains?.find(c => c.ownerId === p.id);
    if (!ch || ch.items.length >= 2) return ack({ error: 'Drawing already submitted.' });
    const result = validateRelayPayload(st);
    if (!result.ok) return ack({ error: result.error });
    ch.items.push({ type: 'draw', strokes: result.strokes, by: p.name });
    ack({ ok: true });
    if (r.relayChains.every(c => c.items.length >= 2)) engine.advanceRelayGuess(r);
    else engine.sync(r);
  });

  on('relay:guess', ({ text }, ack) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'RELAY_GUESS') return ack({ error: 'Not in relay guessing phase.' });
    const idx = r.relayChains?.findIndex(c => c.ownerId === p.id);
    if (idx < 0) return ack({ error: 'Not part of relay.' });
    const target = r.relayChains[(idx + 1) % r.relayChains.length];
    if (target.items.length >= 3) return ack({ error: 'Guess already submitted.' });
    target.items.push({ type: 'guess', text: norm(text).slice(0, 40) || '?', by: p.name });
    ack({ ok: true });
    if (r.relayChains.every(c => c.items.length >= 3)) engine.advanceRelayReveal(r);
    else engine.sync(r);
  });

  on('relay:done', () => {
    const [r, p] = ctx();
    if (p && p.id === r.hostId && r.phase === 'RELAY_REVEAL') engine.gameOver(r);
  });

  on('game:again', () => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'GAME_OVER') return;
    for (const q of r.players.values()) {
      q.score = 0;
      q.streak = 0;
      q.rerollUsed = false;
      q.team = null;
      if (!q.online) r.players.delete(q.id);
    }
    r.used.clear();
    clearTimeout(r.sabotageTimer);
    Object.assign(r, {
      correct: [],
      strokes: [],
      redoStrokes: [],
      feed: [],
      bestTurn: null,
      turnGallery: [],
      crowdWinner: null,
      sabotage: null,
      stats: null,
      matchId: null,
      eliminated: new Set(),
      lastEliminated: null,
      copycatRef: null,
      copycatSubs: null,
      copycatResults: null,
    });
    engine.phase(r, 'WAITING');
    engine.strokesOut(r);
    engine.sync(r);
  });

  on('art:vote', ({ artId }) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'ART_VOTE' || r.artVotes?.has(p.id)) return;
    const art = r.turnGallery?.find(g => g.id === artId);
    if (!art) return;
    r.artVotes.add(p.id);
    art.votes++;
    const humans = engine.online(r).filter(q => !q.isBot).length;
    if (r.artVotes.size >= humans) engine.finishArtVote(r);
    else engine.sync(r);
  });

  on('word:choose', ({ word }) => {
    const [r, p] = ctx();
    if (p && r.phase === 'WORD_SELECTION' && p.id === r.drawerId && r.choices.includes(word)) {
      engine.startDrawing(r, word);
    }
  });

  on('word:reroll', () => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'WORD_SELECTION' || p.id !== r.drawerId || p.rerollUsed) return;
    p.rerollUsed = true;
    const tier = engine.pickTier(r);
    const availableWords = r.customOnly && (r.customWords?.length || 0) >= 3 ? r.customWords : engine.wordPool(r, tier);
    let pool = availableWords.filter(w => !r.used.has(w) && !r.choices.includes(w));
    if (pool.length < 3) pool = availableWords.filter(w => !r.choices.includes(w));
    r.choices = [0, 1, 2].map(() => pool.splice(randomInt(pool.length), 1)[0]);
    engine.sync(r);
  });

  on('turn:skip', () => {
    const [r, p] = ctx();
    if (p && r.phase === 'DRAWING' && (p.id === r.drawerId || p.id === r.coDrawerId || p.id === r.hostId)) engine.reveal(r);
    else if (p && r.phase === 'WORD_SELECTION' && p.id === r.hostId) engine.nextTurn(r);
  });

  on('turn:continue', () => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'TURN_REVEAL' || r.eliminated?.has(p.id)) return;
    clearTimeout(r.timer);
    engine.nextTurn(r);
  });

  on('sabotage', ({ type }) => {
    const [r, p] = ctx();
    if (!r?.chaos || r.phase !== 'DRAWING' || !p || r.eliminated?.has(p.id) || p.id === r.drawerId || p.score < 50 || r.sabotage) return;
    if (!ALLOWED_SABOTAGES.has(type)) return;
    p.score -= 50;
    engine.recordPoints(r, p.id, 'bonuses', -50);
    r.sabotage = { type, by: p.name, endsAt: Date.now() + 5500 };
    clearTimeout(r.sabotageTimer);
    r.sabotageTimer = setTimeout(() => { r.sabotage = null; engine.sync(r); }, 5500);
    engine.sync(r);
  });

  on('bet:place', () => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'WORD_SELECTION' || r.eliminated?.has(p.id) || p.id === r.drawerId || p.score < 50 || r.bets?.has(p.id)) return;
    p.score -= 50;
    engine.recordPoints(r, p.id, 'bonuses', -50);
    r.bets.add(p.id);
    engine.sync(r);
  });

  on('allin:place', () => {
    const [r, p] = ctx();
    const isFinal = r?.round >= r?.rounds && !r?.queue?.length;
    if (!p || r.phase !== 'DRAWING' || !isFinal || r.eliminated?.has(p.id) || p.id === r.drawerId || p.id === r.coDrawerId || engine.guessed(r, p.id) || p.score <= 0) return;
    r.allIns ||= new Set();
    if (r.allIns.has(p.id)) return;
    r.allIns.add(p.id);
    engine.sync(r);
  });

  on('spy:vote', ({ targetId }) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'SPY_VOTE' || r.eliminated?.has(p.id) || r.spyVotes?.has(p.id) || !r.players.has(targetId)) return;
    r.spyVotes.set(p.id, targetId);
    const humans = engine.online(r).filter(q => !q.isBot).length;
    if (r.spyVotes.size >= humans) engine.finishSpyVote(r);
    else engine.sync(r);
  });

  on('recognize:request', async (_, ack) => {
    const [r, p] = ctx();
    // Only the active drawer can query local sketch recognition (prevents leaking clues to guessers).
    if (!p || r?.phase !== 'DRAWING' || (p.id !== r.drawerId && p.id !== r.coDrawerId)) {
      return ack({ error: 'Only the active drawer can request sketch recognition.' });
    }
    const result = await recognizeDrawing(r.strokes, { topK: 3 });
    ack(result);
  });

  on('guess:typing', () => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'DRAWING' || r.eliminated?.has(p.id) || p.id === r.drawerId || p.id === r.coDrawerId || engine.guessed(r, p.id)) return;
    io.to(r.code + ':tv').emit('guess:typing', { name: p.name });
  });

  on('guess', ({ text }, ack) => {
    const [r, p] = ctx();
    if (!p || r.phase !== 'DRAWING' || r.eliminated?.has(p.id) || p.id === r.drawerId || p.id === r.coDrawerId || engine.guessed(r, p.id)) return;
    const g = norm(text).slice(0, 40);
    const gs = squash(g);
    const ws = squash(r.word);
    if (!gs) return;
    if (r.stats) r.stats.attempts.set(p.id, (r.stats.attempts.get(p.id) || 0) + 1);
    if (gs === ws || isSynonymMatch(gs, ws)) {
      const mult = (engine.isBlitz(r) ? 2 : 1) * (r.noBlanksMode ? 1.5 : 1) * (r.mystery2x ? 2 : 1);
      p.streak = (p.streak || 0) + 1;
      const bonus = p.streak >= 2 ? 50 : 0;
      const turnDur = r.suddenDeath ? 20000 : r.speedMode ? 25000 : engine.isBlitz(r) ? 30000 : TIME.DRAWING;
      const elapsed = Math.max(0, turnDur - Math.max(0, r.endsAt - Date.now()));
      const betWin = r.bets?.has(p.id) && elapsed <= 20000 ? 150 : 0;
      const lightning = elapsed <= 8000 ? 50 : 0;
      const basePts = Math.round(RANK[Math.min(r.correct.length, 4)] * mult);
      const beforeAllIn = basePts + bonus + betWin + lightning;
      const allInBonus = r.allIns?.has(p.id) ? beforeAllIn : 0;
      const pts = beforeAllIn + allInBonus;
      p.score += pts;
      r.correct.push({ id: p.id, name: p.name, points: pts });
      if (r.stats) r.stats.correctGuesses.set(p.id, (r.stats.correctGuesses.get(p.id) || 0) + 1);
      engine.recordPoints(r, p.id, 'guesses', basePts);
      engine.recordPoints(r, p.id, 'bonuses', bonus + betWin + lightning + allInBonus);
      if (lightning) io.to(r.code + ':tv').emit('lightning', { id: randomUUID(), name: p.name });
      if (r.stats && (!r.stats.fastest || elapsed < r.stats.fastest.ms)) r.stats.fastest = { name: p.name, ms: elapsed };
      const d = r.players.get(r.drawerId);
      if (d) { d.score += 100 * mult; r.drawerPoints += 100 * mult; engine.recordPoints(r, d.id, 'drawer', 100 * mult); }
      const d2 = r.coDrawerId && r.players.get(r.coDrawerId);
      if (d2) { d2.score += 100 * mult; engine.recordPoints(r, d2.id, 'drawer', 100 * mult); }
      engine.addFeed(r, { ok: true, name: p.name, avatar: p.avatar, streak: p.streak, points: pts, fastest: r.correct.length === 1 });
      ack({ correct: true, streak: p.streak });
      engine.sync(r);
      engine.checkAll(r);
    } else if (gs.includes(ws) || lev(gs, ws) <= (ws.length <= 4 ? 1 : 2)) {
      if (r.stats) r.stats.close.set(p.id, (r.stats.close.get(p.id) || 0) + 1);
      if (r.stats) r.stats.wrong.set(p.id, (r.stats.wrong.get(p.id) || 0) + 1);
      ack({ close: true, temp: 'hot' });
    } else {
      const temp = lev(gs, ws) <= 4 ? 'warm' : 'cold';
      if (r.stats) r.stats.wrong.set(p.id, (r.stats.wrong.get(p.id) || 0) + 1);
      engine.addFeed(r, { name: p.name, avatar: p.avatar, text: g });
      ack({ temp });
      engine.sync(r);
    }
  });
}
