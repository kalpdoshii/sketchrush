import { validateChaseConfig } from './config.js';
import { ChaseError } from './errors.js';
import { isRevealRound } from './revealSchedule.js';
import { createInitialAbilityState } from './abilities/abilityEngine.js';

function defaultPickIndex(max) {
  return Math.floor(Math.random() * max);
}

export function createInitialState({ players, map, configOverrides = {}, pickIndex = defaultPickIndex }) {
  const config = validateChaseConfig(configOverrides);
  if (!Array.isArray(players) || players.length < config.minPlayers || players.length > config.maxPlayers) {
    throw new ChaseError(
      'INVALID_PLAYER_COUNT',
      `Player count must be between ${config.minPlayers} and ${config.maxPlayers}.`
    );
  }

  const seenIds = new Set();
  for (const p of players) {
    if (!p?.id || typeof p.id !== 'string' || seenIds.has(p.id)) {
      throw new ChaseError('INVALID_PLAYER', 'Players must have unique string ids.');
    }
    seenIds.add(p.id);
  }

  // Assign exactly 1 Fugitive
  const fugitiveIdx = pickIndex(players.length);
  const nonEscapeNodes = map.nodes.filter(n => !map.escapeNodeIds.has(n.id)).map(n => n.id);
  const pool = [...nonEscapeNodes];
  const takeNode = () => {
    const idx = pickIndex(pool.length);
    return pool.splice(idx, 1)[0];
  };

  // Pick Fugitive starting node first, then distinct Detective starts
  const gamePlayers = players.map((p, idx) => {
    const isFugitive = idx === fugitiveIdx;
    return {
      id: p.id,
      name: String(p.name || `Player ${idx + 1}`).slice(0, 20),
      avatar: Number.isInteger(p.avatar) ? p.avatar : idx % 24,
      role: isFugitive ? 'fugitive' : 'detective',
      nodeId: takeNode(),
      tickets: isFugitive ? { ...config.fugitiveTickets } : { ...config.detectiveTickets },
      movesMade: 0,
      rejoinSecret: p.rejoinSecret || null, // strictly internal — never serialized
    };
  });

  // Turn order: Fugitive always moves first each round, then Detectives in seat order
  const fugitive = gamePlayers.find(p => p.role === 'fugitive');
  const detectives = gamePlayers.filter(p => p.role === 'detective');
  const turnOrder = [fugitive.id, ...detectives.map(d => d.id)];

  const initialClues = [];
  if (isRevealRound(1, config.revealRounds)) {
    initialClues.push({
      round: 1,
      step: 0,
      transport: 'start',
      revealedNodeId: fugitive.nodeId,
    });
  }

  return {
    phase: 'ACTIVE', // 'ACTIVE' | 'ENDED'
    mapVersion: map.version.version,
    config,
    round: 1,
    turnIndex: 0,
    turnOrder,
    players: gamePlayers,
    pendingDoubleMove: false, // true when Fugitive activated double move and owes step 2
    clues: initialClues,      // public clue timeline (only black-masked transports & scheduled reveals)
    fugitiveHistory: [{ round: 1, step: 0, nodeId: fugitive.nodeId, transport: 'start', isBlackTicket: false }], // SECRET
    processedActionIds: new Set(),
    winnerRole: null,
    endReason: null,
    capturedByPlayerId: null,
    captureNodeId: null,
    abilities: createInitialAbilityState(gamePlayers),
  };
}
