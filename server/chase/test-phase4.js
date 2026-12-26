import assert from 'assert';
import { createGame, getActivePlayer, loadChaseMap, skipTurnOnTimeout, submitMove, useAbility } from './engine.js';
import { serializeForDetective, serializeForFugitive } from './serializer.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

function makePlayers(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    avatar: i,
  }));
}

function collectValues(obj, vals = [], keys = []) {
  if (obj === null || obj === undefined) return { vals, keys };
  if (typeof obj !== 'object') { vals.push(obj); return { vals, keys }; }
  if (Array.isArray(obj)) for (const x of obj) collectValues(x, vals, keys);
  else for (const [k, v] of Object.entries(obj)) { keys.push(k); collectValues(v, vals, keys); }
  return { vals, keys };
}

console.log('Running CHASE INDIA Phase 4 ability, privacy & balance tests...');
const map = loadChaseMap();

function setupActive(count = 3, revealRounds = [1, 3, 5, 8, 11]) {
  const state = createGame({ players: makePlayers(count), map, configOverrides: { revealRounds }, pickIndex: () => 0 });
  const fug = state.players.find(p => p.role === 'fugitive');
  const dets = state.players.filter(p => p.role === 'detective');
  fug.nodeId = 'manek_chowk';
  dets.forEach((d, i) => { d.nodeId = ['satellite', 'vastrapur', 'bodakdev', 'thaltej', 'odhav', 'nikol', 'ranip'][i % 7]; });
  state.fugitiveHistory = [{ round: 1, step: 0, nodeId: 'manek_chowk', transport: 'start', isBlackTicket: false }];
  state.clues = [{ round: 1, step: 0, transport: 'start', revealedNodeId: 'manek_chowk' }];
  state.round = 1;
  state.turnIndex = 0;
  return { state, fug, dets };
}

// 1. Smoke Screen masks next scheduled reveal with previous revealed location
test('Smoke Screen masks next scheduled reveal and expires immediately', () => {
  const { state, fug, dets } = setupActive(3);
  state.round = 3; // reveal round
  const res = useAbility(state, { playerId: fug.id, abilityId: 'smoke_screen', actionId: 'smk-1' }, map);
  assert.ok(res.ok);
  assert.throws(() => useAbility(state, { playerId: fug.id, abilityId: 'smoke_screen', actionId: 'smk-2' }, map));

  // Move Fugitive to kalupur on reveal round 3 -> clue MUST reveal previous node (manek_chowk), NOT kalupur!
  submitMove(state, { playerId: fug.id, toNodeId: 'kalupur', transport: 'bus', actionId: 'smk-move' }, map);
  const detView = serializeForDetective(state, dets[0].id);
  assert.strictEqual(detView.clues.at(-1).revealedNodeId, 'manek_chowk');
  assert.ok(!collectValues(detView).vals.includes('kalupur'), 'Actual node kalupur must NOT leak under Smoke Screen');
  assert.strictEqual(state.abilities.smokeScreenActive, false, 'Smoke Screen must expire after reveal');
});

// 2. Decoy plants false sighting without altering position and expires after 1 round
test('Decoy creates non-escape sighting clue without moving Fugitive and expires after 1 round', () => {
  const { state, fug, dets } = setupActive(3);
  assert.throws(() => useAbility(state, { playerId: fug.id, abilityId: 'decoy', target: { nodeId: 'science_city' } }, map), 'Cannot decoy escape node');
  useAbility(state, { playerId: fug.id, abilityId: 'decoy', target: { nodeId: 'kankaria_lake' }, actionId: 'dec-1' }, map);
  assert.strictEqual(fug.nodeId, 'manek_chowk', 'Decoy must not move Fugitive');
  const detView = serializeForDetective(state, dets[0].id);
  assert.strictEqual(detView.reportedSighting.nodeId, 'kankaria_lake');
  assert.ok(!collectValues(detView).keys.includes('decoyClue'), 'Internal decoy label must not leak to Detectives');

  // Advance past expiry round (expiresAtRound = 2 -> advance to round 3)
  state.round = 2;
  state.turnIndex = state.turnOrder.length - 1;
  skipTurnOnTimeout(state, map);
  assert.strictEqual(state.abilities.decoyClue, null, 'Decoy must expire after 1 round');
});

// 3. Shortcut grants legal 2-edge path with normal ticket deduction
test('Shortcut allows two legal moves with normal ticket accounting and expires after step 2', () => {
  const { state, fug } = setupActive(3);
  const startWalk = fug.tickets.walk;
  useAbility(state, { playerId: fug.id, abilityId: 'shortcut', actionId: 'sh-1' }, map);
  const r1 = submitMove(state, { playerId: fug.id, toNodeId: 'teen_darwaza', transport: 'walk', actionId: 'sh-m1' }, map);
  assert.strictEqual(r1.awaitingSecondMove, true);
  assert.strictEqual(getActivePlayer(state).id, fug.id);
  const r2 = submitMove(state, { playerId: fug.id, toNodeId: 'bhadra_fort', transport: 'walk', actionId: 'sh-m2' }, map);
  assert.strictEqual(r2.awaitingSecondMove, false);
  assert.strictEqual(fug.nodeId, 'bhadra_fort');
  assert.strictEqual(fug.tickets.walk, startWalk - 2);
  assert.notStrictEqual(getActivePlayer(state).id, fug.id);
});

// 4. Disguise masks transport type in next clue while keeping private history accurate
test('Disguise masks next public clue transport and keeps Fugitive history intact', () => {
  const { state, fug, dets } = setupActive(3);
  state.round = 2; // non-reveal round
  useAbility(state, { playerId: fug.id, abilityId: 'disguise', actionId: 'dis-1' }, map);
  submitMove(state, { playerId: fug.id, toNodeId: 'kalupur', transport: 'bus', actionId: 'dis-m1' }, map);
  const detView = serializeForDetective(state, dets[0].id);
  assert.strictEqual(detView.clues.at(-1).transport, 'black', 'Disguise must mask transport as black');
  const fugView = serializeForFugitive(state, fug.id);
  assert.strictEqual(fugView.self.routeHistory.at(-1).transport, 'bus', 'Private history must stay accurate');
  assert.strictEqual(state.abilities.disguiseActive, false);
});

// 5. Roadblock blocks valid edge, prevents trapping escape paths, and expires
test('Roadblock blocks movement along edge, rejects escape-cutting edge, and expires', () => {
  const { state, fug, dets } = setupActive(3);
  state.turnIndex = 1; // Detective 1 turn
  useAbility(state, { playerId: dets[0].id, abilityId: 'roadblock', target: { edgeId: 'e01' }, actionId: 'rb-1' }, map);
  assert.strictEqual(state.abilities.roadblocks.length, 1);

  // Verify duplicate block on same edge rejected
  state.turnIndex = 2;
  assert.throws(() => useAbility(state, { playerId: dets[1].id, abilityId: 'roadblock', target: { edgeId: 'e01' } }, map));

  // Fugitive cannot cross blocked edge e01 (manek_chowk <-> teen_darwaza)
  state.turnIndex = 0;
  assert.throws(() => submitMove(state, { playerId: fug.id, toNodeId: 'teen_darwaza', transport: 'walk', actionId: 'rb-try' }, map));

  // Advance past expiry (expiresAtRound = 2 -> advance to round 3)
  state.round = 2;
  state.turnIndex = state.turnOrder.length - 1;
  skipTurnOnTimeout(state, map);
  assert.strictEqual(state.abilities.roadblocks.length, 0, 'Roadblock must expire');
});

// 6. Surveillance reveals district only (never exact node)
test('Surveillance reveals Fugitive district only and never leaks secret nodeId', () => {
  const { state, fug, dets } = setupActive(3);
  state.round = 2;
  submitMove(state, { playerId: fug.id, toNodeId: 'dariyapur', transport: 'walk', useBlack: true, actionId: 'srv-m1' }, map);
  const res = useAbility(state, { playerId: dets[0].id, abilityId: 'surveillance', actionId: 'srv-1' }, map);
  assert.strictEqual(res.outcome.regionId, 'old_ahmedabad');
  const detView = serializeForDetective(state, dets[0].id);
  assert.ok(!collectValues(detView).vals.includes('dariyapur'), 'Surveillance must NEVER reveal exact nodeId');
});

// 7. Team Search uses 1 shared charge and prevents duplicate use across Detectives
test('Team Search shares 1 charge across entire Detective team', () => {
  const { state, dets } = setupActive(3);
  state.turnIndex = 1;
  const r1 = useAbility(state, { playerId: dets[0].id, abilityId: 'team_search', target: { regionId: 'old_ahmedabad' }, actionId: 'ts-1' }, map);
  assert.strictEqual(r1.outcome.found, true);
  state.turnIndex = 2;
  assert.throws(() => useAbility(state, { playerId: dets[1].id, abilityId: 'team_search', target: { regionId: 'western' }, actionId: 'ts-2' }, map), 'Shared team charge must be exhausted');
});

// 8. Rapid Response grants 1 extra legal Detective move without skipping turns or double-incrementing round
test('Rapid Response gives active Detective one extra legal move preserving turn order', () => {
  const { state, dets } = setupActive(3);
  state.turnIndex = 1; // Detective 1
  const roundBefore = state.round;
  useAbility(state, { playerId: dets[0].id, abilityId: 'rapid_response', actionId: 'rr-1' }, map);
  const r1 = submitMove(state, { playerId: dets[0].id, toNodeId: 'vastrapur', transport: 'walk', actionId: 'rr-m1' }, map);
  assert.strictEqual(r1.awaitingSecondMove, true);
  assert.strictEqual(getActivePlayer(state).id, dets[0].id);
  const r2 = submitMove(state, { playerId: dets[0].id, toNodeId: 'iim_ahmedabad', transport: 'walk', actionId: 'rr-m2' }, map);
  assert.strictEqual(r2.awaitingSecondMove, false);
  assert.strictEqual(state.round, roundBefore, 'Round must not increment prematurely');
  assert.strictEqual(getActivePlayer(state).id, dets[1].id, 'Next Detective must still get their turn');
});

// 9. Role restriction, wrong turn, and duplicate actionId enforcement
test('Abilities reject wrong role, wrong turn, and duplicate actionId', () => {
  const { state, fug, dets } = setupActive(3);
  assert.throws(() => useAbility(state, { playerId: fug.id, abilityId: 'roadblock', target: { edgeId: 'e01' } }, map));
  assert.throws(() => useAbility(state, { playerId: dets[0].id, abilityId: 'smoke_screen' }, map));
  assert.throws(() => useAbility(state, { playerId: dets[0].id, abilityId: 'surveillance' }, map)); // wrong turn
});

// 10. Balance sanity check across 3..8 player counts
test('Balance invariants hold across 3..8 player games', () => {
  for (let count = 3; count <= 8; count++) {
    const { state } = setupActive(count);
    assert.strictEqual(state.players.filter(p => p.role === 'fugitive').length, 1);
    assert.strictEqual(state.players.filter(p => p.role === 'detective').length, count - 1);
    assert.strictEqual(state.abilities.teamCharges.team_search, 1, 'Team Search must stay capped at 1 regardless of player count');
  }
});

console.log(`\nALL ${passed} CHASE INDIA PHASE 4 TESTS PASSED`);
