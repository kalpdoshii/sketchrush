export function findCapturingDetective(state) {
  const fugitive = state.players.find(p => p.role === 'fugitive');
  if (!fugitive) return null;
  return state.players.find(p => p.role === 'detective' && p.nodeId === fugitive.nodeId) || null;
}

export function canFugitiveEscape(state, map) {
  if (state.round < state.config.escapeUnlockRound) return false;
  const fugitive = state.players.find(p => p.role === 'fugitive');
  if (!fugitive) return false;
  return map.escapeNodeIds.has(fugitive.nodeId);
}

export function evaluateEndConditions(state, map) {
  const captor = findCapturingDetective(state);
  if (captor) {
    return {
      winnerRole: 'detectives',
      endReason: 'captured',
      capturedByPlayerId: captor.id,
      captureNodeId: captor.nodeId,
    };
  }
  if (canFugitiveEscape(state, map)) {
    return {
      winnerRole: 'fugitive',
      endReason: 'escaped',
      capturedByPlayerId: null,
      captureNodeId: null,
    };
  }
  if (state.round > state.config.maxRounds) {
    return {
      winnerRole: 'fugitive',
      endReason: 'survived',
      capturedByPlayerId: null,
      captureNodeId: null,
    };
  }
  return null;
}
