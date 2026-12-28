/**
 * Optional, deterministic adaptive difficulty tracker.
 * Uses an exponential moving average (EMA) across completed turns so a single
 * outlier turn never causes erratic difficulty swings.
 * Does NOT modify player scores.
 */
export function createAdaptiveState() {
  return {
    turns: 0,
    accuracyEma: 0.5, // 0..1
    solveRatioEma: 0.5, // 0 (instant) .. 1 (full timer)
    tier: 'EASY',
    hintDelayScale: 1.0,
    reason: 'Starting with balanced difficulty',
  };
}

export function updateAdaptiveState(state, { guessRatio = 0, avgSolveRatio = 0.7 } = {}) {
  if (!state) return createAdaptiveState();
  const alpha = 0.35; // gentle smoothing
  const clampedGuess = Math.min(1, Math.max(0, Number(guessRatio) || 0));
  const clampedSolve = Math.min(1, Math.max(0, Number(avgSolveRatio) || 0));

  state.turns += 1;
  state.accuracyEma = state.turns === 1 ? clampedGuess : (alpha * clampedGuess + (1 - alpha) * state.accuracyEma);
  state.solveRatioEma = state.turns === 1 ? clampedSolve : (alpha * clampedSolve + (1 - alpha) * state.solveRatioEma);

  if (state.turns < 2) {
    state.tier = 'EASY';
    state.hintDelayScale = 1.0;
    state.reason = 'Calibrating after first turn';
    return state;
  }

  if (state.accuracyEma >= 0.75 && state.solveRatioEma <= 0.55) {
    state.tier = 'HARD';
    state.hintDelayScale = 1.2; // slightly later hints for strong rooms
    state.reason = 'Raised to Hard — fast & accurate guessing';
  } else if (state.accuracyEma >= 0.45) {
    state.tier = 'MEDIUM';
    state.hintDelayScale = 1.0;
    state.reason = 'Balanced Medium — steady room accuracy';
  } else {
    state.tier = 'EASY';
    state.hintDelayScale = 0.8; // slightly earlier hints when room struggles
    state.reason = 'Eased to Easy — giving extra breathing room';
  }
  return state;
}
