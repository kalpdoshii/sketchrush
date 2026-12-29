/**
 * Unified Party Socket.IO Event Handlers (Phase 10).
 * Manages party lifecycle, roles (host/player/display), display pairing,
 * game selection, atomic game transitions, and scoped broadcasts.
 * Never exposes secrets, tokens, hashes, or internal socket IDs.
 */

import { randomUUID } from 'crypto';
import { cleanName, cleanRoomCode } from '../validation.js';
import { AVATAR_COUNT } from '../config.js';
import {
  PARTY_STATES,
  bumpPartyVersion,
  serializePartyForDisplay,
  serializePartyForParticipant,
  transitionPartyState,
} from './partyModel.js';
import { PARTY_DEFAULTS, verifyPartyToken } from './partyStore.js';
import {
  clearPartyDisplayFields,
  clearPartyPlayerFields,
  hasActiveChaseMembership,
  hasActivePartyMembership,
  hasActiveSketchRushMembership,
} from '../socketMembership.js';

const partyRoomCh = code => `party:room:${code}`;
const partyPrivCh = participantId => `party:priv:${participantId}`;
const partyDisplayCh = code => `party:display:${code}`;
const partyDisplayItemCh = displayId => `party:disp:${displayId}`;

function normalizeOpKey(prefix, rawKey) {
  if (typeof rawKey !== 'string') return null;
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 80) return null;
  return `${prefix}:${trimmed}`;
}

function sanitizeCompletionSummary(summary) {
  if (!summary || typeof summary !== 'object') return null;
  const out = {};
  if (typeof summary.winnerRole === 'string') out.winnerRole = summary.winnerRole.slice(0, 32);
  if (typeof summary.endReason === 'string') out.endReason = summary.endReason.slice(0, 64);
  if (Array.isArray(summary.winners)) {
    out.winners = summary.winners.slice(0, 5).map(w => ({
      name: String(w?.name || '').slice(0, 20),
      score: Number.isFinite(w?.score) ? w.score : 0,
    }));
  }
  return Object.keys(out).length > 0 ? out : null;
}

function emitPartyStateToAll(io, party, adapters) {
  if (!party) return;
  const adapter = party.activeSession ? adapters?.get(party.activeSession.gameId) : null;
  const gamePublic = adapter ? adapter.getPublicState(party.activeSession) : null;
  for (const participant of party.participants.values()) {
    const payload = serializePartyForParticipant(party, participant.id, gamePublic);
    if (payload) {
      io.to(partyPrivCh(participant.id)).emit('party:state', payload);
    }
  }
  const displayPayload = serializePartyForDisplay(party, gamePublic);
  if (displayPayload) {
    io.to(partyDisplayCh(party.code)).emit('party:display:state', displayPayload);
  }
}

function returnPartyToLobbyInternal({ io, party, adapters }) {
  if (!party || party.status === PARTY_STATES.CLOSED) {
    return { ok: false, error: 'Party is closed.' };
  }
  if (party.transitionLock) {
    return { ok: false, error: 'Another party transition is already in progress.' };
  }
  if (party.status !== PARTY_STATES.GAME_ACTIVE && party.status !== PARTY_STATES.RETURNING_TO_LOBBY) {
    return { ok: false, error: 'No active game to return from.' };
  }

  party.transitionLock = true;
  if (party.status === PARTY_STATES.GAME_ACTIVE) {
    const moving = transitionPartyState(party, PARTY_STATES.RETURNING_TO_LOBBY);
    if (!moving.ok) {
      party.transitionLock = false;
      return { ok: false, error: moving.error };
    }
  }

  const session = party.activeSession;
  try {
    if (session) {
      const adapter = adapters?.get(session.gameId);
      const res = adapter?.returnToLobby?.(party, session);
      if (res && res.ok === false) {
        throw new Error(res.error || 'Game cleanup failed.');
      }
    }
  } catch (err) {
    party.transitionLock = false;
    party.lastError = err?.message || 'Game cleanup incomplete. Host can retry returning to lobby.';
    bumpPartyVersion(party);
    emitPartyStateToAll(io, party, adapters);
    return { ok: false, retryable: true, status: party.status, error: party.lastError };
  }

  party.activeSession = null;
  party.lastError = null;
  transitionPartyState(party, PARTY_STATES.LOBBY);
  party.transitionLock = false;
  party.lastActivityAt = Date.now();

  io.to(partyRoomCh(party.code)).emit('party:returned', {
    code: party.code,
    stateVersion: party.stateVersion,
  });
  io.to(partyDisplayCh(party.code)).emit('party:returned', {
    code: party.code,
    stateVersion: party.stateVersion,
  });
  emitPartyStateToAll(io, party, adapters);
  return { ok: true, status: party.status, stateVersion: party.stateVersion };
}

/**
 * Server-authoritative game completion hook for both SketchRush and CHASE INDIA.
 * Safe no-op for standalone games or mismatched/already-completed sessions.
 */
export function completePartyGame({ io, partyStore, adapters, partyCode, gameId, roomCode, summary = null }) {
  if (!partyStore || !partyCode || !gameId || !roomCode) return { ok: false, ignored: true };
  const party = partyStore.getParty(partyCode);
  const session = party?.activeSession;
  if (
    !party ||
    party.status === PARTY_STATES.CLOSED ||
    !session ||
    session.gameId !== gameId ||
    session.roomCode !== roomCode
  ) {
    return { ok: false, ignored: true };
  }
  if (session.completed) {
    return { ok: true, duplicate: true, status: party.status };
  }

  session.completed = true;
  const safeSummary = sanitizeCompletionSummary(summary);
  party.lastCompletedResult = {
    gameId,
    roomCode,
    summary: safeSummary,
    completedAt: Date.now(),
  };
  bumpPartyVersion(party);

  try {
    const adapter = adapters?.get(gameId);
    adapter?.handleComplete?.(party, session, safeSummary);
  } catch {}

  io.to(partyRoomCh(party.code)).emit('party:game:completed', {
    code: party.code,
    gameId,
    roomCode,
    summary: safeSummary,
    stateVersion: party.stateVersion,
  });
  io.to(partyDisplayCh(party.code)).emit('party:game:completed', {
    code: party.code,
    gameId,
    roomCode,
    summary: safeSummary,
    stateVersion: party.stateVersion,
  });

  return returnPartyToLobbyInternal({ io, party, adapters });
}

export function registerPartyHandlers({
  io,
  socket,
  on,
  partyStore,
  adapters,
  roomStore = null,
  chaseRoomStore = null,
}) {
  function requireParticipant() {
    const code = socket.data?.partyCode;
    const pid = socket.data?.partyParticipantId;
    if (!code || !pid) return [null, null];
    if (socket.data?.partyRole === 'display') return [null, null];
    const party = partyStore.getParty(code);
    if (!party || party.status === PARTY_STATES.CLOSED) return [null, null];
    const participant = party.participants.get(pid);
    if (!participant) return [null, null];
    return [party, participant];
  }

  function requireHost() {
    const [party, participant] = requireParticipant();
    if (!party || !participant || participant.id !== party.hostId) return [null, null];
    return [party, participant];
  }

  function canStartNewParticipant(opts = {}) {
    if (hasActiveSketchRushMembership(socket, roomStore)) {
      return { ok: false, error: 'Leave your active SketchRush room before joining a party.' };
    }
    if (hasActiveChaseMembership(socket, chaseRoomStore)) {
      return { ok: false, error: 'Leave your active CHASE INDIA session before joining a party.' };
    }
    if (hasActivePartyMembership(socket, partyStore, opts)) {
      return { ok: false, error: 'You are already in a party. Leave your current party first.' };
    }
    return { ok: true };
  }

  function canStartDisplay(opts = {}) {
    if (hasActiveSketchRushMembership(socket, roomStore)) {
      return { ok: false, error: 'Leave your active SketchRush room before pairing a party display.' };
    }
    if (hasActiveChaseMembership(socket, chaseRoomStore)) {
      return { ok: false, error: 'Leave your active CHASE INDIA session before pairing a party display.' };
    }
    if (socket.data?.partyRole === 'player' || socket.data?.partyRole === 'host') {
      return { ok: false, error: 'Player connections cannot pair or join as a party display.' };
    }
    if (hasActivePartyMembership(socket, partyStore, opts)) {
      return { ok: false, error: 'This connection is already attached to another party session.' };
    }
    return { ok: true };
  }

  function joinSocketToParticipant(party, participant) {
    clearTimeout(participant.graceTimer);
    participant.graceTimer = null;
    participant.online = true;
    participant.disconnectedAt = null;
    socket.data ||= {};
    socket.data.partyRole = participant.id === party.hostId ? 'host' : 'player';
    socket.data.partyCode = party.code;
    socket.data.partyParticipantId = participant.id;
    socket.join([partyRoomCh(party.code), partyPrivCh(participant.id)]);
  }

  function leaveParticipantSocket(party, participant) {
    if (participant) socket.leave(partyPrivCh(participant.id));
    if (party) socket.leave(partyRoomCh(party.code));
    clearPartyPlayerFields(socket);
  }

  function joinSocketToDisplay(party, display) {
    display.online = true;
    socket.data ||= {};
    socket.data.partyRole = 'display';
    socket.data.partyDisplayCode = party.code;
    socket.data.partyDisplayId = display.id;
    socket.join([partyDisplayCh(party.code), partyDisplayItemCh(display.id)]);
  }

  function leaveDisplaySocket() {
    const code = socket.data?.partyDisplayCode;
    const dispId = socket.data?.partyDisplayId;
    if (code) socket.leave(partyDisplayCh(code));
    if (dispId) socket.leave(partyDisplayItemCh(dispId));
    clearPartyDisplayFields(socket);
  }

  function getActiveGamePublicState(party) {
    if (!party?.activeSession || !adapters) return null;
    const adapter = adapters.get(party.activeSession.gameId);
    return adapter ? adapter.getPublicState(party.activeSession) : null;
  }

  function emitPartyState(party) {
    emitPartyStateToAll(io, party, adapters);
  }

  function cleanupSession(session) {
    if (!session || !adapters) return;
    const adapter = adapters.get(session.gameId);
    adapter?.cleanup?.(session);
  }

  on('party:create', (data, ack) => {
    const eligible = canStartNewParticipant();
    if (!eligible.ok) return ack({ error: eligible.error });
    const name = cleanName(data.name);
    if (!name) return ack({ error: 'Enter your display name.' });
    const avatar = Number.isInteger(data.avatar) && data.avatar >= 0 && data.avatar < AVATAR_COUNT ? data.avatar : 0;
    const maxPlayersOverride = Number.isInteger(data.maxPlayers) ? data.maxPlayers : null;
    const accountId = socket.data?.accountId || null;

    const created = partyStore.createParty({ hostName: name, hostAvatar: avatar, hostAccountId: accountId, maxPlayersOverride });
    if (!created) return ack({ error: 'Party limit reached. Try again later.' });

    const { party, participant, sessionToken } = created;
    joinSocketToParticipant(party, participant);
    ack({ ok: true, partyId: party.id, code: party.code, participantId: participant.id, sessionToken, role: 'host' });
    emitPartyState(party);
  });

  on('party:join', (data, ack) => {
    const eligible = canStartNewParticipant();
    if (!eligible.ok) return ack({ error: eligible.error });
    const code = cleanRoomCode(data.code);
    const name = cleanName(data.name);
    if (!code) return ack({ error: 'Enter a valid 4-letter party code.' });
    if (!name) return ack({ error: 'Enter your display name.' });

    const party = partyStore.getParty(code);
    if (!party || party.status === PARTY_STATES.CLOSED) return ack({ error: 'Party not found.' });

    const avatar = Number.isInteger(data.avatar) && data.avatar >= 0 && data.avatar < AVATAR_COUNT
      ? data.avatar
      : party.participants.size % AVATAR_COUNT;
    const accountId = socket.data?.accountId || null;
    const added = partyStore.addParticipant(party, { name, avatar, accountId });
    if (added.error) return ack({ error: added.error });

    joinSocketToParticipant(party, added.participant);
    io.to(partyRoomCh(party.code)).emit('party:player:joined', {
      participantId: added.participant.id,
      name: added.participant.name,
      avatar: added.participant.avatar,
    });
    ack({
      ok: true,
      partyId: party.id,
      code: party.code,
      participantId: added.participant.id,
      sessionToken: added.sessionToken,
      role: 'player',
    });
    emitPartyState(party);
  });

  on('party:rejoin', (data, ack) => {
    const code = cleanRoomCode(data.code);
    const participantId = typeof data.participantId === 'string' ? data.participantId : '';
    const token = typeof data.sessionToken === 'string' ? data.sessionToken : '';
    const eligible = canStartNewParticipant({ allowPartyCode: code, allowParticipantId: participantId });
    if (!eligible.ok) return ack({ error: eligible.error });

    const party = code ? partyStore.getParty(code) : null;
    const participant = party?.participants.get(participantId);
    if (!party || party.status === PARTY_STATES.CLOSED || !participant || !verifyPartyToken(participant.tokenHash, token)) {
      return ack({ error: 'Party session expired or invalid.' });
    }
    joinSocketToParticipant(party, participant);
    ack({
      ok: true,
      partyId: party.id,
      code: party.code,
      participantId: participant.id,
      role: participant.id === party.hostId ? 'host' : 'player',
    });
    emitPartyState(party);
  });

  on('party:leave', (_, ack) => {
    const [party, participant] = requireParticipant();
    if (!party || !participant) return ack({ error: 'Not in a party.' });
    const code = party.code;
    leaveParticipantSocket(party, participant);
    const res = partyStore.removeParticipant(party, participant.id);
    if (res.closed) {
      cleanupSession(party.activeSession);
      io.to(partyDisplayCh(code)).emit('party:closed', { code, reason: 'empty' });
      io.in(partyDisplayCh(code)).socketsLeave(partyDisplayCh(code));
      return ack({ ok: true, closed: true });
    }
    io.to(partyRoomCh(code)).emit('party:player:left', { participantId: participant.id });
    if (res.hostChanged) {
      io.to(partyRoomCh(code)).emit('party:host:changed', { hostId: res.hostId });
    }
    ack({ ok: true, closed: false, hostId: res.hostId });
    emitPartyState(party);
  });

  on('party:close', (data, ack) => {
    const [party, host] = requireHost();
    if (!party || !host) return ack({ error: 'Only the party host can close the party.' });
    const opKey = normalizeOpKey('close', data.idempotencyKey);
    const cached = opKey ? partyStore.getProcessedOp(party, opKey) : null;
    if (cached) return ack({ ...cached, duplicate: true });
    const code = party.code;
    const res = { ok: true };
    if (opKey) partyStore.recordProcessedOp(party, opKey, res);
    io.to(partyRoomCh(code)).emit('party:closed', { code, reason: 'host_closed' });
    io.to(partyDisplayCh(code)).emit('party:closed', { code, reason: 'host_closed' });
    partyStore.closeParty(party, cleanupSession);
    leaveParticipantSocket(party, host);
    io.in(partyRoomCh(code)).socketsLeave(partyRoomCh(code));
    io.in(partyDisplayCh(code)).socketsLeave(partyDisplayCh(code));
    ack(res);
  });

  on('party:snapshot', (_, ack) => {
    if (socket.data?.partyRole === 'display') {
      const code = socket.data?.partyDisplayCode;
      const dispId = socket.data?.partyDisplayId;
      const party = code ? partyStore.getParty(code) : null;
      const display = party?.displays?.get(dispId);
      if (!party || party.status === PARTY_STATES.CLOSED || !display) {
        return ack({ error: 'Display session expired or revoked.' });
      }
      const snapshot = serializePartyForDisplay(party, getActiveGamePublicState(party));
      return ack({ ok: true, snapshot });
    }
    const [party, participant] = requireParticipant();
    if (!party || !participant) return ack({ error: 'Not in a party.' });
    const snapshot = serializePartyForParticipant(party, participant.id, getActiveGamePublicState(party));
    ack({ ok: true, snapshot });
  });

  on('party:games:list', (_, ack) => {
    ack({ ok: true, games: adapters ? adapters.list() : [] });
  });

  on('party:game:select', (data, ack) => {
    const [party, host] = requireHost();
    if (!party || !host) return ack({ error: 'Only the party host can select a game.' });
    if (party.status !== PARTY_STATES.LOBBY) {
      return ack({ error: 'Games can only be selected while the party is in the lobby.' });
    }
    const gameId = typeof data.gameId === 'string' ? data.gameId.trim().toLowerCase() : '';
    const adapter = adapters?.get(gameId);
    if (!adapter || !adapter.isAvailable()) {
      return ack({ error: 'Selected game is invalid or unavailable.' });
    }
    party.selectedGameId = adapter.id;
    party.lastActivityAt = Date.now();
    bumpPartyVersion(party);
    ack({ ok: true, selectedGameId: adapter.id, stateVersion: party.stateVersion });
    emitPartyState(party);
  });

  on('party:game:start', (data, ack) => {
    const [party, host] = requireHost();
    if (!party || !host) return ack({ error: 'Only the party host can start a game.' });
    const opKey = normalizeOpKey('start', data.idempotencyKey);
    const cached = opKey ? partyStore.getProcessedOp(party, opKey) : null;
    if (cached) return ack({ ...cached, duplicate: true });
    if (party.transitionLock || party.status !== PARTY_STATES.LOBBY) {
      return ack({ error: 'Party is not ready to start a game.' });
    }
    if (party.activeSession) {
      return ack({ error: 'A game session is already active in this party.' });
    }

    const gameId = typeof data.gameId === 'string' && data.gameId.trim()
      ? data.gameId.trim().toLowerCase()
      : party.selectedGameId;
    const adapter = adapters?.get(gameId);
    if (!adapter || !adapter.isAvailable()) {
      return ack({ error: 'Select a valid, available game before starting.' });
    }
    const can = adapter.canStart(party);
    if (!can.ok) return ack({ error: can.error });

    party.transitionLock = true;
    const handoffId = `ho-${randomUUID()}`;
    const starting = transitionPartyState(party, PARTY_STATES.STARTING_GAME);
    if (!starting.ok) {
      party.transitionLock = false;
      return ack({ error: starting.error });
    }

    let session = null;
    try {
      party.selectedGameId = adapter.id;
      session = adapter.createSession(party);
      session.handoffId = handoffId;
      session.handoffStatus = 'PENDING';
      session.completed = false;
      party.activeSession = session;
      party.lastError = null;
      const active = transitionPartyState(party, PARTY_STATES.GAME_ACTIVE);
      if (!active.ok) throw new Error(active.error);
      session.handoffStatus = 'COMPLETED';
      party.transitionLock = false;
      party.lastActivityAt = Date.now();
    } catch (err) {
      if (session) {
        session.handoffStatus = 'FAILED';
        try { adapter.cleanup(session); } catch {}
      }
      party.activeSession = null;
      party.lastError = err?.message || 'Failed to start game session.';
      if (party.status === PARTY_STATES.STARTING_GAME) {
        transitionPartyState(party, PARTY_STATES.LOBBY);
      }
      party.transitionLock = false;
      emitPartyState(party);
      return ack({ error: party.lastError, handoffId, handoffStatus: 'FAILED' });
    }

    const payload = {
      gameId: adapter.id,
      roomCode: session.roomCode || null,
      displayRoute: session.displayRoute || null,
      handoffId,
      handoffStatus: session.handoffStatus,
      stateVersion: party.stateVersion,
    };
    const ackResult = { ok: true, ...payload };
    if (opKey) partyStore.recordProcessedOp(party, opKey, ackResult);

    // Emit private per-participant handoff credentials strictly via unicast channel.
    if (session.handoffs instanceof Map) {
      for (const [participantId, handoff] of session.handoffs.entries()) {
        io.to(partyPrivCh(participantId)).emit('party:game:handoff', {
          handoffId,
          gameId: handoff.gameId,
          roomCode: handoff.roomCode,
          playerId: handoff.playerId,
          sessionToken: handoff.sessionToken,
          route: handoff.route,
        });
      }
    }
    // Public transition notification contains NO credentials or private player IDs.
    io.to(partyRoomCh(party.code)).emit('party:game:transition', payload);
    io.to(partyDisplayCh(party.code)).emit('party:game:transition', payload);
    ack(ackResult);
    emitPartyState(party);
  });

  on('party:controller:handoff', (_, ack) => {
    const [party, participant] = requireParticipant();
    if (!party || !participant) return ack({ error: 'Not in a party.' });
    if (party.status !== PARTY_STATES.GAME_ACTIVE || !party.activeSession) {
      return ack({ error: 'No active game session.' });
    }
    const handoff = party.activeSession.handoffs?.get(participant.id);
    if (!handoff) return ack({ error: 'No game seat assigned for this participant.' });
    ack({
      ok: true,
      handoffId: party.activeSession.handoffId || null,
      gameId: handoff.gameId,
      roomCode: handoff.roomCode,
      playerId: handoff.playerId,
      sessionToken: handoff.sessionToken,
      route: handoff.route,
    });
  });

  on('party:game:return', (data, ack) => {
    const [party, host] = requireHost();
    if (!party || !host) return ack({ error: 'Only the party host can return to the lobby.' });
    const opKey = normalizeOpKey('return', data.idempotencyKey);
    const cached = opKey ? partyStore.getProcessedOp(party, opKey) : null;
    if (cached) return ack({ ...cached, duplicate: true });
    const res = returnPartyToLobbyInternal({ io, party, adapters });
    if (res.ok && opKey) partyStore.recordProcessedOp(party, opKey, res);
    ack(res);
  });

  // ---- Shared Display Pairing ----
  on('party:display:pair:request', (data, ack) => {
    const eligible = canStartDisplay();
    if (!eligible.ok) return ack({ error: eligible.error });
    const code = cleanRoomCode(data.code);
    const party = code ? partyStore.getParty(code) : null;
    if (!party || party.status === PARTY_STATES.CLOSED) return ack({ error: 'Party not found.' });

    const created = partyStore.createPairingRequest(party, socket.id, expired => {
      io.to(expired.socketId).emit('party:display:pair:expired', { pairingCode: expired.pairingCode });
      emitPartyState(party);
    });
    if (created.error) return ack({ error: created.error });

    socket.data ||= {};
    socket.data.partyRole = 'display';
    socket.data.partyPendingPairCode = party.code;
    socket.emit('party:display:pair:pending', {
      code: party.code,
      pairingCode: created.pairingCode,
      expiresAt: created.expiresAt,
    });
    ack({ ok: true, code: party.code, pairingCode: created.pairingCode, expiresAt: created.expiresAt });
    emitPartyState(party);
  });

  on('party:display:pair:cancel', (_, ack) => {
    const code = socket.data?.partyPendingPairCode;
    const party = code ? partyStore.getParty(code) : null;
    if (party) {
      partyStore.cancelPairingRequest(party, socket.id);
      emitPartyState(party);
    }
    if (socket.data) {
      delete socket.data.partyPendingPairCode;
      if (socket.data.partyRole === 'display' && !socket.data.partyDisplayId && !socket.data.partyDisplayCode) {
        delete socket.data.partyRole;
      }
    }
    ack({ ok: true });
  });

  on('party:display:pair:approve', (data, ack) => {
    const [party, host] = requireHost();
    if (!party || !host) return ack({ error: 'Only the party host can approve displays.' });
    const opKey = normalizeOpKey('display_approve', data.idempotencyKey);
    const cached = opKey ? partyStore.getProcessedOp(party, opKey) : null;
    if (cached) return ack({ ...cached, duplicate: true });
    const pairingCode = typeof data.pairingCode === 'string' ? data.pairingCode.trim() : '';
    if (!pairingCode) return ack({ error: 'Missing pairing code.' });

    const approved = partyStore.approvePairingRequest(party, pairingCode);
    if (approved.error) return ack({ error: approved.error });

    const targetSocket = io.sockets.sockets.get(approved.socketId);
    if (!targetSocket) {
      partyStore.revokeDisplay(party, approved.displayId);
      emitPartyState(party);
      return ack({ error: 'Display disconnected before approval completed.' });
    }

    targetSocket.data ||= {};
    targetSocket.data.partyRole = 'display';
    targetSocket.data.partyDisplayCode = party.code;
    targetSocket.data.partyDisplayId = approved.displayId;
    delete targetSocket.data.partyPendingPairCode;
    targetSocket.join([partyDisplayCh(party.code), partyDisplayItemCh(approved.displayId)]);

    targetSocket.emit('party:display:pair:approved', {
      code: party.code,
      displayId: approved.displayId,
      displayToken: approved.displayToken,
      label: approved.label,
    });
    const displayPayload = serializePartyForDisplay(party, getActiveGamePublicState(party));
    if (displayPayload) targetSocket.emit('party:display:state', displayPayload);

    const res = { ok: true, displayId: approved.displayId, label: approved.label };
    if (opKey) partyStore.recordProcessedOp(party, opKey, res);
    ack(res);
    emitPartyState(party);
  });

  on('party:display:rejoin', (data, ack) => {
    const code = cleanRoomCode(data.code);
    const displayId = typeof data.displayId === 'string' ? data.displayId.trim() : '';
    const displayToken = typeof data.displayToken === 'string' ? data.displayToken : '';
    const eligible = canStartDisplay({ allowDisplayCode: code, allowDisplayId: displayId });
    if (!eligible.ok) return ack({ error: eligible.error });

    const party = code ? partyStore.getParty(code) : null;
    const display = partyStore.verifyDisplaySession(party, displayId, displayToken);
    if (!party || !display) return ack({ error: 'Display session expired or revoked.' });

    joinSocketToDisplay(party, display);
    const displayPayload = serializePartyForDisplay(party, getActiveGamePublicState(party));
    if (displayPayload) socket.emit('party:display:state', displayPayload);
    ack({ ok: true, code: party.code, displayId: display.id, label: display.label });
    emitPartyState(party);
  });

  on('party:display:revoke', (data, ack) => {
    const [party, host] = requireHost();
    if (!party || !host) return ack({ error: 'Only the party host can revoke displays.' });
    const opKey = normalizeOpKey('display_revoke', data.idempotencyKey);
    const cached = opKey ? partyStore.getProcessedOp(party, opKey) : null;
    if (cached) return ack({ ...cached, duplicate: true });
    const displayId = typeof data.displayId === 'string' ? data.displayId.trim() : '';
    if (!partyStore.revokeDisplay(party, displayId)) return ack({ error: 'Display not found.' });

    const res = { ok: true };
    if (opKey) partyStore.recordProcessedOp(party, opKey, res);
    io.to(partyDisplayItemCh(displayId)).emit('party:display:revoked', { reason: 'revoked_by_host' });
    io.in(partyDisplayItemCh(displayId)).socketsLeave([partyDisplayCh(party.code), partyDisplayItemCh(displayId)]);
    ack(res);
    emitPartyState(party);
  });

  socket.on('disconnect', async () => {
    // Disconnecting a display must NEVER destroy or alter the party or its participants.
    if (socket.data?.partyRole === 'display') {
      const pairCode = socket.data?.partyPendingPairCode;
      if (pairCode) {
        const pairParty = partyStore.getParty(pairCode);
        if (pairParty) {
          partyStore.cancelPairingRequest(pairParty, socket.id);
          emitPartyState(pairParty);
        }
      }
      const dispCode = socket.data?.partyDisplayCode;
      const dispId = socket.data?.partyDisplayId;
      if (dispCode && dispId) {
        const dispParty = partyStore.getParty(dispCode);
        const disp = dispParty?.displays.get(dispId);
        if (disp) {
          disp.online = false;
          emitPartyState(dispParty);
        }
      }
      leaveDisplaySocket();
      return;
    }

    try {
      const [party, participant] = requireParticipant();
      if (!party || !participant) return;
      const remaining = await io.in(partyPrivCh(participant.id)).fetchSockets();
      if (remaining.length > 0) return;
      participant.online = false;
      participant.disconnectedAt = Date.now();
      clearTimeout(participant.graceTimer);
      const graceMs = Number.isInteger(partyStore.hostGraceMs) && partyStore.hostGraceMs > 0
        ? partyStore.hostGraceMs
        : PARTY_DEFAULTS.HOST_GRACE_MS;
      participant.graceTimer = setTimeout(() => {
        if (!participant.online && partyStore.getParty(party.code) === party) {
          const prevHostId = party.hostId;
          if (party.status === PARTY_STATES.LOBBY) {
            const res = partyStore.removeParticipant(party, participant.id);
            if (res.closed) {
              cleanupSession(party.activeSession);
            } else {
              if (res.hostChanged) io.to(partyRoomCh(party.code)).emit('party:host:changed', { hostId: res.hostId });
              emitPartyState(party);
            }
          } else if (prevHostId === participant.id) {
            const nextHostId = partyStore.transferHostIfNeeded(party, participant.id);
            if (nextHostId !== prevHostId) {
              io.to(partyRoomCh(party.code)).emit('party:host:changed', { hostId: nextHostId });
            }
            emitPartyState(party);
          }
        }
      }, graceMs);
      participant.graceTimer.unref?.();
      bumpPartyVersion(party);
      emitPartyState(party);
    } catch {}
  });
}
