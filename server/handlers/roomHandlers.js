import { randomUUID } from 'crypto';
import { ALLOWED_FRAMES, AVATAR_COUNT } from '../config.js';
import { getBotProfile } from '../botProfiles.js';
import { cleanName, cleanRoomCode, generateSessionToken, verifySessionToken } from '../validation.js';
import { getUserFromToken, hashToken, parseCookies, SESSION_COOKIE } from '../auth.js';
import {
  clearSketchRushFields,
  hasActiveChaseMembership,
  hasActivePartyMembership,
  hasActiveSketchRushMembership,
  isSocketAuthorizedPartyHandoff,
} from '../socketMembership.js';

const MAX_QUICK_JOIN_ATTEMPTS = 5;

export function registerRoomHandlers({
  io,
  socket,
  on,
  ctx,
  roomStore,
  engine,
  sessionRegistry,
  chaseRoomStore = null,
  partyStore = null,
  resolveAccount = getUserFromToken,
}) {
  function bindSocketAuth(rawToken, account) {
    if (sessionRegistry && rawToken && account?.id) {
      sessionRegistry.register(socket, {
        accountId: account.id,
        sessionHash: hashToken(rawToken),
        expiresAt: account.expires_at ?? null,
      }, roomStore);
    } else {
      sessionRegistry?.unregister(socket);
    }
  }

  function checkCanJoinSketchRush(opts = {}) {
    const allowPartyHandoff = Boolean(
      opts.allowCode &&
      opts.allowPlayerId &&
      isSocketAuthorizedPartyHandoff(socket, partyStore, 'sketchrush', opts.allowCode, opts.allowPlayerId)
    );
    if (!allowPartyHandoff && hasActivePartyMembership(socket, partyStore)) {
      return { ok: false, error: 'Leave your active party before joining a standalone SketchRush room.' };
    }
    if (hasActiveChaseMembership(socket, chaseRoomStore)) {
      return { ok: false, error: 'Leave your active CHASE INDIA room or display before joining SketchRush.' };
    }
    if (hasActiveSketchRushMembership(socket, roomStore, opts)) {
      return { ok: false, error: 'You are already in a SketchRush room. Leave your current room first.' };
    }
    return { ok: true };
  }

  function validateSketchRushPlayerJoin(room) {
    if (!room) return { ok: false, error: 'Room is no longer available.' };
    if (room.locked) return { ok: false, error: 'Room is locked by the host.' };
    if (room.phase !== 'WAITING') return { ok: false, error: 'Game has already started.' };
    if (room.players.size >= roomStore.maxPlayersFor(room)) {
      return { ok: false, error: 'Room is full.' };
    }
    return { ok: true };
  }

  function attach(r, p, { emitSync = true } = {}) {
    clearTimeout(p.dropTimer);
    p.online = true;
    socket.data ||= {};
    socket.data.code = r.code;
    socket.data.id = p.id;
    delete socket.data.isTv;
    socket.join([r.code, p.id]);
    if (!r.players.has(r.hostId)) r.hostId = p.id;
    if (emitSync) {
      socket.emit('draw:sync', r.strokes);
      engine.sync(r);
    }
  }

  on('tv:open', ({ code, mustExist }, ack) => {
    const clean = cleanRoomCode(code);
    const existing = clean ? roomStore.getRoom(clean) : null;
    if (mustExist && !existing) {
      return ack({ error: 'Room not found or already closed.' });
    }
    const eligible = checkCanJoinSketchRush(existing ? { allowTvCode: existing.code } : {});
    if (!eligible.ok) return ack({ error: eligible.error });
    let r = existing;
    if (!r) {
      const nextCode = roomStore.generateCode();
      if (!nextCode) return ack({ error: 'Server room limit reached. Try again later.' });
      r = roomStore.createRoom(nextCode);
      if (!r) return ack({ error: 'Server room limit reached. Try again later.' });
    }
    socket.data ||= {};
    socket.data.code = r.code;
    socket.data.isTv = true;
    delete socket.data.id;
    socket.join([r.code, r.code + ':tv']);
    ack({ code: r.code });
    socket.emit('draw:sync', r.strokes);
    socket.emit('state:sync', engine.view(r));
  });

  on('room:info', ({ code }, ack) => {
    const clean = cleanRoomCode(code);
    const r = clean ? roomStore.getRoom(clean) : null;
    ack(r ? { taken: [...r.players.values()].map(q => q.avatar), maxPlayers: roomStore.maxPlayersFor(r), locked: Boolean(r.locked) } : { error: 'Room not found' });
  });

  on('player:join', async ({ code, name, avatar, frame, spectate }, ack) => {
    const eligible = checkCanJoinSketchRush();
    if (!eligible.ok) return ack({ error: eligible.error });
    const clean = cleanRoomCode(code);
    const r = clean ? roomStore.getRoom(clean) : null;
    const cleanedName = cleanName(name);
    if (!r) return ack({ error: 'Room not found. Check the code on the TV.' });
    if (!cleanedName) return ack({ error: 'Enter your name.' });
    if (r.locked) return ack({ error: 'Room is locked by the host.' });

    const maxPlayers = roomStore.maxPlayersFor(r);
    if (spectate || r.players.size >= maxPlayers || r.phase !== 'WAITING') {
      r.spectators ||= new Map();
      const sp = {
        id: randomUUID(),
        name: cleanedName,
        avatar: Number.isInteger(avatar) && avatar >= 0 && avatar < AVATAR_COUNT ? avatar : 0,
        isSpectator: true,
      };
      r.spectators.set(sp.id, sp);
      socket.data ||= {};
      socket.data.code = r.code;
      socket.data.id = sp.id;
      delete socket.data.isTv;
      socket.join([r.code, sp.id]);
      ack({ playerId: sp.id, isSpectator: true });
      socket.emit('draw:sync', r.strokes);
      engine.sync(r);
      return;
    }

    const used = new Set([...r.players.values()].map(q => q.avatar));
    let chosenAvatar = avatar;
    if (Number.isInteger(chosenAvatar) && chosenAvatar >= 0 && chosenAvatar < AVATAR_COUNT) {
      if (used.has(chosenAvatar)) return ack({ error: 'That character was just taken. Pick another.' });
    } else {
      chosenAvatar = [...Array(AVATAR_COUNT).keys()].find(i => !used.has(i)) ?? 0;
    }

    const cookies = parseCookies(socket.handshake?.headers?.cookie || '');
    const rawCookieToken = cookies[SESSION_COOKIE];
    const account = await resolveAccount(rawCookieToken);

    // Synchronous final validation & atomic commit (no further await before ack)
    const recheckMember = checkCanJoinSketchRush();
    if (!recheckMember.ok) return ack({ error: recheckMember.error });
    const liveRoom = roomStore.getRoom(clean);
    if (!liveRoom || liveRoom !== r) return ack({ error: 'Room is no longer available.' });
    const joinCheck = validateSketchRushPlayerJoin(liveRoom);
    if (!joinCheck.ok) return ack({ error: joinCheck.error });
    if (Number.isInteger(chosenAvatar) && [...liveRoom.players.values()].some(q => q.avatar === chosenAvatar)) {
      return ack({ error: 'That character was just taken. Pick another.' });
    }

    const sessionToken = generateSessionToken();
    const p = {
      id: randomUUID(),
      accountId: account?.id || null,
      sessionToken,
      name: cleanedName,
      avatar: chosenAvatar,
      frame: ALLOWED_FRAMES.has(frame) ? frame : 'none',
      score: 0,
      ready: false,
    };
    liveRoom.players.set(p.id, p);
    attach(liveRoom, p, { emitSync: false });
    bindSocketAuth(rawCookieToken, account);
    ack({ playerId: p.id, sessionToken });
    socket.emit('draw:sync', liveRoom.strokes);
    engine.sync(liveRoom);
  });

  on('quick:join', async ({ name }, ack) => {
    const eligible = checkCanJoinSketchRush();
    if (!eligible.ok) return ack({ error: eligible.error });
    const cleanedName = cleanName(name);
    if (!cleanedName) return ack({ error: 'Enter your name.' });

    const cookies = parseCookies(socket.handshake?.headers?.cookie || '');
    const rawCookieToken = cookies[SESSION_COOKIE];
    const account = await resolveAccount(rawCookieToken);

    // Synchronous bounded retry loop with no awaits between validation and commit
    const recheckMember = checkCanJoinSketchRush();
    if (!recheckMember.ok) return ack({ error: recheckMember.error });

    let chosenRoom = null;
    for (let attempt = 0; attempt < MAX_QUICK_JOIN_ATTEMPTS; attempt++) {
      let candidate = roomStore.findOpenPublicRoom(engine.online);
      if (!candidate) {
        const nextCode = roomStore.generateCode();
        if (!nextCode) return ack({ error: 'Server room limit reached. Try again later.' });
        candidate = roomStore.createRoom(nextCode, true);
        if (!candidate) return ack({ error: 'Server room limit reached. Try again later.' });
      }
      const live = roomStore.getRoom(candidate.code);
      if (live === candidate && validateSketchRushPlayerJoin(live).ok) {
        chosenRoom = live;
        break;
      }
    }
    if (!chosenRoom) {
      return ack({ error: 'No open Quick Play room is available right now. Please try again.' });
    }

    const used = new Set([...chosenRoom.players.values()].map(q => q.avatar));
    const avatar = [...Array(AVATAR_COUNT).keys()].find(i => !used.has(i)) ?? 0;
    const sessionToken = generateSessionToken();
    const p = {
      id: randomUUID(),
      accountId: account?.id || null,
      sessionToken,
      name: cleanedName,
      avatar,
      frame: 'none',
      score: 0,
      ready: false,
    };
    chosenRoom.players.set(p.id, p);
    attach(chosenRoom, p);
    bindSocketAuth(rawCookieToken, account);
    ack({ code: chosenRoom.code, playerId: p.id, sessionToken });
  });

  on('player:rejoin', async ({ code, playerId, sessionToken }, ack) => {
    const clean = cleanRoomCode(code);
    const eligible = checkCanJoinSketchRush({ allowCode: clean, allowPlayerId: playerId });
    if (!eligible.ok) return ack({ error: eligible.error });
    const r = clean ? roomStore.getRoom(clean) : null;
    const p = r?.players.get(playerId);
    if (!p || p.isBot) return ack({ error: 'Session expired. Join again.' });
    if (!verifySessionToken(p.sessionToken, sessionToken)) {
      return ack({ error: 'Invalid session token. Join again.' });
    }
    // Re-validate account session cookie on rejoin so stale sockets cannot keep revoked auth
    const cookies = parseCookies(socket.handshake?.headers?.cookie || '');
    const rawCookieToken = cookies[SESSION_COOKIE];
    const account = await resolveAccount(rawCookieToken);
    const recheckMember = checkCanJoinSketchRush({ allowCode: clean, allowPlayerId: playerId });
    if (!recheckMember.ok) return ack({ error: recheckMember.error });
    if (roomStore.getRoom(clean) !== r || !r.players.has(playerId)) {
      return ack({ error: 'Session expired. Join again.' });
    }
    if (account && p.accountId && account.id === p.accountId) {
      bindSocketAuth(rawCookieToken, account);
    } else {
      p.accountId = account?.id || null;
      bindSocketAuth(rawCookieToken, account);
    }
    attach(r, p, { emitSync: false });
    ack({ playerId });
    socket.emit('draw:sync', r.strokes);
    engine.sync(r);
  });

  on('player:ready', ({ ready }, ack) => {
    const [r, p] = ctx();
    if (!p || !r?.players.has(p.id) || r.phase !== 'WAITING' || p.isBot) {
      return ack({ error: 'Cannot change ready status now.' });
    }
    p.ready = Boolean(ready);
    ack({ ok: true });
    engine.sync(r);
  });

  on('room:lock', ({ locked }, ack) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId) return ack({ error: 'Only host can lock room.' });
    r.locked = Boolean(locked);
    ack({ ok: true, locked: r.locked });
    engine.sync(r);
  });

  on('player:kick', ({ targetId }, ack) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || !targetId || targetId === r.hostId) return ack({ error: 'Cannot kick player.' });
    const target = r.players.get(targetId);
    if (!target) return ack({ error: 'Player not found.' });
    clearTimeout(target.dropTimer);
    r.players.delete(targetId);
    r.queue = r.queue.filter(id => id !== targetId);
    io.to(targetId).emit('kicked', { reason: 'Removed by host' });
    ack({ ok: true });
    if (r.drawerId === targetId && r.phase === 'DRAWING') engine.reveal(r);
    else if (r.drawerId === targetId && r.phase === 'WORD_SELECTION') engine.nextTurn(r);
    else { engine.sync(r); engine.checkAll(r); }
  });

  on('bot:add', ({ personality }, ack) => {
    const [r, p] = ctx();
    if (!p || p.id !== r.hostId || r.phase !== 'WAITING') return ack({ error: 'Only host can add bots in lobby.' });
    if (r.players.size >= roomStore.maxPlayersFor(r)) return ack({ error: 'Room is full.' });
    const profile = getBotProfile(personality);
    const bots = [...r.players.values()].filter(q => q.isBot).length;
    const used = new Set([...r.players.values()].map(q => q.avatar));
    const av = [...Array(AVATAR_COUNT).keys()].find(i => !used.has(i)) ?? 0;
    const b = {
      id: 'bot-' + randomUUID(),
      name: profile.namePool[bots % profile.namePool.length],
      avatar: av,
      frame: 'none',
      score: 0,
      online: true,
      isBot: true,
      personality: profile.id,
      streak: 0,
    };
    r.players.set(b.id, b);
    ack({ ok: true, personality: profile.id });
    engine.sync(r);
  });

  on('player:leave', (_, ack) => {
    const [r, p] = ctx();
    if (!r || !p) return ack({ error: 'Player session not found.' });
    if (r.spectators?.has(p.id)) {
      r.spectators.delete(p.id);
      socket.leave(p.id);
      socket.leave(r.code);
      clearSketchRushFields(socket);
      ack({ ok: true });
      engine.sync(r);
      return;
    }
    if (!r.players.has(p.id)) return ack({ error: 'Player session not found.' });
    clearTimeout(p.dropTimer);
    r.players.delete(p.id);
    r.queue = r.queue.filter(id => id !== p.id);
    if (r.hostId === p.id) r.hostId = engine.online(r).find(q => !q.isBot)?.id || null;
    socket.leave(p.id);
    socket.leave(r.code);
    clearSketchRushFields(socket);
    ack({ ok: true });
    if (r.drawerId === p.id && r.phase === 'DRAWING') engine.reveal(r);
    else if (r.drawerId === p.id && r.phase === 'WORD_SELECTION') engine.nextTurn(r);
    else { engine.sync(r); engine.checkAll(r); }
  });

  socket.on('disconnect', async () => {
    sessionRegistry?.unregister(socket);
    try {
      const [r, p] = ctx();
      if (!p) return;
      if (p.isSpectator) { r.spectators?.delete(p.id); engine.sync(r); return; }
      if ((await io.in(p.id).fetchSockets()).length) return;
      p.online = false;
      engine.sync(r);
      engine.checkAll(r);
      if (r.phase === 'COPYCAT_DRAW') {
        const remainingHumans = engine.online(r).filter(q => !q.isBot);
        if (remainingHumans.length && remainingHumans.every(q => r.copycatSubs?.has(q.id))) {
          engine.advanceCopycatReveal(r);
        }
      }
      clearTimeout(p.dropTimer);
      p.dropTimer = setTimeout(() => {
        if (r.phase === 'WAITING') r.players.delete(p.id);
        if (r.hostId === p.id) r.hostId = engine.online(r).find(q => !q.isBot)?.id || null;
        if (r.drawerId === p.id && r.phase === 'DRAWING') engine.reveal(r);
        else if (r.drawerId === p.id && r.phase === 'WORD_SELECTION') engine.nextTurn(r);
        else engine.sync(r);
      }, 10500);
    } catch (err) {
      console.error('[disconnect] error:', err?.message || err);
    }
  });
}
