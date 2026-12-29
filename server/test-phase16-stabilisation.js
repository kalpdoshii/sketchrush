/**
 * Phase 16 — Stabilisation Regression Suite.
 * Verifies:
 *   1. SketchRush party adapter sets displayRoute to /tv/<ROOMCODE>.
 *   2. tv:open with mustExist: true attaches to the exact existing party room.
 *   3. tv:open with mustExist: true rejects a missing room and creates NO room.
 *   4. Normal tv:open (without mustExist) still creates a new room as before.
 */

import assert from 'assert';
import { createRoomStore } from './roomStore.js';
import { createPartyStore } from './party/partyStore.js';
import { createSketchRushAdapter } from './party/gameAdapters.js';
import { registerRoomHandlers } from './handlers/roomHandlers.js';

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function makeTvHarness() {
  const roomStore = createRoomStore();
  const partyStore = createPartyStore();
  const engine = {
    online: r => [...r.players.values()].filter(p => p.online),
    clearRoomTimers: () => {},
    view: r => ({ code: r.code, phase: r.phase, players: [...r.players.values()] }),
    sync: () => {},
  };
  const rpc = new Map();
  const emitted = [];
  const socket = {
    id: 'tv-sock-1',
    data: {},
    rooms: new Set(['tv-sock-1']),
    handshake: { headers: {} },
    join(ch) {
      for (const c of Array.isArray(ch) ? ch : [ch]) socket.rooms.add(c);
    },
    leave(ch) {
      for (const c of Array.isArray(ch) ? ch : [ch]) socket.rooms.delete(c);
    },
    emit(event, payload) {
      emitted.push({ event, payload });
    },
    on() {},
    async call(event, payload = {}) {
      const fn = rpc.get(event);
      return await new Promise(res => fn(payload, res));
    },
  };
  const on = (event, fn) => {
    rpc.set(event, (data, ack) => fn(data && typeof data === 'object' ? data : {}, ack || (() => {})));
  };
  registerRoomHandlers({
    io: { to: () => ({ emit: () => {} }) },
    socket,
    on,
    ctx: () => [null, null],
    roomStore,
    engine,
    sessionRegistry: null,
    chaseRoomStore: null,
    partyStore,
    resolveAccount: async () => null,
  });
  return { roomStore, partyStore, engine, socket, emitted };
}

console.log('Running Phase 16 Stabilisation Suite...');

await test('1. SketchRush party adapter displayRoute includes exact room code', () => {
  const roomStore = createRoomStore();
  const partyStore = createPartyStore();
  const { party } = partyStore.createParty({ hostName: 'Host' });
  partyStore.addParticipant(party, { name: 'Guest' });
  const adapter = createSketchRushAdapter({ roomStore });
  const session = adapter.createSession(party);
  assert.strictEqual(session.displayRoute, `/tv/${session.roomCode}`);
  assert.match(session.displayRoute, /^\/tv\/[A-Z]{4}$/);
  adapter.cleanup(session);
});

await test('2. tv:open with mustExist: true attaches to exact existing party room', async () => {
  const h = makeTvHarness();
  const { party } = h.partyStore.createParty({ hostName: 'Host' });
  h.partyStore.addParticipant(party, { name: 'Guest' });
  const adapter = createSketchRushAdapter({ roomStore: h.roomStore, engine: h.engine });
  const session = adapter.createSession(party);
  const countBefore = h.roomStore.size();

  const res = await h.socket.call('tv:open', { code: session.roomCode, mustExist: true });
  assert.strictEqual(res.code, session.roomCode);
  assert.strictEqual(h.roomStore.size(), countBefore, 'Must not create a duplicate room');
  assert.strictEqual(h.socket.data.code, session.roomCode);
  assert.strictEqual(h.socket.data.isTv, true);
  assert.ok(h.emitted.some(e => e.event === 'state:sync' && e.payload.code === session.roomCode));
});

await test('3. tv:open with mustExist: true rejects missing room without creating one', async () => {
  const h = makeTvHarness();
  assert.strictEqual(h.roomStore.size(), 0);
  const res = await h.socket.call('tv:open', { code: 'ZZZZ', mustExist: true });
  assert.ok(res.error, 'Missing room must return an error');
  assert.strictEqual(h.roomStore.size(), 0, 'Must NOT silently create a new room when mustExist is true');
});

await test('4. Normal tv:open (without mustExist) still creates a new room', async () => {
  const h = makeTvHarness();
  assert.strictEqual(h.roomStore.size(), 0);
  const res = await h.socket.call('tv:open', { code: null });
  assert.match(res.code, /^[A-Z]{4}$/);
  assert.strictEqual(h.roomStore.size(), 1);
});

console.log(`\nPhase 16 stabilisation suite finished: ${passed} passed.`);
