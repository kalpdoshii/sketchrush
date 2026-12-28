import { CHASE_TRANSPORT_SET } from './config.js';
import { ChaseError } from './errors.js';
import { createClueEntry, isRevealRound } from './revealSchedule.js';
import { evaluateEndConditions } from './rules.js';
import { expireAbilitiesForRound, isEdgeBlocked } from './abilities/abilityEngine.js';

export function getActivePlayer(state) {
  if (state.phase !== 'ACTIVE') return null;
  const activeId = state.turnOrder[state.turnIndex];
  return state.players.find(p => p.id === activeId) || null;
}

export function getLegalMovesForPlayer(state, map, playerId) {
  if (state.phase !== 'ACTIVE') return [];
  const player = state.players.find(p => p.id === playerId);
  if (!player) return [];
  const edges = map.adjacency.get(player.nodeId) || [];
  const moves = [];
  for (const edge of edges) {
    if (isEdgeBlocked(state, edge.edgeId)) continue;
    for (const transport of edge.transports) {
      if ((player.tickets[transport] || 0) > 0) {
        moves.push({ edgeId: edge.edgeId, toNodeId: edge.to, transport, useBlack: false });
      }
      if (player.role === 'fugitive' && (player.tickets.black || 0) > 0) {
        moves.push({ edgeId: edge.edgeId, toNodeId: edge.to, transport, useBlack: true });
      }
    }
  }
  return moves;
}

export function validateMove(state, map, { playerId, toNodeId, transport, useBlack = false, useDouble = false, actionId = null }) {
  if (state.phase !== 'ACTIVE') {
    throw new ChaseError('GAME_ENDED', 'Game has already ended.');
  }
  if (actionId && state.processedActionIds.has(actionId)) {
    throw new ChaseError('DUPLICATE_ACTION', 'This action was already processed.');
  }
  const active = getActivePlayer(state);
  if (!active || active.id !== playerId) {
    throw new ChaseError('NOT_YOUR_TURN', 'It is not your turn.');
  }
  if (!map.nodeMap.has(toNodeId)) {
    throw new ChaseError('INVALID_NODE', 'Destination node does not exist.');
  }
  if (!CHASE_TRANSPORT_SET.has(transport)) {
    throw new ChaseError('INVALID_TRANSPORT', 'Invalid transport type.');
  }

  const edges = map.adjacency.get(active.nodeId) || [];
  const matchingEdge = edges.find(e => e.to === toNodeId && e.transports.includes(transport));
  if (!matchingEdge) {
    throw new ChaseError('ILLEGAL_EDGE', `No valid ${transport} connection from ${active.nodeId} to ${toNodeId}.`);
  }
  if (isEdgeBlocked(state, matchingEdge.edgeId)) {
    throw new ChaseError('EDGE_BLOCKED', 'That route is temporarily blocked by a Roadblock.');
  }

  if (useBlack) {
    if (active.role !== 'fugitive') {
      throw new ChaseError('TICKET_FORBIDDEN', 'Only the Fugitive can use black tickets.');
    }
    if ((active.tickets.black || 0) <= 0) {
      throw new ChaseError('NO_TICKET', 'No black tickets remaining.');
    }
  } else if ((active.tickets[transport] || 0) <= 0) {
    throw new ChaseError('NO_TICKET', `No ${transport} tickets remaining.`);
  }

  if (useDouble) {
    if (active.role !== 'fugitive') {
      throw new ChaseError('DOUBLE_FORBIDDEN', 'Only the Fugitive can use double-move tickets.');
    }
    if (state.pendingDoubleMove) {
      throw new ChaseError('DOUBLE_ACTIVE', 'Double move is already active for this turn.');
    }
    if ((active.tickets.double || 0) <= 0) {
      throw new ChaseError('NO_TICKET', 'No double-move tickets remaining.');
    }
  }

  return { player: active, edge: matchingEdge };
}

function advanceTurnPointer(state) {
  state.turnIndex += 1;
  if (state.turnIndex >= state.turnOrder.length) {
    state.turnIndex = 0;
    state.round += 1;
    expireAbilitiesForRound(state, state.round);
  }
}

function lastLegitimateRevealNodeId(state) {
  for (let i = state.clues.length - 1; i >= 0; i--) {
    if (state.clues[i].revealedNodeId) return state.clues[i].revealedNodeId;
  }
  return null;
}

export function applyValidatedMove(state, map, { player, toNodeId, transport, useBlack = false, useDouble = false, actionId = null }) {
  if (actionId) state.processedActionIds.add(actionId);
  const ab = state.abilities;

  // Deduct tickets
  if (useBlack) player.tickets.black -= 1;
  else player.tickets[transport] -= 1;
  if (useDouble) {
    player.tickets.double -= 1;
    state.pendingDoubleMove = true;
  }

  const consumingShortcut = player.role === 'fugitive' && ab?.activeShortcut;
  const consumingRapid = player.role === 'detective' && ab?.pendingRapidMove;
  const isSecondStep = (player.role === 'fugitive' && !useDouble && state.pendingDoubleMove) || false;
  const step = isSecondStep ? 2 : 1;

  // Move player
  player.nodeId = toNodeId;
  player.movesMade += 1;

  if (player.role === 'fugitive') {
    const maskedByDisguise = Boolean(ab?.disguiseActive);
    if (maskedByDisguise) ab.disguiseActive = false;

    state.fugitiveHistory.push({
      round: state.round,
      step,
      nodeId: toNodeId,
      transport,
      isBlackTicket: Boolean(useBlack),
    });

    const isScheduledReveal = isRevealRound(state.round, state.config.revealRounds) && !useDouble && !consumingShortcut;
    let revealedNodeId = null;
    if (isScheduledReveal) {
      if (ab?.smokeScreenActive) {
        ab.smokeScreenActive = false;
        revealedNodeId = lastLegitimateRevealNodeId(state);
      } else {
        revealedNodeId = toNodeId;
      }
    }

    state.clues.push(createClueEntry({
      round: state.round,
      step,
      transport,
      isBlackTicket: Boolean(useBlack || maskedByDisguise),
      revealedNodeId,
    }));
  }

  // Evaluate immediate end conditions (capture / escape)
  const outcome = evaluateEndConditions(state, map);
  if (outcome) {
    state.phase = 'ENDED';
    state.pendingDoubleMove = false;
    if (ab) {
      ab.activeShortcut = false;
      ab.pendingRapidMove = false;
    }
    Object.assign(state, outcome);
    return { outcome, step };
  }

  // Hold turn for Fugitive double move, Fugitive Shortcut, or Detective Rapid Response
  if (useDouble) {
    return { outcome: null, step, awaitingSecondMove: true };
  }
  if (consumingShortcut) {
    ab.activeShortcut = false;
    return { outcome: null, step, awaitingSecondMove: true };
  }
  if (consumingRapid) {
    ab.pendingRapidMove = false;
    return { outcome: null, step, awaitingSecondMove: true };
  }
  state.pendingDoubleMove = false;
  advanceTurnPointer(state);

  // Check survival victory after advancing past maxRounds
  const postTurnOutcome = evaluateEndConditions(state, map);
  if (postTurnOutcome) {
    state.phase = 'ENDED';
    Object.assign(state, postTurnOutcome);
  }
  return { outcome: postTurnOutcome, step, awaitingSecondMove: false };
}
