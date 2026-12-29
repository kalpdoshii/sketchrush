/**
 * Shared cross-game socket membership inspection & cleanup helpers.
 * Never overwrites `socket.data` wholesale; preserves `accountId`, `sessionHash`,
 * and any unrelated fields owned by other modules.
 */

const SR_CODE_RE = /^[A-Z]{4}$/;
const SR_TV_RE = /^([A-Z]{4}):tv$/;
const SR_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function clearSketchRushFields(socket) {
  if (!socket?.data) return;
  delete socket.data.code;
  delete socket.data.id;
  delete socket.data.isTv;
}

export function clearChasePlayerFields(socket) {
  if (!socket?.data) return;
  if (socket.data.chaseRole === 'player') delete socket.data.chaseRole;
  delete socket.data.chaseCode;
  delete socket.data.chasePlayerId;
}

export function clearChaseDisplayFields(socket) {
  if (!socket?.data) return;
  if (socket.data.chaseRole === 'display') delete socket.data.chaseRole;
  delete socket.data.chaseDisplayCode;
  delete socket.data.chaseDisplayId;
  delete socket.data.chasePendingPairCode;
}

export function clearPartyPlayerFields(socket) {
  if (!socket?.data) return;
  if (socket.data.partyRole === 'player' || socket.data.partyRole === 'host') {
    delete socket.data.partyRole;
  }
  delete socket.data.partyCode;
  delete socket.data.partyParticipantId;
}

export function clearPartyDisplayFields(socket) {
  if (!socket?.data) return;
  if (socket.data.partyRole === 'display') delete socket.data.partyRole;
  delete socket.data.partyDisplayCode;
  delete socket.data.partyDisplayId;
  delete socket.data.partyPendingPairCode;
}

function getRoomsSet(socket) {
  return socket?.rooms instanceof Set ? socket.rooms : null;
}

/**
 * Checks whether `socket` currently holds any live SketchRush player, spectator,
 * or TV membership (checking both `socket.data` and actual Socket.IO room subscriptions).
 * Cleans up purely stale SketchRush metadata/subscriptions whose rooms or seats no longer exist.
 */
export function hasActiveSketchRushMembership(
  socket,
  roomStore,
  { allowCode = null, allowPlayerId = null, allowTvCode = null } = {}
) {
  if (!roomStore) return false;
  const data = socket?.data || {};
  const rooms = getRoomsSet(socket);

  // 1. Check metadata-referenced room membership
  if (data.code) {
    const room = roomStore.getRoom(data.code);
    if (!room) {
      if (rooms) {
        if (rooms.has(data.code)) socket.leave(data.code);
        if (rooms.has(`${data.code}:tv`)) socket.leave(`${data.code}:tv`);
        if (data.id && rooms.has(data.id)) socket.leave(data.id);
      }
      clearSketchRushFields(socket);
    } else if (data.isTv) {
      if (allowTvCode && data.code === allowTvCode) {
        // Legitimate same-room TV reopening
      } else {
        return true;
      }
    } else if (data.id) {
      const livePlayer = room.players?.has(data.id);
      const liveSpectator = room.spectators?.has(data.id);
      if (livePlayer || liveSpectator) {
        if (allowCode && allowPlayerId && data.code === allowCode && data.id === allowPlayerId) {
          // Legitimate same-room player reconnect
        } else {
          return true;
        }
      } else {
        // Stale player/spectator ID pointing to a removed seat
        if (rooms?.has(data.id)) socket.leave(data.id);
        if (rooms?.has(data.code) && !(allowTvCode && data.code === allowTvCode)) {
          socket.leave(data.code);
        }
        clearSketchRushFields(socket);
      }
    } else {
      // TV socket created by tv:open before isTv flag existed (or bare room code)
      const isSubscribedTv = Boolean(rooms?.has(`${data.code}:tv`));
      if (isSubscribedTv) {
        if (!(allowTvCode && data.code === allowTvCode)) {
          return true;
        }
      } else if (rooms?.has(data.code)) {
        if (!(allowTvCode && data.code === allowTvCode)) {
          return true;
        }
      } else {
        clearSketchRushFields(socket);
      }
    }
  }

  // 2. Check actual Socket.IO room subscriptions for SketchRush channels
  if (rooms) {
    for (const roomName of [...rooms]) {
      if (roomName === socket.id) continue;
      if (roomName.startsWith('chase:')) continue;
      if (roomName.startsWith('party:')) continue;

      const tvMatch = roomName.match(SR_TV_RE);
      if (tvMatch) {
        const tvCode = tvMatch[1];
        const room = roomStore.getRoom(tvCode);
        if (!room) {
          socket.leave(roomName);
          continue;
        }
        if (allowTvCode && tvCode === allowTvCode) continue;
        return true;
      }

      if (SR_CODE_RE.test(roomName)) {
        const room = roomStore.getRoom(roomName);
        if (!room) {
          socket.leave(roomName);
          continue;
        }
        if (allowTvCode && roomName === allowTvCode) continue;
        if (allowCode && allowPlayerId && roomName === allowCode && (room.players?.has(allowPlayerId) || room.spectators?.has(allowPlayerId))) {
          continue;
        }
        return true;
      }

      if (SR_UUID_RE.test(roomName)) {
        // Check if this UUID private channel still belongs to any live SketchRush player or spectator.
        let liveOwnerRoom = null;
        if (roomStore.rooms instanceof Map) {
          for (const candidate of roomStore.rooms.values()) {
            if (candidate.players?.has(roomName) || candidate.spectators?.has(roomName)) {
              liveOwnerRoom = candidate;
              break;
            }
          }
        }
        if (!liveOwnerRoom) {
          socket.leave(roomName);
          continue;
        }
        if (allowCode && allowPlayerId && liveOwnerRoom.code === allowCode && roomName === allowPlayerId) {
          continue;
        }
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks whether `socket` currently holds any live CHASE INDIA player, display,
 * or pending-pairing membership (checking both `socket.data` and actual Socket.IO
 * `chase:*` room subscriptions). Cleans up purely stale CHASE metadata/subscriptions.
 */
export function hasActiveChaseMembership(
  socket,
  chaseRoomStore,
  { allowPlayerCode = null, allowPlayerId = null, allowDisplayCode = null, allowDisplayId = null } = {}
) {
  if (!chaseRoomStore) return false;
  const data = socket?.data || {};
  const rooms = getRoomsSet(socket);

  // 1. Check metadata: pending pairing
  if (data.chasePendingPairCode) {
    const pairRoom = chaseRoomStore.getRoom(data.chasePendingPairCode);
    const hasPending = Boolean(
      pairRoom?.pendingPairings &&
      [...pairRoom.pendingPairings.values()].some(p => !p.used && p.socketId === socket.id)
    );
    if (hasPending) return true;
    delete socket.data.chasePendingPairCode;
    if (socket.data.chaseRole === 'display' && !socket.data.chaseDisplayId) {
      delete socket.data.chaseRole;
    }
  }

  // 2. Check metadata: authorized display session
  if (data.chaseDisplayCode || data.chaseDisplayId) {
    const dispRoom = data.chaseDisplayCode ? chaseRoomStore.getRoom(data.chaseDisplayCode) : null;
    const liveDisp = Boolean(dispRoom && data.chaseDisplayId && dispRoom.displays?.has(data.chaseDisplayId));
    if (liveDisp) {
      if (!(allowDisplayCode && allowDisplayId && data.chaseDisplayCode === allowDisplayCode && data.chaseDisplayId === allowDisplayId)) {
        return true;
      }
    } else {
      if (rooms && data.chaseDisplayCode) socket.leave(`chase:display:${data.chaseDisplayCode}`);
      if (rooms && data.chaseDisplayId) socket.leave(`chase:disp:${data.chaseDisplayId}`);
      clearChaseDisplayFields(socket);
    }
  }

  // 3. Check metadata: player seat
  if (data.chaseCode || data.chasePlayerId) {
    const room = data.chaseCode ? chaseRoomStore.getRoom(data.chaseCode) : null;
    const livePlayer = Boolean(room && data.chasePlayerId && room.players?.has(data.chasePlayerId));
    if (livePlayer) {
      if (!(allowPlayerCode && allowPlayerId && data.chaseCode === allowPlayerCode && data.chasePlayerId === allowPlayerId)) {
        return true;
      }
    } else {
      if (rooms && data.chaseCode) socket.leave(`chase:room:${data.chaseCode}`);
      if (rooms && data.chasePlayerId) socket.leave(`chase:priv:${data.chasePlayerId}`);
      clearChasePlayerFields(socket);
    }
  }

  // 4. Check actual Socket.IO `chase:*` room subscriptions
  if (rooms) {
    for (const roomName of [...rooms]) {
      if (!roomName.startsWith('chase:')) continue;
      if (roomName.startsWith('chase:room:')) {
        const code = roomName.slice('chase:room:'.length);
        const room = chaseRoomStore.getRoom(code);
        if (!room) { socket.leave(roomName); continue; }
        if (allowPlayerCode && code === allowPlayerCode) continue;
        return true;
      }
      if (roomName.startsWith('chase:priv:')) {
        const pid = roomName.slice('chase:priv:'.length);
        const room = data.chaseCode ? chaseRoomStore.getRoom(data.chaseCode) : null;
        if (!room || !room.players?.has(pid)) { socket.leave(roomName); continue; }
        if (allowPlayerId && pid === allowPlayerId) continue;
        return true;
      }
      if (roomName.startsWith('chase:display:')) {
        const code = roomName.slice('chase:display:'.length);
        const room = chaseRoomStore.getRoom(code);
        if (!room) { socket.leave(roomName); continue; }
        if (allowDisplayCode && code === allowDisplayCode) continue;
        return true;
      }
      if (roomName.startsWith('chase:disp:')) {
        const did = roomName.slice('chase:disp:'.length);
        const room = data.chaseDisplayCode ? chaseRoomStore.getRoom(data.chaseDisplayCode) : null;
        if (!room || !room.displays?.has(did)) { socket.leave(roomName); continue; }
        if (allowDisplayId && did === allowDisplayId) continue;
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks whether `socket` currently holds any live Unified Party player, host,
 * display, or pending-pairing membership (inspecting both `socket.data` and
 * actual Socket.IO `party:*` room subscriptions). Cleans purely stale entries.
 */
export function hasActivePartyMembership(
  socket,
  partyStore,
  { allowPartyCode = null, allowParticipantId = null, allowDisplayCode = null, allowDisplayId = null } = {}
) {
  if (!partyStore) return false;
  const data = socket?.data || {};
  const rooms = getRoomsSet(socket);

  // 1. Pending display pairing
  if (data.partyPendingPairCode) {
    const pairParty = partyStore.getParty(data.partyPendingPairCode);
    const hasPending = Boolean(
      pairParty?.pendingPairings &&
      [...pairParty.pendingPairings.values()].some(p => !p.used && p.socketId === socket.id)
    );
    if (hasPending) return true;
    delete socket.data.partyPendingPairCode;
    if (socket.data.partyRole === 'display' && !socket.data.partyDisplayId) {
      delete socket.data.partyRole;
    }
  }

  // 2. Authorized display session
  if (data.partyDisplayCode || data.partyDisplayId) {
    const dispParty = data.partyDisplayCode ? partyStore.getParty(data.partyDisplayCode) : null;
    const liveDisp = Boolean(dispParty && data.partyDisplayId && dispParty.displays?.has(data.partyDisplayId));
    if (liveDisp) {
      if (!(allowDisplayCode && allowDisplayId && data.partyDisplayCode === allowDisplayCode && data.partyDisplayId === allowDisplayId)) {
        return true;
      }
    } else {
      if (rooms && data.partyDisplayCode) socket.leave(`party:display:${data.partyDisplayCode}`);
      if (rooms && data.partyDisplayId) socket.leave(`party:disp:${data.partyDisplayId}`);
      clearPartyDisplayFields(socket);
    }
  }

  // 3. Participant / host seat
  if (data.partyCode || data.partyParticipantId) {
    const party = data.partyCode ? partyStore.getParty(data.partyCode) : null;
    const liveParticipant = Boolean(party && data.partyParticipantId && party.participants?.has(data.partyParticipantId));
    if (liveParticipant) {
      if (!(allowPartyCode && allowParticipantId && data.partyCode === allowPartyCode && data.partyParticipantId === allowParticipantId)) {
        return true;
      }
    } else {
      if (rooms && data.partyCode) socket.leave(`party:room:${data.partyCode}`);
      if (rooms && data.partyParticipantId) socket.leave(`party:priv:${data.partyParticipantId}`);
      clearPartyPlayerFields(socket);
    }
  }

  // 4. Actual Socket.IO `party:*` room subscriptions
  if (rooms) {
    for (const roomName of [...rooms]) {
      if (!roomName.startsWith('party:')) continue;
      if (roomName.startsWith('party:room:')) {
        const code = roomName.slice('party:room:'.length);
        const party = partyStore.getParty(code);
        if (!party) { socket.leave(roomName); continue; }
        if (allowPartyCode && code === allowPartyCode) continue;
        return true;
      }
      if (roomName.startsWith('party:priv:')) {
        const pid = roomName.slice('party:priv:'.length);
        const party = data.partyCode ? partyStore.getParty(data.partyCode) : null;
        if (!party || !party.participants?.has(pid)) { socket.leave(roomName); continue; }
        if (allowParticipantId && pid === allowParticipantId) continue;
        return true;
      }
      if (roomName.startsWith('party:display:')) {
        const code = roomName.slice('party:display:'.length);
        const party = partyStore.getParty(code);
        if (!party) { socket.leave(roomName); continue; }
        if (allowDisplayCode && code === allowDisplayCode) continue;
        return true;
      }
      if (roomName.startsWith('party:disp:')) {
        const did = roomName.slice('party:disp:'.length);
        const party = data.partyDisplayCode ? partyStore.getParty(data.partyDisplayCode) : null;
        if (!party || !party.displays?.has(did)) { socket.leave(roomName); continue; }
        if (allowDisplayId && did === allowDisplayId) continue;
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks whether a socket currently attached to a party is authorized to rejoin
 * a specific game seat created by that SAME party's active handoff.
 * Strictly rejects cross-party access, display sockets, and mismatched player seats.
 */
export function isSocketAuthorizedPartyHandoff(socket, partyStore, gameId, roomCode, playerId) {
  if (!socket || !partyStore || !gameId || !roomCode || !playerId) return false;
  const data = socket.data || {};
  if (data.partyRole === 'display') return false;
  const partyCode = data.partyCode;
  const participantId = data.partyParticipantId;
  if (!partyCode || !participantId) return false;
  const party = partyStore.getParty(partyCode);
  if (!party || party.status !== 'GAME_ACTIVE' || !party.activeSession) return false;
  if (party.activeSession.gameId !== gameId || party.activeSession.roomCode !== roomCode) return false;
  const handoff = party.activeSession.handoffs?.get(participantId);
  return Boolean(handoff && handoff.playerId === playerId);
}
