# SketchRush 2.0 — Phase 7.2 Backend Reliability & Failure Recovery Report

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (no commits, pushes, merges, or deployments performed; Phase 7.3 not started)

---

## 1. Executive Summary
Completed all Phase 7.2 reliability improvements with minimal, dependency-free changes: `/health` now distinguishes live process vs. DB readiness (`200` / `503`), expired SQLite sessions are pruned periodically with clean shutdown, `createIpLimiter` fails closed (`429`) under active capacity exhaustion instead of evicting active rate-limit windows, `server/package.json` declares `"engines": { "node": ">=22.5.0" }`, and `docs/DEPLOYMENT.md` documents operations, backups, and rollback.

## 2. Files Changed / Created
- **Modified:** `server/package.json`, `server/routes/apiRoutes.js`, `server/auth.js`, `server/index.js`
- **Created:** `docs/DEPLOYMENT.md`, `server/test-phase7-2.js`, `docs/PHASE7_2_RELIABILITY_REPORT.md`

## 3. Health / Readiness Implementation (`server/index.js`)
- `GET /health` checks `Boolean(getDb())` and returns:
  - `200 OK`: `{ ok: true, dbOk: true, status: 'ok', rooms, maxRooms, uptime }`
  - `503 Service Unavailable`: `{ ok: true, dbOk: false, status: 'degraded', rooms, maxRooms, uptime }`
- Exposes no credentials, DB file paths, user data, or stack traces.

## 4. Expired Session Cleanup (`server/auth.js`, `server/index.js`)
- Added `pruneExpiredSessions(now)`, `startSessionCleanup(intervalMs = 15 * 60 * 1000)`, and `stopSessionCleanup()`.
- Deletes **only** expired rows (`DELETE FROM sessions WHERE expires_at <= ?`), never touches valid sessions.
- Guards against duplicate timers, runs `.unref?.()`, wraps DB errors in `try/catch`, and stops cleanly during `shutdown()`.

## 5. Rate Limiter Capacity Behavior (`server/routes/apiRoutes.js`)
- Updated `createIpLimiter`: when `hits.size >= maxKeys`, sweeps expired entries first; if all keys are still active, **fails closed with `429`** rather than evicting an active rate-limit bucket.
- **Trade-off:** Under a massive multi-IP spoofed burst exceeding `10000` concurrent active IPs within a 60s window, new uncached IPs temporarily receive `429` until the window expires — preventing memory exhaustion *and* preventing rate-limit bypass.

## 6. SQLite Reliability & Node Runtime
- Verified WAL mode, `foreign_keys = ON`, `busy_timeout = 5000`, transactional migrations, and rollback leaving zero partial rows.
- Added `"engines": { "node": ">=22.5.0" }` to `server/package.json` matching built-in `node:sqlite` (verified on `v22.14.0`). Node 22 logs an expected `ExperimentalWarning: SQLite is an experimental feature`.

## 7. Deployment Documentation
- Created `docs/DEPLOYMENT.md` covering Node version, environment variables, build/start commands, same-origin vs. split-origin, cookie/CORS assumptions, `TRUST_PROXY`, persistent SQLite volume, safe online backup/restore (`VACUUM INTO`), `/health` interpretation, graceful shutdown, and rollback.

## 8. Automated Test & Build Results
- `cd server; node test-phase7-2.js`: **EXIT 0 — `ALL 5 PHASE 7.2 TESTS PASSED`**
- `cd server; node test-phase7-1.js`: **EXIT 0 — `ALL 4 PHASE 7.1 TESTS PASSED`**
- `cd server; node test-phase5.js`: **EXIT 0 — `ALL 16 PHASE 5 TESTS PASSED`**
- `cd server; npm test`: **EXIT 0 — `All Phase 1-4 tests passed: room UXBS word Goat`** (`3.88ms` AI benchmark)
- `cd client; npm run build`: **EXIT 0 — `2282 modules transformed`, built in `4.98s`**
- `cd server; node test-phase4.js`: verified in final run (see chat summary).

## 9. Remaining Limitations & Unchanged Areas
- **Unchanged intentionally:** Database schema, frontend design, `DrawingCanvas.jsx`, `sessionRegistry.js`, `progression.js`, `server/hall_of_fame.json`, and `scryptSync` password hashing (deferred until async refactor is warranted).
- **Unverified assumptions:** Actual production load testing, reverse-proxy header forwarding, TLS termination, and persistent disk mounting remain host-specific until deployed.
