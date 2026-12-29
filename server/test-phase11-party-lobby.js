import assert from 'assert';
import { createRoomStore } from './roomStore.js';
import { createChaseRoomStore } from './chase/roomStore.js';
import { createPartyStore } from './party/partyStore.js';
import { createChaseAdapter, createGameAdapterRegistry, createSketchRushAdapter } from './party/gameAdapters.js';
import { registerPartyHandlers } from './party/partyHandlers.js';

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
  const s = {
    id,
    data: {},
    rooms: new Set([id]),
    handshake: { headers: {} },
    connected: true,
    join(names) { for (const n of Array.isArray(names) ? names : [names]) s.rooms.add(n); },
    leave(name) { s.rooms.delete(name); },
    emit() {},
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

function createEnv({ maxPlayers = 10 } = {}) {
  const io = makeFakeIo();
  const roomStore = createRoomStore();
  const chaseRoomStore = createChaseRoomStore();
  const partyStore = createPartyStore({ maxPlayers });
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
  console.log('Running SketchRush 2.0 Phase 11 Party Lobby contract tests...');

  await test('1. Party creation, join, invalid code, and full-party error contracts', async () => {
    const { makeSocket } = createEnv({ maxPlayers: 2 });
    const h = makeSocket('h1');
    const p2 = makeSocket('p2');
    const p3 = makeSocket('p3');

    const c = await h.call('party:create', { name: 'Host', avatar: 1 });
    assert.ok(c.ok && c.code.length === 4 && c.role === 'host');
    assert.ok((await p2.call('party:join', { code: 'XXXX', name: 'Bad' })).error);
    const j2 = await p2.call('party:join', { code: c.code, name: 'Guest', avatar: 2 });
    assert.ok(j2.ok && j2.role === 'player');
    assert.ok((await p3.call('party:join', { code: c.code, name: 'Extra', avatar: 3 })).error.includes('full'));
  });

  await test('2. Real-time join, leave, and host-transfer broadcast events fire properly', async () => {
    const { io, makeSocket } = createEnv();
    const h = makeSocket('h1');
    const p2 = makeSocket('p2');
    const c = await h.call('party:create', { name: 'Host' });
    const j2 = await p2.call('party:join', { code: c.code, name: 'Bob' });
    assert.ok(io.emitted.some(e => e.target === `party:room:${c.code}` && e.event === 'party:player:joined'));

    await h.call('party:leave', {});
    assert.ok(io.emitted.some(e => e.target === `party:room:${c.code}` && e.event === 'party:player:left'));
    const hostChanged = io.emitted.find(e => e.target === `party:room:${c.code}` && e.event === 'party:host:changed');
    assert.strictEqual(hostChanged?.payload?.hostId, j2.participantId);
  });

  await test('3. Game selection list comes from real adapter registry with accurate min/max requirements', async () => {
    const { makeSocket } = createEnv();
    const h = makeSocket('h1');
    const c = await h.call('party:create', { name: 'Host' });
    const list = await h.call('party:games:list', {});
    assert.ok(list.ok && list.games.length === 2);
    const sr = list.games.find(g => g.id === 'sketchrush');
    const ch = list.games.find(g => g.id === 'chase');
    assert.strictEqual(sr.minPlayers, 2); assert.strictEqual(sr.maxPlayers, 10); assert.strictEqual(sr.available, true);
    assert.strictEqual(ch.minPlayers, 3); assert.strictEqual(ch.maxPlayers, 8); assert.strictEqual(ch.available, true);

    // Selecting works, starting SketchRush with only 1 player fails eligibility check
    assert.ok((await h.call('party:game:select', { gameId: 'sketchrush' })).ok);
    assert.ok((await h.call('party:game:start', {})).error.includes('2 players'));
  });

  await test('4. Non-host cannot select, start, or close; duplicate start blocked; host close broadcasts', async () => {
    const { io, makeSocket } = createEnv();
    const h = makeSocket('h1');
    const p2 = makeSocket('p2');
    const c = await h.call('party:create', { name: 'Host' });
    await p2.call('party:join', { code: c.code, name: 'Bob' });

    assert.ok((await p2.call('party:game:select', { gameId: 'sketchrush' })).error);
    assert.ok((await p2.call('party:game:start', { gameId: 'sketchrush' })).error);
    assert.ok((await p2.call('party:close', {})).error);

    assert.ok((await h.call('party:game:start', { gameId: 'sketchrush' })).ok);
    assert.ok((await h.call('party:game:start', { gameId: 'sketchrush' })).error, 'Duplicate start must be rejected');

    assert.ok((await h.call('party:close', {})).ok);
    assert.ok(io.emitted.some(e => e.target === `party:room:${c.code}` && e.event === 'party:closed'));
  });

  await test('5. Reconnect preserves participant identity with valid token and rejects wrong token', async () => {
    const { makeSocket } = createEnv();
    const h = makeSocket('h1');
    const c = await h.call('party:create', { name: 'Host' });
    await h.triggerDisconnect();

    const hBad = makeSocket('hBad');
    assert.ok((await hBad.call('party:rejoin', { code: c.code, participantId: c.participantId, sessionToken: 'wrong' })).error);

    const hGood = makeSocket('hGood');
    const rej = await hGood.call('party:rejoin', { code: c.code, participantId: c.participantId, sessionToken: c.sessionToken });
    assert.ok(rej.ok && rej.participantId === c.participantId && rej.role === 'host');
  });

  await test('6. Lobby broadcast state never exposes tokenHash, sessionToken, or internal socket IDs', async () => {
    const { io, makeSocket } = createEnv();
    const h = makeSocket('INTERNAL_SOCK_ID');
    const c = await h.call('party:create', { name: 'Host' });
    const stateBroadcasts = io.emitted.filter(e => e.event === 'party:state');
    assert.ok(stateBroadcasts.length >= 1);
    const serialized = JSON.stringify(stateBroadcasts);
    for (const secret of [c.sessionToken, 'tokenHash', 'INTERNAL_SOCK_ID']) {
      assert.ok(!serialized.includes(secret), `Broadcast leaked ${secret}`);
    }
  });

  console.log(`\nALL ${passed} PHASE 11 PARTY LOBBY TESTS PASSED`);
}

run().catch(err => {
  console.error('\nPHASE 11 TEST FAILED:', err);
  process.exit(1);
});
