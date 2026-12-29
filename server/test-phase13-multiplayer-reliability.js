/**
 * Phase 13 — Multiplayer Synchronization, Recovery & Game Lifecycle Reliability Suite.
 *
 * Self-contained in-process harness matching test-phase10..12 conventions
 * (no external network, no client/node_modules dependency, no Production access).
 */

import assert from 'assert';
import { createPartyStore } from './party/partyStore.js';
import { createChaseAdapter, createGameAdapterRegistry, createSketchRushAdapter } from './party/gameAdapters.js';
import { completePartyGame, registerPartyHandlers } from './party/partyHandlers.js';
import { PARTY_STATES } from './party/partyModel.js';
import { createRoomStore } from './roomStore.js';
import { createChaseRoomStore } from './chase/roomStore.js';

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

function createFakeHarness({ hostGraceMs = 90000, extraAdapters = [] } = {}) {
  const socketMap = new Map();
  const roomMembers = new Map(); // channel -> Set<socketId>
  const emitted = [];

  function membersOf(channel) {
    const set = roomMembers.get(channel);
    return set ? [...set] : [];
  }

  const io = {
    emitted,
    sockets: { sockets: socketMap, adapter: { rooms: roomMembers } },
    to(target) {
      return {
        emit(event, payload) {
          emitted.push({ target, event, payload });
          for (const sid of membersOf(target)) {
            socketMap.get(sid)?.dispatchServerEvent(event, payload);
          }
        },
      };
    },
    in(target) {
      const targets = Array.isArray(target) ? target : [target];
      return {
        async fetchSockets() {
          const out = new Set();
          for (const ch of targets) {
            for (const sid of membersOf(ch)) {
              const sock = socketMap.get(sid);
              if (sock && !sock.disconnected) out.add(sock);
            }
          }
          return [...out];
        },
        socketsLeave(channels) {
          const chList = Array.isArray(channels) ? channels : [channels];
          for (const ch of targets) {
            for (const sid of [...membersOf(ch)]) {
              const sock = socketMap.get(sid);
              if (sock) sock.leave(chList);
            }
          }
        },
      };
    },
  };

  const partyStore = createPartyStore({ hostGraceMs });
  const roomStore = createRoomStore();
  const chaseRoomStore = createChaseRoomStore();
  const adapters = createGameAdapterRegistry([
    createSketchRushAdapter({ roomStore }),
    createChaseAdapter({ chaseRoomStore }),
    ...extraAdapters,
  ]);

  let nextId = 1;
  function connectClient() {
    const id = `sock-${nextId++}`;
    const handlers = new Map();
    const listeners = new Map();
    const sock = {
      id,
      data: {},
      rooms: new Set([id]),
      disconnected: false,
      received: [],
      on(event, fn) {
        if (event === 'disconnect') {
          handlers.set(event, fn);
        } else {
          if (!listeners.has(event)) listeners.set(event, []);
          listeners.get(event).push(fn);
        }
      },
      dispatchServerEvent(event, payload) {
        sock.received.push({ event, payload });
        const fns = listeners.get(event) || [];
        for (const fn of fns) fn(payload);
      },
      emit(event, payload) {
        sock.dispatchServerEvent(event, payload);
      },
      join(ch) {
        const list = Array.isArray(ch) ? ch : [ch];
        for (const c of list) {
          sock.rooms.add(c);
          if (!roomMembers.has(c)) roomMembers.set(c, new Set());
          roomMembers.get(c).add(id);
        }
      },
      leave(ch) {
        const list = Array.isArray(ch) ? ch : [ch];
        for (const c of list) {
          sock.rooms.delete(c);
          roomMembers.get(c)?.delete(id);
        }
      },
      async call(event, payload = {}) {
        const handler = handlers.get(`__rpc:${event}`);
        if (!handler) throw new Error(`Missing handler for ${event}`);
        return await new Promise(resolve => {
          handler(payload, res => resolve(res));
        });
      },
      async disconnect() {
        sock.disconnected = true;
        for (const c of [...sock.rooms]) {
          roomMembers.get(c)?.delete(id);
        }
        sock.rooms.clear();
        const fn = handlers.get('disconnect');
        if (fn) await fn('client_disconnect');
      },
    };
    sock.join(id);
    socketMap.set(id, sock);

    const on = (event, fn) => {
      handlers.set(`__rpc:${event}`, (data, ack) => {
        const safeAck = typeof ack === 'function' ? ack : () => {};
        Promise.resolve()
          .then(() => fn(data && typeof data === 'object' ? data : {}, safeAck))
          .catch(err => safeAck({ error: err?.message || 'Unexpected error.' }));
      });
    };

    registerPartyHandlers({ io, socket: sock, on, partyStore, adapters, roomStore, chaseRoomStore });
    return sock;
  }

  return { io, emitted, partyStore, roomStore, chaseRoomStore, adapters, connectClient };
}

console.log('Running Phase 13 Multiplayer Reliability Suite...');

await test('1. Monotonic stateVersion & party:snapshot recovery (participant + display + auth)', async () => {
  const h = createFakeHarness();
  const host = h.connectClient();
  const p2 = h.connectClient();
  const disp = h.connectClient();
  const outsider = h.connectClient();

  const versions = [];
  host.on('party:state', s => versions.push(s.stateVersion));

  const created = await host.call('party:create', { name: 'HostA', avatar: 0 });
  assert.strictEqual(created.ok, true);
  const joined = await p2.call('party:join', { code: created.code, name: 'P2', avatar: 1 });
  assert.strictEqual(joined.ok, true);
  const sel = await host.call('party:game:select', { gameId: 'sketchrush' });
  assert.strictEqual(sel.ok, true);

  const pairReq = await disp.call('party:display:pair:request', { code: created.code });
  assert.strictEqual(pairReq.ok, true);
  const approved = await host.call('party:display:pair:approve', { pairingCode: pairReq.pairingCode });
  assert.strictEqual(approved.ok, true);

  assert.ok(versions.length >= 4, 'Expected multiple stateVersion updates');
  for (let i = 1; i < versions.length; i++) {
    assert.ok(versions[i] >= versions[i - 1], `stateVersion regressed: ${versions[i - 1]} -> ${versions[i]}`);
  }
  assert.ok(versions[versions.length - 1] > versions[0], 'Expected strictly increasing stateVersion');

  const pSnap = await p2.call('party:snapshot');
  assert.strictEqual(pSnap.ok, true);
  assert.strictEqual(pSnap.snapshot.code, created.code);
  assert.strictEqual(pSnap.snapshot.stateVersion, versions[versions.length - 1]);
  assert.strictEqual(pSnap.snapshot.displays, undefined, 'Non-host must not receive display pairing details');

  const dSnap = await disp.call('party:snapshot');
  assert.strictEqual(dSnap.ok, true);
  assert.strictEqual(dSnap.snapshot.viewerRole, 'display');
  assert.strictEqual(dSnap.snapshot.stateVersion, versions[versions.length - 1]);

  const oSnap = await outsider.call('party:snapshot');
  assert.ok(oSnap.error, 'Outsider must be rejected from party:snapshot');
});

await test('2. Idempotency keys for start/return/display/close with auth-first enforcement', async () => {
  const h = createFakeHarness();
  const host = h.connectClient();
  const p2 = h.connectClient();
  const disp = h.connectClient();

  const created = await host.call('party:create', { name: 'HostA' });
  await p2.call('party:join', { code: created.code, name: 'P2' });

  const pairReq = await disp.call('party:display:pair:request', { code: created.code });
  const app1 = await host.call('party:display:pair:approve', { pairingCode: pairReq.pairingCode, idempotencyKey: 'app-1' });
  assert.strictEqual(app1.ok, true);
  const app2 = await host.call('party:display:pair:approve', { pairingCode: pairReq.pairingCode, idempotencyKey: 'app-1' });
  assert.strictEqual(app2.ok, true);
  assert.strictEqual(app2.duplicate, true);
  assert.strictEqual(app2.displayId, app1.displayId);

  const start1 = await host.call('party:game:start', { gameId: 'sketchrush', idempotencyKey: 'start-1' });
  assert.strictEqual(start1.ok, true);
  assert.strictEqual(start1.handoffStatus, 'COMPLETED');
  assert.ok(start1.handoffId);

  // Non-host replaying same key MUST still be rejected by authorization!
  const unauth = await p2.call('party:game:start', { gameId: 'sketchrush', idempotencyKey: 'start-1' });
  assert.ok(unauth.error, 'Non-host must not replay host idempotency key');

  const start2 = await host.call('party:game:start', { gameId: 'sketchrush', idempotencyKey: 'start-1' });
  assert.strictEqual(start2.ok, true);
  assert.strictEqual(start2.duplicate, true);
  assert.strictEqual(start2.roomCode, start1.roomCode);

  const ret1 = await host.call('party:game:return', { idempotencyKey: 'ret-1' });
  assert.strictEqual(ret1.ok, true);
  const ret2 = await host.call('party:game:return', { idempotencyKey: 'ret-1' });
  assert.strictEqual(ret2.ok, true);
  assert.strictEqual(ret2.duplicate, true);

  const rev1 = await host.call('party:display:revoke', { displayId: app1.displayId, idempotencyKey: 'rev-1' });
  assert.strictEqual(rev1.ok, true);
  const rev2 = await host.call('party:display:revoke', { displayId: app1.displayId, idempotencyKey: 'rev-1' });
  assert.strictEqual(rev2.ok, true);
  assert.strictEqual(rev2.duplicate, true);

  const close1 = await host.call('party:close', { idempotencyKey: 'close-1' });
  assert.strictEqual(close1.ok, true);
});

await test('3. Host disconnect grace expiry during GAME_ACTIVE transfers host without ending game', async () => {
  const h = createFakeHarness({ hostGraceMs: 60 });
  const host = h.connectClient();
  const p2 = h.connectClient();

  const created = await host.call('party:create', { name: 'OrigHost' });
  const joined = await p2.call('party:join', { code: created.code, name: 'NextHost' });
  const started = await host.call('party:game:start', { gameId: 'sketchrush' });
  assert.strictEqual(started.ok, true);

  const hostEvents = [];
  p2.on('party:host:changed', e => hostEvents.push(e));
  await host.disconnect();
  await new Promise(r => setTimeout(r, 120));

  assert.strictEqual(hostEvents.length, 1, 'Expected party:host:changed after grace expiry');
  assert.strictEqual(hostEvents[0].hostId, joined.participantId, 'Host should transfer to online participant');

  const party = h.partyStore.getParty(created.code);
  assert.strictEqual(party.status, PARTY_STATES.GAME_ACTIVE, 'Active game must NOT terminate on host disconnect');
  assert.ok(h.roomStore.getRoom(started.roomCode), 'Underlying game room must remain alive');

  // Former host rejoins and must NOT auto-reclaim host authority
  const hostRe = h.connectClient();
  const rej = await hostRe.call('party:rejoin', {
    code: created.code,
    participantId: created.participantId,
    sessionToken: created.sessionToken,
  });
  assert.strictEqual(rej.ok, true);
  assert.strictEqual(rej.role, 'player', 'Former host must rejoin as player after transfer');

  const forbidden = await hostRe.call('party:game:return');
  assert.ok(forbidden.error, 'Former host must not be allowed to return game to lobby');

  const allowed = await p2.call('party:game:return');
  assert.strictEqual(allowed.ok, true, 'New host must control returning to lobby');
});

await test('4. Interrupted handoff rollback unlocks party and allows safe retry', async () => {
  let failOnce = true;
  const flakyAdapter = {
    id: 'flaky',
    name: 'FlakyTest',
    minPlayers: 2,
    maxPlayers: 10,
    isAvailable: () => true,
    canStart: () => ({ ok: true }),
    createSession(party) {
      if (failOnce) {
        failOnce = false;
        throw new Error('Simulated mid-handoff failure');
      }
      return {
        gameId: 'flaky',
        roomCode: 'FLKY',
        displayRoute: '/flaky',
        partyId: party.id,
        startedAt: Date.now(),
        handoffs: new Map(),
      };
    },
    getPublicState: s => ({ gameId: 'flaky', roomCode: s.roomCode }),
    handleComplete: () => ({ ok: true }),
    returnToLobby: () => ({ ok: true }),
    cleanup: () => {},
  };

  const h = createFakeHarness({ extraAdapters: [flakyAdapter] });
  const host = h.connectClient();
  const p2 = h.connectClient();
  const created = await host.call('party:create', { name: 'HostA' });
  await p2.call('party:join', { code: created.code, name: 'P2' });

  const failRes = await host.call('party:game:start', { gameId: 'flaky' });
  assert.ok(failRes.error, 'Expected failed handoff error');
  assert.strictEqual(failRes.handoffStatus, 'FAILED');
  assert.ok(failRes.handoffId);

  const party = h.partyStore.getParty(created.code);
  assert.strictEqual(party.status, PARTY_STATES.LOBBY);
  assert.strictEqual(party.transitionLock, false);
  assert.strictEqual(party.activeSession, null);

  // Retry succeeds cleanly
  const retryRes = await host.call('party:game:start', { gameId: 'flaky' });
  assert.strictEqual(retryRes.ok, true);
  assert.strictEqual(retryRes.handoffStatus, 'COMPLETED');
});

await test('5. Auto game completion hook is single-fire and returns party to lobby for next game', async () => {
  const h = createFakeHarness();
  const host = h.connectClient();
  const p2 = h.connectClient();
  const disp = h.connectClient();

  const created = await host.call('party:create', { name: 'HostA' });
  await p2.call('party:join', { code: created.code, name: 'P2' });
  const pairReq = await disp.call('party:display:pair:request', { code: created.code });
  await host.call('party:display:pair:approve', { pairingCode: pairReq.pairingCode });

  const started = await host.call('party:game:start', { gameId: 'sketchrush' });
  assert.strictEqual(started.ok, true);

  let completedCount = 0;
  let hostReturned = 0;
  let dispReturned = 0;
  host.on('party:game:completed', () => completedCount++);
  host.on('party:returned', () => hostReturned++);
  disp.on('party:returned', () => dispReturned++);

  const r1 = completePartyGame({
    io: h.io,
    partyStore: h.partyStore,
    adapters: h.adapters,
    partyCode: created.code,
    gameId: 'sketchrush',
    roomCode: started.roomCode,
    summary: { winners: [{ name: 'HostA', score: 500 }] },
  });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.status, PARTY_STATES.LOBBY);

  // Duplicate completion call must be suppressed
  const r2 = completePartyGame({
    io: h.io,
    partyStore: h.partyStore,
    adapters: h.adapters,
    partyCode: created.code,
    gameId: 'sketchrush',
    roomCode: started.roomCode,
    summary: { winners: [{ name: 'HostA', score: 500 }] },
  });
  assert.strictEqual(r2.ignored || r2.duplicate, true);

  assert.strictEqual(completedCount, 1, 'Expected exactly one party:game:completed event');
  assert.strictEqual(hostReturned, 1, 'Expected host party:returned event');
  assert.strictEqual(dispReturned, 1, 'Expected display party:returned event');
  assert.strictEqual(h.roomStore.getRoom(started.roomCode), undefined, 'Completed SketchRush room must be cleaned up');

  // Party stays alive and can immediately start a second game!
  const started2 = await host.call('party:game:start', { gameId: 'sketchrush' });
  assert.strictEqual(started2.ok, true);
  assert.notStrictEqual(started2.roomCode, started.roomCode);
});

await test('6. Failed cleanup leaves party in RETURNING_TO_LOBBY until host retries safely', async () => {
  let failCleanupOnce = true;
  const stickyAdapter = {
    id: 'sticky',
    name: 'StickyTest',
    minPlayers: 2,
    maxPlayers: 10,
    isAvailable: () => true,
    canStart: () => ({ ok: true }),
    createSession: party => ({
      gameId: 'sticky',
      roomCode: 'STKY',
      displayRoute: '/sticky',
      partyId: party.id,
      startedAt: Date.now(),
      handoffs: new Map(),
    }),
    getPublicState: s => ({ gameId: 'sticky', roomCode: s.roomCode }),
    handleComplete: () => ({ ok: true }),
    returnToLobby() {
      if (failCleanupOnce) {
        failCleanupOnce = false;
        throw new Error('Temporary cleanup fault');
      }
      return { ok: true };
    },
    cleanup: () => {},
  };

  const h = createFakeHarness({ extraAdapters: [stickyAdapter] });
  const host = h.connectClient();
  const p2 = h.connectClient();
  const created = await host.call('party:create', { name: 'HostA' });
  await p2.call('party:join', { code: created.code, name: 'P2' });
  const started = await host.call('party:game:start', { gameId: 'sticky' });
  assert.strictEqual(started.ok, true);

  const first = completePartyGame({
    io: h.io,
    partyStore: h.partyStore,
    adapters: h.adapters,
    partyCode: created.code,
    gameId: 'sticky',
    roomCode: started.roomCode,
    summary: { endReason: 'done' },
  });
  assert.strictEqual(first.ok, false);
  assert.strictEqual(first.retryable, true);
  assert.strictEqual(h.partyStore.getParty(created.code).status, PARTY_STATES.RETURNING_TO_LOBBY);

  const retry = await host.call('party:game:return');
  assert.strictEqual(retry.ok, true);
  assert.strictEqual(retry.status, PARTY_STATES.LOBBY);
  assert.strictEqual(h.partyStore.getParty(created.code).activeSession, null);
});

await test('7. Stress test: 8 players + 3 displays CHASE handoff with zero secret leakage', async () => {
  const h = createFakeHarness();
  const players = Array.from({ length: 8 }, () => h.connectClient());
  const displays = Array.from({ length: 3 }, () => h.connectClient());
  const displayPayloads = [];
  for (const d of displays) {
    d.on('party:display:state', s => displayPayloads.push(s));
    d.on('party:game:transition', s => displayPayloads.push(s));
  }

  const created = await players[0].call('party:create', { name: 'P0', avatar: 0 });
  assert.strictEqual(created.ok, true);
  for (let i = 1; i < 8; i++) {
    const j = await players[i].call('party:join', { code: created.code, name: `P${i}`, avatar: i });
    assert.strictEqual(j.ok, true);
  }

  for (const d of displays) {
    const req = await d.call('party:display:pair:request', { code: created.code });
    assert.strictEqual(req.ok, true);
    const app = await players[0].call('party:display:pair:approve', { pairingCode: req.pairingCode });
    assert.strictEqual(app.ok, true);
  }

  const handoffs = new Map();
  players.forEach((sock, idx) => {
    sock.on('party:game:handoff', payload => handoffs.set(idx, payload));
  });

  const started = await players[0].call('party:game:start', { gameId: 'chase' });
  assert.strictEqual(started.ok, true);

  assert.strictEqual(handoffs.size, 8, 'All 8 players must receive private CHASE handoffs');
  const uniqueSeatIds = new Set([...handoffs.values()].map(x => x.playerId));
  const uniqueTokens = new Set([...handoffs.values()].map(x => x.sessionToken));
  assert.strictEqual(uniqueSeatIds.size, 8, 'Every player must have a unique seat');
  assert.strictEqual(uniqueTokens.size, 8, 'Every player must have a unique session token');

  for (const p of displayPayloads) {
    const json = JSON.stringify(p);
    assert.ok(!json.includes('sessionToken'), 'Display payload must never contain sessionToken');
    assert.ok(!json.includes('displayToken'), 'Display payload must never contain displayToken');
    assert.ok(!json.includes('tokenHash'), 'Display payload must never contain tokenHash');
    assert.ok(!json.includes('pairingCode'), 'Display broadcast must never contain pairingCode');
  }

  const endRes = completePartyGame({
    io: h.io,
    partyStore: h.partyStore,
    adapters: h.adapters,
    partyCode: created.code,
    gameId: 'chase',
    roomCode: started.roomCode,
    summary: { winnerRole: 'detectives', endReason: 'captured' },
  });
  assert.strictEqual(endRes.ok, true);
  assert.strictEqual(endRes.status, PARTY_STATES.LOBBY);
  assert.strictEqual(h.chaseRoomStore.getRoom(started.roomCode), null, 'Completed CHASE room must be cleaned up');
});

console.log(`\nPhase 13 reliability suite finished: ${passed} passed.`);
