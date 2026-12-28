# SketchRush 2.0 — Phase 7.0 Production Readiness Audit

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0`  
**Mode:** Audit & Planning Only (no application code, config, schema, or data modified)

---

## 1. Executive Summary
SketchRush 2.0 is functionally complete across Phases 1–6 with strong authentication, CSRF, session revocation, match idempotency, canvas performance, and responsive UI verified by automated tests and live Chrome QA. However, **two High-priority production deployment defects** exist in `client/src/socket.js` (missing `withCredentials: true` and hardcoded `localhost:3001` fallback), alongside **several Medium/Low operational hardening items** (IP rate-limiter memory pruning, HTTP security headers, `trust proxy`, async `scrypt`, `/api` cross-origin CORS headers, expired session cleanup, enhanced `/health`, and Node `engines` declaration).

**No Critical vulnerabilities** were found in the current single-instance architecture.

---

## 2. Project Architecture Overview
- **Backend (`server/`):** Express 4 (`^4.21.2`) + Socket.IO 4 (`^4.8.1`) + built-in `node:sqlite` (`DatabaseSync`, WAL mode, foreign keys ON, 5s `busy_timeout`). Modularized into `config.js`, `validation.js`, `rateLimiter.js`, `roomStore.js`, `hallOfFame.js`, `gameEngine.js`, `sessionRegistry.js`, `db.js`, `auth.js`, `progression.js`, `social.js`, `routes/apiRoutes.js`, and `handlers/{room,draw,game,social}Handlers.js`.
- **Frontend (`client/`):** React 18 (`^18.3.1`), Vite 6 (`^6.0.0`), Tailwind CSS v4 (`^4.0.0`), Socket.IO Client (`^4.8.1`), Lucide icons (`^1.94.0`). Code-split via `React.lazy` (`TVView`, `MobileController`, `PlayerHub`).
- **Large files (maintainability note, non-blocking):** `client/src/MobileController.jsx` (~1,316 lines), `client/src/TVView.jsx` (~796 lines), `server/gameEngine.js` (~639 lines).

---

## 3. Severity-Classified Findings

### Critical
- *None identified.*

### High
1. **H1 — Confirmed Defect: Hardcoded `localhost:3001` fallback in Socket.IO client**
   - **Location:** `client/src/socket.js:8`
   - **Evidence:** `const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';`
   - **Impact:** If built for a same-origin production deployment without `VITE_SERVER_URL`, clients attempt to connect to `localhost:3001` on the user's own machine.
   - **Recommended fix:** Use `import.meta.env.VITE_SERVER_URL || undefined` (Socket.IO defaults to `window.location.origin` when `undefined`), or explicitly document `VITE_SERVER_URL` requirement.

2. **H2 — Confirmed Defect: Socket.IO client omits `withCredentials: true`**
   - **Location:** `client/src/socket.js:9`
   - **Evidence:** `export const socket = io(SERVER_URL);`
   - **Impact:** In cross-origin deployments (e.g., Vercel frontend + separate Node backend), browsers will NOT attach the `HttpOnly` `sr_session` cookie to the Socket.IO handshake, silently breaking authenticated match persistence, XP, and achievements.
   - **Recommended fix:** Change to `io(SERVER_URL, { withCredentials: true })` (matching the server's `credentials: true` CORS config in `server/index.js:32`).

### Medium
3. **M1 — Confirmed Defect: Unbounded `Map` growth in REST IP rate limiter**
   - **Location:** `server/routes/apiRoutes.js:38-52` (`createIpLimiter`)
   - **Evidence:** `const hits = new Map();` — expired IPs are filtered on repeat hits by the *same* IP, but never evicted globally.
   - **Impact:** Under distributed scanning/bots, memory usage grows indefinitely until restart.
   - **Recommended fix:** Add a periodic `unref()`'d sweep (e.g., every 5 min) deleting stale entries and cap max tracked keys.

4. **M2 — Missing HTTP security headers on Express server**
   - **Location:** `server/index.js:16-26`
   - **Evidence:** No `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, or `Strict-Transport-Security` headers configured.
   - **Type:** Improvement recommendation (low risk if behind a hardened proxy/CDN, recommended directly on app).
   - **Recommended fix:** Add lightweight dependency-free security header middleware in `server/index.js`.

5. **M3 — Missing Express `trust proxy` configuration**
   - **Location:** `server/index.js:16` / `server/routes/apiRoutes.js:41`
   - **Evidence:** `req.ip` is used for `/api/auth/*` rate limiting without `app.set('trust proxy', ...)`.
   - **Impact:** Behind Nginx/Render/Railway/Cloudflare, all users may share the proxy's single IP and hit false `429` limits together.
   - **Recommended fix:** Support configurable `TRUST_PROXY` env var (default `false` in dev, `1` when explicitly configured behind a single proxy).

6. **M4 — Express `/api` lacks CORS headers for split-origin deployments**
   - **Location:** `server/index.js:26`
   - **Evidence:** Socket.IO sets `cors: { origin: corsOrigin, credentials: true }`, while `app.use('/api', ...)` relies on same-origin proxying.
   - **Impact:** Works when proxied (Vite dev / same-origin reverse proxy), fails in split-origin production (e.g., separate frontend/backend domains).
   - **Recommended fix:** Add minimal allowlisted CORS + `Access-Control-Allow-Credentials: true` middleware for `/api` reusing `resolveCorsOrigin()` (no `*` in prod).

7. **M5 — Synchronous `scryptSync` can block the event loop during auth bursts**
   - **Location:** `server/auth.js:14-32` (`hashPassword`, `verifyPassword`)
   - **Evidence:** Uses `scryptSync` (`N=16384, r=8, p=1`).
   - **Type:** Potential risk under concurrent signup/login spikes (currently mitigated by 128-char cap + 20 req/min/IP limit).
   - **Recommended fix:** Plan async `crypto.scrypt` migration if auth concurrency grows (requires converting callers to `async/await`).

### Low
8. **L1 — `/health` endpoint omits database status**
   - **Location:** `server/index.js:43-50`
   - **Recommended fix:** Include `dbOk: Boolean(getDb())` and `node: process.version` (no secrets).

9. **L2 — Expired SQLite sessions only pruned lazily on lookup**
   - **Location:** `server/auth.js:131-133` (`getUserFromToken`)
   - **Recommended fix:** Add a periodic `unref()`'d cleanup query (`DELETE FROM sessions WHERE expires_at <= ?`) and `PRAGMA optimize` on startup/interval.

10. **L3 — Missing `engines` field in `server/package.json`**
    - **Location:** `server/package.json`
    - **Evidence:** Built-in `node:sqlite` requires Node.js `>=22.5.0`, but no `engines` constraint warns older hosts.
    - **Recommended fix:** Add `"engines": { "node": ">=22.5.0" }` to `server/package.json`.

11. **L4 — Unverified/manual backup & restore procedure**
    - **Location:** `server/db.js`, `docs/DATABASE_SCHEMA.md`
    - **Recommended fix:** Document safe SQLite online backup (`VACUUM INTO` or `.backup`) and restore procedure in a concise `docs/DEPLOYMENT.md`.

12. **L5 — Minor UI/a11y polish from Phase 6.2**
    - Secondary form controls in `MobileController.jsx` and non-auth tabs of `PlayerHub.jsx` trigger non-fatal DevTools `id`/`name` notices.
    - Previous turn's feed line briefly lingered on Turn 2's guessing screen.

### Informational
13. **I1 — `node:sqlite` ExperimentalWarning** — Expected on Node 22.14.0. Track Node LTS stabilization or consider `better-sqlite3` / PostgreSQL if scaling beyond single-instance.
14. **I2 — Tournament advancement is creator-controlled** — Documented clearly in UI (`PlayerHub.jsx`) and Phase 5 reports; not yet tied to verified in-game match results.
15. **I3 — `server/hall_of_fame.json` uses local JSON file** — Contains duplicate entries from prior test runs; consider moving to SQLite or adding deduplication in a later phase (do not reset existing user data).

---

## 4. Existing Test & Build Results (Verified in Phase 7.0)
- `cd server; node test-phase5.js`: **EXIT 0 — `ALL 16 PHASE 5 TESTS PASSED`**
- `cd server; npm test`: **EXIT 0 — `All Phase 1-4 tests passed: room ZYHG word Seahorse`** (`7.67ms` AI heuristic benchmark)
- `cd client; npm run build`: **EXIT 0 — `2282 modules transformed`, built in `5.78s`** (`PlayerHub-CRQvm3Rj.js` `23.97 kB`, gzip `6.94 kB`)
- `cd server; node test-phase4.js`: see chat summary.

---

## 5. Prioritized Phase 7 Implementation Roadmap
1. **Phase 7.1 — Production Networking & Security Hardening (High + Medium):**
   - Fix `client/src/socket.js` (`withCredentials: true` + safe same-origin fallback) **[H1, H2]**.
   - Add bounded/sweeping cleanup to `createIpLimiter` **[M1]**.
   - Add HTTP security headers middleware **[M2]**, configurable `TRUST_PROXY` **[M3]**, and split-origin `/api` CORS reusing `resolveCorsOrigin()` **[M4]**.
2. **Phase 7.2 — Operations, Health & Docs (Low):**
   - Extend `/health` with `dbOk` **[L1]**, add periodic expired-session cleanup **[L2]**, add Node `engines` field **[L3]**, and create `docs/DEPLOYMENT.md` covering env vars, reverse proxy, backup/restore, and rollback **[L4]**.
   - Add targeted regression tests for rate-limiter eviction, security headers, `/api` CORS preflight, and `/health`.
3. **Optional Future (Post-7.2):**
   - Async `crypto.scrypt` **[M5]**, automated room-to-tournament linking **[I2]**, real-time friend presence, and splitting `MobileController.jsx` / `TVView.jsx` if maintainability becomes a bottleneck.

---

## 6. Areas That Do Not Need Changes
- `DrawingCanvas.jsx` & `canvas/renderer.js` offscreen caching (already optimized in Phase 2).
- `sessionRegistry.js` single-timer expiry & revocation logic (verified in Phase 5.1/5.2).
- `progression.js` idempotent `matchId` & UTC daily claim deduplication.
- `rateLimiter.js` Socket.IO `WeakMap` sliding-window limiter.
- `roomHandlers.js` `timingSafeEqual` `player:rejoin` token + cookie re-validation.
- CSRF `Origin` + `Sec-Fetch-Site` + `IS_PROD` default `requireOriginForCookies`.
- Phase 6 design system, reusable `ui.jsx` primitives, and responsive layouts.

---

## 7. Known Limitations & Unverified Assumptions
- Load testing with high concurrent room counts (e.g., 50+ simultaneous rooms / 200+ players) has **not** been executed; practical target for Phase 7.2 benchmarking is p95 draw relay latency `<100ms` and stable heap under 500MB for 100 concurrent sockets.
- Production TLS/HTTPS termination, reverse-proxy forwarding (`X-Forwarded-For`, `Host`, `Origin`), and persistent disk mounting for `sketchrush.db` depend on the chosen hosting provider and are not verified here.
- Full assistive screen-reader testing (NVDA/VoiceOver) has not been executed.
