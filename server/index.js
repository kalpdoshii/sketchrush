import express from 'express';
import { createServer } from 'http';
import { existsSync } from 'fs';
import { join } from 'path';
import { Server } from 'socket.io';
import { IS_PROD, PORT, ROOM_LIMITS, resolveCorsOrigin, resolveTrustProxy } from './config.js';
import { isPlainObject } from './validation.js';
import { createRateLimiter } from './rateLimiter.js';
import { createRoomStore } from './roomStore.js';
import { createGameEngine } from './gameEngine.js';
import { initAsyncDatabase, closeAsyncDatabase, getAsyncDb } from './db.js';
import { loadHallOfFameFromDb } from './hallOfFame.js';
import { startSessionCleanup, stopSessionCleanup } from './auth.js';
import { createApiRouter } from './routes/apiRoutes.js';
import { createSessionRegistry } from './sessionRegistry.js';
import { registerRoomHandlers } from './handlers/roomHandlers.js';
import { registerDrawHandlers } from './handlers/drawHandlers.js';
import { registerGameHandlers } from './handlers/gameHandlers.js';
import { registerSocialHandlers } from './handlers/socialHandlers.js';
import { createChaseRoomStore } from './chase/roomStore.js';
import { registerChaseHandlers } from './chase/handlers.js';
import { createPartyStore } from './party/partyStore.js';
import { createChaseAdapter, createGameAdapterRegistry, createSketchRushAdapter } from './party/gameAdapters.js';
import { completePartyGame, registerPartyHandlers } from './party/partyHandlers.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', resolveTrustProxy());

// Lightweight, dependency-free HTTP security headers.
// HSTS is emitted only in production over HTTPS so local HTTP dev is never broken.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (IS_PROD && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
});

const http = createServer(app);
const corsOrigin = resolveCorsOrigin();

const roomStore = createRoomStore();
const chaseRoomStore = createChaseRoomStore();
const partyStore = createPartyStore();
const sessionRegistry = createSessionRegistry(roomStore);

app.use('/api', createApiRouter({
  allowedOrigins: corsOrigin,
  onSessionRevoked: (sessionHash, reason) => sessionRegistry.revokeBySessionHash(sessionHash, roomStore, reason),
  onAccountRevoked: (accountId, reason) => sessionRegistry.revokeByAccountId(accountId, roomStore, reason),
}));

const io = new Server(http, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  maxHttpBufferSize: 512 * 1024, // 512 KB cap to prevent oversized payloads
  connectionStateRecovery: { maxDisconnectionDuration: 120000 },
});

let partyAdapters;
const onPartyGameComplete = info => completePartyGame({ io, partyStore, adapters: partyAdapters, ...info });
const engine = createGameEngine(io, roomStore, { onGameComplete: onPartyGameComplete });
partyAdapters = createGameAdapterRegistry([
  createSketchRushAdapter({ roomStore, engine }),
  createChaseAdapter({ chaseRoomStore }),
]);
const rateLimiter = createRateLimiter();

const serveClient = process.env.SERVE_CLIENT === 'true' || (IS_PROD && process.env.SERVE_CLIENT !== 'false');
const clientDist = join(import.meta.dirname, '..', 'client', 'dist');
const hasClientDist = serveClient && existsSync(join(clientDist, 'index.html'));

if (hasClientDist) {
  app.use(express.static(clientDist, { maxAge: '1h', index: 'index.html' }));
} else {
  app.get('/', (_, res) => res.send('OK'));
}

app.get('/health', async (_, res) => {
  const db = getAsyncDb();
  const dbOk = db ? await db.healthCheck() : false;
  res.status(dbOk ? 200 : 503).json({
    ok: true,
    dbOk,
    status: dbOk ? 'ok' : 'degraded',
    rooms: roomStore.size(),
    maxRooms: ROOM_LIMITS.MAX_ROOMS,
    uptime: Math.round(process.uptime()),
  });
});

if (hasClientDist) {
  app.get(/^(?!\/api(?:\/|$)|\/socket\.io(?:\/|$)|\/health$).*/, (_, res) => {
    res.sendFile(join(clientDist, 'index.html'));
  });
}

io.on('connection', socket => {
  const ctx = () => {
    const r = roomStore.getRoom(socket.data.code);
    return [r, r?.players.get(socket.data.id) || r?.spectators?.get(socket.data.id)];
  };

  // Unified safe handler: enforces rate limits, object payload normalization, single ack, and async error isolation.
  const on = (eventName, fn) => {
    socket.on(eventName, (rawData, rawAck) => {
      let acked = false;
      const ack = payload => {
        if (acked) return;
        acked = true;
        if (typeof rawAck === 'function') rawAck(payload);
      };
      if (!rateLimiter.allow(socket, eventName)) {
        return ack({ error: 'Too many requests. Slow down and try again.' });
      }
      const data = isPlainObject(rawData) ? rawData : {};
      Promise.resolve()
        .then(() => fn(data, ack))
        .catch(err => {
          const label = err?.code || err?.name || 'Error';
          console.error(`[socket:${eventName}] unhandled error:`, label);
          ack({ error: 'Unexpected server error.' });
        });
    });
  };

  const deps = { io, socket, on, ctx, roomStore, engine, sessionRegistry, chaseRoomStore, partyStore };
  registerRoomHandlers(deps);
  registerDrawHandlers(deps);
  registerGameHandlers(deps);
  registerSocialHandlers(deps);
  registerChaseHandlers({ io, socket, on, chaseRoomStore, roomStore, partyStore, onGameComplete: onPartyGameComplete });
  registerPartyHandlers({ io, socket, on, partyStore, adapters: partyAdapters, roomStore, chaseRoomStore });
});

const cleanupTimer = roomStore.startIdleCleanup(io, r => engine.clearRoomTimers(r));
const chaseCleanupTimer = chaseRoomStore.startIdleCleanup();
const partyCleanupTimer = partyStore.startIdleCleanup(session => {
  partyAdapters.get(session?.gameId)?.cleanup?.(session);
});
startSessionCleanup();

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(cleanupTimer);
  clearInterval(chaseCleanupTimer);
  clearInterval(partyCleanupTimer);
  stopSessionCleanup();
  sessionRegistry.clearAll();
  await closeAsyncDatabase();
  io.close(() => process.exit(0));
}
process.on('SIGINT', () => { shutdown().catch(() => process.exit(1)); });
process.on('SIGTERM', () => { shutdown().catch(() => process.exit(1)); });

async function start() {
  const usingTurso = Boolean(process.env.TURSO_DATABASE_URL?.trim());
  try {
    await initAsyncDatabase();
    await loadHallOfFameFromDb();
  } catch (err) {
    const label = err?.code || err?.name || 'Error';
    if (usingTurso) {
      console.error('[db] Failed to initialize remote database (refusing to start):', label);
      process.exit(1);
    }
    console.warn('[db] Failed to initialize local SQLite (continuing in guest-only mode):', label);
  }

  http.listen(PORT, '0.0.0.0', () => {
    console.log(`SketchRush server on :${PORT} (maxRooms=${ROOM_LIMITS.MAX_ROOMS})`);
  });
}

start().catch(err => {
  const label = err?.code || err?.name || 'Error';
  console.error('[server] Fatal startup error:', label);
  process.exit(1);
});
