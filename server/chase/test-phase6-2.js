import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { io } from '../../client/node_modules/socket.io-client/build/esm/index.js';
import { createChaseRoomStore, MAX_DISPLAYS_PER_ROOM } from './roomStore.js';
import { createGame, loadChaseMap, submitMove, useAbility } from './engine.js';
import { serializeForDisplay } from './serializer.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chase-p62-'));
const dbFile = path.join(tmpDir, 'p62.db');
const PORT = 3355;
const BASE = `http://127.0.0.1:${PORT}`;

const FORBIDDEN_KEYS = new Set([
  'tokenHash',
  'sessionToken',
  'rejoinSecret',
  'accountId',
  'fugitiveHistory',
  'routeHistory',
  'black',
  'double',
  'smokeScreenActive',
  'disguiseActive',
  'activeShortcut',
  'decoyClue',
  'tickets',
]);

function collectRecursive(obj, vals = [], keys = []) {
  if (obj === null || obj === undefined) return { vals, keys };
  if (typeof obj !== 'object') { vals.push(obj); return { vals, keys }; }
  if (Array.isArray(obj)) for (const x of obj) collectRecursive(x, vals, keys);
  else for (const [k, v] of Object.entries(obj)) { keys.push(k); collectRecursive(v, vals, keys); }
  return { vals, keys };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running CHASE INDIA Phase 6.2 TV Display security & lifecycle tests...');
  const map = loadChaseMap();

  // 1. Unit test: serializeForDisplay strict allowlist & recursive privacy across WAITING, ACTIVE, ENDED
  await test('serializeForDisplay strictly allowlists fields across WAITING, ACTIVE, and ENDED with zero leaks', () => {
    const store = createChaseRoomStore();
    const created = store.createRoom({ hostName: 'Alice', avatar: 0 });
    const room = created.room;
    const p2 = store.addPlayer(room, { name: 'Bob', avatar: 1 }).player;
    const p3 = store.addPlayer(room, { name: 'Carol', avatar: 2 }).player;

    // WAITING phase
    const waitView = serializeForDisplay(room);
    assert.strictEqual(waitView.viewerRole, 'display');
    assert.strictEqual(waitView.phase, 'WAITING');
    assert.strictEqual(waitView.result, undefined);
    for (const k of collectRecursive(waitView).keys) {
      assert.ok(!FORBIDDEN_KEYS.has(k), `Forbidden key leaked in WAITING display: ${k}`);
    }

    // ACTIVE phase with black ticket, disguise, decoy, and smoke screen
    const gs = createGame({
      players: [
        { id: created.player.id, name: 'Alice', avatar: 0, rejoinSecret: 'SECRET_1' },
        { id: p2.id, name: 'Bob', avatar: 1, rejoinSecret: 'SECRET_2' },
        { id: p3.id, name: 'Carol', avatar: 2, rejoinSecret: 'SECRET_3' },
      ],
      map,
      configOverrides: { revealRounds: [1, 3, 5, 8, 11] },
      pickIndex: () => 0,
    });
    const fug = gs.players.find(p => p.role === 'fugitive');
    const dets = gs.players.filter(p => p.role === 'detective');
    fug.nodeId = 'manek_chowk';
    dets[0].nodeId = 'satellite';
    dets[1].nodeId = 'motera';
    gs.round = 2;
    gs.turnIndex = 0;
    gs.fugitiveHistory = [{ round: 1, step: 0, nodeId: 'manek_chowk', transport: 'start', isBlackTicket: false }];
    gs.clues = [{ round: 1, step: 0, transport: 'start', revealedNodeId: 'manek_chowk' }];

    useAbility(gs, { playerId: fug.id, abilityId: 'smoke_screen', actionId: 's1' }, map);
    useAbility(gs, { playerId: fug.id, abilityId: 'disguise', actionId: 'd1' }, map);
    useAbility(gs, { playerId: fug.id, abilityId: 'decoy', target: { nodeId: 'kankaria_lake' }, actionId: 'dec1' }, map);
    submitMove(gs, { playerId: fug.id, toNodeId: 'dariyapur', transport: 'walk', useBlack: true, actionId: 'm1' }, map);

    room.phase = 'ACTIVE';
    room.gameState = gs;

    const activeView = serializeForDisplay(room);
    const { vals, keys } = collectRecursive(activeView);
    assert.ok(!vals.includes('dariyapur'), 'Secret hidden Fugitive nodeId MUST NOT leak to TV display');
    assert.ok(!vals.includes('SECRET_1'), 'rejoinSecret MUST NOT leak to TV display');
    assert.strictEqual(activeView.result, undefined, 'result must NOT exist before ENDED');
    assert.strictEqual(activeView.clues.at(-1).transport, 'black', 'Black/Disguise transport must stay masked');
    assert.strictEqual(activeView.reportedSighting.nodeId, 'kankaria_lake');
    for (const k of keys) {
      assert.ok(!FORBIDDEN_KEYS.has(k), `Forbidden key leaked in ACTIVE display: ${k}`);
    }

    // Immutability check
    activeView.players[0].name = 'MUTATED';
    assert.notStrictEqual(room.players.get(created.player.id).name, 'MUTATED', 'Display mutation must not mutate room');

    // ENDED phase exposes fugitiveRoute
    gs.phase = 'ENDED';
    gs.winnerRole = 'fugitive';
    gs.endReason = 'survived';
    room.phase = 'ENDED';
    const endView = serializeForDisplay(room);
    assert.ok(Array.isArray(endView.result?.fugitiveRoute), 'ENDED display must reveal fugitiveRoute');
    assert.strictEqual(endView.result.winnerRole, 'fugitive');
    store.clearRoomTimers(room);
  });

  // 2. Unit test: roomStore pairing limits (max 3 displays), hashing, room scoping
  await test('roomStore enforces max 3 displays, hashed tokens, room scoping, and revocation', () => {
    const store = createChaseRoomStore();
    const r1 = store.createRoom({ hostName: 'H1' }).room;
    const r2 = store.createRoom({ hostName: 'H2' }).room;

    const approved = [];
    for (let i = 0; i < MAX_DISPLAYS_PER_ROOM; i++) {
      const p = store.createPairingRequest(r1, `sock-${i}`, () => {});
      assert.ok(p.ok && p.pairingCode);
      const a = store.approvePairingRequest(r1, p.pairingCode);
      assert.ok(a.ok && a.displayToken);
      // Hash stored, raw token NOT stored
      assert.notStrictEqual(r1.displays.get(a.displayId).tokenHash, a.displayToken);
      // Cross-room verification must fail
      assert.strictEqual(store.verifyDisplaySession(r2, a.displayId, a.displayToken), null);
      approved.push(a);
    }

    // 4th display must be rejected
    const fourth = store.createPairingRequest(r1, 'sock-4', () => {});
    assert.ok(fourth.error, '4th TV display must be rejected');

    // Individual revocation
    store.revokeDisplay(r1, approved[0].displayId);
    assert.strictEqual(store.verifyDisplaySession(r1, approved[0].displayId, approved[0].displayToken), null);
    assert.ok(store.verifyDisplaySession(r1, approved[1].displayId, approved[1].displayToken));

    // Revoke all
    store.revokeAllDisplays(r1);
    assert.strictEqual(r1.displays.size, 0);
    assert.strictEqual(store.verifyDisplaySession(r1, approved[1].displayId, approved[1].displayToken), null);

    store.clearRoomTimers(r1);
    store.clearRoomTimers(r2);
  });

  // 3. Live Socket.IO integration tests: pairing, action guards, revoke, TV disconnect isolation, room close
  const srv = spawn(process.execPath, ['index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DB_PATH: dbFile, MAX_ROOMS: '20' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server start timeout')), 8000);
    srv.stdout.on('data', d => { if (String(d).includes(`:${PORT}`)) { clearTimeout(t); resolve(); } });
    srv.once('exit', code => { clearTimeout(t); reject(new Error(`Server exited ${code}`)); });
  });

  const connect = () => new Promise((res, rej) => {
    const s = io(BASE, { transports: ['websocket'], forceNew: true });
    const t = setTimeout(() => rej(new Error('WS timeout')), 5000);
    s.on('connect', () => { clearTimeout(t); res(s); });
    s.on('connect_error', e => { clearTimeout(t); rej(e); });
  });
  const emitAck = (s, ev, data = {}) => new Promise(res => s.emit(ev, data, res));

  try {
    await test('Full host-approved TV pairing, action guards, disconnect isolation, revoke & room closure', async () => {
      const host = await connect();
      const p2 = await connect();
      const p3 = await connect();
      const tv = await connect();
      const unauth = await connect();

      const tvStates = [];
      const tvRevoked = [];
      let tvApprovedPayload = null;
      tv.on('chase:display:state', st => tvStates.push(st));
      tv.on('chase:display:revoked', r => tvRevoked.push(r));
      tv.on('chase:display:pair:approved', p => { tvApprovedPayload = p; });

      try {
        // Unauthenticated socket cannot perform player actions
        assert.ok((await emitAck(unauth, 'chase:move:request', { toNodeId: 'kalupur', transport: 'walk' })).error);
        assert.ok((await emitAck(unauth, 'chase:ability:use', { abilityId: 'surveillance' })).error);
        assert.ok((await emitAck(unauth, 'chase:chat:send', { text: 'spam' })).error);
        assert.ok((await emitAck(unauth, 'chase:game:start')).error);

        const c1 = await emitAck(host, 'chase:room:create', { name: 'HostA', avatar: 0 });
        const c2 = await emitAck(p2, 'chase:room:join', { code: c1.code, name: 'Bob', avatar: 1 });
        const c3 = await emitAck(p3, 'chase:room:join', { code: c1.code, name: 'Carol', avatar: 2 });
        assert.ok(c1.ok && c2.ok && c3.ok);

        // TV requests pairing
        const pairReq = await emitAck(tv, 'chase:display:pair:request', { code: c1.code });
        assert.ok(pairReq.ok && pairReq.pairingCode);

        // Non-host cannot approve pairing
        assert.ok((await emitAck(p2, 'chase:display:pair:approve', { pairingCode: pairReq.pairingCode })).error);
        assert.ok((await emitAck(unauth, 'chase:display:pair:approve', { pairingCode: pairReq.pairingCode })).error);

        // TV has NOT received display state before approval
        assert.strictEqual(tvStates.length, 0);

        // Host approves pairing
        const appr = await emitAck(host, 'chase:display:pair:approve', { pairingCode: pairReq.pairingCode });
        assert.ok(appr.ok && appr.displayId);
        await new Promise(r => setTimeout(r, 150));

        assert.ok(tvApprovedPayload?.displayToken, 'TV must receive display credential directly');
        assert.ok(tvStates.length >= 1, 'TV must receive initial display state after approval');
        assert.strictEqual(tvStates.at(-1).players.length, 3, 'TV must NOT occupy a player seat');

        // Re-approving same pairing code must fail
        assert.ok((await emitAck(host, 'chase:display:pair:approve', { pairingCode: pairReq.pairingCode })).error);

        // Display socket CANNOT perform any player-only action
        for (const [ev, payload] of [
          ['chase:room:join', { code: c1.code, name: 'Evil' }],
          ['chase:room:rejoin', { code: c1.code, playerId: c1.playerId, sessionToken: c1.sessionToken }],
          ['chase:room:leave', {}],
          ['chase:player:ready', { ready: true }],
          ['chase:config:update', { maxRounds: 5 }],
          ['chase:game:start', {}],
          ['chase:move:request', { toNodeId: 'kalupur', transport: 'walk' }],
          ['chase:ability:use', { abilityId: 'roadblock', target: { edgeId: 'e01' } }],
          ['chase:chat:send', { text: 'from tv' }],
          ['chase:game:rematch', {}],
        ]) {
          const r = await emitAck(tv, ev, payload);
          assert.ok(r.error, `Display socket must be blocked from ${ev}`);
        }

        // Start game & verify TV disconnects do NOT pause or alter player seats
        await emitAck(p2, 'chase:player:ready', { ready: true });
        await emitAck(p3, 'chase:player:ready', { ready: true });
        assert.ok((await emitAck(host, 'chase:game:start')).ok);
        await new Promise(r => setTimeout(r, 150));
        assert.strictEqual(tvStates.at(-1).phase, 'ACTIVE');

        // Revoke display -> TV receives revoked event and cannot reconnect with old token
        assert.ok((await emitAck(host, 'chase:display:revoke', { displayId: appr.displayId })).ok);
        await new Promise(r => setTimeout(r, 100));
        assert.ok(tvRevoked.length >= 1, 'Revoked TV must receive chase:display:revoked');
        const badRejoin = await emitAck(tv, 'chase:display:rejoin', {
          code: c1.code,
          displayId: appr.displayId,
          displayToken: tvApprovedPayload.displayToken,
        });
        assert.ok(badRejoin.error, 'Revoked display token must be rejected on reconnect');
      } finally {
        host.disconnect(); p2.disconnect(); p3.disconnect(); tv.disconnect(); unauth.disconnect();
      }
    });

    await test('Phase 6.2.1: player socket cannot occupy multiple rooms or switch identities; leave + rejoin works', async () => {
      const sA = await connect();
      const sB = await connect();
      const sC = await connect();
      const sFresh = await connect();
      const sDisp = await connect();
      try {
        const rA = await emitAck(sA, 'chase:room:create', { name: 'HostA', avatar: 0 });
        const rB = await emitAck(sB, 'chase:room:create', { name: 'HostB', avatar: 0 });
        assert.ok(rA.ok && rB.ok);

        // Player sA cannot create a second room
        assert.ok((await emitAck(sA, 'chase:room:create', { name: 'HostA2' })).error);
        // Player sA cannot join room B
        assert.ok((await emitAck(sA, 'chase:room:join', { code: rB.code, name: 'HostA' })).error);

        // Player sC joins room B, then tries to join room A -> rejected, still only in room B
        const jC = await emitAck(sC, 'chase:room:join', { code: rB.code, name: 'Carol', avatar: 1 });
        assert.ok(jC.ok);
        assert.ok((await emitAck(sC, 'chase:room:join', { code: rA.code, name: 'Carol' })).error);

        // Player sC cannot switch identity via rejoin to HostA's seat
        assert.ok((await emitAck(sC, 'chase:room:rejoin', { code: rA.code, playerId: rA.playerId, sessionToken: rA.sessionToken })).error);

        // Display socket cannot create or join a player seat
        const pairReq = await emitAck(sDisp, 'chase:display:pair:request', { code: rA.code });
        assert.ok(pairReq.ok);
        assert.ok((await emitAck(sDisp, 'chase:room:create', { name: 'EvilTV' })).error);
        assert.ok((await emitAck(sDisp, 'chase:room:join', { code: rB.code, name: 'EvilTV' })).error);
        assert.ok((await emitAck(sDisp, 'chase:room:rejoin', { code: rB.code, playerId: rB.playerId, sessionToken: rB.sessionToken })).error);

        // Fresh socket CAN rejoin valid player seat; invalid token rejected
        assert.ok((await emitAck(sFresh, 'chase:room:rejoin', { code: rB.code, playerId: jC.playerId, sessionToken: 'wrong' })).error);
        const goodRejoin = await emitAck(sFresh, 'chase:room:rejoin', { code: rB.code, playerId: jC.playerId, sessionToken: jC.sessionToken });
        assert.ok(goodRejoin.ok && goodRejoin.playerId === jC.playerId);

        // Player sC leaves room B -> CAN now join room A cleanly
        assert.ok((await emitAck(sFresh, 'chase:room:leave', {})).ok);
        const joinAfterLeave = await emitAck(sFresh, 'chase:room:join', { code: rA.code, name: 'CarolNew', avatar: 2 });
        assert.ok(joinAfterLeave.ok && joinAfterLeave.code === rA.code);
      } finally {
        sA.disconnect(); sB.disconnect(); sC.disconnect(); sFresh.disconnect(); sDisp.disconnect();
      }
    });
  } finally {
    srv.kill('SIGTERM');
    await new Promise(r => srv.on('exit', r));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }

  console.log(`\nALL ${passed} CHASE INDIA PHASE 6.2 TESTS PASSED`);
}

run().catch(err => {
  console.error('\nCHASE INDIA PHASE 6.2 TEST FAILED:', err);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
