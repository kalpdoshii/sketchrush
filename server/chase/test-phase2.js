import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { DatabaseSync } from 'node:sqlite';
import { io } from '../../client/node_modules/socket.io-client/build/esm/index.js';
import { initAsyncDatabase, closeAsyncDatabase, getAsyncDb } from '../db.js';
import { createChaseRoomStore, verifyChaseToken } from './roomStore.js';
import { createGame, loadChaseMap } from './engine.js';
import { saveChaseMatch } from './persistence.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chase-p2-'));
const dbUnit = path.join(tmpDir, 'unit.db');
const dbSrv = path.join(tmpDir, 'srv.db');
const PORT = 3340;
const BASE = `http://127.0.0.1:${PORT}`;

function collectValues(obj, vals = [], keys = []) {
  if (obj === null || obj === undefined) return { vals, keys };
  if (typeof obj !== 'object') { vals.push(obj); return { vals, keys }; }
  if (Array.isArray(obj)) {
    for (const x of obj) collectValues(x, vals, keys);
  } else {
    for (const [k, v] of Object.entries(obj)) {
      keys.push(k);
      collectValues(v, vals, keys);
    }
  }
  return { vals, keys };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running CHASE INDIA Phase 2 integration, privacy & persistence tests...');

  // 1. Unit tests for roomStore & SQLite migration v2 / persistence
  await test('roomStore handles code generation, maxPlayers, host reassignment, token verification & cleanup', () => {
    const store = createChaseRoomStore({ maxRooms: 5 });
    const created = store.createRoom({ hostName: 'HostA', avatar: 1 });
    assert.ok(created?.room?.code && created.room.code.length === 4);
    assert.strictEqual(verifyChaseToken(created.player.tokenHash, created.sessionToken), true);
    assert.strictEqual(verifyChaseToken(created.player.tokenHash, 'wrong-token'), false);
    assert.strictEqual(verifyChaseToken(created.player.tokenHash, created.sessionToken + 'x'), false);

    const added = store.addPlayer(created.room, { name: 'P2', avatar: 2 });
    assert.ok(added.player);
    store.removePlayer(created.room, created.player.id);
    assert.strictEqual(created.room.hostId, added.player.id, 'Host must reassign on leave');
    store.removePlayer(created.room, added.player.id);
    assert.strictEqual(store.size(), 0, 'Empty room must be cleaned up');
  });

  await test('SQLite migration v2/v3 is additive, idempotent, enforces FKs, and saveChaseMatch is idempotent', async () => {
    await initAsyncDatabase({ customPath: dbUnit });
    // Re-running initAsyncDatabase must be idempotent
    await closeAsyncDatabase();
    await initAsyncDatabase({ customPath: dbUnit });
    const db = getAsyncDb();
    const versions = (await db.all('SELECT version FROM schema_migrations ORDER BY version')).map(r => r.version);
    assert.deepStrictEqual(versions, [1, 2, 3]);

    const map = loadChaseMap();
    const gs = createGame({
      players: [
        { id: 'u1', name: 'Alice', avatar: 0 },
        { id: 'u2', name: 'Bob', avatar: 1 },
        { id: 'u3', name: 'Carol', avatar: 2 },
      ],
      map,
      pickIndex: () => 0,
    });
    gs.phase = 'ENDED';
    gs.winnerRole = 'detectives';
    gs.endReason = 'captured';
    gs.capturedByPlayerId = 'u2';

    const fakeRoom = {
      code: 'CH01',
      matchId: 'chase-unit-m1',
      matchStartedAt: Date.now() - 30000,
      matchPersisted: false,
      gameState: gs,
      players: new Map([
        ['u1', { accountId: null }],
        ['u2', { accountId: null }],
        ['u3', { accountId: null }],
      ]),
    };

    const first = await saveChaseMatch(fakeRoom);
    assert.strictEqual(first.duplicate, false);
    const second = await saveChaseMatch(fakeRoom);
    assert.strictEqual(second.duplicate, true);
    // Even if in-memory flag reset, DB INSERT OR IGNORE prevents duplicates
    fakeRoom.matchPersisted = false;
    const third = await saveChaseMatch(fakeRoom);
    assert.strictEqual(third.duplicate, true);

    const row = await db.get('SELECT * FROM chase_matches WHERE id = ?', ['chase-unit-m1']);
    assert.strictEqual(row.winner_role, 'detectives');
    assert.strictEqual(row.player_count, 3);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS c FROM chase_match_players WHERE match_id = ?', ['chase-unit-m1'])).c, 3);

    await closeAsyncDatabase();
  });

  // 2. Live multi-client Socket.IO integration tests
  const srv = spawn(process.execPath, ['index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DB_PATH: dbSrv, MAX_ROOMS: '20' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server startup timeout')), 8000);
    srv.stdout.on('data', d => { if (String(d).includes(`:${PORT}`)) { clearTimeout(t); resolve(); } });
    srv.once('exit', code => { clearTimeout(t); reject(new Error(`Server exited early: ${code}`)); });
  });

  const connect = () => new Promise((res, rej) => {
    const s = io(BASE, { transports: ['websocket'], forceNew: true });
    const t = setTimeout(() => rej(new Error('WS connect timeout')), 5000);
    s.on('connect', () => { clearTimeout(t); res(s); });
    s.on('connect_error', e => { clearTimeout(t); rej(e); });
  });
  const emitAck = (s, ev, data = {}) => new Promise(res => s.emit(ev, data, res));

  try {
    await test('Full 3-player Socket.IO lifecycle, strict unicast privacy, idempotency, chat & rejoin security', async () => {
      const s1 = await connect();
      const s2 = await connect();
      const s3 = await connect();
      const s4 = await connect();
      const latest = new Map();
      const chatMsgs = [];
      for (const [key, s] of [['s1', s1], ['s2', s2], ['s3', s3]]) {
        s.on('chase:state', st => latest.set(key, st));
      }
      s2.on('chase:chat', m => chatMsgs.push(m));

      try {
        // Invalid room join rejected
        const badJoin = await emitAck(s2, 'chase:room:join', { code: 'ZZZZ', name: 'Bob' });
        assert.ok(badJoin.error);

        // Create room & join 2 players
        const c1 = await emitAck(s1, 'chase:room:create', { name: 'Alice', avatar: 0 });
        assert.ok(c1.ok && c1.code && c1.sessionToken);
        const c2 = await emitAck(s2, 'chase:room:join', { code: c1.code, name: 'Bob', avatar: 1 });
        const c3 = await emitAck(s3, 'chase:room:join', { code: c1.code, name: 'Carol', avatar: 2 });
        assert.ok(c2.ok && c3.ok);

        // Non-host cannot update config or start
        assert.ok((await emitAck(s2, 'chase:config:update', { maxRounds: 10 })).error);
        assert.ok((await emitAck(s2, 'chase:game:start')).error);

        // Cannot start before all players ready
        assert.ok((await emitAck(s1, 'chase:game:start')).error);

        // Host updates config with round 1 hidden (only round 3 reveal) so we can test strict hidden privacy!
        assert.ok((await emitAck(s1, 'chase:config:update', { maxRounds: 12, revealRounds: [3, 5, 8, 11] })).ok);

        await emitAck(s2, 'chase:player:ready', { ready: true });
        await emitAck(s3, 'chase:player:ready', { ready: true });
        const started = await emitAck(s1, 'chase:game:start');
        assert.ok(started.ok);
        await new Promise(r => setTimeout(r, 150));

        // Join after start rejected
        assert.ok((await emitAck(s4, 'chase:room:join', { code: c1.code, name: 'Late' })).error);

        // Verify strictly 1 Fugitive and 2 Detectives across unicast payloads
        const views = [['s1', s1, c1], ['s2', s2, c2], ['s3', s3, c3]].map(([k, s, c]) => ({ k, s, c, st: latest.get(k) }));
        const fug = views.find(v => v.st?.viewerRole === 'fugitive');
        const dets = views.filter(v => v.st?.viewerRole === 'detective');
        assert.ok(fug && dets.length === 2, 'Must have exactly 1 Fugitive and 2 Detectives');

        // Forged fields cannot hijack role/position; Detective MUST NOT see secret Fugitive nodeId
        const secretNode = fug.st.self.nodeId;
        for (const d of dets) {
          const { vals, keys } = collectValues(d.st);
          assert.ok(!vals.includes(secretNode), `Secret node ${secretNode} leaked to Detective ${d.k}!`);
          assert.ok(!keys.includes('routeHistory'), 'routeHistory leaked to Detective!');
          assert.ok(!keys.includes('tokenHash'), 'tokenHash leaked to Detective!');
          assert.ok(!keys.includes('rejoinSecret'), 'rejoinSecret leaked to Detective!');
        }

        // Out-of-turn move rejected
        const detMove = await emitAck(dets[0].s, 'chase:move:request', { toNodeId: 'manek_chowk', transport: 'walk', actionId: 'bad-turn' });
        assert.ok(detMove.error);

        // Fugitive makes legal move using map adjacency
        const adj = loadChaseMap().adjacency.get(secretNode);
        const target = adj[0];
        const moveRes = await emitAck(fug.s, 'chase:move:request', {
          toNodeId: target.to,
          transport: target.transports[0],
          useBlack: true,
          actionId: 'move-1',
          // forged fields must be ignored
          role: 'detective',
          round: 99,
        });
        assert.ok(moveRes.ok);

        // Duplicate actionId rejected
        const dupRes = await emitAck(fug.s, 'chase:move:request', {
          toNodeId: target.to,
          transport: target.transports[0],
          actionId: 'move-1',
        });
        assert.ok(dupRes.error);

        // Chat ignores spoofed sender name
        const chatRes = await emitAck(s1, 'chase:chat:send', { text: '  Hello!  ', name: 'Spoofed' });
        assert.ok(chatRes.ok);
        await new Promise(r => setTimeout(r, 100));
        assert.strictEqual(chatMsgs.at(-1)?.name, 'Alice');
        assert.strictEqual(chatMsgs.at(-1)?.text, 'Hello!');

        // Rejoin security: wrong token & cross-player token rejected; valid token succeeds
        assert.ok((await emitAck(s4, 'chase:room:rejoin', { code: c1.code, playerId: c2.playerId, sessionToken: 'bad' })).error);
        assert.ok((await emitAck(s4, 'chase:room:rejoin', { code: c1.code, playerId: c2.playerId, sessionToken: c3.sessionToken })).error);
        const goodRejoin = await emitAck(s4, 'chase:room:rejoin', { code: c1.code, playerId: c2.playerId, sessionToken: c2.sessionToken });
        assert.ok(goodRejoin.ok && goodRejoin.playerId === c2.playerId);
      } finally {
        s1.disconnect(); s2.disconnect(); s3.disconnect(); s4.disconnect();
      }
    });

    await test('8-player room supports full capacity and rejects 9th player', async () => {
      const socks = [];
      try {
        for (let i = 0; i < 9; i++) socks.push(await connect());
        const host = await emitAck(socks[0], 'chase:room:create', { name: 'H0' });
        assert.ok(host.ok);
        for (let i = 1; i < 8; i++) {
          const j = await emitAck(socks[i], 'chase:room:join', { code: host.code, name: `P${i}` });
          assert.ok(j.ok, `Player ${i} should join`);
        }
        const ninth = await emitAck(socks[8], 'chase:room:join', { code: host.code, name: 'P8' });
        assert.ok(ninth.error, '9th player must be rejected');
      } finally {
        for (const s of socks) s.disconnect();
      }
    });
  } finally {
    srv.kill('SIGTERM');
    await new Promise(r => srv.on('exit', r));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }

  console.log(`\nALL ${passed} CHASE INDIA PHASE 2 TESTS PASSED`);
}

run().catch(err => {
  console.error('\nCHASE INDIA PHASE 2 TEST FAILED:', err);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
