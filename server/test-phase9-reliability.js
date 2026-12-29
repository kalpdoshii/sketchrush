import assert from 'assert';
import EventEmitter from 'events';
import fs from 'fs';
import { createRoomStore } from './roomStore.js';
import { createChaseRoomStore } from './chase/roomStore.js';
import { registerRoomHandlers } from './handlers/roomHandlers.js';
import { registerChaseHandlers } from './chase/handlers.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeFakeIo() {
  const emitted = [];
  return {
    emitted,
    sockets: { sockets: new Map(), adapter: { rooms: new Map() } },
    to(target) {
      return {
        emit(event, payload) { emitted.push({ target, event, payload }); },
      };
    },
    in() {
      return {
        async fetchSockets() { return []; },
        socketsLeave() {},
      };
    },
  };
}

function makeFakeSocket(id) {
  const handlers = new Map();
  const emitted = [];
  const socket = {
    id,
    data: {},
    rooms: new Set([id]),
    handshake: { headers: {} },
    connected: true,
    emitted,
    join(names) {
      for (const n of Array.isArray(names) ? names : [names]) socket.rooms.add(n);
    },
    leave(name) {
      socket.rooms.delete(name);
    },
    emit(event, payload) {
      emitted.push({ event, payload });
    },
    on(event, fn) {
      handlers.set(event, fn);
    },
    call(event, data = {}) {
      return new Promise(resolve => {
        const fn = handlers.get(event);
        assert.ok(fn, `Missing handler for ${event}`);
        let settled = false;
        const ack = res => {
          if (settled) return;
          settled = true;
          resolve(res || {});
        };
        Promise.resolve(fn(data, ack)).catch(err => ack({ error: err.message }));
      });
    },
  };
  return socket;
}

function makeFakeEngine() {
  return {
    online: r => [...r.players.values()].filter(p => p.online !== false),
    sync() {},
    view: r => ({ code: r.code, phase: r.phase }),
    checkAll() {},
    reveal() {},
    nextTurn() {},
  };
}

function setupSocket({ id, io, roomStore, chaseRoomStore, engine, resolveAccount }) {
  const socket = makeFakeSocket(id);
  const on = (ev, fn) => socket.on(ev, fn);
  const ctx = () => {
    const r = roomStore.getRoom(socket.data?.code);
    return [r, r?.players?.get(socket.data?.id) || r?.spectators?.get(socket.data?.id)];
  };
  registerRoomHandlers({ io, socket, on, ctx, roomStore, engine, sessionRegistry: null, chaseRoomStore, resolveAccount });
  registerChaseHandlers({ io, socket, on, chaseRoomStore, roomStore });
  return socket;
}

// Extract and evaluate emitWithAckWithTimeout from client/src/chase/hooks/useChaseSocket.js
function loadEmitWithAckWithTimeout() {
  const src = fs.readFileSync(new URL('../client/src/chase/hooks/useChaseSocket.js', import.meta.url), 'utf8');
  const start = src.indexOf('export const CHASE_ACK_TIMEOUT_MS');
  const end = src.indexOf('/**\n * Reuses the existing SketchRush Socket.IO singleton.');
  assert.ok(start >= 0 && end > start, 'Could not locate emitWithAckWithTimeout in useChaseSocket.js');
  const snippet = src.slice(start, end).replace(/export\s+/g, '');
  const factory = new Function(`${snippet}; return { CHASE_ACK_TIMEOUT_MS, emitWithAckWithTimeout };`);
  return factory();
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running SketchRush 2.0 Phase 9.3 multiplayer reliability regression tests...');

  // 1. Two concurrent player joins competing for the final seat
  await test('1. Concurrent player:join for final seat admits exactly 1 player and rejects 2nd', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    const r = roomStore.createRoom('AAAA', false);
    const maxP = roomStore.maxPlayersFor(r);
    for (let i = 0; i < maxP - 1; i++) {
      r.players.set(`p-${i}`, { id: `p-${i}`, name: `P${i}`, avatar: i, online: true });
    }
    const authA = deferred();
    const authB = deferred();
    const sA = setupSocket({ id: 'sA', io, roomStore, chaseRoomStore, engine, resolveAccount: () => authA.promise });
    const sB = setupSocket({ id: 'sB', io, roomStore, chaseRoomStore, engine, resolveAccount: () => authB.promise });

    const joinA = sA.call('player:join', { code: 'AAAA', name: 'Alice', avatar: 20 });
    const joinB = sB.call('player:join', { code: 'AAAA', name: 'Bob', avatar: 21 });
    await Promise.resolve();
    authA.resolve(null);
    authB.resolve(null);

    const [resA, resB] = await Promise.all([joinA, joinB]);
    assert.strictEqual(r.players.size, maxP, 'Room must never exceed maxPlayers');
    assert.ok(resA.playerId && !resA.error && !resA.isSpectator, 'First join must succeed as player');
    assert.ok(resB.error && !resB.playerId, 'Second concurrent join must be rejected cleanly');
  });

  // 2. Room locked during authentication
  await test('2. player:join rejects when room locks during auth await', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    const r = roomStore.createRoom('LOCK', false);
    const auth = deferred();
    const s = setupSocket({ id: 's1', io, roomStore, chaseRoomStore, engine, resolveAccount: () => auth.promise });

    const p = s.call('player:join', { code: 'LOCK', name: 'Late', avatar: 0 });
    await Promise.resolve();
    r.locked = true;
    auth.resolve(null);
    const res = await p;
    assert.ok(res.error && res.error.toLowerCase().includes('locked'), `Expected lock error, got ${JSON.stringify(res)}`);
    assert.strictEqual(r.players.size, 0);
  });

  // 3. Game started during authentication (reject, do NOT silently convert to spectator)
  await test('3. player:join rejects (not spectator) when game starts during auth await', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    const r = roomStore.createRoom('STRT', false);
    const auth = deferred();
    const s = setupSocket({ id: 's1', io, roomStore, chaseRoomStore, engine, resolveAccount: () => auth.promise });

    const p = s.call('player:join', { code: 'STRT', name: 'Late', avatar: 0 });
    await Promise.resolve();
    r.phase = 'DRAWING';
    auth.resolve(null);
    const res = await p;
    assert.ok(res.error && !res.isSpectator, `Expected rejection (no silent spectator), got ${JSON.stringify(res)}`);
    assert.strictEqual(r.players.size, 0);
    assert.strictEqual(r.spectators?.size || 0, 0);
  });

  // 4. Room deleted during authentication
  await test('4. player:join rejects cleanly when room is deleted during auth await', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    roomStore.createRoom('GONE', false);
    const auth = deferred();
    const s = setupSocket({ id: 's1', io, roomStore, chaseRoomStore, engine, resolveAccount: () => auth.promise });

    const p = s.call('player:join', { code: 'GONE', name: 'Ghost', avatar: 0 });
    await Promise.resolve();
    roomStore.deleteRoom('GONE');
    auth.resolve(null);
    const res = await p;
    assert.ok(res.error, 'Must reject when room was deleted during auth');
  });

  // 5. Quick Play retries into a new eligible room if existing public room fills during auth
  await test('5. quick:join falls back to a new eligible public room if existing one fills during auth', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    const pub = roomStore.createRoom('PUBL', true);
    const maxP = roomStore.maxPlayersFor(pub);
    for (let i = 0; i < maxP - 1; i++) {
      pub.players.set(`p-${i}`, { id: `p-${i}`, name: `P${i}`, avatar: i, online: true });
    }
    const auth = deferred();
    const s = setupSocket({ id: 'sq', io, roomStore, chaseRoomStore, engine, resolveAccount: () => auth.promise });

    const p = s.call('quick:join', { name: 'QuickUser' });
    await Promise.resolve();
    pub.players.set('filler', { id: 'filler', name: 'Filler', avatar: 22, online: true });
    auth.resolve(null);
    const res = await p;
    assert.ok(res.code && res.code !== 'PUBL', `Expected new public room, got ${JSON.stringify(res)}`);
    assert.strictEqual(pub.players.size, maxP, 'Original room must not overfill');
    assert.strictEqual(roomStore.getRoom(res.code).players.size, 1);
  });

  // 6. SketchRush join attempted from another active SketchRush room
  await test('6. SketchRush player cannot join a second SketchRush room without leaving', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    roomStore.createRoom('RONE', false);
    roomStore.createRoom('RTWO', false);
    const s = setupSocket({ id: 's1', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });

    const j1 = await s.call('player:join', { code: 'RONE', name: 'One', avatar: 0 });
    assert.ok(j1.playerId);
    const j2 = await s.call('player:join', { code: 'RTWO', name: 'Two', avatar: 0 });
    assert.ok(j2.error, 'Must reject joining 2nd SketchRush room');
    assert.strictEqual(s.data.code, 'RONE', 'Original SketchRush membership must stay intact');
    assert.strictEqual(roomStore.getRoom('RTWO').players.size, 0);
  });

  // 7. SketchRush join attempted from active CHASE INDIA player socket
  await test('7. Active CHASE INDIA player socket cannot join SketchRush or open SketchRush TV', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    roomStore.createRoom('SRRM', false);
    const s = setupSocket({ id: 's1', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });

    const c1 = await s.call('chase:room:create', { name: 'ChaseHost', avatar: 0 });
    assert.ok(c1.ok);
    const srJoin = await s.call('player:join', { code: 'SRRM', name: 'Cross', avatar: 0 });
    assert.ok(srJoin.error, 'CHASE player must be blocked from SketchRush player:join');
    const srTv = await s.call('tv:open', { code: 'SRRM' });
    assert.ok(srTv.error, 'CHASE player must be blocked from SketchRush tv:open');
    assert.strictEqual(s.data.chaseRole, 'player', 'CHASE membership must remain intact');
    assert.strictEqual(s.data.chaseCode, c1.code);
  });

  // 8. CHASE INDIA join attempted from active SketchRush player socket
  await test('8. Active SketchRush player socket cannot create/join CHASE INDIA room or pair display', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    roomStore.createRoom('SRPL', false);
    const chaseTarget = chaseRoomStore.createRoom({ hostName: 'CH', hostAvatar: 0 }).room;
    const s = setupSocket({ id: 's1', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });

    const j = await s.call('player:join', { code: 'SRPL', name: 'SRUser', avatar: 0 });
    assert.ok(j.playerId);
    assert.ok((await s.call('chase:room:create', { name: 'Bad' })).error);
    assert.ok((await s.call('chase:room:join', { code: chaseTarget.code, name: 'Bad' })).error);
    assert.ok((await s.call('chase:display:pair:request', { code: chaseTarget.code })).error);
    assert.strictEqual(s.data.code, 'SRPL', 'SketchRush membership must remain intact');
  });

  // 9. SketchRush TV same-room reopening allowed; cross-game blocked; stale room cleared
  await test('9. TV reopening works for same room; stale metadata/subscriptions do not permanently block', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    const s = setupSocket({ id: 'sTv', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });

    const t1 = await s.call('tv:open', { code: 'TVAA' });
    assert.ok(t1.code);
    const t2 = await s.call('tv:open', { code: t1.code });
    assert.strictEqual(t2.code, t1.code, 'Same-room TV reopening must succeed');
    assert.ok((await s.call('chase:room:create', { name: 'No' })).error, 'Active SketchRush TV blocked from CHASE');

    // Delete room -> stale metadata & subscription must self-clear and allow CHASE room create
    roomStore.deleteRoom(t1.code);
    const cOk = await s.call('chase:room:create', { name: 'AfterDelete' });
    assert.ok(cOk.ok, 'Stale SketchRush TV metadata must not permanently block CHASE');
    assert.ok(!s.rooms.has(`${t1.code}:tv`), 'Stale TV room subscription must be left');
  });

  // 10. player:leave preserves accountId/sessionHash & removes only SketchRush keys
  await test('10. player:leave removes only SketchRush keys and preserves accountId/sessionHash', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    roomStore.createRoom('LVME', false);
    const s = setupSocket({ id: 'sLv', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });

    s.data.accountId = 'acct-123';
    s.data.sessionHash = 'hash-abc';
    s.data.customFlag = 'keep-me';

    const j = await s.call('player:join', { code: 'LVME', name: 'Leaver', avatar: 0 });
    assert.ok(j.playerId);
    const lv = await s.call('player:leave', {});
    assert.ok(lv.ok);
    assert.strictEqual(s.data.code, undefined);
    assert.strictEqual(s.data.id, undefined);
    assert.strictEqual(s.data.accountId, 'acct-123');
    assert.strictEqual(s.data.sessionHash, 'hash-abc');
    assert.strictEqual(s.data.customFlag, 'keep-me');
  });

  // 11. emitWithAckWithTimeout settles on timeout with cleanup
  await test('11. emitWithAckWithTimeout settles at timeout and cleans up disconnect listener', async () => {
    const { CHASE_ACK_TIMEOUT_MS, emitWithAckWithTimeout } = loadEmitWithAckWithTimeout();
    assert.strictEqual(CHASE_ACK_TIMEOUT_MS, 10000);
    const fakeSock = new EventEmitter();
    fakeSock.connected = true;
    fakeSock.emit = () => {}; // never invokes ack

    const res = await emitWithAckWithTimeout(fakeSock, 'chase:room:create', { name: 'Slow' }, 50);
    assert.ok(res.error && res.error.toLowerCase().includes('timed out'));
    assert.strictEqual(fakeSock.listenerCount('disconnect'), 0, 'disconnect listener must be cleaned up');
  });

  // 12. emitWithAckWithTimeout settles immediately on disconnect
  await test('12. emitWithAckWithTimeout settles immediately on disconnect during pending ack', async () => {
    const { emitWithAckWithTimeout } = loadEmitWithAckWithTimeout();
    const fakeSock = new EventEmitter();
    fakeSock.connected = true;
    const origEmit = fakeSock.emit.bind(fakeSock);
    fakeSock.emit = (ev, payload, cb) => {
      if (ev === 'chase:move:request') return; // pending ack
      return origEmit(ev, payload, cb);
    };

    const p = emitWithAckWithTimeout(fakeSock, 'chase:move:request', {}, 5000);
    origEmit('disconnect', 'transport close');
    const res = await p;
    assert.ok(res.error && res.error.toLowerCase().includes('connection lost'));
    assert.strictEqual(fakeSock.listenerCount('disconnect'), 0);
  });

  // 13. Multiple concurrent emitWithAckWithTimeout calls settle independently
  await test('13. Concurrent emitWithAckWithTimeout calls settle independently without interference', async () => {
    const { emitWithAckWithTimeout } = loadEmitWithAckWithTimeout();
    const fakeSock = new EventEmitter();
    fakeSock.connected = true;
    const cbs = {};
    fakeSock.emit = (ev, payload, cb) => { cbs[ev] = cb; };

    const p1 = emitWithAckWithTimeout(fakeSock, 'ev:one', {}, 200);
    const p2 = emitWithAckWithTimeout(fakeSock, 'ev:two', {}, 60);
    cbs['ev:one']({ ok: true, id: 1 });
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.deepStrictEqual(r1, { ok: true, id: 1 });
    assert.ok(r2.error && r2.error.toLowerCase().includes('timed out'));
    assert.strictEqual(fakeSock.listenerCount('disconnect'), 0);
  });

  // 14. Test A: CHASE display pairing cancel clears temp role, preserves established display & auth fields
  await test('14. chase:display:pair:cancel clears temp role on uncompleted pair, preserves established display and auth', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    const chaseRoom = chaseRoomStore.createRoom({ hostName: 'Host', hostAvatar: 0 }).room;

    // Case 1: uncompleted pending pairing cancelled -> can subsequently join as CHASE player
    const sCancel = setupSocket({ id: 'sCancel', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });
    sCancel.data.accountId = 'acct-cancel';
    sCancel.data.sessionHash = 'hash-cancel';
    sCancel.data.customFlag = 'preserve';

    const pairRes = await sCancel.call('chase:display:pair:request', { code: chaseRoom.code });
    assert.ok(pairRes.ok);
    assert.strictEqual(sCancel.data.chaseRole, 'display');
    assert.strictEqual(sCancel.data.chasePendingPairCode, chaseRoom.code);

    const cancelRes = await sCancel.call('chase:display:pair:cancel', {});
    assert.deepStrictEqual(cancelRes, { ok: true });
    assert.strictEqual(sCancel.data.chasePendingPairCode, undefined);
    assert.strictEqual(sCancel.data.chaseRole, undefined, 'Temporary display role must be cleared');
    assert.strictEqual(sCancel.data.accountId, 'acct-cancel');
    assert.strictEqual(sCancel.data.sessionHash, 'hash-cancel');
    assert.strictEqual(sCancel.data.customFlag, 'preserve');

    const joinAfter = await sCancel.call('chase:room:join', { code: chaseRoom.code, name: 'JoinedAfterCancel', avatar: 1 });
    assert.ok(joinAfter.ok, `Expected player join after cancel to succeed, got ${JSON.stringify(joinAfter)}`);

    // Case 2: established display calling pair:cancel keeps valid display membership & credentials
    const sDisp = setupSocket({ id: 'sDisp', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });
    const req2 = await sDisp.call('chase:display:pair:request', { code: chaseRoom.code });
    assert.ok(req2.ok);
    const approved = chaseRoomStore.approvePairingRequest(chaseRoom, req2.pairingCode);
    assert.ok(approved.ok);
    sDisp.data.chaseRole = 'display';
    sDisp.data.chaseDisplayCode = chaseRoom.code;
    sDisp.data.chaseDisplayId = approved.displayId;
    sDisp.data.chasePendingPairCode = chaseRoom.code;

    const cancelEstablished = await sDisp.call('chase:display:pair:cancel', {});
    assert.deepStrictEqual(cancelEstablished, { ok: true });
    assert.strictEqual(sDisp.data.chasePendingPairCode, undefined);
    assert.strictEqual(sDisp.data.chaseRole, 'display', 'Established display role must be preserved');
    assert.strictEqual(sDisp.data.chaseDisplayCode, chaseRoom.code);
    assert.strictEqual(sDisp.data.chaseDisplayId, approved.displayId);
  });

  // 15. Test B: quick:join bounded retry exhaustion
  await test('15. quick:join stops after MAX_QUICK_JOIN_ATTEMPTS (5) and leaves no partial membership', async () => {
    const io = makeFakeIo();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    let findCalls = 0;
    const lockedRoom = {
      code: 'BADR',
      isPublic: true,
      locked: true,
      phase: 'WAITING',
      players: new Map(),
    };
    const fakeRoomStore = {
      findOpenPublicRoom() {
        findCalls++;
        return lockedRoom;
      },
      getRoom(code) {
        return code === 'BADR' ? lockedRoom : undefined;
      },
      maxPlayersFor() { return 8; },
      generateCode() { return null; },
      createRoom() { return null; },
    };

    const s = setupSocket({ id: 'sExhaust', io, roomStore: fakeRoomStore, chaseRoomStore, engine, resolveAccount: async () => null });
    const res = await s.call('quick:join', { name: 'ExhaustUser' });
    assert.strictEqual(findCalls, 5, 'Must retry at most MAX_QUICK_JOIN_ATTEMPTS (5) times');
    assert.ok(res.error && res.error.includes('No open Quick Play room'), `Expected exhaustion error, got ${JSON.stringify(res)}`);
    assert.strictEqual(lockedRoom.players.size, 0, 'Must not join invalidated candidate room');
    assert.strictEqual(s.data.code, undefined, 'Must not commit partial membership');
    assert.strictEqual(s.data.id, undefined);
  });

  // 16. Test C: player:rejoin room deleted during auth await
  await test('16. player:rejoin rejects cleanly when room is deleted during auth await', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    const r = roomStore.createRoom('REJN', false);
    const sInit = setupSocket({ id: 'sInit', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });
    const j = await sInit.call('player:join', { code: 'REJN', name: 'Rejoiner', avatar: 0 });
    assert.ok(j.playerId && j.sessionToken);

    const auth = deferred();
    const sRejoin = setupSocket({ id: 'sRejoin', io, roomStore, chaseRoomStore, engine, resolveAccount: () => auth.promise });
    const rejP = sRejoin.call('player:rejoin', { code: 'REJN', playerId: j.playerId, sessionToken: j.sessionToken });
    await Promise.resolve();
    roomStore.deleteRoom('REJN');
    auth.resolve(null);

    const res = await rejP;
    assert.ok(res.error && res.error.includes('Session expired'), `Expected session expired error, got ${JSON.stringify(res)}`);
    assert.strictEqual(sRejoin.data.code, undefined, 'No partial SketchRush code metadata should remain');
    assert.strictEqual(sRejoin.data.id, undefined, 'No partial SketchRush player id should remain');
    assert.ok(!sRejoin.rooms.has('REJN'), 'Must not subscribe to deleted room');
    assert.ok(!sRejoin.rooms.has(j.playerId), 'Must not subscribe to deleted player channel');
  });

  // 17. Fix B verification: orphaned SketchRush UUID subscription cleanup (without data.code)
  await test('17. hasActiveSketchRushMembership cleans orphaned UUID subscription while preserving unrelated rooms', async () => {
    const io = makeFakeIo();
    const roomStore = createRoomStore();
    const chaseRoomStore = createChaseRoomStore();
    const engine = makeFakeEngine();
    const s = setupSocket({ id: 'sOrph', io, roomStore, chaseRoomStore, engine, resolveAccount: async () => null });

    const orphanUuid = '11111111-2222-4333-8444-555555555555';
    s.join([orphanUuid, 'custom:unrelated']);
    const cOk = await s.call('chase:room:create', { name: 'CleanOrphan', avatar: 0 });
    assert.ok(cOk.ok, 'Orphaned UUID must be cleaned and not block CHASE join');
    assert.ok(!s.rooms.has(orphanUuid), 'Orphaned UUID channel must be left');
    assert.ok(s.rooms.has('custom:unrelated'), 'Unrelated Socket.IO room subscription must be preserved');
  });

  console.log(`\nALL ${passed} PHASE 9.3 MULTIPLAYER RELIABILITY TESTS PASSED`);
}

run().catch(err => {
  console.error('\nPHASE 9.3 REGRESSION TEST FAILED:', err);
  process.exit(1);
});
