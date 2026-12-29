import { spawn } from 'child_process';
import assert from 'assert';
import { io } from '../client/node_modules/socket.io-client/build/esm/index.js';
import { WORD_CATEGORIES } from './words.js';
import { validateRelayPayload, validateRelayStroke } from './validation.js';
import { recognizeDrawing, registerMlAdapter } from './aiRecognizer.js';
import { computeNextHint } from './hintEngine.js';
import { createAdaptiveState, updateAdaptiveState } from './adaptiveDifficulty.js';
import { applyPersonalityToStrokes, BUILTIN_SKETCHES } from './botDraw.js';
import { getDailyChallenge, scoreCopycatSimilarity } from './modes.js';

// Unit tests for strict relay:draw payload validation
{
  assert.equal(validateRelayPayload('not-an-array').ok, false, 'Rejects non-array relay payload');
  assert.equal(validateRelayPayload([{ id: 's1', color: 'bad', size: 0.02, points: [[0.1, 0.1]] }]).ok, false, 'Rejects invalid hex color');
  assert.equal(validateRelayPayload([{ id: 's1', color: '#111111', size: 0.02, points: [[1.5, 0.1]] }]).ok, false, 'Rejects out-of-range coordinate');
  assert.equal(validateRelayPayload([{ id: 's1', color: '#111111', size: 0.02, points: [[0.1, 0.1]], extra: 'evil' }]).ok, false, 'Rejects unexpected fields');
  assert.equal(validateRelayPayload([{ id: 'st1', type: 'stamp', emoji: '💀', x: 0.5, y: 0.5 }]).ok, false, 'Rejects disallowed stamp emoji');
  assert.equal(validateRelayPayload([{ id: 'st2', type: 'stamp', emoji: '🔥', x: 0.5, y: 0.5 }]).ok, true, 'Accepts Phase 2 expanded stamp emoji');
  assert.equal(validateRelayPayload([{ id: 'sh1', color: '#3b82f6', size: 0.02, shape: 'star', brushType: 'pen', points: [[0.2, 0.2], [0.7, 0.7]] }]).ok, true, 'Accepts Phase 2 star shape');
  assert.equal(validateRelayPayload([{ id: 'sh2', color: '#ef4444', size: 0.02, shape: 'triangle', brushType: 'pen', points: [[0.2, 0.2], [0.7, 0.7]] }]).ok, true, 'Accepts Phase 2 triangle shape');
  assert.equal(validateRelayPayload([{ id: 'sh3', color: '#22c55e', size: 0.02, shape: 'arrow', brushType: 'pen', points: [[0.2, 0.2], [0.7, 0.7]] }]).ok, true, 'Accepts Phase 2 arrow shape');
  assert.equal(validateRelayPayload([{ id: 'f1', type: 'fill', color: '#ef4444', x: 0.5, y: 0.5 }]).ok, true, 'Accepts valid fill item');
  assert.equal(validateRelayPayload([{ id: 's1', color: '#111111', size: 0.02, shape: 'free', brushType: 'pen', points: [[0.1, 0.1], [0.5, 0.5]] }]).ok, true, 'Accepts valid stroke item');
}

// Phase 3 unit tests: AI recognizer, progressive hints, adaptive difficulty, bot personalities
{
  const emptyRec = await recognizeDrawing([]);
  assert.equal(emptyRec.isML, false, 'Default recognizer explicitly reports isML=false');
  assert.equal(emptyRec.predictions.length, 0, 'Empty strokes produce no predictions');

  const sunStrokes = BUILTIN_SKETCHES.sun.map(([color, points], i) => ({ id: `t${i}`, color, size: 0.018, shape: 'free', points }));
  const sunRec = await recognizeDrawing(sunStrokes, { topK: 3, minConfidence: 0.42 });
  assert.equal(sunRec.engine, 'heuristic-template-matcher', 'Reports heuristic engine');
  assert.ok(sunRec.predictions.length >= 1 && sunRec.predictions[0].label === 'sun', 'Matches built-in sun template');
  console.log(`AI heuristic recognizer benchmark: ${sunRec.elapsedMs}ms (top=${sunRec.predictions[0]?.label} ${Math.round(sunRec.predictions[0]?.confidence * 100)}%)`);

  // ML adapter failure fallback
  registerMlAdapter(async () => { throw new Error('Simulated model crash'); });
  const fallbackRec = await recognizeDrawing(sunStrokes, { topK: 3 });
  assert.equal(fallbackRec.isML, false, 'Gracefully falls back to heuristic when ML adapter throws');
  assert.ok(fallbackRec.predictions[0]?.label === 'sun', 'Fallback still returns prediction');
  registerMlAdapter(null);

  // Progressive hints
  const hSet = new Set();
  const h1 = computeNextHint('Dog', hSet, 1);
  assert.ok(h1.clue.includes('Animals') && h1.revealIndex === null, 'Stage 1 gives category clue without revealing letters');
  const h2 = computeNextHint('Dog', hSet, 2);
  assert.equal(h2.revealIndex, 0, 'Stage 2 reveals first letter');
  hSet.add(h2.revealIndex);
  const h3 = computeNextHint('Dog', hSet, 3);
  assert.equal(h3.revealIndex, null, 'Respects <=50% reveal cap for short words');

  // Adaptive difficulty
  const ad = createAdaptiveState();
  updateAdaptiveState(ad, { guessRatio: 1, avgSolveRatio: 0.2 });
  assert.equal(ad.tier, 'EASY', 'Stays calibrating after only 1 turn');
  updateAdaptiveState(ad, { guessRatio: 1, avgSolveRatio: 0.2 });
  assert.equal(ad.tier, 'HARD', 'Raises to HARD after sustained fast accurate play');
  for (let i = 0; i < 6; i++) updateAdaptiveState(ad, { guessRatio: 0, avgSolveRatio: 1 });
  assert.equal(ad.tier, 'EASY', 'Eases to EASY after sustained struggling turns');

  // Bot personalities produce measurable differences & valid strokes
  const houseRaw = BUILTIN_SKETCHES.house.map(([color, points]) => ({ color, size: 0.018, shape: 'free', points }));
  const beginnerStrokes = applyPersonalityToStrokes(houseRaw, 'beginner');
  const masterStrokes = applyPersonalityToStrokes(houseRaw, 'master');
  assert.ok(beginnerStrokes.length < masterStrokes.length, 'Beginner draws fewer detail strokes than Master');
  assert.ok(beginnerStrokes.every(s => validateRelayStroke(s) !== null), 'All beginner strokes pass server validation');
  assert.ok(masterStrokes.every(s => validateRelayStroke(s) !== null), 'All master strokes pass server validation');

  // Phase 4 unit tests: Daily Challenge & Copycat heuristic similarity
  const d1 = getDailyChallenge(new Date('2026-12-19T10:00:00Z'));
  const d2 = getDailyChallenge(new Date('2026-12-19T22:00:00Z'));
  assert.deepEqual(d1, d2, 'Daily challenge is deterministic for the same UTC date');
  const emptySim = scoreCopycatSimilarity(sunStrokes, []);
  assert.equal(emptySim.similarity, 0, 'Empty copycat drawing scores 0%');
  assert.equal(emptySim.method, 'heuristic-geometry', 'Copycat scorer discloses heuristic method');
  const exactSim = scoreCopycatSimilarity(sunStrokes, sunStrokes);
  assert.equal(exactSim.similarity, 100, 'Identical copycat drawing scores 100%');
}

const PORT = 3199;
const SERVER_URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['index.js'], {
  cwd: import.meta.dirname,
  env: { ...process.env, PORT: String(PORT), MAX_ROOMS: '3', RL_WORD_SUBMIT: '4' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('Server startup timeout')), 6000);
  srv.stdout.on('data', d => { if (String(d).includes(`:${PORT}`)) { clearTimeout(t); resolve(); } });
  srv.stderr.on('data', d => console.error(String(d)));
});

const connect = () => new Promise(res => {
  const s = io(SERVER_URL, { transports: ['websocket'] });
  s.on('connect', () => res(s));
});
const emit = (s, ev, data) => new Promise(res => s.emit(ev, data, res));
const waitPhase = (s, phase) => new Promise(res => {
  const f = st => { if (st.phase === phase) { s.off('state:sync', f); res(st); } };
  s.on('state:sync', f);
});

const tv = await connect();
const tv2 = await connect();
const tv3 = await connect();
const p1 = await connect();
const p2 = await connect();
const impersonator = await connect();
const spectator = await connect();
const quick1 = await connect();
const quick2 = await connect();

try {
  // Quick Play uses room #1
  const q1 = await emit(quick1, 'quick:join', { name: 'Quick One' });
  const q2 = await emit(quick2, 'quick:join', { name: 'Quick Two' });
  assert.equal(q2.code, q1.code, 'Quick Play puts players in the same public room');
  assert.ok(q1.playerId && q1.sessionToken && q2.playerId && q2.sessionToken, 'Quick Play issues session tokens');

  // Private room #2
  const { code } = await emit(tv, 'tv:open', {});
  assert.ok(code && code.length === 4, 'Room code generated');

  // Private room #3 hits MAX_ROOMS=3
  const room3 = await emit(tv2, 'tv:open', {});
  assert.ok(room3.code, 'Third room allowed up to MAX_ROOMS=3');
  const blockedRoom = await emit(tv3, 'tv:open', {});
  assert.ok(blockedRoom.error, 'Fourth room rejected when MAX_ROOMS reached');

  const j1 = await emit(p1, 'player:join', { code, name: 'Alice', avatar: 0 });
  const j2 = await emit(p2, 'player:join', { code, name: 'Bob', avatar: 1 });
  assert.ok(j1.playerId && j1.sessionToken && j2.playerId && j2.sessionToken, 'Both players joined with session tokens');

  // Session token protection & anti-impersonation
  const noToken = await emit(impersonator, 'player:rejoin', { code, playerId: j1.playerId });
  assert.ok(noToken.error, 'Rejoin without sessionToken rejected');
  const badToken = await emit(impersonator, 'player:rejoin', { code, playerId: j1.playerId, sessionToken: 'wrong-token-value' });
  assert.ok(badToken.error, 'Rejoin with wrong sessionToken rejected');

  const rejoinedState = new Promise(resolve => p1.once('state:sync', resolve));
  const goodRejoin = await emit(p1, 'player:rejoin', { code, playerId: j1.playerId, sessionToken: j1.sessionToken });
  assert.equal(goodRejoin.playerId, j1.playerId, 'Rejoin with valid sessionToken succeeds');
  const stateAfterRejoin = await rejoinedState;
  assert.ok(stateAfterRejoin.players.every(pl => !('sessionToken' in pl)), 'sessionToken is never leaked in state:sync');

  const spectatorState = new Promise(resolve => spectator.once('state:sync', resolve));
  const spectatorJoin = await emit(spectator, 'player:join', { code, name: 'Viewer', avatar: 2, spectate: true });
  assert.ok(spectatorJoin.playerId, 'Spectator can join the room');
  assert.equal((await spectatorState).isSpectator, true, 'Spectator receives spectator state');
  assert.deepEqual(await emit(spectator, 'player:leave', {}), { ok: true }, 'Spectator can leave explicitly');

  // Custom word submit/remove + rate limit test (RL_WORD_SUBMIT=4)
  assert.ok((await emit(p1, 'word:submit', { word: 'TestWord' })).ok, 'Host can add a custom word');
  assert.ok((await emit(p2, 'word:remove', { word: 'TestWord' })).error, 'Non-host cannot remove custom words');
  assert.ok((await emit(p1, 'word:remove', { word: 'TestWord' })).ok, 'Host can remove a custom word');
  await emit(p1, 'word:submit', { word: 'RateOne' });
  await emit(p1, 'word:submit', { word: 'RateTwo' });
  await emit(p1, 'word:submit', { word: 'RateThree' });
  const rateLimited = await emit(p1, 'word:submit', { word: 'RateFour' });
  assert.ok(rateLimited.error && rateLimited.error.toLowerCase().includes('too many'), 'Rate limiter blocks excessive word:submit');

  // Room lock & kick
  assert.ok((await emit(p1, 'room:lock', { locked: true })).locked, 'Host can lock the room');
  const blockedJoin = await emit(spectator, 'player:join', { code, name: 'Blocked', avatar: 4 });
  assert.ok(blockedJoin.error, 'Locked room rejects new joins');
  assert.equal((await emit(p1, 'room:lock', { locked: false })).locked, false, 'Host can unlock the room');

  const kickedEv = new Promise(resolve => spectator.once('kicked', resolve));
  const tempIdP = new Promise((res, rej) => {
    const timer = setTimeout(() => {
      p1.off('state:sync', onSync);
      rej(new Error('Timeout waiting for TempGuest state:sync'));
    }, 5000);
    const onSync = st => {
      const id = st?.players?.find(q => q.name === 'TempGuest')?.id;
      if (id) {
        clearTimeout(timer);
        p1.off('state:sync', onSync);
        res(id);
      }
    };
    p1.on('state:sync', onSync);
  });
  await emit(spectator, 'player:join', { code, name: 'TempGuest', avatar: 5 });
  const tempId = await tempIdP;
  assert.ok((await emit(p1, 'player:kick', { targetId: tempId })).ok, 'Host can kick a player');
  await kickedEv;

  // Ready check & game start
  let latestState;
  p1.on('state:sync', st => { latestState = st; });
  await emit(p1, 'player:ready', { ready: true });
  p1.emit('game:start', { rounds: 1 });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(latestState.phase, 'WAITING', 'Host cannot start while another player is not ready');
  await emit(p2, 'player:ready', { ready: true });

  const wordSel = waitPhase(p1, 'WORD_SELECTION');
  p1.emit('game:start', { rounds: 1, categories: ['Animals'], speedMode: true });
  const st1 = await wordSel;
  const drawer = st1.drawerId === j1.playerId ? p1 : p2;
  const guesser = drawer === p1 ? p2 : p1;

  const choices = await new Promise(res => {
    if (st1.choices) return res(st1.choices);
    drawer.once('state:sync', st => res(st.choices));
  });
  assert.equal(choices.length, 3, '3 word choices provided');
  assert.ok(choices.every(word => WORD_CATEGORIES.Animals.includes(word)), 'Selected category limits the word choices');

  const drawingWait = waitPhase(drawer, 'DRAWING');
  drawer.emit('word:choose', { word: choices[0] });
  const drawingState = await drawingWait;
  assert.ok(drawingState.speedMode && drawingState.timeLeft <= 25000 && drawingState.timeLeft > 20000,
    'Speed Mode applies a 25-second server timer');

  drawer.emit('draw:start', { id: 's1', color: '#111111', size: 0.02, pts: [[0.1, 0.1], [0.5, 0.5]] });
  const recGuesser = await emit(guesser, 'recognize:request', {});
  assert.ok(recGuesser.error, 'Guesser cannot query drawer-only sketch recognition');
  const recDrawer = await emit(drawer, 'recognize:request', {});
  assert.equal(recDrawer.isML, false, 'Drawer receives honest heuristic recognition response');
  const undoSync = new Promise(resolve => drawer.once('draw:sync', resolve));
  drawer.emit('draw:undo');
  assert.equal((await undoSync).length, 0, 'Undo removes the latest stroke');
  const redoSync = new Promise(resolve => drawer.once('draw:sync', resolve));
  drawer.emit('draw:redo');
  assert.equal((await redoSync).length, 1, 'Redo restores the last undone stroke');
  const revealWait = waitPhase(tv, 'TURN_REVEAL');
  const gRes = await emit(guesser, 'guess', { text: choices[0] });
  assert.equal(gRes.correct, true, 'Exact guess accepted');
  const rev = await revealWait;
  assert.equal(rev.word, choices[0], 'Turn revealed correct word');
  assert.ok(rev.players.every(p => p.score > 0), 'Both drawer and guesser scored');

  const nextP1 = waitPhase(p1, 'WORD_SELECTION');
  const nextP2 = waitPhase(p2, 'WORD_SELECTION');
  drawer.emit('turn:continue');
  const [turnP1, turnP2] = await Promise.all([nextP1, nextP2]);
  const nextDrawer = turnP1.drawerId === j1.playerId ? p1 : p2;
  const nextGuesser = nextDrawer === p1 ? p2 : p1;
  const nextState = nextDrawer === p1 ? turnP1 : turnP2;
  const nextDrawing = waitPhase(nextDrawer, 'DRAWING');
  nextDrawer.emit('word:choose', { word: nextState.choices[0] });
  await nextDrawing;
  nextDrawer.emit('draw:start', { id: 's2', color: '#111111', size: 0.02, pts: [[0.1, 0.1], [0.5, 0.5]] });
  const secondReveal = waitPhase(tv, 'TURN_REVEAL');
  const secondGuess = await emit(nextGuesser, 'guess', { text: nextState.choices[0] });
  assert.equal(secondGuess.correct, true, 'Second player also guesses correctly');
  await secondReveal;

  const artVote = waitPhase(tv, 'ART_VOTE');
  nextGuesser.emit('turn:continue');
  const voteState = await artVote;
  assert.equal(voteState.gallery.length, 2, 'Completed turns are collected for voting');
  const gameOver = waitPhase(tv, 'GAME_OVER');
  p1.emit('art:vote', { artId: voteState.gallery[0].id });
  p2.emit('art:vote', { artId: voteState.gallery[0].id });
  const finalState = await gameOver;
  for (const player of finalState.players) {
    const breakdown = finalState.scoreBreakdown[player.id];
    assert.ok(breakdown, 'Final score breakdown exists for each player');
    assert.equal(breakdown.guesses + breakdown.bonuses + breakdown.drawer, player.score, 'Score breakdown matches final score');
  }

  console.log('All Phase 1-4 tests passed: room', code, 'word', choices[0]);
} finally {
  tv.close(); tv2.close(); tv3.close(); p1.close(); p2.close(); impersonator.close(); spectator.close(); quick1.close(); quick2.close();
  srv.kill();
}
