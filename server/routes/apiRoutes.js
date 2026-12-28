import express from 'express';
import {
  clearSessionCookie,
  createGuestUser,
  deleteAccount,
  getUserFromRequest,
  hashToken,
  loginUser,
  parseCookies,
  publicUser,
  registerUser,
  revokeSession,
  SESSION_COOKIE,
  setSessionCookie,
  updateProfile,
  upgradeGuestUser,
} from '../auth.js';
import { claimDailyChallenge, getMatchHistory, getUserAchievements, levelProgress } from '../progression.js';
import {
  advanceTournamentMatch,
  blockUser,
  cancelFriendRequest,
  createTournament,
  getLeaderboard,
  getProfileForViewer,
  joinTournament,
  listFriendsAndRequests,
  listTournaments,
  removeFriend,
  reportUser,
  respondFriendRequest,
  searchUsers,
  sendFriendRequest,
  startTournament,
  unblockUser,
} from '../social.js';
import { getDailyChallenge } from '../modes.js';
import { IS_PROD } from '../config.js';

export function createIpLimiter(max, windowMs, { maxKeys = 10000, cleanupIntervalMs = 5 * 60 * 1000 } = {}) {
  const hits = new Map();

  function sweep(now = Date.now()) {
    const cutoff = now - windowMs;
    for (const [key, list] of hits) {
      const fresh = list.filter(t => t > cutoff);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }

  const timer = cleanupIntervalMs > 0 ? setInterval(() => sweep(), cleanupIntervalMs) : null;
  timer?.unref?.();

  const middleware = (req, res, next) => {
    const rawIp = req?.ip || req?.socket?.remoteAddress;
    const ip = typeof rawIp === 'string' && rawIp.trim() ? rawIp.trim().slice(0, 100) : 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const existing = hits.get(ip);
    const list = existing ? existing.filter(t => t > cutoff) : [];

    if (list.length >= max) {
      hits.set(ip, list);
      return res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
    }

    if (!existing && hits.size >= maxKeys) {
      sweep(now);
      if (hits.size >= maxKeys) {
        // Fail closed rather than evicting an active rate-limit bucket under capacity pressure
        return res.status(429).json({ error: 'Rate limiter capacity reached. Please retry shortly.' });
      }
    }

    list.push(now);
    hits.set(ip, list);
    next();
  };

  middleware.size = () => hits.size;
  middleware.sweep = sweep;
  middleware.stop = () => { if (timer) clearInterval(timer); };
  return middleware;
}

const asyncHandler = fn => (req, res, next) => {
  Promise.resolve()
    .then(() => fn(req, res, next))
    .catch(next);
};

const requireAuth = asyncHandler(async (req, res, next) => {
  const user = await getUserFromRequest(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  req.user = user;
  next();
});

export function createApiRouter({
  allowedOrigins = [],
  requireOriginForCookies = IS_PROD,
  onSessionRevoked = () => {},
  onAccountRevoked = () => {},
} = {}) {
  const router = express.Router();
  router.use(express.json({ limit: '32kb' }));

  // Allowlisted, credential-aware CORS + CSRF defense-in-depth for /api routes.
  // Never emits wildcard '*' with credentials.
  const allowedSet = new Set(Array.isArray(allowedOrigins) ? allowedOrigins : (allowedOrigins && allowedOrigins !== true ? [allowedOrigins] : []));
  router.use((req, res, next) => {
    const origin = req.headers.origin;
    let originAllowed = false;
    if (origin) {
      try {
        const originHost = new URL(origin).host;
        originAllowed = allowedOrigins === true || originHost === req.headers.host || allowedSet.has(origin);
      } catch {
        originAllowed = false;
      }
      if (originAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      }
    }
    if (req.method === 'OPTIONS') {
      return origin && originAllowed ? res.status(204).end() : res.status(403).json({ error: 'Cross-origin request blocked.' });
    }
    if (['GET', 'HEAD'].includes(req.method)) return next();
    if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
      return res.status(403).json({ error: 'Cross-site request blocked.' });
    }
    if (!origin) {
      const hasSessionCookie = String(req.headers.cookie || '').includes(`${SESSION_COOKIE}=`);
      if (requireOriginForCookies && hasSessionCookie) {
        return res.status(403).json({ error: 'Origin header required for cookie-authenticated requests.' });
      }
      return next(); // non-browser / same-origin proxy requests without Origin header
    }
    if (originAllowed) return next();
    return res.status(403).json({ error: 'Cross-origin request blocked.' });
  });

  const authLimit = createIpLimiter(20, 60 * 1000);

  // ---- Auth ----
  router.get('/auth/me', asyncHandler(async (req, res) => {
    const user = await getUserFromRequest(req);
    if (!user) return res.json({ user: null });
    res.json({
      user: publicUser(user, { includePrivate: true }),
      progression: levelProgress(user.xp || 0),
    });
  }));

  router.post('/auth/guest', authLimit, asyncHandler(async (req, res) => {
    const { displayName, avatar } = req.body || {};
    const out = await createGuestUser(displayName, avatar);
    if (out.error) return res.status(400).json(out);
    setSessionCookie(res, out.token);
    res.status(201).json({ user: out.user, progression: levelProgress(out.user.xp || 0) });
  }));

  router.post('/auth/register', authLimit, asyncHandler(async (req, res) => {
    const { username, displayName, password, avatar } = req.body || {};
    const out = await registerUser({ username, displayName, password, avatar });
    if (out.error) return res.status(400).json(out);
    setSessionCookie(res, out.token);
    res.status(201).json({ user: out.user, progression: levelProgress(out.user.xp || 0) });
  }));

  router.post('/auth/upgrade', authLimit, requireAuth, asyncHandler(async (req, res) => {
    const { username, displayName, password } = req.body || {};
    const out = await upgradeGuestUser(req.user, { username, displayName, password });
    if (out.error) return res.status(400).json(out);
    onAccountRevoked(req.user.id, 'session_rotated');
    if (out.token) setSessionCookie(res, out.token);
    res.json({ user: out.user, progression: levelProgress(out.user.xp || 0) });
  }));

  router.post('/auth/login', authLimit, asyncHandler(async (req, res) => {
    const { username, password } = req.body || {};
    const out = await loginUser({ username, password });
    if (out.error) return res.status(401).json(out);
    setSessionCookie(res, out.token);
    res.json({ user: out.user, progression: levelProgress(out.user.xp || 0) });
  }));

  router.post('/auth/logout', asyncHandler(async (req, res) => {
    const cookies = parseCookies(req.headers?.cookie || '');
    const rawToken = cookies[SESSION_COOKIE];
    if (rawToken) {
      await revokeSession(rawToken);
      onSessionRevoked(hashToken(rawToken), 'session_revoked');
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  }));

  router.delete('/auth/me', requireAuth, asyncHandler(async (req, res) => {
    const userId = req.user.id;
    const out = await deleteAccount(userId);
    onAccountRevoked(userId, 'account_deleted');
    clearSessionCookie(res);
    if (out.error) return res.status(400).json(out);
    res.json(out);
  }));

  // ---- Profiles ----
  router.patch('/profile', requireAuth, asyncHandler(async (req, res) => {
    const out = await updateProfile(req.user.id, req.body || {});
    if (out.error) return res.status(400).json(out);
    res.json(out);
  }));

  router.get('/profiles/:username', asyncHandler(async (req, res) => {
    const viewer = await getUserFromRequest(req);
    const out = await getProfileForViewer(viewer?.id || null, req.params.username);
    if (out.error) return res.status(out.error === 'Profile not found.' ? 404 : 403).json(out);
    res.json(out);
  }));

  router.get('/users/search', requireAuth, asyncHandler(async (req, res) => {
    const results = await searchUsers(req.user.id, String(req.query.q || ''));
    res.json({ users: results });
  }));

  // ---- History, Achievements, Daily ----
  router.get('/history', requireAuth, asyncHandler(async (req, res) => {
    res.json({ matches: await getMatchHistory(req.user.id, req.query.limit) });
  }));

  router.get('/achievements', requireAuth, asyncHandler(async (req, res) => {
    res.json({ achievements: await getUserAchievements(req.user.id) });
  }));

  router.get('/daily', (req, res) => {
    res.json({ daily: getDailyChallenge() });
  });

  router.post('/daily/claim', requireAuth, asyncHandler(async (req, res) => {
    const out = await claimDailyChallenge(req.user.id);
    if (out.error) return res.status(400).json(out);
    res.json(out);
  }));

  // ---- Friends & Safety ----
  router.get('/friends', requireAuth, asyncHandler(async (req, res) => {
    res.json(await listFriendsAndRequests(req.user.id));
  }));

  router.post('/friends/request', requireAuth, asyncHandler(async (req, res) => {
    const out = await sendFriendRequest(req.user.id, req.body?.username);
    if (out.error) return res.status(400).json(out);
    res.status(201).json(out);
  }));

  router.post('/friends/respond', requireAuth, asyncHandler(async (req, res) => {
    const { requesterId, action } = req.body || {};
    if (!['accept', 'reject'].includes(action)) return res.status(400).json({ error: 'Invalid action.' });
    const out = await respondFriendRequest(req.user.id, requesterId, action);
    if (out.error) return res.status(400).json(out);
    res.json(out);
  }));

  router.delete('/friends/request/:addresseeId', requireAuth, asyncHandler(async (req, res) => {
    res.json(await cancelFriendRequest(req.user.id, req.params.addresseeId));
  }));

  router.delete('/friends/:friendId', requireAuth, asyncHandler(async (req, res) => {
    res.json(await removeFriend(req.user.id, req.params.friendId));
  }));

  router.post('/blocks', requireAuth, asyncHandler(async (req, res) => {
    const out = await blockUser(req.user.id, req.body?.userId);
    if (out.error) return res.status(400).json(out);
    res.json(out);
  }));

  router.delete('/blocks/:userId', requireAuth, asyncHandler(async (req, res) => {
    res.json(await unblockUser(req.user.id, req.params.userId));
  }));

  router.post('/reports', requireAuth, asyncHandler(async (req, res) => {
    const out = await reportUser(req.user.id, req.body?.userId, req.body?.reason, req.body?.details);
    if (out.error) return res.status(400).json(out);
    res.status(201).json(out);
  }));

  // ---- Leaderboards ----
  router.get('/leaderboards', asyncHandler(async (req, res) => {
    const viewer = await getUserFromRequest(req);
    const scope = req.query.scope === 'friends' ? 'friends' : 'global';
    const metric = req.query.metric === 'wins' ? 'wins' : 'xp';
    const period = ['weekly', 'monthly', 'all'].includes(req.query.period) ? req.query.period : 'all';
    const data = await getLeaderboard({
      scope,
      metric,
      period,
      userId: viewer?.id || null,
      page: req.query.page,
      pageSize: req.query.pageSize,
    });
    res.json(data);
  }));

  // ---- Tournaments (Foundation) ----
  router.get('/tournaments', asyncHandler(async (req, res) => {
    res.json({ tournaments: await listTournaments() });
  }));

  router.post('/tournaments', requireAuth, asyncHandler(async (req, res) => {
    const out = await createTournament(req.user.id, req.body?.name);
    if (out.error) return res.status(400).json(out);
    res.status(201).json(out);
  }));

  router.post('/tournaments/:id/join', requireAuth, asyncHandler(async (req, res) => {
    const out = await joinTournament(req.params.id, req.user.id);
    if (out.error) return res.status(400).json(out);
    res.json(out);
  }));

  router.post('/tournaments/:id/start', requireAuth, asyncHandler(async (req, res) => {
    const out = await startTournament(req.params.id, req.user.id);
    if (out.error) return res.status(400).json(out);
    res.json(out);
  }));

  router.post('/tournaments/:id/advance', requireAuth, asyncHandler(async (req, res) => {
    const { matchId, winnerId } = req.body || {};
    const out = await advanceTournamentMatch(req.params.id, matchId, winnerId, req.user.id);
    if (out.error) return res.status(400).json(out);
    res.json(out);
  }));

  return router;
}
