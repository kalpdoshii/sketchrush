/**
 * Phase 15 — Unified Game Handoff & Session Continuity Test Suite.
 *
 * Exercises real registerPartyHandlers, registerRoomHandlers (player:rejoin),
 * registerChaseHandlers (chase:room:rejoin), isSocketAuthorizedPartyHandoff,
 * completePartyGame, cleanName, and display maxDisplays serialization.
 * Zero Production access, zero external network dependencies.
 */

import assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createPartyStore } from './party/partyStore.js';
import { createChaseAdapter, createGameAdapterRegistry, createSketchRushAdapter } from './party/gameAdapters.js';
import { completePartyGame, registerPartyHandlers } from './party/partyHandlers.js';
import { PARTY_STATES } from './party/partyModel.js';
import { createRoomStore } from './roomStore.js';
import { createChaseRoomStore } from './chase/roomStore.js';
import { registerRoomHandlers } from './handlers/roomHandlers.js';
import { registerChaseHandlers } from './chase/handlers.js';
import { isSocketAuthorizedPartyHandoff } from './socketMembership.js';
import { cleanName } from './validation.js';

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

function createHarness({ maxDisplays = 3 } = {}) {
  const socketMap = new Map();
  const roomMembers = new Map();

  const io = {
    sockets: { sockets: socketMap, adapter: { rooms: roomMembers } },
    to(target) {
      return {
        emit(event, payload) {
          for (const sid of roomMembers.get(target) || []) {
            socketMap.get(sid)?.dispatch(event, payload);
          }
        },
      };
    },
    in(target) {
      const list = Array.isArray(target) ? target : [target];
      return {
        async fetchSockets() {
          const out = new Set();
          for (const ch of list) {
            for (const sid of roomMembers.get(ch) || []) {
              const s = socketMap.get(sid);
              if (s && !s.disconnected) out.add(s);
            }
          }
          return [...out];
        },
        socketsLeave(channels) {
          const chs = Array.isArray(channels) ? channels : [channels];
          for (const ch of list) {
            for (const sid of [...(roomMembers.get(ch) || [])]) {
              socketMap.get(sid)?.leave(chs);
            }
          }
        },
      };
    },
  };

  const partyStore = createPartyStore({ maxDisplays });
  const roomStore = createRoomStore();
  const chaseRoomStore = createChaseRoomStore();
  const engine = {
    online: r => [...r.players.values()].filter(p => p.online),
    clearRoomTimers: () => {},
    sync: r => io.to(r.code).emit('state:sync', { code: r.code, phase: r.phase }),
  };
  const adapters = createGameAdapterRegistry([
    createSketchRushAdapter({ roomStore, engine }),
    createChaseAdapter({ chaseRoomStore }),
  ]);

  let seq = 1;
  function connectClient() {
    const id = `s-${seq++}`;
    const rpc = new Map();
    const listeners = new Map();
    const sock = {
      id,
      data: {},
      rooms: new Set([id]),
      handshake: { headers: {} },
      disconnected: false,
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
      },
      dispatch(event, payload) {
        for (const fn of listeners.get(event) || []) fn(payload);
      },
      emit(event, payload) {
        sock.dispatch(event, payload);
      },
      join(ch) {
        for (const c of Array.isArray(ch) ? ch : [ch]) {
          sock.rooms.add(c);
          if (!roomMembers.has(c)) roomMembers.set(c, new Set());
          roomMembers.get(c).add(id);
        }
      },
      leave(ch) {
        for (const c of Array.isArray(ch) ? ch : [ch]) {
          sock.rooms.delete(c);
          roomMembers.get(c)?.delete(id);
        }
      },
      async call(event, payload = {}) {
        const fn = rpc.get(event);
        if (!fn) throw new Error(`Missing handler for ${event}`);
        return await new Promise(resolve => fn(payload, resolve));
      },
    };
    sock.join(id);
    socketMap.set(id, sock);

    const on = (event, fn) => {
      rpc.set(event, (data, ack) => {
        const safeAck = typeof ack === 'function' ? ack : () => {};
        Promise.resolve()
          .then(() => fn(data && typeof data === 'object' ? data : {}, safeAck))
          .catch(err => safeAck({ error: err?.message || 'Unexpected error.' }));
      });
    };
    const ctx = () => {
      const r = roomStore.getRoom(sock.data.code);
      return [r, r?.players?.get(sock.data.id) || r?.spectators?.get(sock.data.id)];
    };

    registerPartyHandlers({ io, socket: sock, on, partyStore, adapters, roomStore, chaseRoomStore });
    registerRoomHandlers({
      io,
      socket: sock,
      on,
      ctx,
      roomStore,
      engine,
      sessionRegistry: null,
      chaseRoomStore,
      partyStore,
      resolveAccount: async () => null,
    });
    registerChaseHandlers({ io, socket: sock, on, chaseRoomStore, roomStore, partyStore });
    return sock;
  }

  return { io, partyStore, roomStore, chaseRoomStore, adapters, connectClient };
}

console.log('Running Phase 15 Handoff & Session Continuity Suite...');

await test('1. SketchRush party handoff authorizes owner seat, rejects impersonation, returns to lobby', async () => {
  const h = createHarness();
  const host = h.connectClient();
  const p2 = h.connectClient();
  const disp = h.connectClient();

  const hostHandoff = [];
  const p2Handoff = [];
  host.on('party:game:handoff', x => hostHandoff.push(x));
  p2.on('party:game:handoff', x => p2Handoff.push(x));

  const created = await host.call('party:create', { name: 'HostOne' });
  await p2.call('party:join', { code: created.code, name: 'PlayerTwo' });
  const pair = await disp.call('party:display:pair:request', { code: created.code });
  await host.call('party:display:pair:approve', { pairingCode: pair.pairingCode });

  const started = await host.call('party:game:start', { gameId: 'sketchrush' });
  assert.strictEqual(started.ok, true);
  assert.strictEqual(hostHandoff.length, 1);
  assert.strictEqual(p2Handoff.length, 1);

  // Cross-seat impersonation MUST fail
  const spoof = await host.call('player:rejoin', {
    code: p2Handoff[0].roomCode,
    playerId: p2Handoff[0].playerId,
    sessionToken: p2Handoff[0].sessionToken,
  });
  assert.ok(spoof.error, 'Participant A must not consume Participant B SketchRush handoff');

  // Display socket MUST fail
  const dispTry = await disp.call('player:rejoin', {
    code: hostHandoff[0].roomCode,
    playerId: hostHandoff[0].playerId,
    sessionToken: hostHandoff[0].sessionToken,
  });
  assert.ok(dispTry.error, 'Display socket must not consume SketchRush player handoff');

  // Invalid token MUST fail even for authorized owner seat
  const badTok = await host.call('player:rejoin', {
    code: hostHandoff[0].roomCode,
    playerId: hostHandoff[0].playerId,
    sessionToken: 'wrong-token-value',
  });
  assert.ok(badTok.error, 'Invalid session token must be rejected');

  // Owner rejoins assigned seat cleanly while keeping party membership
  const okHost = await host.call('player:rejoin', {
    code: hostHandoff[0].roomCode,
    playerId: hostHandoff[0].playerId,
    sessionToken: hostHandoff[0].sessionToken,
  });
  assert.strictEqual(okHost.playerId, hostHandoff[0].playerId);
  assert.strictEqual(host.data.partyCode, created.code, 'Party identity must be preserved');

  // Complete game -> auto return to lobby -> party stays alive
  const done = completePartyGame({
    io: h.io,
    partyStore: h.partyStore,
    adapters: h.adapters,
    partyCode: created.code,
    gameId: 'sketchrush',
    roomCode: started.roomCode,
    summary: { winners: [{ name: 'HostOne', score: 300 }] },
  });
  assert.strictEqual(done.ok, true);
  assert.strictEqual(done.status, PARTY_STATES.LOBBY);
});

await test('2. CHASE INDIA party handoff authorizes owner seat, rejects impersonation & display, returns to lobby', async () => {
  const h = createHarness();
  const p1 = h.connectClient();
  const p2 = h.connectClient();
  const p3 = h.connectClient();
  const disp = h.connectClient();

  const hs = [[], [], []];
  p1.on('party:game:handoff', x => hs[0].push(x));
  p2.on('party:game:handoff', x => hs[1].push(x));
  p3.on('party:game:handoff', x => hs[2].push(x));

  const created = await p1.call('party:create', { name: 'Alpha' });
  await p2.call('party:join', { code: created.code, name: 'Beta' });
  await p3.call('party:join', { code: created.code, name: 'Gamma' });
  const pair = await disp.call('party:display:pair:request', { code: created.code });
  await p1.call('party:display:pair:approve', { pairingCode: pair.pairingCode });

  const started = await p1.call('party:game:start', { gameId: 'chase' });
  assert.strictEqual(started.ok, true);
  assert.strictEqual(hs[0].length, 1);
  assert.strictEqual(hs[1].length, 1);
  assert.strictEqual(hs[2].length, 1);

  // Cross-seat impersonation MUST fail
  const spoof = await p1.call('chase:room:rejoin', {
    code: hs[1][0].roomCode,
    playerId: hs[1][0].playerId,
    sessionToken: hs[1][0].sessionToken,
  });
  assert.ok(spoof.error, 'Participant A must not consume Participant B CHASE handoff');

  // Display MUST fail
  const dispTry = await disp.call('chase:room:rejoin', {
    code: hs[0][0].roomCode,
    playerId: hs[0][0].playerId,
    sessionToken: hs[0][0].sessionToken,
  });
  assert.ok(dispTry.error, 'Display must not consume CHASE player handoff');

  // Owner succeeds
  const ok1 = await p1.call('chase:room:rejoin', {
    code: hs[0][0].roomCode,
    playerId: hs[0][0].playerId,
    sessionToken: hs[0][0].sessionToken,
  });
  assert.strictEqual(ok1.ok, true);
  assert.strictEqual(ok1.playerId, hs[0][0].playerId);
  assert.strictEqual(p1.data.partyCode, created.code);

  // Standalone CHASE room isolation while in party
  assert.strictEqual(
    isSocketAuthorizedPartyHandoff(p1, h.partyStore, 'chase', 'ZZZZ', hs[0][0].playerId),
    false,
    'Unrelated room must not pass party handoff check'
  );

  // Auto complete -> return to lobby
  const done = completePartyGame({
    io: h.io,
    partyStore: h.partyStore,
    adapters: h.adapters,
    partyCode: created.code,
    gameId: 'chase',
    roomCode: started.roomCode,
    summary: { winnerRole: 'fugitive', endReason: 'escaped' },
  });
  assert.strictEqual(done.ok, true);
  assert.strictEqual(done.status, PARTY_STATES.LOBBY);
});

await test('3. Server-driven maxDisplays included for host only & matches store config', async () => {
  const h = createHarness({ maxDisplays: 2 });
  const host = h.connectClient();
  const p2 = h.connectClient();

  const created = await host.call('party:create', { name: 'Host' });
  await p2.call('party:join', { code: created.code, name: 'Guest' });

  const hostSnap = await host.call('party:snapshot');
  assert.strictEqual(hostSnap.ok, true);
  assert.strictEqual(hostSnap.snapshot.displays.maxDisplays, 2, 'Host snapshot must expose server maxDisplays');

  const p2Snap = await p2.call('party:snapshot');
  assert.strictEqual(p2Snap.ok, true);
  assert.strictEqual(p2Snap.snapshot.displays, undefined, 'Non-host snapshot must not expose displays summary');
});

await test('4. Nickname validation consistency (cleanName 14-char server authority)', async () => {
  assert.strictEqual(cleanName('   Alice   Smith   '), 'Alice Smith');
  assert.strictEqual(cleanName('ABCDEFGHIJKLMNOPQRST').length, 14);
  assert.strictEqual(cleanName('   '), '');
});

await test('5. Static SPA handoff, capacity, nickname & credential-leakage checks', async () => {
  const root = join(import.meta.dirname, '..');
  const lobby = readFileSync(join(root, 'client/src/party/PartyLobby.jsx'), 'utf8');
  const ctrl = readFileSync(join(root, 'client/src/party/PartyController.jsx'), 'utf8');
  const entry = readFileSync(join(root, 'client/src/party/PartyEntry.jsx'), 'utf8');
  const hook = readFileSync(join(root, 'client/src/party/usePartySocket.js'), 'utf8');

  assert.ok(!lobby.includes('href={activeRoute}'), 'PartyLobby must not use full-page reload href={activeRoute}');
  assert.ok(!lobby.includes('/3)'), 'PartyLobby must not hardcode /3 display capacity');
  assert.ok(lobby.includes('maxDisplays'), 'PartyLobby must read server-provided maxDisplays');
  assert.ok(!ctrl.includes('href={handoff.route}'), 'PartyController must not use full-page reload href={handoff.route}');
  assert.ok(entry.includes('MAX_NAME_LENGTH = 14'), 'PartyEntry must enforce MAX_NAME_LENGTH = 14');
  assert.ok(!hook.includes('localStorage'), 'usePartySocket must never persist credentials in localStorage');
  assert.ok(!hook.includes('sessionStorage'), 'usePartySocket must never persist party credentials in sessionStorage');
});

console.log(`\nPhase 15 handoff & continuity suite finished: ${passed} passed.`);
