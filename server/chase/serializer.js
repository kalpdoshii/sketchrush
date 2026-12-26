// Strict ALLOWLIST role-specific state serializers.
// Never spread internal state objects or expose mutable references.

function cloneClues(clues) {
  return clues.map(c => ({
    round: c.round,
    step: c.step,
    transport: c.transport,
    revealedNodeId: c.revealedNodeId || null,
  }));
}

function lastRevealedPosition(state) {
  for (let i = state.clues.length - 1; i >= 0; i--) {
    if (state.clues[i].revealedNodeId) {
      return {
        round: state.clues[i].round,
        step: state.clues[i].step,
        nodeId: state.clues[i].revealedNodeId,
      };
    }
  }
  return null;
}

function serializeDetectivesList(state) {
  return state.players
    .filter(p => p.role === 'detective')
    .map(d => ({
      id: d.id,
      name: d.name,
      avatar: d.avatar,
      nodeId: d.nodeId,
      tickets: {
        walk: d.tickets.walk,
        bus: d.tickets.bus,
        metro: d.tickets.metro,
      },
      movesMade: d.movesMade,
    }));
}

function serializeBasePublic(state) {
  const activeId = state.phase === 'ACTIVE' ? state.turnOrder[state.turnIndex] : null;
  const fugitive = state.players.find(p => p.role === 'fugitive');
  const out = {
    phase: state.phase,
    mapVersion: state.mapVersion,
    round: state.round,
    maxRounds: state.config.maxRounds,
    escapeUnlockRound: state.config.escapeUnlockRound,
    revealRounds: [...state.config.revealRounds],
    activePlayerId: activeId,
    fugitiveName: fugitive ? fugitive.name : null,
    fugitiveAvatar: fugitive ? fugitive.avatar : null,
    detectives: serializeDetectivesList(state),
    clues: cloneClues(state.clues),
    lastRevealedFugitive: lastRevealedPosition(state),
    turnOrder: [...state.turnOrder],
    activeRoadblocks: (state.abilities?.roadblocks || []).map(rb => ({
      edgeId: rb.edgeId,
      round: rb.round,
      expiresAtRound: rb.expiresAtRound,
    })),
    // Public sighting clue (intentionally NOT labeled real vs decoy for Detectives)
    reportedSighting: state.abilities?.decoyClue
      ? { nodeId: state.abilities.decoyClue.nodeId, round: state.abilities.decoyClue.round }
      : null,
    lastSurveillanceDistrict: state.abilities?.lastSurveillanceDistrict
      ? { ...state.abilities.lastSurveillanceDistrict }
      : null,
    abilityLog: (state.abilities?.log || []).map(e => ({
      round: e.round,
      abilityId: e.abilityId,
      actorName: e.actorName,
      message: e.message,
    })),
  };

  if (state.phase === 'ENDED') {
    out.result = {
      winnerRole: state.winnerRole,
      endReason: state.endReason,
      capturedByPlayerId: state.capturedByPlayerId,
      captureNodeId: state.captureNodeId,
      fugitiveRoute: state.fugitiveHistory.map(h => ({
        round: h.round,
        step: h.step,
        nodeId: h.nodeId,
        transport: h.transport,
        isBlackTicket: Boolean(h.isBlackTicket),
      })),
    };
  }
  return out;
}

export function serializePublicState(state) {
  return serializeBasePublic(state);
}

export function serializeForDetective(state, playerId) {
  const me = state.players.find(p => p.id === playerId && p.role === 'detective');
  if (!me) throw new Error('Player is not a Detective in this game.');
  return {
    ...serializeBasePublic(state),
    viewerRole: 'detective',
    viewerId: me.id,
    self: {
      id: me.id,
      name: me.name,
      role: 'detective',
      nodeId: me.nodeId,
      tickets: {
        walk: me.tickets.walk,
        bus: me.tickets.bus,
        metro: me.tickets.metro,
      },
      movesMade: me.movesMade,
    },
    abilities: {
      charges: { ...(state.abilities?.chargesByPlayer?.[me.id] || {}) },
      teamCharges: { ...(state.abilities?.teamCharges || {}) },
      pendingRapidMove: state.turnOrder[state.turnIndex] === me.id && Boolean(state.abilities?.pendingRapidMove),
    },
  };
}

export function serializeForFugitive(state, playerId) {
  const me = state.players.find(p => p.id === playerId && p.role === 'fugitive');
  if (!me) throw new Error('Player is not the Fugitive in this game.');
  return {
    ...serializeBasePublic(state),
    viewerRole: 'fugitive',
    viewerId: me.id,
    self: {
      id: me.id,
      name: me.name,
      role: 'fugitive',
      nodeId: me.nodeId,
      tickets: {
        walk: me.tickets.walk,
        bus: me.tickets.bus,
        metro: me.tickets.metro,
        black: me.tickets.black,
        double: me.tickets.double,
      },
      pendingDoubleMove: Boolean(state.pendingDoubleMove),
      movesMade: me.movesMade,
      routeHistory: state.fugitiveHistory.map(h => ({
        round: h.round,
        step: h.step,
        nodeId: h.nodeId,
        transport: h.transport,
        isBlackTicket: Boolean(h.isBlackTicket),
      })),
    },
    abilities: {
      charges: { ...(state.abilities?.chargesByPlayer?.[me.id] || {}) },
      smokeScreenActive: Boolean(state.abilities?.smokeScreenActive),
      disguiseActive: Boolean(state.abilities?.disguiseActive),
      activeShortcut: Boolean(state.abilities?.activeShortcut),
    },
  };
}

/**
 * Dedicated strict ALLOWLIST serializer for read-only TV Displays.
 * Never spreads internal room, gameState, player, or ability objects.
 * Never exposes hidden Fugitive nodeId, coordinates, routeHistory (until ENDED),
 * Fugitive tickets, private ability flags, decoyClue metadata, tokens, accountIds, or socketIds.
 */
export function serializeForDisplay(room) {
  if (!room) return null;
  const gs = room.gameState;
  const players = [...room.players.values()].map(p => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    ready: Boolean(p.ready),
    online: Boolean(p.online),
    isHost: p.id === room.hostId,
  }));
  const chat = (room.chat || []).slice(-20).map(m => ({
    id: m.id,
    playerId: m.playerId,
    name: m.name,
    text: m.text,
    ts: m.ts,
  }));

  if (room.phase === 'WAITING' || !gs) {
    return {
      viewerRole: 'display',
      roomCode: room.code,
      phase: 'WAITING',
      mapVersion: null,
      round: 0,
      maxRounds: room.config?.maxRounds ?? 12,
      escapeUnlockRound: room.config?.escapeUnlockRound ?? 8,
      revealRounds: [...(room.config?.revealRounds || [])],
      turnDeadline: null,
      turnTimerSec: room.config?.turnTimerSec ?? 45,
      activePlayerId: null,
      activePlayerName: null,
      players,
      detectives: [],
      clues: [],
      lastRevealedFugitive: null,
      activeRoadblocks: [],
      reportedSighting: null,
      lastSurveillanceDistrict: null,
      abilityLog: [],
      chat,
    };
  }

  const activePlayerId = gs.phase === 'ACTIVE' ? gs.turnOrder[gs.turnIndex] : null;
  const activePlayer = activePlayerId ? gs.players.find(p => p.id === activePlayerId) : null;

  const out = {
    viewerRole: 'display',
    roomCode: room.code,
    phase: gs.phase,
    mapVersion: gs.mapVersion,
    round: gs.round,
    maxRounds: gs.config.maxRounds,
    escapeUnlockRound: gs.config.escapeUnlockRound,
    revealRounds: [...gs.config.revealRounds],
    turnDeadline: gs.phase === 'ACTIVE' ? (room.turnDeadline || null) : null,
    turnTimerSec: room.config?.turnTimerSec ?? gs.config.turnTimerSec,
    activePlayerId,
    activePlayerName: activePlayer ? activePlayer.name : null,
    players,
    detectives: gs.players
      .filter(p => p.role === 'detective')
      .map(d => ({
        id: d.id,
        name: d.name,
        avatar: d.avatar,
        nodeId: d.nodeId,
        movesMade: d.movesMade,
      })),
    clues: cloneClues(gs.clues),
    lastRevealedFugitive: lastRevealedPosition(gs),
    activeRoadblocks: (gs.abilities?.roadblocks || []).map(rb => ({
      edgeId: rb.edgeId,
      round: rb.round,
      expiresAtRound: rb.expiresAtRound,
    })),
    reportedSighting: gs.abilities?.decoyClue
      ? { nodeId: gs.abilities.decoyClue.nodeId, round: gs.abilities.decoyClue.round }
      : null,
    lastSurveillanceDistrict: gs.abilities?.lastSurveillanceDistrict
      ? {
          regionId: gs.abilities.lastSurveillanceDistrict.regionId,
          regionName: gs.abilities.lastSurveillanceDistrict.regionName,
          round: gs.abilities.lastSurveillanceDistrict.round,
        }
      : null,
    abilityLog: (gs.abilities?.log || []).map(e => ({
      round: e.round,
      abilityId: e.abilityId,
      actorName: e.actorName,
      message: e.message,
    })),
    chat,
  };

  if (gs.phase === 'ENDED') {
    out.result = {
      winnerRole: gs.winnerRole,
      endReason: gs.endReason,
      capturedByPlayerId: gs.capturedByPlayerId,
      captureNodeId: gs.captureNodeId,
      fugitiveRoute: gs.fugitiveHistory.map(h => ({
        round: h.round,
        step: h.step,
        nodeId: h.nodeId,
        transport: h.transport,
        isBlackTicket: Boolean(h.isBlackTicket),
      })),
    };
  }

  return out;
}
