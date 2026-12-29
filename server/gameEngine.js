import { randomUUID, randomInt } from 'crypto';
import { EASY, MEDIUM, HARD, WORD_CATEGORIES } from './words.js';
import { scheduleBotDrawing } from './botDraw.js';
import { getBotProfile } from './botProfiles.js';
import { computeNextHint } from './hintEngine.js';
import { updateAdaptiveState } from './adaptiveDifficulty.js';
import { getDailyChallenge, pickCopycatReference } from './modes.js';
import { getHallOfFame, recordFastestGuess, recordWinnerScore, saveHallOfFame } from './hallOfFame.js';
import { recordMatchResult } from './progression.js';
import { BOT_QUIPS, BOT_REACTS, RANK, TIME } from './config.js';

export function createGameEngine(io, roomStore, { onGameComplete = null } = {}) {
  const isBlitz = r => r.rounds > 1 && r.round === r.rounds;
  const online = r => [...r.players.values()].filter(p => p.online);
  const activePlayers = r => online(r).filter(p => !r.eliminated?.has(p.id));
  const guessed = (r, id) => r.correct.some(c => c.id === id);

  function clearBotTimers(r) {
    for (const t of r.botTimers || []) clearTimeout(t);
    r.botTimers = [];
  }

  function clearRoomTimers(r) {
    clearTimeout(r.timer);
    clearTimeout(r.hintTimer);
    clearTimeout(r.sabotageTimer);
    clearBotTimers(r);
  }

  function addFeed(r, item) {
    r.feed = [...r.feed, { key: randomUUID(), ...item }].slice(-14);
  }

  function recordPoints(r, playerId, key, amount) {
    const points = r.stats?.pointBreakdown?.get(playerId);
    if (points && amount !== 0) points[key] += amount;
  }

  function wordPool(r, fallback) {
    const selected = (r.categories || []).flatMap(category => WORD_CATEGORIES[category] || []);
    return selected.length ? [...new Set(selected)] : fallback;
  }

  function pickTier(r) {
    if (r.adaptiveMode && r.adaptive?.tier) {
      return r.adaptive.tier === 'HARD' ? HARD : r.adaptive.tier === 'MEDIUM' ? MEDIUM : EASY;
    }
    return r.wordPack === 'family' ? EASY : r.wordPack === 'hard' ? HARD : (r.round <= 1 ? EASY : r.round === 2 ? MEDIUM : HARD);
  }

  // The only place state leaves the server: secret words and session tokens are filtered here.
  function view(r, id) {
    const drawing = r.phase === 'DRAWING';
    const mine = Boolean(id) && (id === r.drawerId || id === r.coDrawerId);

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
        if (player && !player.isBot && (!mostAccurate || accuracy > mostAccurate.accuracy)) {
          mostAccurate = { name: player.name, accuracy: Math.round(accuracy * 100), correct, attempts };
        }
      }
      for (const [pid, count] of r.stats.wrong || []) {
        const player = r.players.get(pid);
        if (player && !player.isBot && count > 0 && (!mostWrong || count > mostWrong.count)) {
          mostWrong = { name: player.name, count };
        }
      }
      for (const [pid, score] of r.stats.midpointScores || []) {
        const player = r.players.get(pid);
        const gain = (player?.score || 0) - score;
        if (player && !player.isBot && gain > 0 && (!biggestComeback || gain > biggestComeback.points)) {
          biggestComeback = { name: player.name, points: gain };
        }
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
      code: r.code,
      phase: r.phase,
      hostId: r.hostId,
      drawerId: r.drawerId,
      coDrawerId: r.coDrawerId || null,
      rounds: r.rounds,
      maxPlayers: roomStore.maxPlayersFor(r),
      categories: r.categories || [],
      wallArtist: r.phase === 'WAITING' ? r.strokes.at(-1)?.by || null : null,
      round: r.round,
      turn: r.turn,
      turns: r.turns,
      timeLeft: Math.max(0, r.endsAt - Date.now()),
      players: [...r.players.values()].map(
        ({ id: pid, name, avatar, frame, score, online: isOn, streak, team, isBot, personality, mood, matchWins, ready }) => ({
          id: pid,
          name,
          avatar,
          frame: frame || 'none',
          score,
          online: isOn,
          streak: streak || 0,
          team: team || null,
          isBot: Boolean(isBot),
          personality: isBot ? (personality || 'artist') : null,
          mood: mood || '',
          wins: matchWins || 0,
          ready: Boolean(ready),
          bet: Boolean(r.bets?.has(pid)),
          guessed: guessed(r, pid),
          eliminated: Boolean(r.eliminated?.has(pid)),
        })
      ),
      blanks: drawing ? (r.noBlanksMode ? '???' : [...r.word].map((c, i) => (c === ' ' || r.hints.has(i) ? c : '_')).join('')) : '',
      word: r.phase === 'TURN_REVEAL' || (drawing && mine) ? r.word : null,
      hints: drawing ? [...(r.hints || [])].map(index => ({ position: index + 1, letter: r.word[index] })) : [],
      choices: r.phase === 'WORD_SELECTION' && id === r.drawerId ? r.choices : null,
      correct: r.correct,
      drawerPoints: r.drawerPoints,
      feed: r.feed,
      you: id,
      chaos: Boolean(r.chaos),
      teamMode: Boolean(r.teamMode),
      coopMode: Boolean(r.coopMode),
      relayMode: Boolean(r.relayMode),
      spyMode: Boolean(r.spyMode),
      inkMode: Boolean(r.inkMode),
      fogMode: Boolean(r.fogMode),
      noBlanksMode: Boolean(r.noBlanksMode),
      oneLineMode: Boolean(r.oneLineMode),
      blindMode: Boolean(r.blindMode),
      royaleMode: Boolean(r.royaleMode),
      copycatMode: Boolean(r.copycatMode),
      lastEliminated: r.lastEliminated || null,
      copycatRef: ['COPYCAT_MEMORIZE', 'COPYCAT_REVEAL'].includes(r.phase) ? r.copycatRef : null,
      copycatDone: r.phase === 'COPYCAT_DRAW' && id ? Boolean(r.copycatSubs?.has(id)) : false,
      copycatResults: r.phase === 'COPYCAT_REVEAL' ? r.copycatResults : null,
      dailyChallenge: getDailyChallenge(),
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
      relayPrompt,
      relayArt,
      relayDone,
      relayChains: r.phase === 'RELAY_REVEAL' ? r.relayChains : null,
      blitz: isBlitz(r),
      mystery2x: Boolean(r.mystery2x),
      adaptiveMode: Boolean(r.adaptiveMode),
      difficultyTier: r.adaptiveMode ? (r.adaptive?.tier || 'EASY') : null,
      difficultyReason: r.adaptiveMode ? (r.adaptive?.reason || null) : null,
      smartClue: drawing ? (r.smartClue || null) : null,
      locked: Boolean(r.locked),
      wordPack: r.wordPack || 'all',
      speedMode: Boolean(r.speedMode),
      hallOfFame: getHallOfFame(),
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
      awards,
    };
  }

  function sync(r) {
    io.to(r.code + ':tv').emit('state:sync', view(r));
    for (const p of r.players.values()) if (p.online) io.to(p.id).emit('state:sync', view(r, p.id));
    for (const sp of r.spectators?.values() || []) io.to(sp.id).emit('state:sync', view(r, sp.id));
  }

  const strokesOut = r => io.to(r.code).emit('draw:sync', r.strokes);

  function phase(r, name, next) {
    clearTimeout(r.timer);
    clearTimeout(r.hintTimer);
    const dur = name === 'DRAWING'
      ? (r.suddenDeath ? 20000 : r.speedMode ? 25000 : isBlitz(r) ? 30000 : TIME.DRAWING)
      : (TIME[name] || 0);
    r.phase = name;
    r.endsAt = Date.now() + dur;
    if (next) r.timer = setTimeout(next, dur);
  }

  function newRound(r) {
    if (r.stats && !r.stats.midpointScores && r.round === Math.ceil(r.rounds / 2)) {
      r.stats.midpointScores = new Map([...r.players.values()].map(p => [p.id, p.score]));
    }
    if (r.royaleMode && r.round >= 1) {
      const candidates = activePlayers(r).sort((a, b) => a.score - b.score);
      if (candidates.length >= 2) {
        const out = candidates[0];
        r.eliminated ||= new Set();
        r.eliminated.add(out.id);
        r.lastEliminated = { id: out.id, name: out.name, score: out.score, round: r.round };
      }
    }
    r.round++;
    r.queue = activePlayers(r).map(p => p.id);
    r.turns = r.queue.length;
    r.turn = 0;
  }

  function runBotGuesses(r) {
    const bots = online(r).filter(p => p.isBot && p.id !== r.drawerId && p.id !== r.coDrawerId);
    for (const b of bots) {
      const profile = getBotProfile(b.personality);
      const t0 = setTimeout(() => {
        if (r.phase !== 'DRAWING' || r.players.get(r.drawerId)?.isBot) return;
        if (Math.random() < profile.reactChance) {
          io.to(r.code + ':tv').emit('react', { id: randomUUID(), emoji: BOT_REACTS[randomInt(BOT_REACTS.length)], name: b.name });
        }
      }, 3500 + randomInt(5000));
      const t1 = setTimeout(() => {
        if (r.phase !== 'DRAWING' || guessed(r, b.id)) return;
        addFeed(r, { name: b.name, avatar: b.avatar, text: profile.quips[randomInt(profile.quips.length)] || BOT_QUIPS[randomInt(BOT_QUIPS.length)] });
        sync(r);
      }, 5000 + randomInt(8000));
      const [minD, maxD] = profile.guessDelayRange;
      const delay = r.speedMode
        ? Math.min(18000, Math.round(minD * 0.6)) + randomInt(6000)
        : isBlitz(r)
          ? Math.round(minD * 0.75) + randomInt(Math.max(2000, Math.round((maxD - minD) * 0.6)))
          : minD + randomInt(Math.max(2000, maxD - minD));
      const t2 = setTimeout(() => {
        if (r.phase !== 'DRAWING' || guessed(r, b.id)) return;
        if (Math.random() < profile.guessChance) {
          const pts = RANK[Math.min(r.correct.length, 4)] * (isBlitz(r) ? 2 : 1) * (r.mystery2x ? 2 : 1);
          b.score += pts;
          r.correct.push({ id: b.id, name: b.name, points: pts });
          if (r.stats) {
            r.stats.correctGuesses.set(b.id, (r.stats.correctGuesses.get(b.id) || 0) + 1);
            r.stats.attempts.set(b.id, (r.stats.attempts.get(b.id) || 0) + 1);
          }
          recordPoints(r, b.id, 'guesses', pts);
          addFeed(r, { ok: true, name: b.name, avatar: b.avatar, points: pts });
          sync(r);
          checkAll(r);
        } else {
          addFeed(r, { name: b.name, avatar: b.avatar, text: profile.quips[randomInt(profile.quips.length)] || BOT_QUIPS[randomInt(BOT_QUIPS.length)] });
          sync(r);
        }
      }, delay);
      r.botTimers.push(t0, t1, t2);
    }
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

  function startCopycat(r) {
    r.round = 1; r.rounds = 1; r.turn = 1; r.turns = 1;
    r.copycatRef = pickCopycatReference();
    r.copycatSubs = new Map();
    r.copycatResults = [];
    phase(r, 'COPYCAT_MEMORIZE', () => advanceCopycatDraw(r));
    sync(r);
  }

  function advanceCopycatDraw(r) {
    if (r.phase !== 'COPYCAT_MEMORIZE') return;
    phase(r, 'COPYCAT_DRAW', () => advanceCopycatReveal(r));
    sync(r);
  }

  function advanceCopycatReveal(r) {
    if (r.phase !== 'COPYCAT_DRAW') return;
    r.copycatResults = [...(r.copycatSubs?.values() || [])].sort((a, b) => b.similarity - a.similarity);
    for (const res of r.copycatResults) {
      const pl = r.players.get(res.playerId);
      if (pl) {
        pl.score += res.points;
        recordPoints(r, pl.id, 'bonuses', res.points);
      }
    }
    phase(r, 'COPYCAT_REVEAL', () => gameOver(r));
    sync(r);
  }

  function nextTurn(r) {
    if (activePlayers(r).length < 2) return gameOver(r);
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
      const next = r.queue.shift();
      r.turn++;
      if (r.players.get(next)?.online && !r.eliminated?.has(next)) id = next;
    }
    clearTimeout(r.sabotageTimer);
    clearBotTimers(r);
    r.sabotage = null;

    let coDrawerId = null;
    if (r.coopMode && !r.players.get(id)?.isBot) {
      const others = online(r).filter(p => p.id !== id && !p.isBot);
      if (others.length >= 2) coDrawerId = others[randomInt(others.length)].id;
    }
    const mystery2x = r.round >= 2 && !r.mysteryUsed && randomInt(100) < 35;
    if (mystery2x) r.mysteryUsed = true;

    Object.assign(r, {
      drawerId: id,
      coDrawerId,
      spyId: null,
      decoyWord: null,
      spyResult: null,
      bets: new Set(),
      allIns: new Set(),
      word: '',
      correct: [],
      drawerPoints: 0,
      strokes: [],
      redoStrokes: [],
      hints: new Set(),
      smartClue: null,
      theme: 'white',
      drawerHintUsed: false,
      mystery2x,
    });

    const tier = pickTier(r);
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
    strokesOut(r);
    sync(r);
  }

  function startDrawing(r, word) {
    r.word = word;
    r.used.add(word);
    if (r.spyMode) {
      const cands = online(r).filter(p => !p.isBot && p.id !== r.drawerId && p.id !== r.coDrawerId);
      if (cands.length >= 2) {
        r.spyId = cands[randomInt(cands.length)].id;
        const tier = pickTier(r);
        r.decoyWord = tier.find(w => w !== word) || 'Mystery';
      }
    }
    phase(r, 'DRAWING', () => endDrawing(r));
    const scale = r.adaptiveMode && r.adaptive?.hintDelayScale ? r.adaptive.hintDelayScale : 1;
    const baseDelay = r.speedMode ? 12000 : isBlitz(r) ? 15000 : 28000;
    // Stage 1: Category + word length clue (never reveals letters)
    const stage1 = computeNextHint(word, r.hints, 1);
    r.smartClue = stage1 ? stage1.clue : null;
    // Stage 2: Reveal first letter progressively
    r.hintTimer = setTimeout(() => {
      if (r.phase !== 'DRAWING' || r.word !== word) return;
      const next = computeNextHint(word, r.hints, r.hints.size === 0 ? 2 : 3);
      if (next?.revealIndex != null) {
        r.hints.add(next.revealIndex);
        r.smartClue = next.clue;
        sync(r);
      }
    }, Math.round(baseDelay * scale));

    clearBotTimers(r);
    const activeDrawer = r.players.get(r.drawerId);
    if (activeDrawer?.isBot) scheduleBotDrawing(r, io, activeDrawer.personality || 'artist').catch(() => {});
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
    } else if (spy) {
      spy.score += 150;
      recordPoints(r, spy.id, 'bonuses', 150);
    }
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
    if (r.adaptiveMode && r.adaptive) {
      const eligible = online(r).filter(p => p.id !== r.drawerId && p.id !== r.coDrawerId).length;
      const guessRatio = eligible > 0 ? r.correct.length / eligible : 0;
      const turnDur = r.suddenDeath ? 20000 : r.speedMode ? 25000 : isBlitz(r) ? 30000 : TIME.DRAWING;
      const avgSolveRatio = r.correct.length > 0 ? Math.max(0.1, Math.min(1, (turnDur - Math.max(0, r.endsAt - Date.now())) / turnDur)) : 1;
      updateAdaptiveState(r.adaptive, { guessRatio, avgSolveRatio });
    }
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
      const entry = {
        id: randomUUID(),
        word: r.word,
        drawerId: r.drawerId,
        drawer: d2 ? `${d1} & ${d2}` : d1,
        guesses: r.correct.length,
        theme: r.theme || 'white',
        strokes: r.strokes,
        votes: 0,
      };
      r.turnGallery = [...(r.turnGallery || []), entry].sort((a, b) => b.guesses - a.guesses).slice(0, 4);
      if (!r.bestTurn || r.correct.length >= r.bestTurn.guesses) r.bestTurn = entry;
    }
    phase(r, 'TURN_REVEAL', () => nextTurn(r));
    sync(r);
  }

  function checkAll(r) {
    const g = activePlayers(r).filter(p => p.id !== r.drawerId && p.id !== r.coDrawerId);
    if (r.phase !== 'DRAWING' || !g.length || !g.every(p => guessed(r, p.id))) return;
    const d = r.players.get(r.drawerId);
    const d2 = r.coDrawerId && r.players.get(r.coDrawerId);
    const mult = (isBlitz(r) ? 2 : 1) * (r.mystery2x ? 2 : 1);
    if (d) { d.score += 100 * mult; r.drawerPoints += 100 * mult; recordPoints(r, d.id, 'drawer', 100 * mult); }
    if (d2) { d2.score += 100 * mult; recordPoints(r, d2.id, 'drawer', 100 * mult); }
    endDrawing(r);
  }

  function gameOver(r) {
    if (r.phase === 'GAME_OVER') return;
    clearBotTimers(r);
    const ranked = online(r).sort((a, b) => b.score - a.score);
    if (!r.suddenDeathDone && ranked.length >= 2 && ranked[0].score > 0 && ranked[0].score === ranked[1].score) {
      r.suddenDeathDone = true;
      r.suddenDeath = true;
      const tied = new Set([ranked[0].id, ranked[1].id]);
      const drw = online(r).find(p => !p.isBot && !tied.has(p.id)) || online(r).find(p => !p.isBot) || ranked[0];
      Object.assign(r, {
        drawerId: drw.id,
        coDrawerId: null,
        spyId: null,
        correct: [],
        drawerPoints: 0,
        strokes: [],
        redoStrokes: [],
        hints: new Set(),
        theme: 'white',
        bets: new Set(),
      });
      const w = HARD[randomInt(HARD.length)];
      strokesOut(r);
      return startDrawing(r, w);
    }
    r.suddenDeath = false;
    if (ranked[0] && ranked[0].score > 0) {
      ranked[0].matchWins = (ranked[0].matchWins || 0) + 1;
      if (!ranked[0].frame || ranked[0].frame === 'none') ranked[0].frame = 'gold';
      if (!ranked[0].isBot) recordWinnerScore(ranked[0].name, ranked[0].score);
    }
    recordFastestGuess(r.stats?.fastest);
    Promise.resolve()
      .then(() => saveHallOfFame())
      .catch(err => {
        const label = err?.code || err?.name || 'Error';
        console.warn('[hallOfFame] Failed to persist hall of fame:', label);
      });
    try {
      const mode = r.copycatMode ? 'copycat' : r.royaleMode ? 'royale' : r.relayMode ? 'relay' : r.blindMode ? 'blind' : r.teamMode ? 'team' : r.chaos ? 'chaos' : r.speedMode ? 'speed' : 'classic';
      const linked = [...r.players.values()].filter(p => !p.isBot && p.accountId).map(p => ({
        userId: p.accountId,
        displayName: p.name,
        score: p.score || 0,
        correctGuesses: r.stats?.correctGuesses?.get(p.id) || 0,
        drawerPoints: r.stats?.pointBreakdown?.get(p.id)?.drawer || 0,
      }));
      if (linked.length) {
        r.matchId ||= randomUUID();
        Promise.resolve()
          .then(() => recordMatchResult({ matchId: r.matchId, roomCode: r.code, mode, durationMs: 0, participants: linked }))
          .catch(err => {
            const label = err?.code || err?.name || 'Error';
            console.warn('[progression] Failed to persist match result:', label);
          });
      }
    } catch {}
    phase(r, 'GAME_OVER');
    r.drawerId = null;
    r.coDrawerId = null;
    sync(r);
    if (onGameComplete && r.partyCode) {
      try {
        onGameComplete({
          partyCode: r.partyCode,
          gameId: 'sketchrush',
          roomCode: r.code,
          summary: {
            winners: ranked.slice(0, 3).map(p => ({ name: p.name, score: p.score || 0 })),
          },
        });
      } catch {}
    }
  }

  return {
    isBlitz,
    online,
    activePlayers,
    guessed,
    clearBotTimers,
    clearRoomTimers,
    addFeed,
    recordPoints,
    wordPool,
    pickTier,
    view,
    sync,
    strokesOut,
    phase,
    newRound,
    finishArtVote,
    startRelay,
    advanceRelayGuess,
    advanceRelayReveal,
    startCopycat,
    advanceCopycatDraw,
    advanceCopycatReveal,
    nextTurn,
    startDrawing,
    finishSpyVote,
    endDrawing,
    reveal,
    checkAll,
    gameOver,
  };
}
