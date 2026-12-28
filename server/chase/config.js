export const CHASE_TRANSPORTS = Object.freeze(['walk', 'bus', 'metro']);
export const CHASE_TRANSPORT_SET = new Set(CHASE_TRANSPORTS);
export const CHASE_EDGE_BASES = new Set(['verified_corridor', 'gameplay_abstraction']);

export const DEFAULT_CHASE_CONFIG = Object.freeze({
  minPlayers: 3,
  maxPlayers: 8,
  maxRounds: 12,
  turnTimerSec: 45,
  discussionSec: 30,
  reconnectGraceSec: 90,
  escapeUnlockRound: 8,
  revealRounds: Object.freeze([1, 3, 5, 8, 11]),
  fugitiveTickets: Object.freeze({ walk: 12, bus: 5, metro: 5, black: 3, double: 2 }),
  detectiveTickets: Object.freeze({ walk: 15, bus: 5, metro: 5 }),
});

export function validateChaseConfig(overrides = {}) {
  const cfg = {
    ...DEFAULT_CHASE_CONFIG,
    ...overrides,
    fugitiveTickets: { ...DEFAULT_CHASE_CONFIG.fugitiveTickets, ...(overrides.fugitiveTickets || {}) },
    detectiveTickets: { ...DEFAULT_CHASE_CONFIG.detectiveTickets, ...(overrides.detectiveTickets || {}) },
    revealRounds: Array.isArray(overrides.revealRounds)
      ? [...new Set(overrides.revealRounds.map(Number))].filter(n => Number.isInteger(n) && n >= 1).sort((a, b) => a - b)
      : [...DEFAULT_CHASE_CONFIG.revealRounds],
  };

  if (!Number.isInteger(cfg.minPlayers) || cfg.minPlayers < 3) {
    throw new Error('minPlayers must be an integer >= 3.');
  }
  if (!Number.isInteger(cfg.maxPlayers) || cfg.maxPlayers < cfg.minPlayers || cfg.maxPlayers > 8) {
    throw new Error('maxPlayers must be between minPlayers and 8.');
  }
  if (!Number.isInteger(cfg.maxRounds) || cfg.maxRounds < 1 || cfg.maxRounds > 30) {
    throw new Error('maxRounds must be between 1 and 30.');
  }
  if (!Number.isInteger(cfg.escapeUnlockRound) || cfg.escapeUnlockRound < 1) {
    throw new Error('escapeUnlockRound must be an integer >= 1.');
  }
  for (const [k, v] of Object.entries(cfg.fugitiveTickets)) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`Invalid fugitive ticket count for ${k}.`);
  }
  for (const [k, v] of Object.entries(cfg.detectiveTickets)) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`Invalid detective ticket count for ${k}.`);
  }
  return cfg;
}
