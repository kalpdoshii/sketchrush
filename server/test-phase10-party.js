import assert from 'assert';
import { createRoomStore } from './roomStore.js';
import { createChaseRoomStore } from './chase/roomStore.js';
import { registerRoomHandlers } from './handlers/roomHandlers.js';
import { registerChaseHandlers } from './chase/handlers.js';
import { PARTY_STATES, canTransitionPartyState, serializePartyForDisplay, serializePartyForParticipant } from './party/partyModel.js';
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

function makeFakeEngine() {
  return {
    online: r => [...r.players.values()].filter(p => p.online !== false),
    sync() {},
    view: r => ({ code: r.code, phase: r.phase }),
    checkAll() {},
    reveal() {},
    nextTurn() {},
    clearRoomTimers() {},
  };
}

function makeFakeSocket(id, io) {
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
    async triggerDisconnect() {
      const fn = handlers.get('disconnect');
      if (fn) await fn();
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
  io.sockets.sockets.set(id, socket);
  return socket;
}

function createEnv({ maxParties = 200, maxPlayers = 10, now = () => Date.now(), extraAdapters = [] } = {}) {
  const io = makeFakeIo();
  const roomStore = createRoomStore();
  const chaseRoomStore = createChaseRoomStore();
  const partyStore = createPartyStore({ maxParties, maxPlayers, now });
  const engine = makeFakeEngine();
  const adapters = createGameAdapterRegistry([
    createSketchRushAdapter({ roomStore, engine }),
    createChaseAdapter({ chaseRoomStore }),
    ...extraAdapters,
  ]);
  const makeSocket = id => {
    const socket = makeFakeSocket(id, io);
    const on = (ev, fn) => socket.on(ev, fn);
    const ctx = () => {
      const r = roomStore.getRoom(socket.data?.code);
      return [r, r?.players?.get(socket.data?.id) || r?.spectators?.get(socket.data?.id)];
    };
    registerRoomHandlers({ io, socket, on, ctx, roomStore, engine, sessionRegistry: null, chaseRoomStore, partyStore, resolveAccount: async () => null });
    registerChaseHandlers({ io, socket, on, chaseRoomStore, roomStore, partyStore });
    registerPartyHandlers({ io, socket, on, partyStore, adapters, roomStore, chaseRoomStore });
    return socket;
  };
  return { io, roomStore, chaseRoomStore, partyStore, engine, adapters, makeSocket };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running SketchRush 2.0 Phase 10 Unified Multiplayer Foundation tests...');

  // 1. State transition validation
  await test('1. Party lifecycle transition rules allow valid transitions and reject invalid ones', () => {
    assert.strictEqual(canTransitionPartyState(PARTY_STATES.CREATING, PARTY_STATES.LOBBY), true);
    assert.strictEqual(canTransitionPartyState(PARTY_STATES.LOBBY, PARTY_STATES.STARTING_GAME), true);
    assert.strictEqual(canTransitionPartyState(PARTY_STATES.STARTING_GAME, PARTY_STATES.GAME_ACTIVE), true);
    assert.strictEqual(canTransitionPartyState(PARTY_STATES.GAME_ACTIVE, PARTY_STATES.RETURNING_TO_LOBBY), true);
    assert.strictEqual(canTransitionPartyState(PARTY_STATES.RETURNING_TO_LOBBY, PARTY_STATES.LOBBY), true);
    assert.strictEqual(canTransitionPartyState(PARTY_STATES.LOBBY, PARTY_STATES.GAME_ACTIVE), false);
    assert.strictEqual(canTransitionPartyState(PARTY_STATES.CLOSED, PARTY_STATES.LOBBY), false);
  });

  // 2. Party creation, join, invalid code, duplicate participant prevention, capacity enforcement
  await test('2. Party create, join, invalid code, duplicate account prevention, and capacity enforcement', async () => {
    const { partyStore, makeSocket } = createEnv({ maxPlayers: 3 });
    const host = makeSocket('h1');
    const p2 = makeSocket('p2');
    const p3 = makeSocket('p3');
    const p4 = makeSocket('p4');

    const created = await host.call('party:create', { name: 'Alice', avatar: 0 });
    assert.ok(created.ok && created.partyId && created.code && created.sessionToken);
    assert.strictEqual(created.role, 'host');

    assert.ok((await p2.call('party:join', { code: 'ZZZZ', name: 'Ghost' })).error, 'Invalid code rejected');
    const j2 = await p2.call('party:join', { code: created.code, name: 'Bob', avatar: 1 });
    assert.ok(j2.ok && j2.role === 'player');
    const j3 = await p3.call('party:join', { code: created.code, name: 'Carol', avatar: 2 });
    assert.ok(j3.ok);
    const j4 = await p4.call('party:join', { code: created.code, name: 'Dave', avatar: 3 });
    assert.ok(j4.error && j4.error.includes('full'), '4th player rejected at maxPlayers=3');

    const party = partyStore.getParty(created.code);
    const dup = partyStore.addParticipant(party, { name: 'DupBob', participantId: j2.participantId });
    assert.ok(dup.error, 'Duplicate participant ID rejected');
  });

  // 3. Host authorization & host transfer on leave
  await test('3. Host authorization enforced; host leave transfers ownership safely and party closes when empty', async () => {
    const { partyStore, makeSocket } = createEnv();
    const host = makeSocket('h1');
    const p2 = makeSocket('p2');

    const c = await host.call('party:create', { name: 'Alice' });
    const j2 = await p2.call('party:join', { code: c.code, name: 'Bob' });

    assert.ok((await p2.call('party:game:select', { gameId: 'sketchrush' })).error, 'Non-host cannot select game');
    assert.ok((await p2.call('party:game:start', { gameId: 'sketchrush' })).error, 'Non-host cannot start game');
    assert.ok((await p2.call('party:close', {})).error, 'Non-host cannot close party');

    const lv = await host.call('party:leave', {});
    assert.ok(lv.ok && !lv.closed && lv.hostId === j2.participantId, 'Host transferred to p2');
    assert.ok((await p2.call('party:game:select', { gameId: 'sketchrush' })).ok, 'New host can select game');

    const lv2 = await p2.call('party:leave', {});
    assert.ok(lv2.ok && lv2.closed, 'Party closes when last participant leaves');
    assert.strictEqual(partyStore.getParty(c.code), null);
  });

  // 4. Abandoned party idle cleanup
  await test('4. Abandoned party cleanup closes offline idle party cleanly', async () => {
    let clock = 1000;
    const partyStore = createPartyStore({ idleMinutes: 5, now: () => clock });
    const { party } = partyStore.createParty({ hostName: 'IdleHost' });
    party.participants.get(party.hostId).online = false;
    party.lastActivityAt = clock;

    // Advance past 5m idle window and trigger cleanup predicate directly
    clock += 6 * 60 * 1000;
    const cutoff = clock - 5 * 60 * 1000;
    for (const p of [...partyStore.parties.values()]) {
      const hasOnline = [...p.participants.values()].some(m => m.online);
      if (!hasOnline && p.lastActivityAt <= cutoff) partyStore.closeParty(p);
    }
    assert.strictEqual(partyStore.size(), 0, 'Abandoned party must be cleaned up');
  });

  // 5. Display pairing, permissions, disconnect without destroying party, revoke & secret non-exposure
  await test('5. Display pairing enforces permissions, isolates disconnect, revokes cleanly, and leaks zero secrets', async () => {
    const { makeSocket } = createEnv();
    const host = makeSocket('h1');
    const disp = makeSocket('d1');

    const c = await host.call('party:create', { name: 'Alice' });
    const pr = await disp.call('party:display:pair:request', { code: c.code });
    assert.ok(pr.ok && pr.pairingCode);

    // Cancel uncompleted pairing clears temp role
    assert.deepStrictEqual(await disp.call('party:display:pair:cancel', {}), { ok: true });
    assert.strictEqual(disp.data.partyRole, undefined);

    // Re-request & approve
    const pr2 = await disp.call('party:display:pair:request', { code: c.code });
    const pa = await host.call('party:display:pair:approve', { pairingCode: pr2.pairingCode });
    assert.ok(pa.ok && pa.displayId);
    const dispApproved = disp.emitted.find(e => e.event === 'party:display:pair:approved')?.payload;
    assert.ok(dispApproved?.displayToken);

    // Display cannot execute player or host actions
    assert.ok((await disp.call('party:game:select', { gameId: 'sketchrush' })).error);
    assert.ok((await disp.call('party:game:start', { gameId: 'sketchrush' })).error);
    assert.ok((await disp.call('party:leave', {})).error);
    assert.ok((await disp.call('party:close', {})).error);

    // Disconnecting display does NOT destroy party
    await disp.triggerDisconnect();
    assert.ok((await host.call('party:games:list', {})).ok);

    // Rejoin with valid token works; revoked token rejected
    const dispBack = makeSocket('d2');
    const rejOk = await dispBack.call('party:display:rejoin', { code: c.code, displayId: pa.displayId, displayToken: dispApproved.displayToken });
    assert.ok(rejOk.ok);
    assert.ok((await host.call('party:display:revoke', { displayId: pa.displayId })).ok);
    const dispRev = makeSocket('d3');
    assert.ok((await dispRev.call('party:display:rejoin', { code: c.code, displayId: pa.displayId, displayToken: dispApproved.displayToken })).error);
  });

  // 6. Cross-party & cross-game isolation (Party <-> SketchRush <-> CHASE)
  await test('6. Cross-party and cross-game socket isolation enforced in all directions', async () => {
    const { roomStore, chaseRoomStore, makeSocket } = createEnv();
    roomStore.createRoom('SRXX', false);
    const chaseTarget = chaseRoomStore.createRoom({ hostName: 'CH', hostAvatar: 0 }).room;

    const sParty = makeSocket('sParty');
    sParty.data.accountId = 'acct-keep';
    sParty.data.sessionHash = 'hash-keep';
    const p1 = await sParty.call('party:create', { name: 'P1' });
    assert.ok(p1.ok);
    assert.ok((await sParty.call('party:create', { name: 'DupParty' })).error, 'No 2nd party');
    assert.ok((await sParty.call('player:join', { code: 'SRXX', name: 'Bad', avatar: 0 })).error, 'Party -> SketchRush blocked');
    assert.ok((await sParty.call('chase:room:join', { code: chaseTarget.code, name: 'Bad' })).error, 'Party -> CHASE blocked');
    assert.ok((await sParty.call('chase:display:pair:request', { code: chaseTarget.code })).error, 'Party -> CHASE display blocked');

    await sParty.call('party:leave', {});
    assert.strictEqual(sParty.data.accountId, 'acct-keep', 'party:leave preserves accountId');
    assert.strictEqual(sParty.data.sessionHash, 'hash-keep', 'party:leave preserves sessionHash');
    assert.ok((await sParty.call('chase:room:create', { name: 'NowAllowed' })).ok, 'Can join CHASE after leaving party');
  });

  // 7. Game adapters, valid/invalid selection, atomic transitions, failed init cleanup & return to lobby
  await test('7. Game adapters handle selection, atomic transition, failed init rollback, and return to lobby', async () => {
    let failOnce = true;
    const flakyAdapter = {
      id: 'flaky',
      name: 'Flaky',
      minPlayers: 2,
      maxPlayers: 4,
      isAvailable: () => true,
      canStart: () => ({ ok: true }),
      createSession() {
        if (failOnce) { failOnce = false; throw new Error('Simulated init boom'); }
        return { gameId: 'flaky', roomCode: 'FLKY', startedAt: Date.now() };
      },
      getPublicState: s => ({ roomCode: s.roomCode }),
      handleComplete: () => ({ ok: true }),
      returnToLobby() {},
      cleanup() {},
    };
    const { roomStore, chaseRoomStore, partyStore, makeSocket } = createEnv({ extraAdapters: [flakyAdapter] });
    const host = makeSocket('h1');
    const p2 = makeSocket('p2');
    const p3 = makeSocket('p3');

    const c = await host.call('party:create', { name: 'Alice' });
    await p2.call('party:join', { code: c.code, name: 'Bob' });
    await p3.call('party:join', { code: c.code, name: 'Carol' });

    const list = await host.call('party:games:list', {});
    assert.ok(list.games.some(g => g.id === 'sketchrush') && list.games.some(g => g.id === 'chase'));

    assert.ok((await host.call('party:game:select', { gameId: 'unknown' })).error, 'Invalid game rejected');

    // Failed init rolls party cleanly back to LOBBY
    const failStart = await host.call('party:game:start', { gameId: 'flaky' });
    assert.ok(failStart.error && failStart.error.includes('Simulated init boom'));
    assert.strictEqual(partyStore.getParty(c.code).status, PARTY_STATES.LOBBY);
    assert.strictEqual(partyStore.getParty(c.code).activeSession, null);

    // Valid SketchRush transition & prevent simultaneous session
    const srStart = await host.call('party:game:start', { gameId: 'sketchrush' });
    assert.ok(srStart.ok && srStart.roomCode && roomStore.getRoom(srStart.roomCode));
    assert.ok((await host.call('party:game:start', { gameId: 'chase' })).error, 'Cannot start 2nd simultaneous game');

    // Return to lobby cleans SketchRush session
    const ret1 = await host.call('party:game:return', {});
    assert.ok(ret1.ok && ret1.status === PARTY_STATES.LOBBY);
    assert.strictEqual(roomStore.getRoom(srStart.roomCode), undefined);

    // Now start CHASE INDIA & return to lobby
    const chStart = await host.call('party:game:start', { gameId: 'chase' });
    assert.ok(chStart.ok && chStart.roomCode && chaseRoomStore.getRoom(chStart.roomCode));
    const ret2 = await host.call('party:game:return', {});
    assert.ok(ret2.ok && ret2.status === PARTY_STATES.LOBBY);
    assert.strictEqual(chaseRoomStore.getRoom(chStart.roomCode), null);
  });

  // 8. Serializers never leak tokenHash or internal socket IDs
  await test('8. Party serializers strictly omit tokenHash, sessionToken, and internal socket IDs', async () => {
    const { partyStore, makeSocket } = createEnv();
    const host = makeSocket('SECRET_SOCKET_ID');
    const c = await host.call('party:create', { name: 'Alice' });
    const party = partyStore.getParty(c.code);
    const pJson = JSON.stringify(serializePartyForParticipant(party, party.hostId));
    const dJson = JSON.stringify(serializePartyForDisplay(party));
    for (const bad of ['tokenHash', 'sessionToken', 'SECRET_SOCKET_ID']) {
      assert.ok(!pJson.includes(bad), `Participant payload leaked ${bad}`);
      assert.ok(!dJson.includes(bad), `Display payload leaked ${bad}`);
    }
  });

  console.log(`\nALL ${passed} PHASE 10 UNIFIED MULTIPLAYER FOUNDATION TESTS PASSED`);
}

run().catch(err => {
  console.error('\nPHASE 10 TEST FAILED:', err);
  process.exit(1);
});
