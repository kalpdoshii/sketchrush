import assert from 'assert';
import { createRoomStore } from './roomStore.js';
import { createChaseRoomStore } from './chase/roomStore.js';
import { createPartyStore } from './party/partyStore.js';
import { createChaseAdapter, createGameAdapterRegistry, createSketchRushAdapter } from './party/gameAdapters.js';
import { registerPartyHandlers } from './party/partyHandlers.js';
import { PARTY_STATES } from './party/partyModel.js';

function makeFakeIo() {
  const emitted = [];
  const socketMap = new Map();
  return {
    emitted,
    sockets: { sockets: socketMap, adapter: { rooms: new Map() } },
    to(target) {
      return { emit(event, payload) { emitted.push({ target, event, payload }); } };
    },
    in() {
      return { async fetchSockets() { return []; }, socketsLeave() {} };
    },
  };
}

function makeFakeSocket(id, io) {
  const handlers = new Map();
  const emitted = [];
  const s = {
    id,
    data: {},
    rooms: new Set([id]),
    handshake: { headers: {} },
    connected: true,
    emitted,
    join(names) { for (const n of Array.isArray(names) ? names : [names]) s.rooms.add(n); },
    leave(name) { s.rooms.delete(name); },
    emit(event, payload) { emitted.push({ event, payload }); },
    on(ev, fn) { handlers.set(ev, fn); },
    async triggerDisconnect() { const fn = handlers.get('disconnect'); if (fn) await fn(); },
    call(ev, data = {}) {
      return new Promise(resolve => {
        const fn = handlers.get(ev);
        assert.ok(fn, `Missing handler for ${ev}`);
        let settled = false;
        const ack = res => { if (!settled) { settled = true; resolve(res || {}); } };
        Promise.resolve(fn(data, ack)).catch(err => ack({ error: err.message }));
      });
    },
  };
  io.sockets.sockets.set(id, s);
  return s;
}

function createEnv({ pairingTtlMs = 2 * 60 * 1000, now = () => Date.now() } = {}) {
  const io = makeFakeIo();
  const roomStore = createRoomStore();
  const chaseRoomStore = createChaseRoomStore();
  const partyStore = createPartyStore({ pairingTtlMs, now });
  const adapters = createGameAdapterRegistry([
    createSketchRushAdapter({ roomStore }),
    createChaseAdapter({ chaseRoomStore }),
  ]);
  const makeSocket = id => {
    const socket = makeFakeSocket(id, io);
    const on = (ev, fn) => socket.on(ev, fn);
    registerPartyHandlers({ io, socket, on, partyStore, adapters, roomStore, chaseRoomStore });
    return socket;
  };
  return { io, roomStore, chaseRoomStore, partyStore, adapters, makeSocket };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running SketchRush 2.0 Phase 12 TV + Mobile Controller Ecosystem tests...');

  // 1. Display pairing, invalid code, expired code, revoke, reconnect & action guards
  await test('1. Display pairing rejects invalid/expired codes, blocks player actions, reconnects & revokes cleanly', async () => {
    let clock = 1000;
    const { makeSocket } = createEnv({ pairingTtlMs: 5000, now: () => clock });
    const host = makeSocket('h1');
    const disp = makeSocket('d1');

    const c = await host.call('party:create', { name: 'Host' });
    assert.ok((await host.call('party:display:pair:approve', { pairingCode: 'WRONG1' })).error, 'Invalid code rejected');

    const req1 = await disp.call('party:display:pair:request', { code: c.code });
    clock += 6000; // expire pairing code
    assert.ok((await host.call('party:display:pair:approve', { pairingCode: req1.pairingCode })).error.includes('expired'));

    const req2 = await disp.call('party:display:pair:request', { code: c.code });
    const appr = await host.call('party:display:pair:approve', { pairingCode: req2.pairingCode });
    assert.ok(appr.ok);
    const creds = disp.emitted.find(e => e.event === 'party:display:pair:approved')?.payload;
    assert.ok(creds?.displayToken);

    // Display cannot invoke player/host/handoff actions
    assert.ok((await disp.call('party:game:select', { gameId: 'sketchrush' })).error);
    assert.ok((await disp.call('party:game:start', { gameId: 'sketchrush' })).error);
    assert.ok((await disp.call('party:controller:handoff', {})).error);
    assert.ok((await disp.call('party:leave', {})).error);

    // Disconnect & reconnect succeeds, then revoke blocks rejoin
    await disp.triggerDisconnect();
    const disp2 = makeSocket('d2');
    assert.ok((await disp2.call('party:display:rejoin', { code: c.code, displayId: creds.displayId, displayToken: creds.displayToken })).ok);
    assert.ok((await host.call('party:display:revoke', { displayId: creds.displayId })).ok);
    const disp3 = makeSocket('d3');
    assert.ok((await disp3.call('party:display:rejoin', { code: c.code, displayId: creds.displayId, displayToken: creds.displayToken })).error);
  });

  // 2. Automatic SketchRush party-to-game handoff (private unicast credentials, no public leak)
  await test('2. SketchRush handoff assigns every participant a real seat and unicasts credentials privately', async () => {
    const { io, roomStore, makeSocket } = createEnv();
    const host = makeSocket('h1');
    const p2 = makeSocket('p2');
    const c = await host.call('party:create', { name: 'Alice', avatar: 1 });
    const j2 = await p2.call('party:join', { code: c.code, name: 'Bob', avatar: 2 });

    const start = await host.call('party:game:start', { gameId: 'sketchrush' });
    assert.ok(start.ok && start.roomCode && start.displayRoute === `/tv/${start.roomCode}`);
    const srRoom = roomStore.getRoom(start.roomCode);
    assert.strictEqual(srRoom.players.size, 2, 'Both party participants must receive SketchRush seats');

    // Public transition broadcast contains NO sessionToken
    const transitions = io.emitted.filter(e => e.event === 'party:game:transition');
    assert.ok(transitions.length >= 1);
    assert.ok(!JSON.stringify(transitions).includes('sessionToken'));

    // Each participant receives ONLY their own private handoff
    const h1 = io.emitted.find(e => e.target === `party:priv:${c.participantId}` && e.event === 'party:game:handoff')?.payload;
    const h2 = io.emitted.find(e => e.target === `party:priv:${j2.participantId}` && e.event === 'party:game:handoff')?.payload;
    assert.ok(h1?.sessionToken && h2?.sessionToken && h1.playerId !== h2.playerId && h1.sessionToken !== h2.sessionToken);
    assert.strictEqual(h1.route, `/play/${start.roomCode}`);

    // party:controller:handoff returns only caller's seat
    const ctrl2 = await p2.call('party:controller:handoff', {});
    assert.strictEqual(ctrl2.playerId, h2.playerId);
    assert.strictEqual(ctrl2.sessionToken, h2.sessionToken);

    // Return to lobby cleans SketchRush room
    assert.ok((await host.call('party:game:return', {})).ok);
    assert.strictEqual(roomStore.getRoom(start.roomCode), undefined);
  });

  // 3. Automatic CHASE INDIA party-to-game handoff & display privacy
  await test('3. CHASE INDIA handoff assigns 3 real seats, sets /chase/display route, and leaks zero private data to TV', async () => {
    const { io, chaseRoomStore, makeSocket } = createEnv();
    const host = makeSocket('h1');
    const p2 = makeSocket('p2');
    const p3 = makeSocket('p3');
    const c = await host.call('party:create', { name: 'Alice', avatar: 0 });
    await p2.call('party:join', { code: c.code, name: 'Bob', avatar: 1 });
    await p3.call('party:join', { code: c.code, name: 'Carol', avatar: 2 });

    const start = await host.call('party:game:start', { gameId: 'chase' });
    assert.ok(start.ok && start.roomCode && start.displayRoute === `/chase/display/${start.roomCode}`);
    const chRoom = chaseRoomStore.getRoom(start.roomCode);
    assert.strictEqual(chRoom.players.size, 3, 'All 3 participants must receive CHASE seats');

    // Duplicate start rejected
    assert.ok((await host.call('party:game:start', { gameId: 'chase' })).error);

    // Display state never leaks tokens or private handoffs
    const dispPayloads = io.emitted.filter(e => e.event === 'party:display:state');
    assert.ok(!JSON.stringify(dispPayloads).includes('sessionToken'));
    assert.ok(!JSON.stringify(dispPayloads).includes('tokenHash'));

    // Return to lobby cleans CHASE room
    assert.ok((await host.call('party:game:return', {})).ok);
    assert.strictEqual(chaseRoomStore.getRoom(start.roomCode), null);
  });

  // 4. Failed handoff rolls back cleanly to LOBBY
  await test('4. Failed handoff cleans up partial room and restores party to LOBBY', async () => {
    const { roomStore, partyStore, makeSocket } = createEnv();
    const host = makeSocket('h1');
    const p2 = makeSocket('p2');
    const c = await host.call('party:create', { name: 'Alice' });
    await p2.call('party:join', { code: c.code, name: 'Bob' });

    // Force room limit failure by overriding maxPlayersFor temporarily
    const origMax = roomStore.maxPlayersFor;
    roomStore.maxPlayersFor = () => 1;
    const failRes = await host.call('party:game:start', { gameId: 'sketchrush' });
    roomStore.maxPlayersFor = origMax;

    assert.ok(failRes.error && failRes.error.includes('at most 1'));
    assert.strictEqual(partyStore.getParty(c.code).status, PARTY_STATES.LOBBY);
    assert.strictEqual(partyStore.getParty(c.code).activeSession, null);
    assert.strictEqual(roomStore.size(), 0, 'Partial room must be cleaned up on failed handoff');
  });

  // 5. Cross-party isolation
  await test('5. Cross-party display/handoff isolation prevents leaking state between parties', async () => {
    const { makeSocket } = createEnv();
    const hA = makeSocket('hA');
    const hB = makeSocket('hB');
    const pB = makeSocket('pB');
    const cA = await hA.call('party:create', { name: 'HostA' });
    const cB = await hB.call('party:create', { name: 'HostB' });
    await pB.call('party:join', { code: cB.code, name: 'PlayerB' });

    await hA.call('party:game:start', { gameId: 'sketchrush' });
    // Party B participant has NO active handoff from Party A
    assert.ok((await pB.call('party:controller:handoff', {})).error);
    assert.ok(cA.code !== cB.code);
  });

  console.log(`\nALL ${passed} PHASE 12 TV + MOBILE CONTROLLER TESTS PASSED`);
}

run().catch(err => {
  console.error('\nPHASE 12 TEST FAILED:', err);
  process.exit(1);
});
