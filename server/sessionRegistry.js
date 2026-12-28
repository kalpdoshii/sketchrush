// Tracks authenticated Socket.IO connections by SHA-256 session hash and account ID.
// Schedules one bounded, unref'd expiry timer per active sessionHash (no DB polling).
// Never stores raw session tokens.

const MAX_TIMEOUT_MS = 2_147_483_647; // ~24.8 days (Node.js setTimeout safe max)

export function createSessionRegistry(defaultRoomStore = null) {
  const bySessionHash = new Map(); // sessionHash -> Set<Socket>
  const byAccountId = new Map();   // accountId -> Set<Socket>
  const expiryTimers = new Map();  // sessionHash -> Timeout
  const sessionExpiry = new Map(); // sessionHash -> expiresAt (ms)

  function clearTimer(sessionHash) {
    const t = expiryTimers.get(sessionHash);
    if (t) {
      clearTimeout(t);
      expiryTimers.delete(sessionHash);
    }
    sessionExpiry.delete(sessionHash);
  }

  function add(map, key, socket) {
    if (!key) return;
    let set = map.get(key);
    if (!set) {
      set = new Set();
      map.set(key, set);
    }
    set.add(socket);
  }

  function remove(map, key, socket) {
    if (!key) return;
    const set = map.get(key);
    if (!set) return;
    set.delete(socket);
    if (set.size === 0) map.delete(key);
  }

  function unregister(socket) {
    if (!socket?.data) return;
    const hash = socket.data.sessionHash;
    remove(bySessionHash, hash, socket);
    remove(byAccountId, socket.data.accountId, socket);
    if (hash && !bySessionHash.has(hash)) {
      clearTimer(hash);
    }
    delete socket.data.sessionHash;
    delete socket.data.accountId;
  }

  function scheduleExpiry(sessionHash, expiresAt, roomStore) {
    clearTimer(sessionHash);
    if (!Number.isFinite(expiresAt)) return;
    sessionExpiry.set(sessionHash, expiresAt);
    const delay = expiresAt - Date.now();
    if (delay <= 0) {
      revokeBySessionHash(sessionHash, roomStore || defaultRoomStore, 'session_expired');
      return;
    }
    const wait = Math.min(delay, MAX_TIMEOUT_MS);
    const timer = setTimeout(() => {
      expiryTimers.delete(sessionHash);
      const remaining = (sessionExpiry.get(sessionHash) ?? 0) - Date.now();
      if (remaining > 0) {
        scheduleExpiry(sessionHash, sessionExpiry.get(sessionHash), roomStore);
        return;
      }
      revokeBySessionHash(sessionHash, roomStore || defaultRoomStore, 'session_expired');
    }, wait);
    timer.unref?.();
    expiryTimers.set(sessionHash, timer);
  }

  function register(socket, { accountId, sessionHash, expiresAt = null }, roomStore = defaultRoomStore) {
    unregister(socket);
    if (!accountId || !sessionHash) return;
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      stripPlayerAccount(socket, roomStore);
      try { socket.emit('auth:revoked', { reason: 'session_expired' }); } catch {}
      return;
    }
    socket.data ||= {};
    socket.data.accountId = accountId;
    socket.data.sessionHash = sessionHash;
    add(byAccountId, accountId, socket);
    add(bySessionHash, sessionHash, socket);
    if (Number.isFinite(expiresAt)) {
      const existing = sessionExpiry.get(sessionHash);
      if (existing === undefined || expiresAt < existing) {
        scheduleExpiry(sessionHash, expiresAt, roomStore);
      }
    }
  }

  function stripPlayerAccount(socket, roomStore) {
    const code = socket?.data?.code;
    const id = socket?.data?.id;
    const store = roomStore || defaultRoomStore;
    const room = code && store ? store.getRoom(code) : null;
    const player = room?.players?.get(id);
    if (player) {
      player.accountId = null;
    }
  }

  function revokeSockets(sockets, roomStore, reason) {
    const list = [...(sockets || [])];
    for (const s of list) {
      stripPlayerAccount(s, roomStore);
      unregister(s);
      try {
        s.emit('auth:revoked', { reason });
      } catch {}
    }
    return list.length;
  }

  function revokeBySessionHash(sessionHash, roomStore, reason = 'session_revoked') {
    if (!sessionHash) return 0;
    clearTimer(sessionHash);
    const sockets = bySessionHash.get(sessionHash);
    if (!sockets) return 0;
    return revokeSockets(sockets, roomStore, reason);
  }

  function revokeByAccountId(accountId, roomStore, reason = 'account_revoked') {
    if (!accountId) return 0;
    const sockets = byAccountId.get(accountId);
    if (!sockets) return 0;
    return revokeSockets(sockets, roomStore, reason);
  }

  function clearAll() {
    for (const t of expiryTimers.values()) clearTimeout(t);
    expiryTimers.clear();
    sessionExpiry.clear();
    bySessionHash.clear();
    byAccountId.clear();
  }

  function countByAccount(accountId) {
    return byAccountId.get(accountId)?.size || 0;
  }

  function countBySession(sessionHash) {
    return bySessionHash.get(sessionHash)?.size || 0;
  }

  function timerCount() {
    return expiryTimers.size;
  }

  return {
    register,
    unregister,
    revokeBySessionHash,
    revokeByAccountId,
    clearAll,
    countByAccount,
    countBySession,
    timerCount,
  };
}
