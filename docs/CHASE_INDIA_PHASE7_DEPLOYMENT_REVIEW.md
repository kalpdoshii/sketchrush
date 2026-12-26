# CHASE INDIA — Phase 7: Deployment Readiness Review

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (`0d8c288` + uncommitted CHASE INDIA Phases 1–6.4)  
**Target Architecture:** Vercel (frontend) + Render (backend) + SQLite (`node:sqlite`) + Socket.IO  
**Mode:** Read-only audit and deployment planning  
**Final Overall Status:** **`READY WITH CONDITIONS`**

> No deployments, Git commits/pushes/merges/branch switches, secret changes, disk attachments, or application code modifications were performed in this phase.

---

## 1. Executive Summary
CHASE INDIA — Ahmedabad Edition is technically ready to run alongside SketchRush 2.0 on the existing Vercel + Render + Socket.IO + SQLite stack. All security controls, unicast privacy guarantees, allowlisted TV display serializers, additive SQLite v2 migrations, and automated regression suites pass.

Deployment is classified **`READY WITH CONDITIONS`** rather than unconditional because there is **no `render.yaml` in the repository**, so several critical Render/Vercel platform settings **require manual confirmation before deploying**:
1. Render **single instance** (`1` instance max — in-memory room & display state).
2. Render **Node.js `>=22.5.0`** runtime (required for built-in `node:sqlite`).
3. Render **persistent disk** mounted at `/data` with `DB_PATH=/data/sketchrush.db` (without it, restarts/redeploys wipe accounts, match history, and CHASE INDIA stats).
4. Explicit **`CLIENT_URL`** (Vercel HTTPS origin), **`TRUST_PROXY=1`** on Render, and **`VITE_SERVER_URL`** (Render HTTPS origin) on Vercel.

---

## 2. Repository & Branch State

| Check | Status | Evidence |
| --- | --- | --- |
| Repository / Branch | **PASS** | `kalpdoshii/sketchrush` / `feature/sketchrush-2.0` |
| HEAD Commit | **PASS** | `0d8c288` |
| Uncommitted Work | **WARNING** | Modified: `client/src/App.jsx`, `server/config.js`, `server/db.js`, `server/index.js`. Untracked: `client/src/chase/`, `server/chase/`, `docs/CHASE_INDIA_*.md`. Must be reviewed and committed intentionally before deploying from GitHub. |
| `.gitignore` safety | **PASS** | Ignores `node_modules/`, `.env*`, `dist/`, `build/`, `*.log`, `server/halloffame.json`, `server/bot-cache.json`, `server/sketchrush.db*`. |

---

## 3. Node.js Runtime Compatibility

| Check | Status | Evidence |
| --- | --- | --- |
| Local Node.js runtime | **PASS** | `v22.14.0` (satisfies `>=22.5.0`) |
| `server/package.json` `engines` | **PASS** | `"engines": { "node": ">=22.5.0" }` |
| `node:sqlite` usage | **WARNING** | Built-in `DatabaseSync` (`server/db.js`) emits expected `ExperimentalWarning: SQLite is an experimental feature` on Node 22.14.0. Zero native addon build step needed. |
| Render runtime configuration | **NEEDS MANUAL CONFIRMATION** | No `render.yaml` exists in the repo. Verify Render service uses Node `>=22.5.0` (via `NODE_VERSION` env var or `engines.node`). |
| Vercel build/runtime | **PASS** | Pure Vite static build (`client/package.json`: `"build": "vite build"`); zero server-side `node:sqlite` usage in `client/`. |
| Dependency compatibility | **PASS** | Zero new npm dependencies added for CHASE INDIA (`express ^4.21.2`, `socket.io ^4.8.1`, `react ^18.3.1`, `socket.io-client ^4.8.1`, `qrcode.react ^4.2.0`, `lucide-react ^1.94.0`, `vite ^6.0.0`). |

---

## 4. Render Backend Audit

| Check | Status | Evidence |
| --- | --- | --- |
| Entry point | **PASS** | `server/package.json` `"start": "node index.js"` |
| Port binding | **PASS** | `http.listen(PORT, '0.0.0.0', ...)` using `resolvePort(process.env.PORT)` (validates `1–65535`, defaults to `3001`) |
| Express + Socket.IO server | **PASS** | `new Server(http, ...)` attached to shared `http.createServer(app)` |
| WebSocket upgrade support | **PASS** | Native Socket.IO v4 WebSocket + long-polling fallback |
| CORS / Origin restriction | **PASS** | `resolveCorsOrigin()` uses explicit `CLIENT_URL` comma-separated list; **denies** cross-origin requests if unset in `NODE_ENV=production` |
| Health check endpoint | **PASS** | `GET /health` returns `{ ok, dbOk, status: 'ok'|'degraded', rooms, maxRooms, uptime }` with HTTP `200` / `503` |
| Graceful shutdown | **PASS** | `SIGINT`/`SIGTERM` clear room, CHASE, and session timers, call `sessionRegistry.clearAll()`, `closeDatabase()`, and `io.close()` |
| Startup migrations | **PASS** | `initDatabase()` runs idempotently inside `try/catch` (falls back cleanly to guest-only degraded mode if SQLite fails) |
| Error handling & logging | **PASS** | Unified `on()` wrapper isolates socket errors, enforces per-socket rate limits, normalizes plain-object payloads; no raw secrets logged |
| Security headers | **PASS** | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, HSTS over HTTPS in prod |
| `render.yaml` present | **WARNING** | Not present in repo (`Test-Path render.yaml` = `False`). Platform settings must be verified manually in Render dashboard. |

---

## 5. SQLite Persistence Assessment

| Question | Finding | Status |
| --- | --- | --- |
| Default DB location | `process.env.DB_PATH \|\| join(import.meta.dirname, 'sketchrush.db')` (`server/db.js:201`) | **WARNING** |
| Survives Render restart/redeploy without disk? | **NO.** Render's ephemeral container filesystem wipes local files on every restart/redeploy. | **BLOCKER (if disk absent)** |
| Persistent disk required? | **YES** — mount a Render Persistent Disk at `/data` and set `DB_PATH=/data/sketchrush.db`. | **NEEDS MANUAL CONFIRMATION** |
| WAL & permissions | `PRAGMA journal_mode = WAL;`, `PRAGMA foreign_keys = ON;`, `PRAGMA busy_timeout = 5000;` — WAL/SHM files live beside `DB_PATH` inside `/data`. | **PASS** |
| Consequences of losing DB | All registered accounts, sessions, friendships, achievements, daily claims, tournaments, SketchRush match history, and CHASE INDIA completed-match history (`chase_matches`, `chase_match_players`) are lost. Live gameplay continues in memory. | **WARNING** |
| Startup migration safety | Wrapped in `BEGIN/COMMIT/ROLLBACK` tracked by `schema_migrations` (`v1` + additive `v2`). | **PASS** |

---

## 6. Socket.IO Deployment Assessment

| Check | Status | Evidence |
| --- | --- | --- |
| Client URL configuration | **PASS** | `client/src/socket.js` uses `import.meta.env.VITE_SERVER_URL` (same-origin if unset; never falls back to `localhost` in prod). |
| Credentials / cookies | **PASS** | `withCredentials: true` on Socket.IO client and `credentials: true` on server CORS. |
| Reconnection & rejoin | **PASS** | Socket.IO `connectionStateRecovery` (120s) + CHASE `chase:room:rejoin` & `chase:display:rejoin` with hashed server tokens and in-memory `useRef` client credentials. |
| **Single-instance requirement** | **WARNING** | Both `roomStore` (SketchRush) and `chaseRoomStore` (CHASE INDIA rooms, `displays`, `pendingPairings`, turn timers) are **in-memory `Map`s**. Horizontal scaling (`>1` Render instance) will break room lookup, TV pairing, and gameplay. **Run exactly 1 Render instance.** |
| Sticky sessions | **PASS** (1 instance) | Required only if ever scaling beyond 1 instance (which would also require a shared adapter/store such as Redis). |
| Payload size cap | **PASS** | `maxHttpBufferSize: 512 * 1024` (512 KB). |

---

## 7. Vercel Frontend Audit

| Check | Status | Evidence |
| --- | --- | --- |
| Build command | **PASS** | `vite build` (`client/package.json`) |
| Output directory | **PASS** | `dist` |
| Root directory | **NEEDS MANUAL CONFIRMATION** | Confirm Vercel Root Directory is set to `client`. |
| SPA rewrite rule | **PASS** | `client/vercel.json`: `{ "source": "/(.*)", "destination": "/index.html" }` |
| API & Socket URL | **PASS** | `VITE_SERVER_URL` read in `App.jsx`, `PlayerHub.jsx`, and `socket.js`. |
| HTTPS / WSS compatibility | **PASS** | Using `https://<render-service>.onrender.com` for `VITE_SERVER_URL` automatically upgrades Socket.IO to `wss://`. |
| Code splitting | **PASS** | `ChaseApp` (`35.31 kB`) and `ChaseDisplay` (`9.52 kB`) are lazy-loaded; zero impact on SketchRush initial load. |

---

## 8. Route & SPA Rewrite Assessment

| Route | Handler in `client/src/App.jsx` | Direct Refresh Behavior (with `client/vercel.json`) | Status |
| --- | --- | --- | --- |
| `/` | `<Home />` | Serves `index.html` → React | **PASS** |
| `/chase` | Lazy `<ChaseApp />` | Rewritten to `/index.html` → React | **PASS** |
| `/chase/:code` | Lazy `<ChaseApp initialCode={code} />` | Rewritten to `/index.html` → React | **PASS** |
| `/chase/join/:code` | Lazy `<ChaseApp initialCode={subCode} />` | Rewritten to `/index.html` → React | **PASS** |
| `/chase/display/:code` | Lazy `<ChaseDisplay code={subCode} />` | Rewritten to `/index.html` → React | **PASS** |
| `/tv`, `/play/:code`, `/hub` | Existing SketchRush lazy views | Unchanged | **PASS** |

---

## 9. Environment-Variable Inventory

| Variable | Used by | Required | Secret? | Purpose |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | Server (`config.js`, `index.js`, `apiRoutes.js`) | Yes (`production`) | No | Enables prod CORS/CSRF strictness, HSTS, static serving defaults |
| `PORT` | Server (`config.js`, `index.js`) | Render-assigned | No | HTTP listen port (`1–65535`, fallback `3001`) |
| `DB_PATH` | Server (`db.js`) | **Yes on Render** | No | Persistent SQLite path (e.g. `/data/sketchrush.db`) |
| `CLIENT_URL` | Server (`config.js`, `index.js`, `apiRoutes.js`) | **Yes on Render** | No | Comma-separated allowed Vercel origin(s) for credentialed CORS/CSRF (never `*`) |
| `TRUST_PROXY` | Server (`config.js`, `index.js`) | Recommended (`1` on Render) | No | Trusted reverse proxy hop count for accurate client IPs & secure cookies |
| `SERVE_CLIENT` | Server (`index.js`) | Optional (`false` on split-origin) | No | Set `false` when frontend is hosted on Vercel |
| `MAX_ROOMS` | Server (`config.js`) | No (default `200`) | No | Max concurrent SketchRush rooms |
| `MAX_PLAYERS_PRIVATE` | Server (`config.js`) | No (default `10`) | No | Max private SketchRush room players |
| `MAX_PLAYERS_PUBLIC` | Server (`config.js`) | No (default `8`) | No | Max public SketchRush room players |
| `ROOM_IDLE_MINUTES` | Server (`config.js`) | No (default `10`) | No | Idle cleanup timeout for SketchRush rooms |
| `RL_TV_OPEN`, `RL_JOIN`, `RL_QUICK_JOIN`, `RL_WORD_SUBMIT`, `RL_GUESS` | Server (`config.js`) | No | No | Optional per-socket rate-limit tuning |
| `GEMINI_API_KEY` | Server (`botDraw.js:305`) | No (optional) | **Yes** | Optional SketchRush AI bot drawing key (not used by CHASE INDIA) |
| `VITE_SERVER_URL` | Client (`socket.js`, `App.jsx`, `PlayerHub.jsx`) | **Yes on Vercel** | No | Full Render backend HTTPS origin (no trailing slash) |

---

## 10. Security Review

| Area | Status | Notes |
| --- | --- | --- |
| Auth & session validation | **PASS** | HttpOnly cookies, hashed tokens, `sessionRegistry` revocation on logout/delete/expiry |
| CHASE player membership | **PASS** | `requirePlayer()` / `requireHost()` guards + Phase 6.2.1 duplicate-room & identity-switch prevention |
| TV pairing & revocation | **PASS** | 6-char one-time code, 2-min TTL, SHA-256 hashed + `timingSafeEqual`, max 3 displays, host revoke/revoke-all |
| Fugitive privacy & allowlist | **PASS** | Strictly unicast player state; `serializeForDisplay()` explicit allowlist verified recursively |
| Rate limiting | **PASS** | Per-socket `RATE_LIMITS` on every `chase:*` and `chase:display:*` event + IP limiter on REST |
| CORS & CSRF | **PASS** | Explicit `CLIENT_URL` in prod; no `*` fallback |
| Secrets in bundle/URL/storage | **PASS** | QR encodes only `/chase/join/<CODE>`; session/display tokens live strictly in memory (`useRef`) |
| Production error hygiene | **PASS** | `/health` exposes no DB paths, credentials, or stack traces |

---

## 11. Database & Migration Review
- **Status:** **`PASS`**
- Migration `v1`: SketchRush tables (`users`, `sessions`, `matches`, `match_players`, `achievements`, `user_achievements`, `friendships`, `blocks`, `reports`, `daily_claims`, `tournaments`, `tournament_entries`).
- Migration `v2` (CHASE INDIA, additive & idempotent): `chase_matches` and `chase_match_players` (`ON DELETE CASCADE` on `match_id`, `ON DELETE SET NULL` on `user_id` — preserves SketchRush history if accounts are deleted).
- Completed-match persistence (`saveChaseMatch`) is idempotent (`INSERT OR IGNORE`) and never stores hidden routes, secrets, or tokens.

---

## 12. Scaling & Architecture Assessment

```
Players' Phones (3–8) + TV Display (0–3)
        │  HTTPS (static React SPA)
        ▼
  Vercel Frontend (client/dist, client/vercel.json SPA rewrites)
        │  WSS / HTTPS (Socket.IO + REST, withCredentials: true, explicit CORS)
        ▼
  Render Backend (SINGLE instance, Node >=22.5.0)
   ├── Express REST API (/api, /health)
   ├── Socket.IO (SketchRush + namespaced chase:* / chase:display:*)
   ├── In-memory roomStore & chaseRoomStore (rooms, displays, timers)
   └── SQLite (node:sqlite, WAL mode)
        ▼
  Render Persistent Disk (/data/sketchrush.db)
```

- **Backend restarts:** In-memory active rooms and active TV pairings end cleanly (users re-create rooms / re-pair TVs); completed matches, accounts, and SketchRush history persist on `/data/sketchrush.db`.
- **Multiple instances:** Not supported with the current in-memory room stores. Redis (or a shared state adapter) would only be needed if horizontal scaling beyond 1 Render instance becomes a requirement.

---

## 13. SketchRush Regression Results
All suites executed in Phase 6.4 (with zero source changes since) passed with **exit code `0`**:
- `cd server; node chase/test-phase1.js` — **9/9 PASS**
- `cd server; node chase/test-phase2.js` — **4/4 PASS**
- `cd server; node chase/test-phase4.js` — **10/10 PASS**
- `cd server; node chase/test-phase6-2.js` — **4/4 PASS**
- `cd server; node chase/test-phase6-4.js` — **3/3 PASS**
- `cd server; npm test` — **PASS** (`All Phase 1-4 tests passed: room UQSS word Snail`, `4.27ms` AI benchmark)
- `cd client; npm run build` — **PASS** (`2299 modules`, `4.52s`)

---

## 14. Outstanding Phase 6.4 Follow-Ups
1. **Host lobby select `id`/`name` (`ChaseLobby.jsx`):** `Max Rounds` and `Escape Unlock` `<select>` elements lack `id`/`name`, causing 1 minor DevTools notice. **Non-blocking** (recommended tiny polish before/after release).
2. **Full real-time 12-round live browser playthrough to `ENDED` + rematch click-through:** Covered by deterministic unit/integration tests (`test-phase1.js`, `test-phase6-2.js`, `test-phase6-4.js`), not played out across 12 live rounds in Chrome. **Non-blocking** (include a quick Capture or Escape smoke check post-deploy).

---

## 15. Deployment Prerequisites (Verify Manually Before Deploying)
- [ ] Review and commit the CHASE INDIA working tree changes on `feature/sketchrush-2.0` (and merge/target the branch connected to Vercel & Render).
- [ ] Confirm Render backend runs **Node `>=22.5.0`** and **1 instance**.
- [ ] Confirm Render Persistent Disk is attached at `/data` with **`DB_PATH=/data/sketchrush.db`**.
- [ ] Confirm Render env vars: `NODE_ENV=production`, `CLIENT_URL=https://<vercel-domain>`, `TRUST_PROXY=1`, `SERVE_CLIENT=false`.
- [ ] Confirm Vercel Root Directory = `client`, Build Command = `vite build`, Output Directory = `dist`, and `VITE_SERVER_URL=https://<render-domain>`.

---

## 16. Proposed Deployment Sequence (Do Not Execute Yet)
1. **Pre-deployment backup:** Snapshot/copy existing production SQLite DB (and `halloffame.json`, if used) from Render `/data` before deploying. *Fail → abort until backup succeeds.*
2. **Render configuration verification:** Confirm Node `>=22.5.0`, 1 instance, Persistent Disk `/data`, and env vars above.
3. **Vercel configuration verification:** Confirm Root Directory `client`, `VITE_SERVER_URL`, and `client/vercel.json`.
4. **Deploy Render backend first:** Deploy branch → watch startup logs for `SketchRush server on :<PORT>` and zero migration errors. *Fail → roll back to previous Render deploy.*
5. **Health check:** `GET https://<render-domain>/health` must return HTTP `200` with `dbOk: true, status: "ok"`. *Fail → check `DB_PATH` & disk mount; roll back if degraded.*
6. **Deploy Vercel frontend:** Deploy branch so `/chase`, `/chase/join/:code`, `/chase/display/:code` point to the live Render backend. *Fail → promote previous Vercel deployment.*
7. **Live Socket.IO & SPA check:** Refresh `/chase`, `/chase/join/TEST`, `/chase/display/TEST` directly on Vercel (confirm 200 React SPA, no 404) and confirm `Online` / `Live` Socket.IO badge.
8. **3-player CHASE INDIA + TV pairing smoke test:** Create room on host phone, approve TV pairing at `1920×1080`, join 2 players via QR, start game, execute 1 Fugitive Walk move + 1 Detective move + 1 chat message, confirm zero leaks and zero console errors.
9. **Persistence verification:** Confirm `/health` stays `dbOk: true` after a controlled Render restart and prior SketchRush data remains intact.
10. **SketchRush regression smoke test:** Verify Home Quick Play, Player Hub, `/tv`, and `/play/:code`.

---

## 17. Rollback Plan
1. **Frontend rollback (Vercel):** Instantly promote the previous healthy Vercel deployment from Vercel Deployments dashboard.
2. **Backend rollback (Render):** Redeploy/roll back to the previous healthy commit (`0d8c288`) on Render. Because migration `v2` is **purely additive** (`chase_matches`, `chase_match_players`), rolling back the backend code is safe without dropping tables.
3. **Database restore (only if corruption occurs):** Stop Render service, restore the pre-deploy SQLite backup (removing stale `-wal`/`-shm` files from the failed run), and restart on the rolled-back backend.

---

## 18. Risks & Limitations
- **`node:sqlite` experimental status on Node 22:** Expected warning in logs; stable in tested flows, monitor on future Node upgrades.
- **Single-instance constraint:** Scaling Render horizontally (`>1` instance) breaks room/display state without Redis/shared store.
- **In-memory client credentials (`useRef`):** Full page reload on a phone/TV drops active CHASE session and requires re-joining/re-pairing (intentional security trade-off).
- **Render free-tier spin-down:** If using a free Render plan, cold starts take ~30–60s and may interrupt active games; free plans also lack persistent disks.

---

## 19. Exact Files Inspected
`client/vercel.json`, `client/package.json`, `client/vite.config.js`, `client/.env.example`, `client/src/App.jsx`, `client/src/socket.js`, `server/package.json`, `server/.env.example`, `server/config.js`, `server/index.js`, `server/db.js`, `server/routes/apiRoutes.js`, `server/chase/roomStore.js`, `server/chase/persistence.js`, `.gitignore`, and `docs/CHASE_INDIA_PHASE6_{1_ARCHITECTURE,2_REPORT,2_1_REPORT,3_REPORT,3_1_REPORT,4_REPORT}.md`.

## 20. Files Modified in Phase 7
- **Added (documentation only):** `docs/CHASE_INDIA_PHASE7_DEPLOYMENT_REVIEW.md`
- **Application / config / DB files modified:** None.
