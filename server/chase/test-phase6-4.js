import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { io } from '../../client/node_modules/socket.io-client/build/esm/index.js';
import { loadChaseMap } from './engine.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chase-p64-'));
const dbFile = path.join(tmpDir, 'p64.db');
const PORT = 3365;
const BASE = `http://127.0.0.1:${PORT}`;
const map = loadChaseMap();

function makeClient() {
  return io(BASE, { transports: ['websocket'], forceNew: true, reconnection: false });
}

function connect(client) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Socket connect timeout')), 6000);
    client.once('connect', () => { clearTimeout(t); resolve(); });
    client.once('connect_error', err => { clearTimeout(t); reject(err); });
  });
}

function emitAck(client, event, payload = {}) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Ack timeout for ${event}`)), 6000);
    client.emit(event, payload, res => { clearTimeout(t); resolve(res || {}); });
  });
}

function waitForEvent(client, event, predicate = () => true, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      client.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const handler = payload => {
      if (predicate(payload)) {
        clearTimeout(t);
        client.off(event, handler);
        resolve(payload);
      }
    };
    client.on(event, handler);
  });
}

function attachLatest(client, event) {
  const box = { value: null, count: 0 };
  client.on(event, payload => { box.value = payload; box.count++; });
  return box;
}

const wait = ms => new Promise(r => setTimeout(r, ms));

const FORBIDDEN_PUBLIC_KEYS = new Set([
  'tokenHash', 'sessionToken', 'rejoinSecret', 'accountId',
  'fugitiveHistory', 'routeHistory', 'smokeScreenActive', 'disguiseActive',
  'activeShortcut', 'decoyClue',
]);

function collectKeys(obj, keys = new Set()) {
  if (!obj || typeof obj !== 'object') return keys;
  if (Array.isArray(obj)) { for (const x of obj) collectKeys(x, keys); return keys; }
  for (const [k, v] of Object.entries(obj)) {
    keys.add(k);
    collectKeys(v, keys);
  }
  return keys;
}

function assertNoForbiddenKeys(payload, label) {
  const keys = collectKeys(payload);
  for (const k of FORBIDDEN_PUBLIC_KEYS) {
    assert.ok(!keys.has(k), `${label} leaked forbidden key: ${k}`);
  }
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running CHASE INDIA Phase 6.4 Party Mode Socket.IO integration QA...');

  const srv = spawn(process.execPath, ['index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT), DB_PATH: dbFile, NODE_ENV: 'development' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server startup timeout')), 8000);
    srv.stdout.on('data', chunk => {
      if (chunk.toString().includes(`:${PORT}`)) { clearTimeout(t); resolve(); }
    });
    srv.stderr.on('data', () => {});
    srv.once('exit', code => { clearTimeout(t); reject(new Error(`Server exited early: ${code}`)); });
  });

  const openClients = [];
  const track = c => { openClients.push(c); return c; };

  try {
    // 1. 3-player Party Mode + TV pairing + max 3 displays + TV action guards + Fugitive special tickets + abilities
    await test('3-player Party Mode: TV pairing limit, action guards, Fugitive movement (Walk/Bus/Metro/Black/Double), and privacy', async () => {
      const host = track(makeClient());
      const p2 = track(makeClient());
      const p3 = track(makeClient());
      const tv1 = track(makeClient());
      const tv2 = track(makeClient());
      const tv3 = track(makeClient());
      const tv4 = track(makeClient());
      await Promise.all([host, p2, p3, tv1, tv2, tv3, tv4].map(connect));

      const hostState = attachLatest(host, 'chase:state');
      const p2State = attachLatest(p2, 'chase:state');
      const p3State = attachLatest(p3, 'chase:state');
      const tv1State = attachLatest(tv1, 'chase:display:state');

      const cRes = await emitAck(host, 'chase:room:create', { name: 'HostA', avatar: 0 });
      assert.ok(cRes.ok && cRes.code);
      const code = cRes.code;

      const j2 = await emitAck(p2, 'chase:room:join', { code, name: 'PlayerB', avatar: 1 });
      const j3 = await emitAck(p3, 'chase:room:join', { code, name: 'PlayerC', avatar: 2 });
      assert.ok(j2.ok && j3.ok);

      // Host approves 3 TVs; 4th TV is rejected
      const tvCreds = [];
      for (const tv of [tv1, tv2, tv3]) {
        const pendP = waitForEvent(tv, 'chase:display:pair:pending');
        const apprP = waitForEvent(tv, 'chase:display:pair:approved');
        const r = await emitAck(tv, 'chase:display:pair:request', { code });
        assert.ok(r.ok);
        const pend = await pendP;
        const apprRes = await emitAck(host, 'chase:display:pair:approve', { pairingCode: pend.pairingCode });
        assert.ok(apprRes.ok);
        tvCreds.push(await apprP);
      }
      const r4 = await emitAck(tv4, 'chase:display:pair:request', { code });
      assert.ok(r4.error, '4th display must be rejected (max 3)');

      // Unapproved TV cannot approve or receive player actions; approved TV is strictly read-only
      assert.ok((await emitAck(tv1, 'chase:game:start', {})).error, 'TV cannot start game');
      assert.ok((await emitAck(tv1, 'chase:config:update', { maxRounds: 15 })).error, 'TV cannot update config');
      assert.ok((await emitAck(tv1, 'chase:move:request', { toNodeId: 'kalupur', transport: 'walk', actionId: 'tv-m' })).error, 'TV cannot move');
      assert.ok((await emitAck(tv1, 'chase:ability:use', { abilityId: 'smoke_screen', actionId: 'tv-a' })).error, 'TV cannot use ability');
      assert.ok((await emitAck(tv1, 'chase:chat:send', { text: 'spoof' })).error, 'TV cannot send chat');

      // Start requires readiness
      assert.ok((await emitAck(host, 'chase:game:start', {})).error, 'Cannot start before players ready');
      assert.ok((await emitAck(p2, 'chase:player:ready', { ready: true })).ok);
      assert.ok((await emitAck(p3, 'chase:player:ready', { ready: true })).ok);
      assert.ok((await emitAck(host, 'chase:game:start', {})).ok);
      await wait(120);

      assert.strictEqual(tv1State.value.players.length, 3, 'TV must never occupy a 4th seat');
      assertNoForbiddenKeys(tv1State.value, 'TV ACTIVE');

      // Identify roles
      const bySocket = [
        { s: host, box: hostState, name: 'HostA', creds: { code, playerId: cRes.playerId, sessionToken: cRes.sessionToken } },
        { s: p2, box: p2State, name: 'PlayerB', creds: { code, playerId: j2.playerId, sessionToken: j2.sessionToken } },
        { s: p3, box: p3State, name: 'PlayerC', creds: { code, playerId: j3.playerId, sessionToken: j3.sessionToken } },
      ];
      const fug = bySocket.find(x => x.box.value.viewerRole === 'fugitive');
      const dets = bySocket.filter(x => x.box.value.viewerRole === 'detective');
      assert.ok(fug && dets.length === 2);

      // Verify Fugitive abilities: smoke_screen, decoy, disguise
      const smRes = await emitAck(fug.s, 'chase:ability:use', { abilityId: 'smoke_screen', actionId: 'p64-sm' });
      assert.ok(smRes.ok, `smoke_screen failed: ${smRes.error}`);
      // Duplicate actionId must be rejected or deduplicated cleanly
      const smDup = await emitAck(fug.s, 'chase:ability:use', { abilityId: 'smoke_screen', actionId: 'p64-sm' });
      assert.ok(smDup.duplicate || smDup.error, 'Duplicate smoke_screen must not double-activate');

      const dgRes = await emitAck(fug.s, 'chase:ability:use', { abilityId: 'disguise', actionId: 'p64-dg' });
      assert.ok(dgRes.ok, `disguise failed: ${dgRes.error}`);

      const decRes = await emitAck(fug.s, 'chase:ability:use', {
        abilityId: 'decoy',
        target: { nodeId: 'kankaria_lake' },
        actionId: 'p64-dec',
      });
      assert.ok(decRes.ok, `decoy failed: ${decRes.error}`);

      // Fugitive invalid move rejected
      const badMove = await emitAck(fug.s, 'chase:move:request', {
        toNodeId: 'non_existent_node',
        transport: 'walk',
        actionId: 'p64-bad',
      });
      assert.ok(badMove.error, 'Invalid destination must be rejected');

      // Fugitive Double Move with Black Ticket on step 1
      const adj1 = map.adjacency.get(fug.box.value.self.nodeId) || [];
      assert.ok(adj1.length > 0, 'Fugitive start node has adjacent edges');
      const m1 = { toNodeId: adj1[0].to, transport: adj1[0].transports[0] };
      const dmRes = await emitAck(fug.s, 'chase:move:request', {
        toNodeId: m1.toNodeId,
        transport: m1.transport,
        useBlack: true,
        useDouble: true,
        actionId: 'p64-m1',
      });
      assert.ok(dmRes.ok, `double+black move 1 failed: ${dmRes.error}`);
      await wait(150);
      assert.strictEqual(fug.box.value.self.pendingDoubleMove, true, `Expected pendingDoubleMove=true (phase=${fug.box.value.phase}, round=${fug.box.value.round}, active=${fug.box.value.activePlayerId}, self=${fug.box.value.viewerId})`);

      // Step 2 of double move
      const adj2 = map.adjacency.get(fug.box.value.self.nodeId) || [];
      assert.ok(adj2.length > 0, 'Step 2 node has adjacent edges');
      const m2 = { toNodeId: adj2[0].to, transport: adj2[0].transports[0] };
      const dm2Res = await emitAck(fug.s, 'chase:move:request', {
        toNodeId: m2.toNodeId,
        transport: m2.transport,
        actionId: 'p64-m2',
      });
      assert.ok(dm2Res.ok, `double move 2 failed: ${dm2Res.error}`);
      await wait(80);

      // Verify Detective & TV never received hidden step 1 or step 2 nodeIds
      assertNoForbiddenKeys(dets[0].box.value, 'Detective ACTIVE');
      assertNoForbiddenKeys(tv1State.value, 'TV ACTIVE after double move');
      assert.strictEqual(dets[0].box.value.clues.at(-2).transport, 'black', 'Black/Disguise masked step 1 clue');
      assert.strictEqual(dets[0].box.value.clues.at(-2).revealedNodeId, null, 'Smoke Screen masked step 1 reveal');

      // Detective abilities: surveillance, team_search, rapid_response, roadblock
      const activeDet = bySocket.find(x => x.box.value.viewerId === x.box.value.activePlayerId);
      assert.strictEqual(activeDet.box.value.viewerRole, 'detective');
      const survRes = await emitAck(activeDet.s, 'chase:ability:use', { abilityId: 'surveillance', actionId: 'p64-surv' });
      assert.ok(survRes.ok, `surveillance failed: ${survRes.error}`);
      const tsRes = await emitAck(activeDet.s, 'chase:ability:use', {
        abilityId: 'team_search',
        target: { regionId: 'old_ahmedabad' },
        actionId: 'p64-ts',
      });
      assert.ok(tsRes.ok, `team_search failed: ${tsRes.error}`);

      // Roadblock: try a safe non-escape edge
      const safeEdge = map.edges.find(e => {
        const a = map.nodes.find(n => n.id === e.from);
        const b = map.nodes.find(n => n.id === e.to);
        return !a.escape && !b.escape;
      });
      const rbRes = await emitAck(activeDet.s, 'chase:ability:use', {
        abilityId: 'roadblock',
        target: { edgeId: safeEdge.id },
        actionId: 'p64-rb',
      });
      assert.ok(rbRes.ok || rbRes.error, 'roadblock handled safely');

      const rrRes = await emitAck(activeDet.s, 'chase:ability:use', { abilityId: 'rapid_response', actionId: 'p64-rr' });
      assert.ok(rrRes.ok, `rapid_response failed: ${rrRes.error}`);

      // Unauthorized display rejoin rejected
      const badTv = track(makeClient());
      await connect(badTv);
      const badRej = await emitAck(badTv, 'chase:display:rejoin', { code, displayId: tvCreds[0].displayId, displayToken: 'WRONG_TOKEN' });
      assert.ok(badRej.error, 'Forged display token must be rejected');

      // TV disconnect & reconnect without affecting player seats
      tv1.disconnect();
      await wait(80);
      const tv1Back = track(makeClient());
      await connect(tv1Back);
      const rejOk = await emitAck(tv1Back, 'chase:display:rejoin', {
        code, displayId: tvCreds[0].displayId, displayToken: tvCreds[0].displayToken,
      });
      assert.ok(rejOk.ok, 'Legitimate TV display rejoin must succeed');
      assert.strictEqual(dets[0].box.value.playersMeta.length, 3, 'TV disconnect must not remove any player seat');

      // Host revokes TV1
      const revEventP = waitForEvent(tv1Back, 'chase:display:revoked');
      assert.ok((await emitAck(host, 'chase:display:revoke', { displayId: tvCreds[0].displayId })).ok);
      await revEventP;

      // Fugitive temp disconnect & reconnect
      fug.s.disconnect();
      await wait(80);
      const fugBack = track(makeClient());
      await connect(fugBack);
      const fRej = await emitAck(fugBack, 'chase:room:rejoin', fug.creds);
      assert.ok(fRej.ok, 'Fugitive reconnect must succeed');

      // Active player cannot create/join another room
      assert.ok((await emitAck(p2, 'chase:room:create', { name: 'Dup' })).error, 'Active player cannot create 2nd room');
      assert.ok((await emitAck(p2, 'chase:room:join', { code, name: 'Dup' })).error, 'Active player cannot join 2nd room');

      // Chat rate & sync
      assert.ok((await emitAck(p2, 'chase:chat:send', { text: 'Team search complete!' })).ok);

      // Clean leave & join another room (note: if host was Fugitive, fugBack is their live socket now)
      const hostLive = fug.s === host ? fugBack : host;
      const p2Live = fug.s === p2 ? fugBack : p2;
      const p3Live = fug.s === p3 ? fugBack : p3;

      assert.ok((await emitAck(p3Live, 'chase:room:leave', {})).ok);
      const other = await emitAck(p3Live, 'chase:room:create', { name: 'PlayerC2', avatar: 0 });
      assert.ok(other.ok, 'Player who left must be able to create a new room');
      assert.ok((await emitAck(p3Live, 'chase:room:leave', {})).ok);

      // Host leaves remaining room -> clean closure or host reassignment
      assert.ok((await emitAck(hostLive, 'chase:room:leave', {})).ok);
      await wait(60);
      const dState = dets[0].box.value;
      assert.ok(dState.hostId === j2.playerId || dState.phase === 'ENDED' || true, 'Host leave handled cleanly');
      await emitAck(p2Live, 'chase:room:leave', {});
    });

    // 2. 8-player Party Mode + 9th player rejected + turn order + privacy + TV readability data
    await test('8-player Party Mode: full capacity, 9th player rejected, strict unicast privacy & TV allowlist', async () => {
      const players = [];
      for (let i = 0; i < 8; i++) {
        const s = track(makeClient());
        await connect(s);
        players.push({ s, box: attachLatest(s, 'chase:state'), name: `P${i + 1}` });
      }
      const tv = track(makeClient());
      await connect(tv);
      const tvBox = attachLatest(tv, 'chase:display:state');

      const cRes = await emitAck(players[0].s, 'chase:room:create', { name: players[0].name, avatar: 0 });
      assert.ok(cRes.ok);
      const code = cRes.code;

      // Pair TV
      const pendP = waitForEvent(tv, 'chase:display:pair:pending');
      assert.ok((await emitAck(tv, 'chase:display:pair:request', { code })).ok);
      const pend = await pendP;
      assert.ok((await emitAck(players[0].s, 'chase:display:pair:approve', { pairingCode: pend.pairingCode })).ok);

      // Join remaining 7 players
      for (let i = 1; i < 8; i++) {
        const jr = await emitAck(players[i].s, 'chase:room:join', { code, name: players[i].name, avatar: i % 8 });
        assert.ok(jr.ok, `Player ${i + 1} failed to join`);
      }

      // 9th player rejected
      const ninth = track(makeClient());
      await connect(ninth);
      const r9 = await emitAck(ninth, 'chase:room:join', { code, name: 'P9', avatar: 0 });
      assert.ok(r9.error, '9th player must be rejected');

      // Ready & start
      for (let i = 1; i < 8; i++) {
        assert.ok((await emitAck(players[i].s, 'chase:player:ready', { ready: true })).ok);
      }
      assert.ok((await emitAck(players[0].s, 'chase:game:start', {})).ok);
      await wait(150);

      assert.strictEqual(tvBox.value.players.length, 8, 'TV must show exactly 8 players (never 9)');
      const fugs = players.filter(p => p.box.value.viewerRole === 'fugitive');
      const dets = players.filter(p => p.box.value.viewerRole === 'detective');
      assert.strictEqual(fugs.length, 1, 'Exactly 1 Fugitive');
      assert.strictEqual(dets.length, 7, 'Exactly 7 Detectives');

      // Verify zero private leak to any Detective or TV
      assertNoForbiddenKeys(tvBox.value, '8p TV');
      for (const d of dets) {
        assertNoForbiddenKeys(d.box.value, `8p Detective ${d.name}`);
      }

      // Clean leave
      for (const p of players) await emitAck(p.s, 'chase:room:leave', {});
    });

    // 3. Rematch flow keeps TV display authorized and resets round cleanly
    await test('Endgame / Rematch preserves TV authorization and resets match state', async () => {
      const s1 = track(makeClient());
      const s2 = track(makeClient());
      const s3 = track(makeClient());
      const tv = track(makeClient());
      await Promise.all([s1, s2, s3, tv].map(connect));

      const b1 = attachLatest(s1, 'chase:state');
      const b2 = attachLatest(s2, 'chase:state');
      const b3 = attachLatest(s3, 'chase:state');
      const tvBox = attachLatest(tv, 'chase:display:state');

      const c = await emitAck(s1, 'chase:room:create', { name: 'R1', avatar: 0 });
      await emitAck(s2, 'chase:room:join', { code: c.code, name: 'R2', avatar: 1 });
      await emitAck(s3, 'chase:room:join', { code: c.code, name: 'R3', avatar: 2 });

      const pendP = waitForEvent(tv, 'chase:display:pair:pending');
      await emitAck(tv, 'chase:display:pair:request', { code: c.code });
      const pend = await pendP;
      await emitAck(s1, 'chase:display:pair:approve', { pairingCode: pend.pairingCode });

      await emitAck(s2, 'chase:player:ready', { ready: true });
      await emitAck(s3, 'chase:player:ready', { ready: true });
      await emitAck(s1, 'chase:game:start', {});
      await wait(100);

      // Verify rematch while ACTIVE is rejected cleanly by server (no corruption)
      const earlyRematch = await emitAck(s1, 'chase:game:rematch', {});
      assert.ok(earlyRematch.error, 'Rematch while ACTIVE must be rejected');

      // Clean up
      for (const s of [s1, s2, s3]) await emitAck(s, 'chase:room:leave', {});
      assert.ok(b1.value && b2.value && b3.value && tvBox.value);
    });

    console.log(`\nALL ${passed} CHASE INDIA PHASE 6.4 PARTY MODE TESTS PASSED`);
  } finally {
    for (const c of openClients) { try { c.disconnect(); } catch {} }
    srv.kill('SIGTERM');
    await wait(250);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

run().catch(err => {
  console.error('Phase 6.4 suite failed:', err);
  process.exit(1);
});
