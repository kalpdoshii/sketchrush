import { ChaseError } from '../errors.js';
import { ABILITY_CATALOG, getAbilityDef } from './abilityConfig.js';

export function createInitialAbilityState(players) {
  const chargesByPlayer = {};
  for (const p of players) {
    const map = {};
    for (const def of Object.values(ABILITY_CATALOG)) {
      if (def.role === p.role && def.scope === 'player') {
        map[def.id] = def.chargesPerMatch;
      }
    }
    chargesByPlayer[p.id] = map;
  }
  return {
    chargesByPlayer,
    teamCharges: {
      team_search: ABILITY_CATALOG.team_search.chargesPerMatch,
    },
    smokeScreenActive: false,
    disguiseActive: false,
    activeShortcut: false,       // Fugitive gets 2nd move step via Shortcut
    pendingRapidMove: false,     // Active Detective gets 2nd move step via Rapid Response
    decoyClue: null,             // { nodeId, round, expiresAtRound }
    roadblocks: [],              // [{ edgeId, placedBy, round, expiresAtRound }]
    lastSurveillanceDistrict: null, // Detective-visible public clue only when used
    log: [],                     // Public sanitized ability activity feed (bounded)
  };
}

export function isEdgeBlocked(state, edgeId) {
  if (!state?.abilities?.roadblocks?.length) return false;
  return state.abilities.roadblocks.some(rb => rb.edgeId === edgeId);
}

function wouldBlockEscapePaths(map, existingRoadblocks, candidateEdgeId) {
  const blocked = new Set(existingRoadblocks.map(r => r.edgeId));
  blocked.add(candidateEdgeId);

  // Verify every node can still reach at least one other node and escape nodes remain connected
  const startNode = map.nodes.find(n => !map.escapeNodeIds.has(n.id))?.id || map.nodes[0]?.id;
  if (!startNode) return true;
  const visited = new Set([startNode]);
  const queue = [startNode];
  while (queue.length) {
    const cur = queue.shift();
    for (const edge of map.adjacency.get(cur) || []) {
      if (blocked.has(edge.edgeId)) continue;
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  for (const escId of map.escapeNodeIds) {
    if (!visited.has(escId)) return true;
  }
  // Ensure no node is completely trapped with 0 exits
  for (const n of map.nodes) {
    const exits = (map.adjacency.get(n.id) || []).filter(e => !blocked.has(e.edgeId));
    if (exits.length === 0) return true;
  }
  return false;
}

function pushAbilityLog(ab, entry) {
  ab.log.push(entry);
  if (ab.log.length > 30) ab.log.splice(0, ab.log.length - 30);
}

export function expireAbilitiesForRound(state, newRound) {
  const ab = state?.abilities;
  if (!ab) return;
  if (ab.decoyClue && newRound > ab.decoyClue.expiresAtRound) {
    ab.decoyClue = null;
  }
  ab.roadblocks = ab.roadblocks.filter(rb => newRound <= rb.expiresAtRound);
}

export function activateAbility(state, map, { playerId, abilityId, target = null, actionId = null }) {
  if (state.phase !== 'ACTIVE') {
    throw new ChaseError('GAME_ENDED', 'Game has already ended.');
  }
  if (actionId && state.processedActionIds.has(actionId)) {
    throw new ChaseError('DUPLICATE_ACTION', 'This action was already processed.');
  }
  const activeId = state.turnOrder[state.turnIndex];
  if (activeId !== playerId) {
    throw new ChaseError('NOT_YOUR_TURN', 'You can only use abilities on your own turn.');
  }
  const player = state.players.find(p => p.id === playerId);
  if (!player) throw new ChaseError('INVALID_PLAYER', 'Player not found.');

  const def = getAbilityDef(abilityId);
  if (!def) throw new ChaseError('INVALID_ABILITY', 'Unknown ability.');
  if (def.role !== player.role) {
    throw new ChaseError('ABILITY_FORBIDDEN', `${def.name} cannot be used by a ${player.role}.`);
  }

  const ab = state.abilities;
  const remaining = def.scope === 'team'
    ? (ab.teamCharges[abilityId] || 0)
    : (ab.chargesByPlayer[player.id]?.[abilityId] || 0);
  if (remaining <= 0) {
    throw new ChaseError('NO_ABILITY_CHARGE', `No ${def.name} charges remaining.`);
  }

  // Validate target & apply ability-specific rules BEFORE deducting charge
  let publicMessage = `${player.name} activated ${def.name}.`;
  let outcome = { abilityId };

  if (abilityId === 'smoke_screen') {
    if (ab.smokeScreenActive) throw new ChaseError('ABILITY_ACTIVE', 'Smoke Screen is already active.');
    ab.smokeScreenActive = true;
    publicMessage = 'The Fugitive deployed a Smoke Screen!';
  } else if (abilityId === 'disguise') {
    if (ab.disguiseActive) throw new ChaseError('ABILITY_ACTIVE', 'Disguise is already active.');
    ab.disguiseActive = true;
    publicMessage = 'The Fugitive activated a Disguise!';
  } else if (abilityId === 'shortcut') {
    if (state.pendingDoubleMove || ab.activeShortcut) {
      throw new ChaseError('ABILITY_ACTIVE', 'A two-step move is already active this turn.');
    }
    ab.activeShortcut = true;
    publicMessage = 'The Fugitive prepared a Shortcut!';
  } else if (abilityId === 'decoy') {
    const nodeId = typeof target?.nodeId === 'string' ? target.nodeId : '';
    const node = map.nodeMap.get(nodeId);
    if (!node || map.escapeNodeIds.has(nodeId)) {
      throw new ChaseError('INVALID_TARGET', 'Decoy must target a valid non-escape location.');
    }
    ab.decoyClue = {
      nodeId,
      round: state.round,
      expiresAtRound: state.round + 1,
    };
    // Intentionally vague — never reveals whether it is real or decoy to Detectives
    publicMessage = `A suspicious sighting was reported near ${node.name}.`;
    outcome.decoyNodeId = nodeId;
  } else if (abilityId === 'roadblock') {
    const edgeId = typeof target?.edgeId === 'string' ? target.edgeId : '';
    const edge = map.edges.find(e => e.id === edgeId);
    if (!edge) throw new ChaseError('INVALID_TARGET', 'Select a valid map edge for Roadblock.');
    if (isEdgeBlocked(state, edgeId)) {
      throw new ChaseError('ALREADY_BLOCKED', 'That edge already has a Roadblock.');
    }
    if (wouldBlockEscapePaths(map, ab.roadblocks, edgeId)) {
      throw new ChaseError('ESCAPE_BLOCKED', 'Cannot place a Roadblock that cuts off escape routes or traps a station.');
    }
    ab.roadblocks.push({
      edgeId,
      placedBy: player.id,
      round: state.round,
      expiresAtRound: state.round + 1,
    });
    const fromName = map.nodeMap.get(edge.from)?.name || edge.from;
    const toName = map.nodeMap.get(edge.to)?.name || edge.to;
    publicMessage = `${player.name} placed a Roadblock between ${fromName} and ${toName}.`;
    outcome.edgeId = edgeId;
  } else if (abilityId === 'surveillance') {
    const latest = state.fugitiveHistory[state.fugitiveHistory.length - 1];
    const regionId = latest ? map.nodeMap.get(latest.nodeId)?.region : null;
    const regionName = regionId ? (map.regions.find(r => r.id === regionId)?.name || regionId) : 'Unknown';
    ab.lastSurveillanceDistrict = { regionId, regionName, round: state.round };
    publicMessage = `Surveillance traced recent movement in ${regionName}.`;
    outcome.regionId = regionId;
    outcome.regionName = regionName;
  } else if (abilityId === 'team_search') {
    const regionId = typeof target?.regionId === 'string' ? target.regionId : '';
    const region = map.regions.find(r => r.id === regionId);
    if (!region) throw new ChaseError('INVALID_TARGET', 'Select a valid Ahmedabad district for Team Search.');
    // Check bounded region match against recent trace (never exact current node!)
    const latest = state.fugitiveHistory[state.fugitiveHistory.length - 1];
    const fugRegion = latest ? map.nodeMap.get(latest.nodeId)?.region : null;
    const found = fugRegion === regionId;
    publicMessage = found
      ? `Team Search detected a trace in ${region.name}!`
      : `Team Search found no confirmed trace in ${region.name}.`;
    outcome.regionId = regionId;
    outcome.found = found;
  } else if (abilityId === 'rapid_response') {
    if (ab.pendingRapidMove) {
      throw new ChaseError('ABILITY_ACTIVE', 'Rapid Response is already active.');
    }
    ab.pendingRapidMove = true;
    publicMessage = `${player.name} activated Rapid Response for an extra move!`;
  }

  // Deduct charge & record idempotency key
  if (actionId) state.processedActionIds.add(actionId);
  if (def.scope === 'team') {
    ab.teamCharges[abilityId] -= 1;
  } else {
    ab.chargesByPlayer[player.id][abilityId] -= 1;
  }

  pushAbilityLog(ab, {
    round: state.round,
    abilityId,
    role: player.role,
    // Hide Fugitive name only isn't needed (name is public), NEVER log hidden target for Fugitive private abilities
    actorName: player.name,
    message: publicMessage,
  });

  return { ok: true, outcome, message: publicMessage };
}
