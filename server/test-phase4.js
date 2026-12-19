import { spawn } from 'child_process';
import assert from 'assert';
import { io } from '../client/node_modules/socket.io-client/build/esm/index.js';
import { getDailyChallenge } from './modes.js';

const PORT = 3201;
const SERVER_URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['index.js'], {
  cwd: import.meta.dirname,
  env: { ...process.env, PORT: String(PORT), MAX_ROOMS: '10' },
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
const waitPhase = (s, phase, timeoutMs = 10000) => new Promise((res, rej) => {
  const t = setTimeout(() => { s.off('state:sync', f); rej(new Error(`Timed out waiting for phase ${phase}`)); }, timeoutMs);
  const f = st => { if (st.phase === phase) { clearTimeout(t); s.off('state:sync', f); res(st); } };
  s.on('state:sync', f);
});

const clients = [];
const track = async () => { const c = await connect(); clients.push(c); return c; };

try {
  // =========================================================================
  // 1. DAILY CHALLENGE VERIFICATION (UTC boundaries & cross-room consistency)
  // =========================================================================
  const dStart = getDailyChallenge(new Date('2026-12-19T00:00:00Z'));
  const dEnd = getDailyChallenge(new Date('2026-12-19T23:59:59Z'));
  const dNext = getDailyChallenge(new Date('2026-12-20T00:00:00Z'));
  assert.deepEqual(dStart, dEnd, 'Daily challenge identical across entire UTC day');
  assert.notEqual(dStart.date, dNext.date, 'Daily challenge date rolls over at midnight UTC');
  assert.ok(dStart.word && dNext.word, 'Daily challenge words are non-empty');

  const tvA = await track();
  const tvB = await track();
  const stateAP = new Promise(r => tvA.once('state:sync', r));
  const stateBP = new Promise(r => tvB.once('state:sync', r));
  const roomA = await emit(tvA, 'tv:open', {});
  const roomB = await emit(tvB, 'tv:open', {});
  const [stateA, stateB] = await Promise.all([stateAP, stateBP]);
  assert.deepEqual(stateA.dailyChallenge, stateB.dailyChallenge, 'Daily challenge is identical across different rooms');

  // =========================================================================
  // 2. COPYCAT MULTIPLAYER INTEGRATION & SECURITY TEST (TV + 2 Players)
  // =========================================================================
  const c1 = await track();
  const c2 = await track();
  const j1 = await emit(c1, 'player:join', { code: roomA.code, name: 'CopyHost', avatar: 0 });
  const j2 = await emit(c2, 'player:join', { code: roomA.code, name: 'CopyTwo', avatar: 1 });
  await emit(c2, 'player:ready', { ready: true });

  const memTV = waitPhase(tvA, 'COPYCAT_MEMORIZE');
  const memP1 = waitPhase(c1, 'COPYCAT_MEMORIZE');
  const memP2 = waitPhase(c2, 'COPYCAT_MEMORIZE');
  c1.emit('game:start', { copycatMode: true });
  const [mTV, mP1, mP2] = await Promise.all([memTV, memP1, memP2]);
  assert.ok(mTV.copycatRef?.strokes?.length && mP1.copycatRef?.strokes?.length && mP2.copycatRef?.strokes?.length,
    'Reference drawing visible during COPYCAT_MEMORIZE');

  const savedRefStrokes = mP1.copycatRef.strokes;

  // Wait for COPYCAT_DRAW (real 5s server timer)
  const drawTV = waitPhase(tvA, 'COPYCAT_DRAW', 8000);
  const drawP1 = waitPhase(c1, 'COPYCAT_DRAW', 8000);
  const drawP2 = waitPhase(c2, 'COPYCAT_DRAW', 8000);
  const [dTV, dP1, dP2] = await Promise.all([drawTV, drawP1, drawP2]);
  assert.equal(dTV.copycatRef, null, 'TV does NOT leak copycatRef during COPYCAT_DRAW');
  assert.equal(dP1.copycatRef, null, 'Player 1 does NOT receive copycatRef during COPYCAT_DRAW');
  assert.equal(dP2.copycatRef, null, 'Player 2 does NOT receive copycatRef during COPYCAT_DRAW');

  // Invalid payload rejected
  const badSub1 = await emit(c1, 'copycat:submit', { strokes: 'invalid' });
  assert.ok(badSub1.error, 'Non-array copycat:submit rejected');
  const badSub2 = await emit(c1, 'copycat:submit', { strokes: [{ id: 'x', color: '#111111', size: 0.02, points: [[0.2, 0.2]], evil: true }] });
  assert.ok(badSub2.error, 'Unexpected field in copycat:submit rejected');

  // Forged client-submitted score is ignored; server computes authoritative score
  const goodSub1 = await emit(c1, 'copycat:submit', { strokes: savedRefStrokes, points: 999999, similarity: 999 });
  assert.equal(goodSub1.ok, true, 'Valid copycat submission accepted');
  assert.equal(goodSub1.points, 500, 'Server ignores forged score and computes exact 500 pts');
  assert.equal(goodSub1.similarity, 100, 'Server computes exact 100% similarity');

  // Duplicate submission rejected
  const dupSub1 = await emit(c1, 'copycat:submit', { strokes: savedRefStrokes });
  assert.ok(dupSub1.error, 'Duplicate copycat:submit rejected');

  // Second player submits minimal drawing -> COPYCAT_REVEAL
  const revTV = waitPhase(tvA, 'COPYCAT_REVEAL', 5000);
  const goodSub2 = await emit(c2, 'copycat:submit', {
    strokes: [{ id: 'min', color: '#111111', size: 0.02, shape: 'free', brushType: 'pen', points: [[0.1, 0.1], [0.2, 0.2]] }],
  });
  assert.equal(goodSub2.ok, true, 'Second player submission accepted');
  const rTV = await revTV;
  assert.equal(rTV.copycatResults.length, 2, 'Reveal has both results');
  assert.ok(rTV.copycatResults[0].points >= rTV.copycatResults[1].points, 'Results sorted by server similarity');
  assert.equal(rTV.copycatResults[0].playerId, j1.playerId, 'Exact copy wins Copycat Reveal');

  // Non-host cannot trigger copycat:done
  c2.emit('copycat:done');
  await new Promise(r => setTimeout(r, 120));
  assert.equal(rTV.phase, 'COPYCAT_REVEAL', 'Unauthorized non-host copycat:done ignored');

  const overCopy = waitPhase(tvA, 'GAME_OVER', 5000);
  c1.emit('copycat:done');
  await overCopy;

  // =========================================================================
  // 3. COPYCAT DISCONNECT TEST (remaining player advances reveal immediately)
  // =========================================================================
  const dc1 = await track();
  const dc2 = await track();
  const dcTv = await track();
  const dcRoom = await emit(dcTv, 'tv:open', {});
  await emit(dc1, 'player:join', { code: dcRoom.code, name: 'Stay', avatar: 0 });
  await emit(dc2, 'player:join', { code: dcRoom.code, name: 'Drop', avatar: 1 });
  await emit(dc2, 'player:ready', { ready: true });
  dc1.emit('game:start', { copycatMode: true });
  await waitPhase(dcTv, 'COPYCAT_DRAW', 8000);
  await emit(dc1, 'copycat:submit', { strokes: savedRefStrokes });
  const dcReveal = waitPhase(dcTv, 'COPYCAT_REVEAL', 5000);
  dc2.close(); // Disconnect second player mid-draw
  await dcReveal;

  // =========================================================================
  // 4. BATTLE ROYALE MULTIPLAYER INTEGRATION (TV + 3 Concurrent Players)
  // =========================================================================
  const bTv = await track();
  const b1 = await track();
  const b2 = await track();
  const b3 = await track();
  const bRoom = await emit(bTv, 'tv:open', {});
  const bj1 = await emit(b1, 'player:join', { code: bRoom.code, name: 'Hero1', avatar: 0 });
  const bj2 = await emit(b2, 'player:join', { code: bRoom.code, name: 'Hero2', avatar: 1 });
  const bj3 = await emit(b3, 'player:join', { code: bRoom.code, name: 'Hero3', avatar: 2 });
  await emit(b2, 'player:ready', { ready: true });
  await emit(b3, 'player:ready', { ready: true });

  // Helper to track latest state on each socket (prevents missed events)
  const sockById = { [bj1.playerId]: b1, [bj2.playerId]: b2, [bj3.playerId]: b3 };
  const latestById = {};
  for (const [id, sock] of Object.entries(sockById)) {
    sock.on('state:sync', st => { latestById[id] = st; });
  }
  const waitLatest = (id, pred, ms = 5000) => new Promise((res, rej) => {
    const start = Date.now();
    const tick = () => {
      const cur = latestById[id];
      if (cur && pred(cur)) return res(cur);
      if (Date.now() - start > ms) return rej(new Error(`Timeout waiting for condition on ${id}`));
      setTimeout(tick, 20);
    };
    tick();
  });

  const bSel1 = waitPhase(bTv, 'WORD_SELECTION');
  b1.emit('game:start', { rounds: 2, royaleMode: true });
  const bs1 = await bSel1;
  assert.equal(bs1.royaleMode, true, 'Battle Royale mode active');

  const playTurn = async (drawerId) => {
    const sel = await waitLatest(drawerId, st => st.phase === 'WORD_SELECTION' && Array.isArray(st.choices) && st.choices.length > 0);
    const drawerSock = sockById[drawerId];
    const drawingP = waitPhase(bTv, 'DRAWING');
    drawerSock.emit('word:choose', { word: sel.choices[0] });
    await drawingP;
    return { word: sel.choices[0], drawerId };
  };

  // Turn 1
  const t1 = await playTurn(bs1.drawerId);
  const guessers1 = [bj1.playerId, bj2.playerId, bj3.playerId].filter(id => id !== t1.drawerId);
  await emit(sockById[guessers1[0]], 'guess', { text: t1.word });
  const rev1 = waitPhase(bTv, 'TURN_REVEAL');
  sockById[t1.drawerId].emit('turn:skip');
  await rev1;

  // Turn 2
  const nextSel2 = waitPhase(bTv, 'WORD_SELECTION');
  sockById[t1.drawerId].emit('turn:continue');
  const s2 = await nextSel2;
  const t2 = await playTurn(s2.drawerId);
  const rev2 = waitPhase(bTv, 'TURN_REVEAL');
  sockById[t2.drawerId].emit('turn:skip');
  await rev2;

  // Turn 3
  const nextSel3 = waitPhase(bTv, 'WORD_SELECTION');
  sockById[t2.drawerId].emit('turn:continue');
  const s3 = await nextSel3;
  const t3 = await playTurn(s3.drawerId);
  const rev3 = waitPhase(bTv, 'TURN_REVEAL');
  sockById[t3.drawerId].emit('turn:skip');
  await rev3;

  // Advance into Round 2 -> lowest scorer must be eliminated!
  const round2State = waitPhase(bTv, 'WORD_SELECTION');
  sockById[t3.drawerId].emit('turn:continue');
  const r2 = await round2State;
  const eliminatedPlayers = r2.players.filter(p => p.eliminated);
  assert.equal(eliminatedPlayers.length, 1, 'Exactly 1 player eliminated entering Round 2');
  const elimId = eliminatedPlayers[0].id;
  const elimSock = sockById[elimId];
  assert.notEqual(r2.drawerId, elimId, 'Eliminated player is NOT chosen as drawer in Round 2');

  // Eliminated player cannot submit gameplay actions
  const r2Turn = await playTurn(r2.drawerId);
  const elimScoreBefore = r2.players.find(p => p.id === elimId).score;
  elimSock.emit('guess', { text: r2Turn.word });
  elimSock.emit('bet:place', {});
  elimSock.emit('sabotage', { type: 'flip' });
  elimSock.emit('allin:place', {});
  elimSock.emit('spy:vote', { targetId: r2.drawerId });
  await new Promise(r => setTimeout(r, 150));
  assert.equal(latestById[elimId].players.find(p => p.id === elimId)?.score, elimScoreBefore, 'Eliminated player score cannot change via actions');
  assert.equal(latestById[elimId].players.find(p => p.id === elimId)?.guessed, false, 'Eliminated player cannot register as guessed');

  console.log('Phase 4 verification PASSED: Copycat (TV+2), Disconnect, Daily UTC, Battle Royale (TV+3)');
} finally {
  for (const c of clients) c.close();
  srv.kill();
}
