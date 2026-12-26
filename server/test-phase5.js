import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import express from 'express';

import { initAsyncDatabase, closeAsyncDatabase, getAsyncDb } from './db.js';
import {
  createGuestUser,
  registerUser,
  loginUser,
  getUserFromToken,
  hashToken,
  revokeSession,
  deleteAccount,
  updateProfile,
  upgradeGuestUser,
  verifyPassword,
  SESSION_COOKIE,
} from './auth.js';
import { createSessionRegistry } from './sessionRegistry.js';
import {
  xpForLevel,
  levelFromXp,
  levelProgress,
  unlockAchievement,
  getUserAchievements,
  recordMatchResult,
  getMatchHistory,
  claimDailyChallenge,
} from './progression.js';
import {
  sendFriendRequest,
  respondFriendRequest,
  cancelFriendRequest,
  removeFriend,
  listFriendsAndRequests,
  blockUser,
  unblockUser,
  reportUser,
  getProfileForViewer,
  searchUsers,
  getLeaderboard,
  createTournament,
  joinTournament,
  startTournament,
  advanceTournamentMatch,
  listTournaments,
} from './social.js';
import { createApiRouter } from './routes/apiRoutes.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketchrush-p5-'));
const dbFile = path.join(tmpDir, 'test.db');

async function cleanupTmpDb() {
  try { await closeAsyncDatabase(); } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    const f = dbFile + suffix;
    if (fs.existsSync(f)) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}

function makeClient(baseUrl) {
  let cookie = '';
  return {
    getCookie: () => cookie,
    async req(method, urlPath, body) {
      const headers = { 'Content-Type': 'application/json' };
      if (cookie) headers.Cookie = cookie;
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        const pair = setCookie.split(';')[0];
        if (pair.endsWith('=')) cookie = '';
        else cookie = pair;
      }
      const data = await res.json().catch(() => ({}));
      return { status: res.status, headers: res.headers, data, setCookie };
    },
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running SketchRush 2.0 Phase 5 tests...');
  await initAsyncDatabase({ customPath: dbFile });

  // 1. Level formula & XP progression
  await test('XP and level formula are consistent', () => {
    assert.strictEqual(xpForLevel(1), 0);
    assert.strictEqual(xpForLevel(2), 100);
    assert.strictEqual(xpForLevel(3), 300);
    assert.strictEqual(xpForLevel(4), 600);
    assert.strictEqual(levelFromXp(0), 1);
    assert.strictEqual(levelFromXp(99), 1);
    assert.strictEqual(levelFromXp(100), 2);
    assert.strictEqual(levelFromXp(299), 2);
    assert.strictEqual(levelFromXp(300), 3);
    const prog = levelProgress(200);
    assert.strictEqual(prog.level, 2);
    assert.strictEqual(prog.currentLevelXp, 100);
    assert.strictEqual(prog.nextLevelXp, 200);
    assert.strictEqual(prog.percent, 50);
  });

  // 2. Guest creation, match history, achievements, upgrade preserving progression
  let guestId;
  await test('Guest account records match, unlocks achievements once, upgrades preserving XP/history', async () => {
    const g = await createGuestUser('SketchGuest', '🎨');
    assert.ok(!g.error, g.error);
    assert.ok(g.user.isGuest);
    assert.strictEqual(g.user.password_hash, undefined);
    assert.ok(!('passwordHash' in g.user));
    guestId = g.user.id;

    // Record a winning match
    const matchOut = await recordMatchResult({
      roomCode: 'P5RM',
      mode: 'classic',
      durationMs: 45000,
      participants: [
        { userId: guestId, displayName: 'SketchGuest', score: 500, correctGuesses: 3 },
        { userId: null, displayName: 'Bot', score: 100, correctGuesses: 0 },
      ],
    });
    assert.ok(matchOut && matchOut.results.length === 1);
    const xpBefore = await getAsyncDb().get('SELECT xp, wins, matches_played FROM users WHERE id = ?', [guestId]);
    assert.ok(xpBefore.xp > 0);
    assert.strictEqual(xpBefore.wins, 1);
    assert.strictEqual(xpBefore.matches_played, 1);

    // Duplicate achievement unlock returns null and does not double-award XP
    assert.strictEqual(await unlockAchievement(guestId, 'first_match'), null);
    const ach = await getUserAchievements(guestId);
    assert.ok(ach.some(a => a.id === 'first_match' && a.unlocked));
    assert.ok(ach.some(a => a.id === 'first_win' && a.unlocked));

    // History persisted
    const hist = await getMatchHistory(guestId);
    assert.strictEqual(hist.length, 1);
    assert.strictEqual(hist[0].roomCode, 'P5RM');

    // Upgrade guest -> registered account (upgradeGuestUser expects raw DB row from getUserFromToken)
    const rawGuest = await getUserFromToken(g.token);
    const upgraded = await upgradeGuestUser(rawGuest, {
      username: 'upgradedhero',
      displayName: 'Upgraded Hero',
      password: 'StrongPassword123!',
    });
    assert.ok(!upgraded.error, upgraded.error);
    assert.strictEqual(upgraded.user.isGuest, false);
    assert.strictEqual(upgraded.user.username, 'upgradedhero');
    assert.strictEqual(upgraded.user.xp, xpBefore.xp);
    assert.strictEqual(upgraded.user.wins, 1);
    assert.strictEqual((await getMatchHistory(guestId)).length, 1);
  });

  // 3. Registration, duplicate prevention, login, invalid password, session revocation & expiry
  let alice, bob, carol;
  await test('Registration, duplicate rejection, login, and session revocation/expiry', async () => {
    const a = await registerUser({ username: 'alice_p5', displayName: 'Alice', password: 'Password123!' });
    assert.ok(!a.error, a.error);
    alice = a.user;

    const dup = await registerUser({ username: 'alice_p5', displayName: 'Alice2', password: 'Password123!' });
    assert.ok(dup.error, 'Duplicate username must be rejected');

    const badLogin = await loginUser({ username: 'alice_p5', password: 'WrongPassword!' });
    assert.ok(badLogin.error, 'Wrong password must be rejected');

    const goodLogin = await loginUser({ username: 'alice_p5', password: 'Password123!' });
    assert.ok(!goodLogin.error, goodLogin.error);
    assert.ok(goodLogin.token);
    assert.strictEqual((await getUserFromToken(goodLogin.token)).id, alice.id);

    // Revoke session
    await revokeSession(goodLogin.token);
    assert.strictEqual(await getUserFromToken(goodLogin.token), null);

    // Expired session rejected
    const expiredRaw = crypto.randomBytes(32).toString('base64url');
    const expiredHash = crypto.createHash('sha256').update(expiredRaw).digest('hex');
    await getAsyncDb().run(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      [expiredHash, alice.id, Date.now() - 10000, Date.now() - 1000]
    );
    assert.strictEqual(await getUserFromToken(expiredRaw), null);

    const b = await registerUser({ username: 'bob_p5', displayName: 'Bob', password: 'Password123!' });
    assert.ok(!b.error, b.error);
    bob = b.user;

    const c = await registerUser({ username: 'carol_p5', displayName: 'Carol', password: 'Password123!' });
    assert.ok(!c.error, c.error);
    carol = c.user;
  });

  // 4. Profile editing & privacy controls
  await test('Profile editing and privacy controls (public / friends / private)', async () => {
    const upd = await updateProfile(alice.id, { bio: 'Hello SketchRush!', privacy: 'private' });
    assert.ok(!upd.error, upd.error);
    assert.strictEqual(upd.user.bio, 'Hello SketchRush!');
    assert.strictEqual(upd.user.privacy, 'private');

    // Non-owner cannot view private profile
    assert.ok((await getProfileForViewer(bob.id, 'alice_p5')).error);
    // Owner can view own private profile
    assert.strictEqual((await getProfileForViewer(alice.id, 'alice_p5')).user.username, 'alice_p5');
    // Private profile excluded from search
    assert.ok(!(await searchUsers(bob.id, 'alice_p5')).some(u => u.id === alice.id));

    // Friends-only privacy
    await updateProfile(alice.id, { privacy: 'friends' });
    assert.ok((await getProfileForViewer(bob.id, 'alice_p5')).error);
  });

  // 5. Friends lifecycle, blocking, and reporting
  await test('Friend request lifecycle, friends-only access, blocking, and reporting', async () => {
    // Send & duplicate reject
    assert.ok((await sendFriendRequest(bob.id, 'alice_p5')).ok);
    assert.ok((await sendFriendRequest(bob.id, 'alice_p5')).error, 'Duplicate request must fail');

    // Cancel & re-send
    assert.ok((await cancelFriendRequest(bob.id, alice.id)).ok);
    assert.ok((await sendFriendRequest(bob.id, 'alice_p5')).ok);

    // Reject & re-send
    assert.ok((await respondFriendRequest(alice.id, bob.id, 'reject')).ok);
    assert.ok((await sendFriendRequest(bob.id, 'alice_p5')).ok);

    // Accept
    assert.ok((await respondFriendRequest(alice.id, bob.id, 'accept')).ok);
    const listA = await listFriendsAndRequests(alice.id);
    assert.strictEqual(listA.friends.length, 1);
    assert.strictEqual(listA.friends[0].id, bob.id);

    // Now Bob can view Alice's friends-only profile
    assert.strictEqual((await getProfileForViewer(bob.id, 'alice_p5')).user.id, alice.id);

    // Remove friend
    assert.ok((await removeFriend(alice.id, bob.id)).ok);
    assert.strictEqual((await listFriendsAndRequests(alice.id)).friends.length, 0);

    // Block hides profile and prevents requests
    assert.ok((await blockUser(alice.id, carol.id)).ok);
    assert.ok((await sendFriendRequest(carol.id, 'alice_p5')).error);
    assert.ok((await getProfileForViewer(carol.id, 'alice_p5')).error);
    assert.ok((await unblockUser(alice.id, carol.id)).ok);

    // Report user
    const rep = await reportUser(alice.id, carol.id, 'spam', 'Test report');
    assert.ok(rep.ok);
  });

  // 6. Leaderboards (global, friends, weekly, monthly, all-time, xp & wins)
  await test('Leaderboards rank correctly across scopes, periods, and metrics', async () => {
    await updateProfile(alice.id, { privacy: 'public' });
    await sendFriendRequest(alice.id, 'bob_p5');
    await respondFriendRequest(bob.id, alice.id, 'accept');

    await recordMatchResult({
      roomCode: 'LB01',
      mode: 'classic',
      durationMs: 30000,
      participants: [
        { userId: bob.id, displayName: 'Bob', score: 900, correctGuesses: 4 },
        { userId: alice.id, displayName: 'Alice', score: 200, correctGuesses: 1 },
      ],
    });

    const globalXp = await getLeaderboard({ scope: 'global', metric: 'xp', period: 'all' });
    assert.ok(globalXp.entries.length >= 3);
    assert.ok(globalXp.entries[0].xp >= globalXp.entries[1].xp);

    const globalWins = await getLeaderboard({ scope: 'global', metric: 'wins', period: 'weekly' });
    assert.ok(globalWins.entries.length >= 1);

    const friendsLb = await getLeaderboard({ scope: 'friends', metric: 'xp', period: 'monthly', userId: alice.id });
    assert.ok(friendsLb.entries.every(e => e.id === alice.id || e.id === bob.id));
  });

  // 7. Daily challenge claim once per UTC date + streak
  await test('Daily challenge awards once per UTC date and prevents duplicate claim', async () => {
    const first = await claimDailyChallenge(alice.id);
    assert.ok(!first.error, first.error);
    assert.strictEqual(first.dailyStreak, 1);
    assert.strictEqual(first.xpEarned, 75);

    const dup = await claimDailyChallenge(alice.id);
    assert.ok(dup.error, 'Second daily claim on same UTC date must be rejected');
  });

  // 8. Single-elimination tournament foundation
  await test('Single-elimination tournament lifecycle and authorization checks', async () => {
    const t = await createTournament(alice.id, 'Phase 5 Cup');
    assert.ok(!t.error, t.error);
    const tid = t.id;

    assert.ok(!(await joinTournament(tid, alice.id)).error);
    assert.ok(!(await joinTournament(tid, bob.id)).error);
    assert.ok(!(await joinTournament(tid, carol.id)).error);

    // Non-creator cannot start
    assert.ok((await startTournament(tid, bob.id)).error, 'Only creator can start tournament');

    // Creator starts (3 players => 1 match + 1 bye)
    const started = await startTournament(tid, alice.id);
    assert.ok(!started.error, started.error);
    assert.strictEqual(started.bracket.length, 2);
    const r1Match = started.bracket.find(m => m.round === 1 && !m.winnerId);
    assert.ok(r1Match, 'Expected an undecided round 1 match');

    // Non-creator cannot advance
    assert.ok((await advanceTournamentMatch(tid, r1Match.matchId, r1Match.p1, bob.id)).error);

    // Advance round 1 -> creates final
    const adv1 = await advanceTournamentMatch(tid, r1Match.matchId, r1Match.p1, alice.id);
    assert.ok(!adv1.error, adv1.error);
    assert.strictEqual(adv1.status, 'active');
    const finalMatch = adv1.bracket.find(m => m.round === 2 && !m.winnerId);
    assert.ok(finalMatch, 'Expected final match in round 2');

    // Advance final -> tournament finished
    const adv2 = await advanceTournamentMatch(tid, finalMatch.matchId, finalMatch.p1, alice.id);
    assert.ok(!adv2.error, adv2.error);
    assert.strictEqual(adv2.status, 'finished');
    assert.strictEqual(adv2.winnerId, finalMatch.p1);

    const list = await listTournaments();
    assert.ok(list.some(x => x.id === tid && x.status === 'finished'));

    // Completed tournament cannot be advanced again
    assert.ok((await advanceTournamentMatch(tid, finalMatch.matchId, finalMatch.p1, alice.id)).error);
  });

  // 8a. Socket.IO sessionRegistry revocation (logout, multi-socket delete, unrelated guest untouched)
  await test('sessionRegistry revokes logout & deleted multi-socket sessions without affecting others', () => {
    const reg = createSessionRegistry();
    const fakePlayerA1 = { id: 'pA1', accountId: alice.id, name: 'Alice' };
    const fakePlayerA2 = { id: 'pA2', accountId: alice.id, name: 'AliceTab2' };
    const fakePlayerB = { id: 'pB1', accountId: bob.id, name: 'Bob' };
    const fakeRoom = {
      code: 'REV1',
      players: new Map([
        ['pA1', fakePlayerA1],
        ['pA2', fakePlayerA2],
        ['pB1', fakePlayerB],
      ]),
    };
    const fakeStore = { getRoom: code => (code === 'REV1' ? fakeRoom : null) };

    const makeFakeSocket = (code, id) => {
      const events = [];
      return {
        data: { code, id },
        events,
        emit: (ev, payload) => events.push({ ev, payload }),
      };
    };

    const sA1 = makeFakeSocket('REV1', 'pA1');
    const sA2 = makeFakeSocket('REV1', 'pA2');
    const sB = makeFakeSocket('REV1', 'pB1');

    const h1 = hashToken('tok-alice-1');
    const h2 = hashToken('tok-alice-2');
    const hB = hashToken('tok-bob-1');

    reg.register(sA1, { accountId: alice.id, sessionHash: h1 });
    reg.register(sA2, { accountId: alice.id, sessionHash: h2 });
    reg.register(sB, { accountId: bob.id, sessionHash: hB });
    assert.strictEqual(reg.countByAccount(alice.id), 2);
    assert.strictEqual(reg.countByAccount(bob.id), 1);

    // Logout Alice tab 1 -> only sA1 revoked, room player stays as guest (accountId = null)
    const revoked1 = reg.revokeBySessionHash(h1, fakeStore, 'session_revoked');
    assert.strictEqual(revoked1, 1);
    assert.strictEqual(fakePlayerA1.accountId, null);
    assert.strictEqual(fakeRoom.players.has('pA1'), true, 'Player should remain in room as guest');
    assert.strictEqual(sA1.events[0]?.ev, 'auth:revoked');
    assert.strictEqual(fakePlayerA2.accountId, alice.id, 'Other tab must remain valid until account delete');
    assert.strictEqual(fakePlayerB.accountId, bob.id, 'Unrelated user must remain unaffected');

    // Account deletion revokes remaining Alice sockets only
    const revoked2 = reg.revokeByAccountId(alice.id, fakeStore, 'account_deleted');
    assert.strictEqual(revoked2, 1);
    assert.strictEqual(fakePlayerA2.accountId, null);
    assert.strictEqual(reg.countByAccount(alice.id), 0);
    assert.strictEqual(sA2.events[0]?.ev, 'auth:revoked');
    assert.strictEqual(fakePlayerB.accountId, bob.id, 'Bob must stay authenticated');
    assert.strictEqual(sB.events.length, 0);

    // Fresh login can establish a new authenticated socket cleanly
    const sA3 = makeFakeSocket('REV1', 'pA1');
    fakePlayerA1.accountId = alice.id;
    reg.register(sA3, { accountId: alice.id, sessionHash: hashToken('tok-alice-3') });
    assert.strictEqual(reg.countByAccount(alice.id), 1);
    reg.clearAll();
  });

  // 8a-2. Scheduled session expiry revokes all sockets sharing an expiring session
  await test('sessionRegistry expires connected sockets via single shared timer and preserves guest membership', async () => {
    const p1 = { id: 'ep1', accountId: alice.id, name: 'Alice1' };
    const p2 = { id: 'ep2', accountId: alice.id, name: 'Alice2' };
    const pB = { id: 'epB', accountId: bob.id, name: 'Bob' };
    const room = { code: 'EXP1', players: new Map([['ep1', p1], ['ep2', p2], ['epB', pB]]) };
    const store = { getRoom: code => (code === 'EXP1' ? room : null) };
    const reg = createSessionRegistry(store);

    const makeSock = (id) => {
      const events = [];
      return { data: { code: 'EXP1', id }, events, emit: (ev, payload) => events.push({ ev, payload }) };
    };
    const s1 = makeSock('ep1');
    const s2 = makeSock('ep2');
    const sB = makeSock('epB');

    const expHash = hashToken('expiring-session');
    const soon = Date.now() + 60;
    reg.register(s1, { accountId: alice.id, sessionHash: expHash, expiresAt: soon });
    reg.register(s2, { accountId: alice.id, sessionHash: expHash, expiresAt: soon });
    reg.register(sB, { accountId: bob.id, sessionHash: hashToken('long-session'), expiresAt: Date.now() + 60000 });

    // Single shared timer for the two sockets sharing expHash + one for Bob
    assert.strictEqual(reg.timerCount(), 2);

    await new Promise(resolve => setTimeout(resolve, 110));

    assert.strictEqual(p1.accountId, null);
    assert.strictEqual(p2.accountId, null);
    assert.strictEqual(s1.data.accountId, undefined);
    assert.strictEqual(s1.data.sessionHash, undefined);
    assert.strictEqual(s1.events[0]?.ev, 'auth:revoked');
    assert.strictEqual(s1.events[0]?.payload?.reason, 'session_expired');
    assert.strictEqual(s2.events[0]?.ev, 'auth:revoked');
    assert.strictEqual(room.players.has('ep1'), true, 'Guest membership must remain intact');
    assert.strictEqual(reg.countBySession(expHash), 0);
    assert.strictEqual(pB.accountId, bob.id, 'Unrelated session must stay active');
    assert.strictEqual(reg.timerCount(), 1);
    reg.clearAll();
    assert.strictEqual(reg.timerCount(), 0);
  });

  // 8b. Match idempotency & duplicate XP prevention
  await test('recordMatchResult is idempotent for the same matchId', async () => {
    const before = await getAsyncDb().get('SELECT xp, wins, matches_played FROM users WHERE id = ?', [alice.id]);
    const fixedMatchId = 'idem-match-' + crypto.randomUUID();
    const first = await recordMatchResult({
      matchId: fixedMatchId,
      roomCode: 'IDEM',
      mode: 'classic',
      durationMs: 20000,
      participants: [{ userId: alice.id, displayName: 'Alice', score: 600, correctGuesses: 2 }],
    });
    assert.ok(first && !first.duplicate);
    const mid = await getAsyncDb().get('SELECT xp, wins, matches_played FROM users WHERE id = ?', [alice.id]);
    assert.ok(mid.xp > before.xp);
    assert.strictEqual(mid.wins, before.wins + 1);
    assert.strictEqual(mid.matches_played, before.matches_played + 1);

    // Repeat with same matchId -> must not double-award XP/stats
    const second = await recordMatchResult({
      matchId: fixedMatchId,
      roomCode: 'IDEM',
      mode: 'classic',
      durationMs: 20000,
      participants: [{ userId: alice.id, displayName: 'Alice', score: 600, correctGuesses: 2 }],
    });
    assert.strictEqual(second.duplicate, true);
    const after = await getAsyncDb().get('SELECT xp, wins, matches_played FROM users WHERE id = ?', [alice.id]);
    assert.strictEqual(after.xp, mid.xp);
    assert.strictEqual(after.wins, mid.wins);
    assert.strictEqual(after.matches_played, mid.matches_played);
  });

  // 8c. Malformed hash, oversized password, guest upgrade session rotation, daily streak reset
  await test('Malformed hash, oversized password, upgrade session rotation, and daily streak reset', async () => {
    assert.strictEqual(verifyPassword('pw', 'invalid-hash'), false);
    assert.strictEqual(verifyPassword('pw', 'scrypt$salt$deadbeef'), false);
    assert.ok((await loginUser({ username: 'alice_p5', password: 'a'.repeat(129) })).error);

    // SQLite pragmas
    const fk = await getAsyncDb().get('PRAGMA foreign_keys');
    const bt = await getAsyncDb().get('PRAGMA busy_timeout');
    assert.strictEqual(fk.foreign_keys, 1);
    assert.ok(bt.timeout >= 5000);

    // Upgrade rotates session & rejects old guest token
    const g2 = await createGuestUser('RotateGuest', 1);
    const rawG2 = await getUserFromToken(g2.token);
    const failedUpg = await upgradeGuestUser(rawG2, { username: 'alice_p5', password: 'Password123!' });
    assert.ok(failedUpg.error, 'Upgrade with taken username must fail');
    assert.strictEqual((await getUserFromToken(g2.token)).is_guest, 1, 'Failed upgrade must not alter guest');

    const okUpg = await upgradeGuestUser(rawG2, { username: 'rotated_user', password: 'Password123!' });
    assert.ok(!okUpg.error, okUpg.error);
    assert.ok(okUpg.token && okUpg.token !== g2.token, 'Upgrade must rotate session token');
    assert.strictEqual(await getUserFromToken(g2.token), null, 'Old guest token must be invalidated after upgrade');
    assert.strictEqual((await getUserFromToken(okUpg.token)).username, 'rotated_user');

    // Cannot upgrade an already-registered account
    assert.ok((await upgradeGuestUser(await getUserFromToken(okUpg.token), { username: 'another_name', password: 'Password123!' })).error);

    // Consecutive-day streak increment & missed-day reset
    const d1 = new Date('2026-01-10T12:00:00Z');
    const d2 = new Date('2026-01-11T12:00:00Z');
    const d4 = new Date('2026-01-13T12:00:00Z');
    const c1 = await claimDailyChallenge(carol.id, d1);
    assert.strictEqual(c1.dailyStreak, 1);
    const c2 = await claimDailyChallenge(carol.id, d2);
    assert.strictEqual(c2.dailyStreak, 2);
    const c4 = await claimDailyChallenge(carol.id, d4);
    assert.strictEqual(c4.dailyStreak, 1, 'Missed day must reset streak to 1');
  });

  // 9. Database restart persistence
  await test('Database persists data across close and reopen', async () => {
    const before = await getAsyncDb().get('SELECT xp, wins FROM users WHERE id = ?', [bob.id]);
    await closeAsyncDatabase();
    await initAsyncDatabase({ customPath: dbFile });
    const after = await getAsyncDb().get('SELECT xp, wins FROM users WHERE id = ?', [bob.id]);
    assert.strictEqual(after.xp, before.xp);
    assert.strictEqual(after.wins, before.wins);
  });

  // 10. REST API integration tests + HttpOnly cookie + deletion + rate limiting
  const app = express();
  app.use('/api', createApiRouter());
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    await test('REST auth endpoints set HttpOnly cookie, enforce auth, and delete account cleanly', async () => {
      const client = makeClient(baseUrl);
      const unauth = await client.req('GET', '/history');
      assert.strictEqual(unauth.status, 401);

      const reg = await client.req('POST', '/auth/register', {
        username: 'rest_user',
        displayName: 'Rest User',
        password: 'Password123!',
      });
      assert.strictEqual(reg.status, 201);
      assert.ok(reg.setCookie && reg.setCookie.includes('HttpOnly'), 'Session cookie must be HttpOnly');
      assert.ok(reg.setCookie.includes(SESSION_COOKIE));
      assert.ok(!('password_hash' in reg.data.user));
      assert.ok(!('token' in reg.data));

      const me = await client.req('GET', '/auth/me');
      assert.strictEqual(me.status, 200);
      assert.strictEqual(me.data.user.username, 'rest_user');

      const del = await client.req('DELETE', '/auth/me');
      assert.strictEqual(del.status, 200);

      const afterDel = await client.req('GET', '/auth/me');
      assert.strictEqual(afterDel.data.user, null);

      // Cross-origin state-changing request blocked by Origin CSRF check
      const csrfRes = await fetch(`${baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example.com' },
      });
      assert.strictEqual(csrfRes.status, 403, 'Disallowed cross-origin POST must return 403');

      // Allowed same-host Origin succeeds
      const okOriginRes = await fetch(`${baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` },
      });
      assert.strictEqual(okOriginRes.status, 200, 'Same-host Origin POST must succeed');

      // Sec-Fetch-Site: cross-site blocked even with missing Origin
      const crossSiteRes = await fetch(`${baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
      });
      assert.strictEqual(crossSiteRes.status, 403, 'Sec-Fetch-Site: cross-site must return 403');
    });

    await test('Strict requireOriginForCookies rejects cookie-authenticated POST with missing Origin', async () => {
      const strictApp = express();
      strictApp.use('/api', createApiRouter({ requireOriginForCookies: true }));
      const strictSrv = http.createServer(strictApp);
      await new Promise(resolve => strictSrv.listen(0, '127.0.0.1', resolve));
      try {
        const sPort = strictSrv.address().port;
        const missingOrigin = await fetch(`http://127.0.0.1:${sPort}/api/daily/claim`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE}=fake-session` },
        });
        assert.strictEqual(missingOrigin.status, 403, 'Strict mode must reject missing Origin on cookie POST');
      } finally {
        await new Promise(resolve => strictSrv.close(resolve));
      }
    });

    await test('REST auth endpoint rate limiting returns 429 after 20 requests/min', async () => {
      const client = makeClient(baseUrl);
      let got429 = false;
      for (let i = 0; i < 25; i++) {
        const res = await client.req('POST', '/auth/login', { username: 'nobody', password: 'wrongpassword' });
        if (res.status === 429) {
          got429 = true;
          break;
        }
      }
      assert.ok(got429, 'Expected 429 rate limit response after exceeding 20 auth requests/min');
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }

  console.log(`\nALL ${passed} PHASE 5 TESTS PASSED`);
}

run()
  .catch(err => {
    console.error('\nPHASE 5 TEST FAILED:', err);
    process.exitCode = 1;
  })
  .finally(() => cleanupTmpDb());
