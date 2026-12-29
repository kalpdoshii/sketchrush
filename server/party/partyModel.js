/**
 * Unified Party Domain Model (Phase 10).
 * Defines explicit lifecycle states, validated transitions, role constants,
 * and strict allowlist serializers (never exposes secrets or internal socket IDs).
 */

export const PARTY_STATES = Object.freeze({
  CREATING: 'CREATING',
  LOBBY: 'LOBBY',
  STARTING_GAME: 'STARTING_GAME',
  GAME_ACTIVE: 'GAME_ACTIVE',
  RETURNING_TO_LOBBY: 'RETURNING_TO_LOBBY',
  CLOSED: 'CLOSED',
});

export const PARTY_ROLES = Object.freeze({
  HOST: 'host',
  PLAYER: 'player',
  DISPLAY: 'display',
});

export const ALLOWED_PARTY_TRANSITIONS = Object.freeze({
  [PARTY_STATES.CREATING]: new Set([PARTY_STATES.LOBBY, PARTY_STATES.CLOSED]),
  [PARTY_STATES.LOBBY]: new Set([PARTY_STATES.STARTING_GAME, PARTY_STATES.CLOSED]),
  [PARTY_STATES.STARTING_GAME]: new Set([PARTY_STATES.GAME_ACTIVE, PARTY_STATES.LOBBY, PARTY_STATES.CLOSED]),
  [PARTY_STATES.GAME_ACTIVE]: new Set([PARTY_STATES.RETURNING_TO_LOBBY, PARTY_STATES.CLOSED]),
  [PARTY_STATES.RETURNING_TO_LOBBY]: new Set([PARTY_STATES.LOBBY, PARTY_STATES.CLOSED]),
  [PARTY_STATES.CLOSED]: new Set(),
});

export function canTransitionPartyState(fromState, toState) {
  const allowed = ALLOWED_PARTY_TRANSITIONS[fromState];
  return Boolean(allowed && allowed.has(toState));
}

export function bumpPartyVersion(party) {
  if (!party) return 0;
  party.stateVersion = (Number.isInteger(party.stateVersion) ? party.stateVersion : 0) + 1;
  party.updatedAt = Date.now();
  return party.stateVersion;
}

export function transitionPartyState(party, nextState) {
  if (!party) return { ok: false, error: 'Party not found.' };
  if (!canTransitionPartyState(party.status, nextState)) {
    return { ok: false, error: `Invalid party transition: ${party.status} -> ${nextState}.` };
  }
  party.status = nextState;
  bumpPartyVersion(party);
  return { ok: true, status: nextState, stateVersion: party.stateVersion };
}

function serializeParticipantPublic(participant, hostId) {
  return {
    id: participant.id,
    name: participant.name,
    avatar: participant.avatar,
    ready: Boolean(participant.ready),
    online: Boolean(participant.online),
    role: participant.id === hostId ? PARTY_ROLES.HOST : PARTY_ROLES.PLAYER,
    isHost: participant.id === hostId,
  };
}

function serializeDisplaySummary(party) {
  const active = [...party.displays.values()].map(d => ({
    id: d.id,
    label: d.label,
    online: Boolean(d.online),
    createdAt: d.createdAt,
  }));
  const pending = [...party.pendingPairings.values()]
    .filter(p => !p.used)
    .map(p => ({
      pairingCode: p.pairingCode,
      expiresAt: p.expiresAt,
    }));
  return { active, pending, maxDisplays: party.maxDisplays };
}

/**
 * Public-safe projection for a specific participant (never exposes tokens, hashes, or socket IDs).
 */
export function serializePartyForParticipant(party, participantId, gamePublicState = null) {
  if (!party) return null;
  const isHost = participantId === party.hostId;
  const out = {
    partyId: party.id,
    code: party.code,
    stateVersion: Number.isInteger(party.stateVersion) ? party.stateVersion : 1,
    status: party.status,
    hostId: party.hostId,
    viewerId: participantId,
    viewerRole: isHost ? PARTY_ROLES.HOST : PARTY_ROLES.PLAYER,
    maxPlayers: party.maxPlayers,
    selectedGameId: party.selectedGameId || null,
    lastCompletedResult: party.lastCompletedResult || null,
    lastError: party.lastError || null,
    activeGame: party.activeSession
      ? {
          gameId: party.activeSession.gameId,
          roomCode: party.activeSession.roomCode || null,
          displayRoute: party.activeSession.displayRoute || null,
          handoffId: party.activeSession.handoffId || null,
          handoffStatus: party.activeSession.handoffStatus || null,
          completed: Boolean(party.activeSession.completed),
          startedAt: party.activeSession.startedAt,
          publicState: gamePublicState || null,
        }
      : null,
    participants: [...party.participants.values()].map(p => serializeParticipantPublic(p, party.hostId)),
    displayCount: party.displays.size,
    createdAt: party.createdAt,
    updatedAt: party.updatedAt,
  };
  if (isHost) {
    out.displays = serializeDisplaySummary(party);
  }
  return out;
}

/**
 * Public-safe projection for an authorized shared TV/computer display.
 * Strictly excludes participant credentials, pending pairing codes, and private game state.
 */
export function serializePartyForDisplay(party, gamePublicState = null) {
  if (!party) return null;
  return {
    partyId: party.id,
    code: party.code,
    stateVersion: Number.isInteger(party.stateVersion) ? party.stateVersion : 1,
    status: party.status,
    hostId: party.hostId,
    viewerRole: PARTY_ROLES.DISPLAY,
    maxPlayers: party.maxPlayers,
    selectedGameId: party.selectedGameId || null,
    lastCompletedResult: party.lastCompletedResult || null,
    activeGame: party.activeSession
      ? {
          gameId: party.activeSession.gameId,
          roomCode: party.activeSession.roomCode || null,
          displayRoute: party.activeSession.displayRoute || null,
          handoffId: party.activeSession.handoffId || null,
          handoffStatus: party.activeSession.handoffStatus || null,
          completed: Boolean(party.activeSession.completed),
          startedAt: party.activeSession.startedAt,
          publicState: gamePublicState || null,
        }
      : null,
    participants: [...party.participants.values()].map(p => serializeParticipantPublic(p, party.hostId)),
    createdAt: party.createdAt,
    updatedAt: party.updatedAt,
  };
}
