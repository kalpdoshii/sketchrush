# CHASE INDIA / SketchRush — Phase 8.15 Stage 6: Production Migration & Deployment Readiness Report

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0`  
**HEAD:** `c75026a8e9c421414eeb36dc4c240b5b2ac708de` (`c75026a`) + uncommitted Stages 1–5  
**Mode:** Read-only assessment  
**Executive Recommendation:** **`CONDITIONAL GO`**

> **Read-only confirmation:** Only this report was created. Zero edits were made to source code, tests, dependencies, schemas, existing reports, Render/Vercel dashboards, billing, Git state, or the `chase-india-staging` Turso database.

---

## 1. Repository Baseline & Git Status
- Branch: `feature/sketchrush-2.0` | HEAD: `c75026a8e9c421414eeb36dc4c240b5b2ac708de` (matches expected).
- **Uncommitted modified files (`18`):** `server/.env.example`, `server/auth.js`, `server/bench-phase7-3.js`, `server/chase/handlers.js`, `server/chase/persistence.js`, `server/chase/test-phase2.js`, `server/db.js`, `server/gameEngine.js`, `server/hallOfFame.js`, `server/handlers/roomHandlers.js`, `server/index.js`, `server/package-lock.json`, `server/package.json`, `server/progression.js`, `server/routes/apiRoutes.js`, `server/social.js`, `server/test-phase5.js`, `server/test-phase7-2.js`.
- **Untracked files:** `server/test-db-adapter.js` + `docs/CHASE_INDIA_PHASE8_{9,12,13,14,15_1,15_STAGE2}_*.md`.
- **Critical release note:** Render is reported to track **`main`** with **Auto-deploy: On Commit**. None of Stages 1–5 are committed yet, and `feature/sketchrush-2.0` is not merged into `main`.

## 2. Turso Integration Audit (Source-Verified)
- **Zero remaining sync DB callers in production:** Verified via repository scan — **only `server/db.js`** references `node:sqlite`, `initDatabase`, `getDb`, or `closeDatabase`. All production modules (`index.js`, `auth.js`, `progression.js`, `social.js`, `hallOfFame.js`, `chase/persistence.js`, `chase/handlers.js`, `handlers/roomHandlers.js`, `routes/apiRoutes.js`, `gameEngine.js`) use the async adapter (`getAsyncDb()`).
- **Fail-closed remote driver:** When `TURSO_DATABASE_URL` is set, `resolveDatabaseConfig()` selects `@libsql/client`, requires `TURSO_AUTH_TOKEN` for remote URLs, and **never** silently falls back to local SQLite. On remote init failure, `server/index.js` logs only `err?.code || err?.name || 'Error'` and exits `1`.
- **Startup ordering & migrations:** `start()` awaits `initAsyncDatabase()` (runs additive idempotent migrations `v1`, `v2`, `v3`) and `await loadHallOfFameFromDb()` **before** calling `http.listen()`.
- **Hall of Fame persistence:** Uses `v3` tables (`hall_of_fame_scores`, `hall_of_fame_records`) with atomic conditional upsert for `fastestGuess` (`WHERE excluded.value_ms < hall_of_fame_records.value_ms`). When `getAsyncDb()` is active, `saveHallOfFame()` writes **only to Turso** — zero local JSON writes.
- **Health & shutdown:** `GET /health` awaits `db.healthCheck()` (`200 ok` / `503 degraded`, no secrets/paths). `SIGINT`/`SIGTERM` clears timers and awaits `closeAsyncDatabase()`.
- **Error & ack handling:** Express 4 uses `asyncHandler()`; Socket.IO `on()` enforces single-ack (`acked` flag) and catches rejected promises with safe error labels.
- **Note on `halloffame.json` fallback:** `server/hallOfFame.js` still initializes `defaultStore` only when `getAsyncDb()` is `null` (local unit tests). When Turso is connected, local disk is never written.

## 3. Render Free Compatibility Findings
Using the user-supplied Render baseline (`sketchrush`, Singapore, root `server/`, `npm install`, `node index.js`, branch `main`, Auto-deploy On Commit, Render Free, `https://sketchrush-5b73.onrender.com`, no persistent disk):
- **Can run on Render Free without a persistent disk?** **YES** (with Turso configured for SQLite + Hall of Fame v3).
- **Single-instance requirement:** Mandatory (all active game state is in memory).
- **Unintended local SQLite fallback risk:** Eliminated when `TURSO_DATABASE_URL` is set (fails closed with exit `1`). When `TURSO_DATABASE_URL` is unset in `NODE_ENV=production`, `resolveDatabaseConfig()` also refuses implicit ephemeral SQLite unless `DB_PATH` is explicitly set.
- **`UNKNOWN` (unverified — no Render dashboard access):**
  - Actual Render Node.js runtime version (must be **`>=22.5.0`** even though remote Turso uses `@libsql/client`, because `server/package.json` declares `engines.node >= 22.5.0` and `db.js` statically imports `node:sqlite`).
  - Current Render instance count, env vars (`NODE_ENV`, `TRUST_PROXY`, `SERVE_CLIENT`, `CLIENT_URL`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`), and auto-deploy branch behavior.

## 4. Vercel Compatibility Findings
- `client/vercel.json` rewrites `/(.*) -> /index.html` — covers `/`, `/tv`, `/play/:code`, `/hub`, `/chase`, `/chase/:code`, `/chase/join/:code`, and `/chase/display/:code`.
- `client/src/socket.js`, `App.jsx`, and `PlayerHub.jsx` read `VITE_SERVER_URL` with `withCredentials: true` (zero local SQLite/filesystem assumptions in frontend).
- **`UNKNOWN` (no Vercel dashboard access):** Root directory (`client`), build/output overrides, production domain, actual `VITE_SERVER_URL`, and Preview env scope.

## 5. Active-Game Reliability & Restart Limitations (CRITICAL)
Turso makes **persistent records** durable — it does **NOT** make active live matches durable.

| Category | Survives Render Free Sleep / Restart / Deploy? |
| --- | --- |
| Registered accounts, profiles, sessions, friendships, blocks, reports | **YES** (Turso) |
| XP, achievements, match history, daily claims, tournaments | **YES** (Turso) |
| CHASE INDIA completed match records (`chase_matches`, `chase_match_players`) | **YES** (Turso) |
| Hall of Fame top 5 scores & fastest guess (`v3` tables) | **YES** (Turso) |
| Active SketchRush rooms, strokes, scores, timers | **NO** (in-memory) |
| Active CHASE rooms, player seats, turn timers, reconnect grace, TV pairings | **NO** (in-memory) |
| Live Socket.IO connections & presence | **NO** (clients must reconnect/re-create/re-pair) |

- Temporary Turso network blips degrade `/health` to `503` while active in-memory games keep running; `saveChaseMatch()` / `recordMatchResult()` / `saveHallOfFame()` log safe error labels without blocking `ENDED` / `GAME_OVER` broadcasts.

## 6. Backup, Recovery & Rollback Assessment
- **Backup procedure (verified in Stage 5):** `turso db shell <db> .dump > backup.sql` restored cleanly into an isolated temp SQLite DB (`integrity=ok`).
- **Free-plan PITR caveat:** Turso Free PITR window is limited; schedule periodic offline `.dump` exports stored outside Render/Git (and never commit `.sql` dumps containing user data).
- **Application rollback:** Migrations `v1–v3` are strictly additive. Rolling back Render to `c75026a` works cleanly **only if** a local DB path or compatible adapter is configured; rolling back to a pre-Turso commit loses connection to Turso-only writes unless data is exported back to SQLite.

## 7. Free-Plan Cost & Quota Assessment
- **Stage 5 verified account status:** `kalp` / `personal`, plan **`starter` (Free)**, **`Overages disabled`**.
- **Quota headroom:** `databases: 1 / 100`, `locations: 2 / 3 (67%)`, `storage: 0 B / 5.0 GB`, `rows read: 0M / 500M`, `rows written: 0M / 10M` *(metrics update asynchronously)*.
- **Separate production DB:** Recommended — do **not** reuse `chase-india-staging` for production. Creating a production DB in **`aws-ap-south-1` (Mumbai)** (same group/location as staging) avoids consuming the remaining `1` location slot!
- **Over-limit behavior:** Free plan with overages disabled blocks excess queries rather than billing automatically.
- **Production cost outlook:** Can remain **$0/month** on Turso Free + Render Free + Vercel Hobby for small party-game traffic, subject to Render Free idle spin-down.

## 8. Exact Environment-Variable Inventory (Names Only — Never Values)

### Render Backend
- `NODE_ENV` — `production`
- `TRUST_PROXY` — `1`
- `SERVE_CLIENT` — `false` (split-origin Vercel)
- `CLIENT_URL` — exact Vercel HTTPS origin (comma-separated if multiple; never `*`)
- `TURSO_DATABASE_URL` — production Turso `libsql://...` URL
- `TURSO_AUTH_TOKEN` — database-scoped production Turso auth token (**SECRET**)
- `DB_PATH` — **not needed** when `TURSO_DATABASE_URL` is set
- `GEMINI_API_KEY` — optional SketchRush bot drawing key (**SECRET**)

### Vercel Frontend
- `VITE_SERVER_URL` — `https://sketchrush-5b73.onrender.com` (no trailing slash)

## 9. Proposed Future Deployment Sequence (Do NOT Execute Without Separate Approval)
1. **[Approval]** Review and commit Stages 1–5 changes on `feature/sketchrush-2.0`.
2. **[Approval]** Create a **separate** production Turso DB (e.g. `sketchrush-prod`, recommended region `aws-ap-south-1` to stay within the Free 3-location limit) + scoped token.
3. **[Approval]** Verify/back up any existing production data before cutover.
4. **[Manual dashboard]** Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `NODE_ENV=production`, `TRUST_PROXY=1`, `SERVE_CLIENT=false`, and `CLIENT_URL` on Render **before** deploying/merging to `main`.
5. **[Manual dashboard]** Confirm Render Node `>=22.5.0` and instance count = `1`, and Vercel Root Directory = `client` + `VITE_SERVER_URL`.
6. **[Approval]** Push/merge to `main` (triggers Render Auto-deploy).
7. **[Verify]** Check `GET https://sketchrush-5b73.onrender.com/health` returns HTTP `200`, `dbOk: true`, `status: "ok"`.
8. **[Smoke test]** Test SketchRush Quick Play + Hall of Fame, CHASE 3-player + TV (`1920×1080`) pairing/endgame (spot-check TV `ENDED` hides `Rematch`/`Leave Room`), and hard-refresh `/chase/*` routes on Vercel.
9. **[Verify]** Confirm periodic `.dump` backup works against the production DB.
10. **[Rollback trigger]** Any `503 degraded`, auth failure, startup exit `1`, or CORS error → pause traffic, inspect safe error labels, fix env var or roll back Render deploy.

## 10. Outstanding Blockers & Required Decisions
1. **Commit Stages 1–5** on `feature/sketchrush-2.0` (currently uncommitted).
2. **Create separate production Turso DB** (do not reuse `chase-india-staging`).
3. **Confirm `UNKNOWN` Render & Vercel dashboard settings** (Node `>=22.5.0`, `CLIENT_URL`, `VITE_SERVER_URL`, Root Directory `client`, `TRUST_PROXY=1`, `SERVE_CLIENT=false`, `1` instance).
4. **Accept Render Free sleep limitation** (active in-memory matches reset when Render Free sleeps/restarts; durable records persist in Turso).

## 11. Exact Files Changed & Final Confirmation
- **Added (this report only):** `docs/CHASE_INDIA_PHASE8_15_STAGE6_READINESS_REPORT.md`
- **All other files untouched.** Zero writes to `chase-india-staging`, zero production DB creation, zero credentials generated/printed, zero Render/Vercel changes, zero Git operations, and zero deployments. Stopped and waiting for explicit approval.
