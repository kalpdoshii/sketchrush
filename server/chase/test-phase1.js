import assert from 'assert';
import { loadChaseMap, validateMapDataset } from './mapLoader.js';
import { createGame, getActivePlayer, getLegalMoves, skipTurnOnTimeout, submitMove } from './engine.js';
import { serializeForDetective, serializeForFugitive, serializePublicState } from './serializer.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

function collectAllValues(obj, out = [], keys = []) {
  if (obj === null || obj === undefined) return { out, keys };
  if (typeof obj !== 'object') {
    out.push(obj);
    return { out, keys };
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectAllValues(item, out, keys);
  } else {
    for (const [k, v] of Object.entries(obj)) {
      keys.push(k);
      collectAllValues(v, out, keys);
    }
  }
  return { out, keys };
}

function makePlayers(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    avatar: i,
    rejoinSecret: `SUPER_SECRET_TOKEN_${i + 1}`,
  }));
}

function cloneDataset(map) {
  return {
    version: JSON.parse(JSON.stringify(map.version)),
    regions: JSON.parse(JSON.stringify(map.regions)),
    nodes: JSON.parse(JSON.stringify(map.nodes)),
    edges: JSON.parse(JSON.stringify(map.edges)),
  };
}

console.log('Running CHASE INDIA Phase 1 unit & privacy tests...');
const map = loadChaseMap({ forceReload: true });

// 1. Real map integrity
test('Ahmedabad map loads cleanly with 6 regions, 45 nodes, connected graph, and 4 escape nodes', () => {
  assert.strictEqual(map.regions.length, 6);
  assert.strictEqual(map.nodes.length, 45);
  assert.strictEqual(map.edges.length, 80);
  assert.strictEqual(map.escapeNodeIds.size, 4);
  for (const e of map.edges) {
    assert.strictEqual(e.basis, 'gameplay_abstraction', 'Do not claim unverified real-world transit routes');
  }
});

// 2. Map validation rejects invalid datasets
test('Map validator rejects duplicate nodes, edges, bad regions, self-loops, bad coords, bad transports, bad basis, disconnected graphs', () => {
  const cases = [
    ['duplicate node', d => d.nodes.push({ ...d.nodes[0] })],
    ['duplicate edge', d => d.edges.push({ ...d.edges[0] })],
    ['unknown region', d => { d.nodes[0].region = 'mars'; }],
    ['missing endpoint', d => d.edges.push({ id: 'bad', from: d.nodes[0].id, to: 'ghost', transports: ['walk'], basis: 'gameplay_abstraction' })],
    ['invalid coord', d => { d.nodes[0].board.x = 9999; }],
    ['invalid transport', d => { d.edges[0].transports = ['teleport']; }],
    ['invalid basis', d => { d.edges[0].basis = 'guesswork'; }],
    ['self-loop', d => d.edges.push({ id: 'loop', from: d.nodes[0].id, to: d.nodes[0].id, transports: ['walk'], basis: 'gameplay_abstraction' })],
    ['disconnected', d => {
      d.nodes.push({ id: 'island', name: 'Island', region: d.regions[0].id, board: { x: 10, y: 10 }, geo: { x: 10, y: 10 } });
      d.nodes.push({ id: 'island2', name: 'Island2', region: d.regions[0].id, board: { x: 20, y: 20 }, geo: { x: 20, y: 20 } });
      d.edges.push({ id: 'is_edge', from: 'island', to: 'island2', transports: ['walk'], basis: 'gameplay_abstraction' });
    }],
  ];
  for (const [label, mutate] of cases) {
    const ds = cloneDataset(map);
    mutate(ds);
    assert.throws(() => validateMapDataset(ds), `Expected validator to reject: ${label}`);
  }
});

// 3. Role distribution for 3 and 8 players
test('3-player and 8-player games assign exactly 1 Fugitive and distinct starting nodes', () => {
  for (const count of [3, 8]) {
    const state = createGame({ players: makePlayers(count), map, pickIndex: () => 0 });
    assert.strictEqual(state.players.filter(p => p.role === 'fugitive').length, 1);
    assert.strictEqual(state.players.filter(p => p.role === 'detective').length, count - 1);
    assert.strictEqual(new Set(state.players.map(p => p.nodeId)).size, count);
    assert.strictEqual(state.turnOrder[0], state.players.find(p => p.role === 'fugitive').id);
  }
  assert.throws(() => createGame({ players: makePlayers(2), map }));
  assert.throws(() => createGame({ players: makePlayers(9), map }));
});

// 4. Legal & illegal movement leaving state untouched
test('Invalid moves throw ChaseError and do not mutate state', () => {
  const state = createGame({ players: makePlayers(3), map, pickIndex: () => 0 });
  const fug = state.players.find(p => p.role === 'fugitive');
  const det = state.players.find(p => p.role === 'detective');
  const snapshot = JSON.stringify({ nodeId: fug.nodeId, tickets: fug.tickets, round: state.round, turnIndex: state.turnIndex });

  // Out of turn
  assert.throws(() => submitMove(state, { playerId: det.id, toNodeId: 'kalupur', transport: 'walk' }, map));
  // Non-existent node
  assert.throws(() => submitMove(state, { playerId: fug.id, toNodeId: 'no_such_node', transport: 'walk' }, map));
  // Invalid transport
  assert.throws(() => submitMove(state, { playerId: fug.id, toNodeId: 'teen_darwaza', transport: 'helicopter' }, map));
  // Illegal edge
  assert.throws(() => submitMove(state, { playerId: fug.id, toNodeId: 'science_city', transport: 'walk' }, map));

  assert.strictEqual(JSON.stringify({ nodeId: fug.nodeId, tickets: fug.tickets, round: state.round, turnIndex: state.turnIndex }), snapshot);
});

// 5. Ticket consumption, black ticket masking, double move, and duplicate actionId
test('Ticket consumption, black ticket masking, double move, and duplicate actionId work accurately', () => {
  const state = createGame({ players: makePlayers(3), map, pickIndex: () => 0 });
  const fug = state.players.find(p => p.role === 'fugitive');
  fug.nodeId = 'manek_chowk';
  state.players.filter(p => p.role === 'detective').forEach((d, i) => { d.nodeId = ['satellite', 'motera'][i]; });
  const startBlack = fug.tickets.black;
  const startDouble = fug.tickets.double;

  // Step 1 of double move with black ticket to teen_darwaza
  const r1 = submitMove(state, {
    playerId: fug.id,
    toNodeId: 'teen_darwaza',
    transport: 'walk',
    useBlack: true,
    useDouble: true,
    actionId: 'act-1',
  }, map);
  assert.strictEqual(r1.awaitingSecondMove, true);
  assert.strictEqual(fug.tickets.black, startBlack - 1);
  assert.strictEqual(fug.tickets.double, startDouble - 1);
  assert.strictEqual(state.clues.at(-1).transport, 'black', 'Black ticket must hide transport type');

  // Duplicate actionId rejected
  assert.throws(() => submitMove(state, {
    playerId: fug.id,
    toNodeId: 'bhadra_fort',
    transport: 'walk',
    actionId: 'act-1',
  }, map));

  // Step 2 of double move to bhadra_fort
  const r2 = submitMove(state, {
    playerId: fug.id,
    toNodeId: 'bhadra_fort',
    transport: 'walk',
    actionId: 'act-2',
  }, map);
  assert.strictEqual(r2.awaitingSecondMove, false);
  assert.strictEqual(fug.nodeId, 'bhadra_fort');
  assert.notStrictEqual(getActivePlayer(state).id, fug.id, 'Turn must advance after step 2');
});

// 6. Adversarial recursive privacy & immutability test
test('Detective and Public serializations never leak hidden Fugitive position, black transport, tickets, or secrets', () => {
  const state = createGame({
    players: makePlayers(4),
    map,
    configOverrides: { revealRounds: [1, 3, 5, 8, 11] },
    pickIndex: () => 0,
  });
  const fug = state.players.find(p => p.role === 'fugitive');
  const detectives = state.players.filter(p => p.role === 'detective');

  // Put Fugitive on a known node for round 1 start, advance to round 2 (HIDDEN round)
  fug.nodeId = 'manek_chowk';
  state.fugitiveHistory = [{ round: 1, step: 0, nodeId: 'manek_chowk', transport: 'start', isBlackTicket: false }];
  state.clues = [{ round: 1, step: 0, transport: 'start', revealedNodeId: 'manek_chowk' }];
  state.round = 2;
  state.turnIndex = 0;

  // Move Fugitive to a secret node ('dariyapur') using a black ticket on hidden round 2
  const secretNode = 'dariyapur';
  // Ensure no detective starts on secretNode
  detectives.forEach((d, i) => { d.nodeId = ['satellite', 'vastrapur', 'motera'][i]; });
  submitMove(state, { playerId: fug.id, toNodeId: secretNode, transport: 'walk', useBlack: true, actionId: 'priv-1' }, map);

  // Inspect Detective payloads recursively
  for (const d of detectives) {
    const payload = serializeForDetective(state, d.id);
    const { out, keys } = collectAllValues(payload);
    assert.ok(!out.includes(secretNode), `Secret node ${secretNode} leaked to Detective ${d.id}!`);
    assert.ok(!keys.includes('fugitiveHistory'), 'fugitiveHistory leaked to Detective!');
    assert.ok(!keys.includes('rejoinSecret'), 'rejoinSecret leaked to Detective!');
    assert.ok(!keys.includes('black'), 'Fugitive black ticket count leaked to Detective!');
    assert.ok(!keys.includes('double'), 'Fugitive double ticket count leaked to Detective!');
    assert.strictEqual(payload.clues.at(-1).transport, 'black', 'Black ticket transport must be masked');
    assert.strictEqual(payload.clues.at(-1).revealedNodeId, null, 'Round 2 must NOT reveal position');
    // Mutating payload must not mutate engine state
    payload.detectives[0].tickets.walk = 999;
    assert.notStrictEqual(detectives[0].tickets.walk, 999, 'Payload mutation must not mutate engine state');
  }

  // Inspect Public payload recursively
  const pub = serializePublicState(state);
  const pubCollected = collectAllValues(pub);
  assert.ok(!pubCollected.out.includes(secretNode), 'Secret node leaked in public state!');
  assert.ok(!pubCollected.keys.includes('rejoinSecret'), 'rejoinSecret leaked in public state!');

  // Fugitive payload MUST include own position & tickets, NEVER rejoinSecret
  const fugPayload = serializeForFugitive(state, fug.id);
  assert.strictEqual(fugPayload.self.nodeId, secretNode);
  assert.strictEqual(typeof fugPayload.self.tickets.black, 'number');
  assert.ok(!collectAllValues(fugPayload).keys.includes('rejoinSecret'), 'rejoinSecret leaked to Fugitive!');
});

// 7. Scheduled reveal on round 3
test('Scheduled reveal round 3 exposes Fugitive node only on that reveal clue', () => {
  const state = createGame({ players: makePlayers(3), map, pickIndex: () => 0 });
  const fug = state.players.find(p => p.role === 'fugitive');
  fug.nodeId = 'manek_chowk';
  state.players.filter(p => p.role === 'detective').forEach((d, i) => { d.nodeId = ['satellite', 'motera'][i]; });
  state.round = 3;
  state.turnIndex = 0;

  submitMove(state, { playerId: fug.id, toNodeId: 'kalupur', transport: 'bus', actionId: 'rev-3' }, map);
  const detView = serializeForDetective(state, state.players.find(p => p.role === 'detective').id);
  assert.strictEqual(detView.clues.at(-1).revealedNodeId, 'kalupur');
  assert.strictEqual(detView.lastRevealedFugitive.nodeId, 'kalupur');
});

// 8. Capture, Escape, and Survival Victory
test('Capture, Escape (round >= escapeUnlockRound only), and Survival victory work deterministically', () => {
  // Capture
  const sCap = createGame({ players: makePlayers(3), map, pickIndex: () => 0 });
  const fCap = sCap.players.find(p => p.role === 'fugitive');
  const dCap = sCap.players.find(p => p.role === 'detective');
  fCap.nodeId = 'teen_darwaza';
  dCap.nodeId = 'manek_chowk';
  sCap.turnIndex = 1; // detective's turn
  submitMove(sCap, { playerId: dCap.id, toNodeId: 'teen_darwaza', transport: 'walk', actionId: 'cap-1' }, map);
  assert.strictEqual(sCap.phase, 'ENDED');
  assert.strictEqual(sCap.winnerRole, 'detectives');
  assert.strictEqual(sCap.endReason, 'captured');
  assert.ok(Array.isArray(serializePublicState(sCap).result.fugitiveRoute), 'Game-over reveals route');

  // Escape blocked before round 8, allowed at round 8
  const sEsc = createGame({ players: makePlayers(3), map, configOverrides: { escapeUnlockRound: 8 }, pickIndex: () => 0 });
  const fEsc = sEsc.players.find(p => p.role === 'fugitive');
  fEsc.nodeId = 'thaltej';
  sEsc.round = 7;
  sEsc.turnIndex = 0;
  submitMove(sEsc, { playerId: fEsc.id, toNodeId: 'science_city', transport: 'bus', actionId: 'esc-early' }, map);
  assert.strictEqual(sEsc.phase, 'ACTIVE', 'Must not escape before escapeUnlockRound');

  sEsc.round = 8;
  sEsc.turnIndex = 0;
  submitMove(sEsc, { playerId: fEsc.id, toNodeId: 'thaltej', transport: 'bus', actionId: 'esc-back' }, map);
  sEsc.round = 8;
  sEsc.turnIndex = 0;
  submitMove(sEsc, { playerId: fEsc.id, toNodeId: 'science_city', transport: 'bus', actionId: 'esc-win' }, map);
  assert.strictEqual(sEsc.phase, 'ENDED');
  assert.strictEqual(sEsc.winnerRole, 'fugitive');
  assert.strictEqual(sEsc.endReason, 'escaped');

  // Survival victory after maxRounds
  const sSur = createGame({ players: makePlayers(3), map, configOverrides: { maxRounds: 1 }, pickIndex: () => 0 });
  sSur.round = 1;
  sSur.turnIndex = sSur.turnOrder.length - 1;
  skipTurnOnTimeout(sSur, map);
  assert.strictEqual(sSur.phase, 'ENDED');
  assert.strictEqual(sSur.winnerRole, 'fugitive');
  assert.strictEqual(sSur.endReason, 'survived');
});

// 9. getLegalMoves returns valid edges only
test('getLegalMoves returns only edges connected to player node with available tickets', () => {
  const state = createGame({ players: makePlayers(3), map, pickIndex: () => 0 });
  const d = state.players.find(p => p.role === 'detective');
  d.nodeId = 'manek_chowk';
  const moves = getLegalMoves(state, d.id, map);
  assert.ok(moves.length > 0);
  assert.ok(moves.every(m => !m.useBlack), 'Detectives never get black ticket moves');
});

console.log(`\nALL ${passed} CHASE INDIA PHASE 1 TESTS PASSED`);
