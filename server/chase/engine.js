import { loadChaseMap } from './mapLoader.js';
import { createInitialState } from './stateFactory.js';
import { applyValidatedMove, getActivePlayer, getLegalMovesForPlayer, validateMove } from './movement.js';
import { evaluateEndConditions } from './rules.js';
import { activateAbility, expireAbilitiesForRound } from './abilities/abilityEngine.js';

export function createGame({ players, map = loadChaseMap(), configOverrides = {}, pickIndex } = {}) {
  return createInitialState({ players, map, configOverrides, pickIndex });
}

export function getLegalMoves(state, playerId, map = loadChaseMap()) {
  return getLegalMovesForPlayer(state, map, playerId);
}

export function submitMove(state, moveInput, map = loadChaseMap()) {
  // Validate BEFORE mutating anything — invalid moves never alter state.
  const validated = validateMove(state, map, moveInput);
  return applyValidatedMove(state, map, {
    ...moveInput,
    player: validated.player,
  });
}

export function useAbility(state, abilityInput, map = loadChaseMap()) {
  return activateAbility(state, map, abilityInput);
}

export function skipTurnOnTimeout(state, map = loadChaseMap()) {
  if (state.phase !== 'ACTIVE') return { outcome: null };
  state.pendingDoubleMove = false;
  if (state.abilities) {
    state.abilities.activeShortcut = false;
    state.abilities.pendingRapidMove = false;
  }
  state.turnIndex += 1;
  if (state.turnIndex >= state.turnOrder.length) {
    state.turnIndex = 0;
    state.round += 1;
    expireAbilitiesForRound(state, state.round);
  }
  const outcome = evaluateEndConditions(state, map);
  if (outcome) {
    state.phase = 'ENDED';
    Object.assign(state, outcome);
  }
  return { outcome };
}

export { getActivePlayer, loadChaseMap };
