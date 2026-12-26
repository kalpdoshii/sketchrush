# CHASE INDIA / SketchRush — Phase 8.13: Turso Migration Implementation Blueprint

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0`  
**HEAD:** `c75026a8e9c421414eeb36dc4c240b5b2ac708de` (`c75026a`)  
**Mode:** Read-only planning & blueprint  
**Final Recommendation:** **`READY FOR IMPLEMENTATION`**

> **Read-only confirmation:** No code changes, dependency installs, Turso account/database creation, credentials, Render/Vercel edits, migrations, Git operations, or deployments were performed. Only this blueprint was created.

---

## 1. Repository Baseline
- Root: `C:/Users/kalpd/OneDrive/Desktop/sketchrush`
- Branch: `feature/sketchrush-2.0` | HEAD: `c75026a8e9c421414eeb36dc4c240b5b2ac708de`
- Untracked local docs (preserved): `docs/CHASE_INDIA_PHASE8_9_HOSTING_AUDIT.md`, `docs/CHASE_INDIA_PHASE8_12_TURSO_FEASIBILITY_REPORT.md`

## 2. Complete Dependency Inventory (Exhaustive Call-Chain Trace)

### Production Files (`11` total)

| File | Current Behavior | Required Modification | Risk | Tests Required |
| --- | --- | --- | --- | --- |
| `server/db.js` | Sync `node:sqlite` (`DatabaseSync`), `v1` + `v2` migrations | Async adapter supporting local SQLite & `@libsql/client`, add `v3` HOF tables, `healthCheck()` | **High** | New adapter contract test + all DB suites |
| `server/auth.js` | Sync session/user CRUD + guest upgrade tx | Convert DB functions to `async`, use `transaction()` for guest upgrade | **High** | `test-phase5.js`, `test-phase7-2.js`, `test-phase7-4.js` |
| `server/progression.js` | Sync match history, XP, achievements, daily claim | Convert DB functions to `async`, use `batch()`/`transaction()` | **Medium** | `test-phase5.js` |
| `server/social.js` | Sync friends, blocks, reports, leaderboard, tournaments | Convert DB functions to `async`, keep sync pure helpers | **Medium** | `test-phase5.js` |
| `server/chase/persistence.js` | Sync `saveChaseMatch()` (`BEGIN`/`COMMIT`/`ROLLBACK`) | Convert to `async` using `db.transaction()` | **Medium** | `chase/test-phase2.js`, `chase/test-phase6-4.js` |
| `server/hallOfFame.js` | Sync JSON file (`HALL_OF_FAME_PATH` / `DB_PATH`) | Add async DB-backed store (keeping in-memory cache for sync `getHallOfFame()` reads in `state:sync`) + JSON fallback for offline/local | **Medium** | `test-halloffame.js` + `npm test` |
| `server/routes/apiRoutes.js` | Sync Express 4 route handlers + `requireAuth` | Wrap async routes with `asyncHandler(fn)` so rejections hit Express error handler cleanly; `await` auth/social/progression | **High** | `test-phase5.js`, `test-phase7-1.js`, `test-phase7-4a.js` |
| `server/handlers/roomHandlers.js` | Calls `getUserFromToken()` sync on join/rejoin | `await getUserFromToken()` (no change to Socket.IO event contract) | **Medium** | `npm test`, `test-phase5.js` |
| `server/chase/handlers.js` | Calls `getUserFromToken()` & `saveChaseMatch()` | `await` both calls (fire-and-forget safe catch for `saveChaseMatch` so DB blips never block `ENDED` broadcast) | **Medium** | `chase/test-phase2.js`, `chase/test-phase6-2.js`, `chase/test-phase6-4.js` |
| `server/gameEngine.js` | Calls `recordMatchResult()` & `saveHallOfFame()` | Trigger async persistence with safe `.catch()` error logging; keep `getHallOfFame()` reading the fast in-memory cache | **Low** | `npm test`, `test-phase4.js` |
| `server/index.js` | Sync `initDatabase()`, `/health`, sync `on()` wrapper | `await initDatabase()` at startup, `async` `/health` calling `db.healthCheck()`, update `on()` wrapper to `Promise.resolve(fn(data, ack)).catch(...)` | **High** | `test-phase7-2.js`, `test-phase7-4a.js` |

### Test & Benchmark Files (`6` total to update for `await`)
`server/test-phase5.js`, `server/test-phase7-2.js`, `server/test-phase7-4.js`, `server/chase/test-phase2.js`, `server/test-halloffame.js`, `server/bench-phase7-3.js`.

## 3. Database Adapter Design (`server/db.js`)

```text
get(sql, args = [])        -> Promise<row | undefined>
all(sql, args = [])        -> Promise<row[]>
run(sql, args = [])        -> Promise<{ changes: number, lastInsertRowid?: number | bigint }>
batch(statements, mode)    -> Promise<result[]>      // statements: [{ sql, args }]
transaction(callback)      -> Promise<T>             // passes tx with get/all/run; auto commit/rollback
healthCheck()              -> Promise<boolean>       // SELECT 1 with short timeout
close()                    -> Promise<void>
```

### Driver Selection Rules
- Env vars: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `DB_PATH`.
- **If `TURSO_DATABASE_URL` is non-empty:**
  - Require `TURSO_AUTH_TOKEN` for remote `libsql://` / `https://` URLs. **Fail startup loudly if missing** (never log the token; never silently fall back to ephemeral local SQLite in production!).
  - Use `@libsql/client` `createClient({ url, authToken })`. Skip local `WAL`/`busy_timeout` PRAGMAs.
- **If `TURSO_DATABASE_URL` is absent:**
  - In `NODE_ENV=development` / test: use local `node:sqlite` wrapped in the identical async interface (zero network, instant tests).
  - In `NODE_ENV=production`: require explicit `DB_PATH` (or fail loudly with clear warning if unconfigured — do not silently lose data unless intentionally running persistent-disk mode).
- **Compatibility:** Existing SQL stays unchanged (`?` positional binding, `INSERT OR IGNORE`, `ON CONFLICT ... DO UPDATE SET`, `FOREIGN KEY`). Only `BEGIN`/`COMMIT`/`ROLLBACK` and `prepare()` calls are replaced by adapter methods.

## 4. Async Conversion & Error-Handling Notes
- Express 4 requires `const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);` on every async route.
- Socket.IO `on()` wrapper in `server/index.js` must handle rejected promises:
  ```js
  Promise.resolve().then(() => fn(data, ack)).catch(err => {
    console.error(`[socket:${eventName}] unhandled error:`, err?.message || err);
    ack({ error: 'Unexpected server error.' });
  });
  ```
- **No Socket.IO event contract changes** — client bundle requires zero changes.

## 5. Additive Schema v3 Design (Hall of Fame)

Preserves existing public shape `{ topScores: [{ name, score, date }], fastestGuess: { name, ms, secs } | null }`:

```sql
CREATE TABLE IF NOT EXISTS hall_of_fame_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_name TEXT NOT NULL,
  score INTEGER NOT NULL,
  played_at INTEGER NOT NULL,
  UNIQUE(player_name, score, played_at)
);
CREATE INDEX IF NOT EXISTS idx_hof_scores_desc ON hall_of_fame_scores(score DESC, played_at ASC);

CREATE TABLE IF NOT EXISTS hall_of_fame_records (
  key TEXT PRIMARY KEY,
  player_name TEXT NOT NULL,
  value_ms INTEGER NOT NULL,
  secs_label TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

- Purely **additive** & transactional inside `schema_migrations` (`version = 3`).
- `UNIQUE(player_name, score, played_at)` guarantees idempotent `INSERT OR IGNORE` seeding from legacy `halloffame.json`.
- Malformed legacy JSON during manual import triggers explicit error (never silently discarded).
- Keep only top 5 scores ordered by `score DESC, played_at ASC` when populating the cached `getHallOfFame()` object.

## 6. One-Time Existing Data Migration Procedure (Not Executed Yet)
1. Back up production SQLite via online backup (`VACUUM INTO` / `sqlite3 .backup`) + record SHA-256.
2. Back up `halloffame.json` (if present) + validate JSON syntax.
3. Create Turso database + generate scoped read-write token (store only in Render env vars).
4. Run schema migrations `v1 → v2 → v3` against the new Turso DB.
5. Run a one-time idempotent import script (`INSERT OR IGNORE` preserving primary keys & timestamps).
6. Verify row counts across every table (`users`, `sessions`, `matches`, `match_players`, `achievements`, `user_achievements`, `friendships`, `blocks`, `reports`, `daily_claims`, `tournaments`, `tournament_entries`, `chase_matches`, `chase_match_players`, `hall_of_fame_scores`, `hall_of_fame_records`).
7. Spot-check representative records and foreign keys.
8. Run read-only parity check before flipping Render env vars.
9. Keep original backups intact for rollback.

## 7. Transaction & Concurrency Strategy

| Operation | Strategy | Idempotency / Retry Rule |
| --- | --- | --- |
| Schema migrations (`v1–v3`) | `batch(..., 'write')` per migration | `schema_migrations` version check; safe to re-run |
| Guest account upgrade (`auth.js`) | `transaction()` (check conflict → update user → delete old sessions) | Safe on conflict rollback; never blind-retry on timeout |
| Session creation (`auth.js`) | Single `run()` `INSERT` | Token hash PK prevents duplicates |
| CHASE match completion (`persistence.js`) | `transaction()` (`INSERT OR IGNORE` match + players) | Idempotent on `matchId` (`changes === 0` short-circuits) |
| SketchRush match result (`progression.js`) | `transaction()` | Idempotent on `match_id` |
| Hall of Fame update (`hallOfFame.js`) | `INSERT OR IGNORE` + atomic conditional `UPDATE` for `fastestGuess` | `WHERE value_ms > excluded.value_ms` prevents slower record overwriting faster one |

## 8. Render Free Resilience
- **Cold starts / sleep:** Render Free sleeps when idle. First request wakes the server and connects to Turso over HTTPS/WebSocket.
- **Turso timeouts / outage:** Wrap `healthCheck()` with a short timeout; `/health` returns `503 { ok: true, dbOk: false, status: 'degraded' }` while active in-memory games keep running uninterrupted.
- **Active games on restart:** **Turso alone does NOT restore interrupted live matches.** Active SketchRush & CHASE rooms, `displays`, `pendingPairings`, and turn/reconnect timers remain in memory. A separate future phase (encrypted periodic state snapshots + timer reconstruction) would be required if crash/sleep recovery of active matches is ever desired.

## 9. Testing Matrix
- **New adapter contract test (`server/test-db-adapter.js`):** local SQLite (and optional Turso staging when env vars provided) — CRUD, `?` binding, `batch()`, `transaction()` commit & rollback, FK constraints, concurrent writes, outage handling, `healthCheck()`.
- **Existing regression suites (all must pass with exit `0`):**
  `test-halloffame.js`, `npm test`, `test-phase5.js`, `test-phase7-1.js`, `test-phase7-2.js`, `test-phase7-4.js`, `test-phase7-4a.js`, `chase/test-phase1.js`, `chase/test-phase2.js`, `chase/test-phase4.js`, `chase/test-phase6-2.js`, `chase/test-phase6-4.js`, and `client/npm run build`.

## 10. Backup & Rollback
- **Pre-migration:** Retain local/Render SQLite online backup + `halloffame.json`.
- **Turso free-tier backups:** Use periodic logical export (`turso db shell <db> .dump > backup.sql` or scripted SQL dump) since extended PITR is paid-tier only.
- **Rollback:** Migrations `v1–v3` are strictly additive. Rolling Render back to commit `c75026a` (without `TURSO_DATABASE_URL`) immediately restores the previous local-SQLite runtime cleanly.

## 11. Security & Cost Controls
- **Turso Free limits (verified in Phase 8.12):** Up to 500 DBs, 5–9 GB storage, 500M–1B rows read/mo, 10M rows written/mo. Over-limit returns `BLOCKED` (no surprise billing on free tier).
- **Secrets:** Store `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` strictly in Render dashboard env vars (never in Git, never prefixed `VITE_`, never logged).
- **Rotation:** Create new token → update Render env var → redeploy → revoke old token.
- **Env separation:** Local dev/tests default to local SQLite; use a separate staging Turso DB if testing remote writes.

## 12. Staged Implementation Plan (Approval Gate After Every Stage)

| Stage | Scope | Files | Acceptance Gate |
| --- | --- | --- | --- |
| **Stage 1** | Add `@libsql/client`, build async adapter + v3 HOF tables + adapter contract tests | `server/package.json`, `server/db.js`, `server/test-db-adapter.js` | Adapter tests pass locally (`EXIT 0`) |
| **Stage 2** | Convert DB modules & Hall of Fame to async | `server/auth.js`, `server/progression.js`, `server/social.js`, `server/hallOfFame.js`, `server/chase/persistence.js` | Unit tests pass |
| **Stage 3** | Update Express, Socket.IO wrappers & callers | `server/index.js`, `server/routes/apiRoutes.js`, `server/handlers/roomHandlers.js`, `server/chase/handlers.js`, `server/gameEngine.js` | Full regression suite + client build pass (`EXIT 0`) |
| **Stage 4** | Update test scripts & `.env.example` | `server/test-phase5.js`, `server/test-phase7-2.js`, `server/test-phase7-4.js`, `server/chase/test-phase2.js`, `server/test-halloffame.js`, `server/.env.example` | All suites green |
| **Stage 5** | Manual Turso staging DB test + one-time import script (optional) | One-time migration script (not run automatically) | Staging parity & restart persistence verified |
| **Stage 6** | Explicit deploy approval: set Render env vars, deploy, smoke test | Render dashboard (manual) | `/health` `dbOk: true` + SketchRush/CHASE smoke tests |

## 13. Risks & Unresolved Questions
- **Async conversion surface area:** Express 4 & Socket.IO `on()` wrappers must catch rejected promises cleanly (explicitly designed above).
- **Network latency:** Remote Turso round-trips are slower than local SQLite (`~10–80ms` vs `<1ms`), affecting REST/auth routes and match-end saves (not live in-memory drawing/gameplay frames!).
- **Turso quota drift:** Confirm exact current free-tier storage/row quotas in the Turso dashboard when creating the DB.
- **No active-game recovery across Render Free sleep:** Remains an explicit, documented non-goal for this migration.

---

**Final Recommendation: `READY FOR IMPLEMENTATION`** — The blueprint is complete, minimal, backward-compatible, and keeps every stage independently reviewable and reversible. Waiting for your explicit approval before beginning Stage 1.
