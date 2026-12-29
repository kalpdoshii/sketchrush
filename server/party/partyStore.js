/**
 * Shared Party Lifecycle Store (Phase 10).
 * Synchronous in-memory store with bounded capacity, collision-safe join codes,
 * hashed participant/display credentials (timingSafeEqual), host transfer,
 * and abandoned-party idle cleanup.
 */

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { PARTY_STATES, bumpPartyVersion, transitionPartyState } from './partyModel.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // excludes I, O
const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const PARTY_DEFAULTS = Object.freeze({
  MAX_PARTIES: 200,
  MAX_PLAYERS: 10,
  MAX_DISPLAYS: 3,
  IDLE_MINUTES: 20,
  PAIRING_TTL_MS: 2 * 60 * 1000,
  HOST_GRACE_MS: 90 * 1000,
  MAX_PROCESSED_OPS: 100,
});

export function hashPartyToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function generatePartyToken() {
  return randomBytes(32).toString('base64url');
}

export function verifyPartyToken(storedHashHex, candidateToken) {
  if (typeof storedHashHex !== 'string' || typeof candidateToken !== 'string' || !candidateToken) return false;
  try {
    const candidateHash = hashPartyToken(candidateToken);
    const a = Buffer.from(storedHashHex, 'hex');
    const b = Buffer.from(candidateHash, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function createPartyStore({
  maxParties = PARTY_DEFAULTS.MAX_PARTIES,
  maxPlayers = PARTY_DEFAULTS.MAX_PLAYERS,
  maxDisplays = PARTY_DEFAULTS.MAX_DISPLAYS,
  idleMinutes = PARTY_DEFAULTS.IDLE_MINUTES,
  pairingTtlMs = PARTY_DEFAULTS.PAIRING_TTL_MS,
  hostGraceMs = PARTY_DEFAULTS.HOST_GRACE_MS,
  maxProcessedOps = PARTY_DEFAULTS.MAX_PROCESSED_OPS,
  now = () => Date.now(),
} = {}) {
  const parties = new Map(); // code -> party

  function generateCode() {
    if (parties.size >= maxParties) return null;
    for (let attempt = 0; attempt < 200; attempt++) {
      const code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
      if (!parties.has(code)) return code;
    }
    return null;
  }

  function generatePairingCode(party) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const code = Array.from({ length: 6 }, () => PAIR_ALPHABET[randomInt(PAIR_ALPHABET.length)]).join('');
      if (!party.pendingPairings.has(code)) return code;
    }
    return null;
  }

  function clearPartyTimers(party) {
    if (!party) return;
    for (const p of party.participants.values()) {
      clearTimeout(p.graceTimer);
      p.graceTimer = null;
    }
    for (const pending of party.pendingPairings.values()) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
  }

  function createParty({ hostName, hostAvatar = 0, hostAccountId = null, maxPlayersOverride = null } = {}) {
    if (parties.size >= maxParties) return null;
    const code = generateCode();
    if (!code) return null;

    const ts = now();
    const limit = Number.isInteger(maxPlayersOverride) && maxPlayersOverride >= 2 && maxPlayersOverride <= maxPlayers
      ? maxPlayersOverride
      : maxPlayers;
    const sessionToken = generatePartyToken();
    const host = {
      id: `pp-${randomUUID()}`,
      name: String(hostName || 'Host').slice(0, 20),
      avatar: Number.isInteger(hostAvatar) ? hostAvatar : 0,
      accountId: hostAccountId || null,
      ready: true,
      online: true,
      disconnectedAt: null,
      graceTimer: null,
      tokenHash: hashPartyToken(sessionToken),
      joinedAt: ts,
    };

    const party = {
      id: `party-${randomUUID()}`,
      code,
      stateVersion: 1,
      status: PARTY_STATES.CREATING,
      hostId: host.id,
      maxPlayers: limit,
      maxDisplays,
      participants: new Map([[host.id, host]]),
      displays: new Map(),
      pendingPairings: new Map(),
      selectedGameId: null,
      activeSession: null,
      lastCompletedResult: null,
      lastError: null,
      processedOps: new Map(),
      transitionLock: false,
      idle: 0,
      createdAt: ts,
      updatedAt: ts,
      lastActivityAt: ts,
    };

    const moved = transitionPartyState(party, PARTY_STATES.LOBBY);
    if (!moved.ok) return null;
    parties.set(code, party);
    return { party, participant: host, sessionToken };
  }

  function getParty(code) {
    return typeof code === 'string' ? parties.get(code.toUpperCase()) || null : null;
  }

  function addParticipant(party, { name, avatar = 0, accountId = null, participantId = null } = {}) {
    if (!party || party.status === PARTY_STATES.CLOSED) {
      return { error: 'Party is not available.' };
    }
    if (party.participants.size >= party.maxPlayers) {
      return { error: 'Party is full.' };
    }
    if (participantId && party.participants.has(participantId)) {
      return { error: 'Participant is already in this party.' };
    }
    if (accountId && [...party.participants.values()].some(p => p.accountId && p.accountId === accountId)) {
      return { error: 'Your account is already in this party.' };
    }

    const sessionToken = generatePartyToken();
    const participant = {
      id: participantId || `pp-${randomUUID()}`,
      name: String(name || 'Player').slice(0, 20),
      avatar: Number.isInteger(avatar) ? avatar : party.participants.size % 24,
      accountId: accountId || null,
      ready: false,
      online: true,
      disconnectedAt: null,
      graceTimer: null,
      tokenHash: hashPartyToken(sessionToken),
      joinedAt: now(),
    };
    party.participants.set(participant.id, participant);
    party.lastActivityAt = now();
    bumpPartyVersion(party);
    return { ok: true, participant, sessionToken };
  }

  function transferHostIfNeeded(party, departedId = null) {
    if (!party) return null;
    if (departedId && party.hostId !== departedId) return party.hostId;
    if (party.participants.size === 0) {
      party.hostId = null;
      return null;
    }
    const next = [...party.participants.values()].find(p => p.online) || [...party.participants.values()][0];
    party.hostId = next ? next.id : null;
    bumpPartyVersion(party);
    return party.hostId;
  }

  function removeParticipant(party, participantId) {
    if (!party) return { ok: false, error: 'Party not found.' };
    const participant = party.participants.get(participantId);
    if (!participant) return { ok: false, error: 'Participant not found.' };

    clearTimeout(participant.graceTimer);
    participant.graceTimer = null;
    party.participants.delete(participantId);
    party.lastActivityAt = now();
    bumpPartyVersion(party);

    const prevHostId = party.hostId;
    const nextHostId = transferHostIfNeeded(party, participantId);
    const closed = party.participants.size === 0;
    if (closed) {
      closeParty(party);
    }
    return {
      ok: true,
      removed: participant,
      hostChanged: prevHostId !== nextHostId,
      hostId: nextHostId,
      closed,
    };
  }

  function closeParty(party, onCleanup = null) {
    if (!party) return false;
    clearPartyTimers(party);
    if (onCleanup && party.activeSession) {
      try { onCleanup(party.activeSession); } catch {}
    }
    party.activeSession = null;
    party.transitionLock = false;
    party.displays.clear();
    party.pendingPairings.clear();
    if (party.status !== PARTY_STATES.CLOSED) {
      transitionPartyState(party, PARTY_STATES.CLOSED);
    }
    return parties.delete(party.code);
  }

  function createPairingRequest(party, socketId, onExpire = null) {
    if (!party || party.status === PARTY_STATES.CLOSED) return { error: 'Party not found.' };
    if (party.displays.size >= maxDisplays) return { error: `Maximum ${maxDisplays} displays per party reached.` };
    cancelPairingRequest(party, socketId);
    const pairingCode = generatePairingCode(party);
    if (!pairingCode) return { error: 'Could not generate pairing code.' };

    const ts = now();
    const record = {
      pairingCode,
      partyCode: party.code,
      socketId,
      createdAt: ts,
      expiresAt: ts + pairingTtlMs,
      used: false,
      timer: null,
    };
    record.timer = setTimeout(() => {
      if (!record.used && party.pendingPairings.get(pairingCode) === record) {
        party.pendingPairings.delete(pairingCode);
        if (onExpire) onExpire(record);
      }
    }, pairingTtlMs);
    record.timer.unref?.();
    party.pendingPairings.set(pairingCode, record);
    return { ok: true, pairingCode, expiresAt: record.expiresAt };
  }

  function cancelPairingRequest(party, socketId) {
    if (!party) return false;
    let removed = false;
    for (const [code, rec] of party.pendingPairings.entries()) {
      if (rec.socketId === socketId) {
        clearTimeout(rec.timer);
        party.pendingPairings.delete(code);
        removed = true;
      }
    }
    return removed;
  }

  function approvePairingRequest(party, pairingCode) {
    if (!party || party.status === PARTY_STATES.CLOSED) return { error: 'Party not found.' };
    const code = typeof pairingCode === 'string' ? pairingCode.trim().toUpperCase() : '';
    const rec = party.pendingPairings.get(code);
    if (!rec || rec.used || rec.expiresAt <= now()) {
      if (rec) {
        clearTimeout(rec.timer);
        party.pendingPairings.delete(code);
      }
      return { error: 'Invalid or expired pairing code.' };
    }
    if (party.displays.size >= maxDisplays) {
      return { error: `Maximum ${maxDisplays} displays per party reached.` };
    }

    rec.used = true;
    clearTimeout(rec.timer);
    party.pendingPairings.delete(code);

    const displayToken = generatePartyToken();
    const displayId = `pd-${randomUUID()}`;
    const display = {
      id: displayId,
      partyCode: party.code,
      label: `Display ${party.displays.size + 1}`,
      tokenHash: hashPartyToken(displayToken),
      online: true,
      createdAt: now(),
    };
    party.displays.set(displayId, display);
    party.lastActivityAt = now();
    bumpPartyVersion(party);
    return { ok: true, displayId, displayToken, label: display.label, socketId: rec.socketId };
  }

  function verifyDisplaySession(party, displayId, displayToken) {
    if (!party || party.status === PARTY_STATES.CLOSED) return null;
    const disp = party.displays.get(displayId);
    if (!disp) return null;
    return verifyPartyToken(disp.tokenHash, displayToken) ? disp : null;
  }

  function revokeDisplay(party, displayId) {
    if (!party) return false;
    const deleted = party.displays.delete(displayId);
    if (deleted) bumpPartyVersion(party);
    return deleted;
  }

  function revokeAllDisplays(party) {
    if (!party) return;
    if (party.displays.size > 0) {
      party.displays.clear();
      bumpPartyVersion(party);
    }
  }

  function getProcessedOp(party, opKey) {
    if (!party || typeof opKey !== 'string' || !opKey) return null;
    return party.processedOps?.get(opKey) || null;
  }

  function recordProcessedOp(party, opKey, result) {
    if (!party || typeof opKey !== 'string' || !opKey) return;
    party.processedOps ||= new Map();
    if (party.processedOps.size >= maxProcessedOps && !party.processedOps.has(opKey)) {
      const oldestKey = party.processedOps.keys().next().value;
      if (oldestKey !== undefined) party.processedOps.delete(oldestKey);
    }
    party.processedOps.set(opKey, result);
  }

  function startIdleCleanup(onCleanup = null) {
    const timer = setInterval(() => {
      const cutoff = now() - idleMinutes * 60 * 1000;
      for (const party of [...parties.values()]) {
        const hasOnline = [...party.participants.values()].some(p => p.online);
        if (!hasOnline && party.lastActivityAt <= cutoff) {
          closeParty(party, onCleanup);
        }
      }
    }, 60000);
    timer.unref?.();
    return timer;
  }

  return {
    parties,
    maxParties,
    maxPlayers,
    maxDisplays,
    hostGraceMs,
    createParty,
    getParty,
    addParticipant,
    removeParticipant,
    transferHostIfNeeded,
    closeParty,
    createPairingRequest,
    cancelPairingRequest,
    approvePairingRequest,
    verifyDisplaySession,
    revokeDisplay,
    revokeAllDisplays,
    getProcessedOp,
    recordProcessedOp,
    startIdleCleanup,
    size: () => parties.size,
  };
}
