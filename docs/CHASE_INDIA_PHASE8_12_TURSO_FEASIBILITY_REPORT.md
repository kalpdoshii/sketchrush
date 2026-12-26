# CHASE INDIA / SketchRush — Phase 8.12: Turso Compatibility & Migration Feasibility Audit

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0`  
**HEAD:** `c75026a8e9c421414eeb36dc4c240b5b2ac708de` (`c75026a`)  
**Mode:** Read-only audit & feasibility assessment  
**Final Recommendation:** **`FEASIBLE WITH CONDITIONS`**

> **Read-only confirmation:** No dependencies installed, no source/config files edited, no Turso account/database/token created, no Render/Vercel settings changed, no migrations run, and no Git operations performed.

---

## 1. Repository Baseline (`VERIFIED`)
- Root: `C:/Users/kalpd/OneDrive/Desktop/sketchrush`
- Branch: `feature/sketchrush-2.0` | HEAD: `c75026a8e9c421414eeb36dc4c240b5b2ac708de`
- Untracked local file: `docs/CHASE_INDIA_PHASE8_9_HOSTING_AUDIT.md` (untouched).

## 2. Existing Database Architecture (`VERIFIED`)
- Single SQLite engine (`node:sqlite` `DatabaseSync`, schema version `2`, `WAL` mode, `foreign_keys = ON`, `busy_timeout = 5000`).
- **Only `6` production files** touch the database directly:
  1. `server/db.js` (sole importer of `node:sqlite`)
  2. `server/index.js` (`initDatabase`, `closeDatabase`, `/health` check)
  3. `server/auth.js`
  4. `server/progression.js`
  5. `server/social.js`
  6. `server/chase/persistence.js`
- **Test/benchmark consumers (`5` files):** `server/test-phase5.js`, `server/test-phase7-2.js`, `server/test-phase7-4.js`, `server/chase/test-phase2.js`, `server/bench-phase7-3.js`.
- **Indirect callers:** `server/routes/apiRoutes.js` (REST handlers) and Socket.IO handlers calling `auth.js`/`progression.js`/`social.js`.

## 3. SQLite API Dependency Inventory (`REQUIRES ADAPTATION`)
Every consumer relies on **synchronous** `node:sqlite` methods:
- `db.exec(sql)` (DDL, `PRAGMA`, `BEGIN;`/`COMMIT;`/`ROLLBACK;`)
- `db.prepare(sql).get(...)` / `.all(...)` / `.run(...)`
- `PRAGMA journal_mode = WAL;`, `PRAGMA foreign_keys = ON;`, `PRAGMA busy_timeout = 5000;`

`@libsql/client` is **asynchronous (`Promise`-based)** and has **no `.prepare()` method** — it uses `execute({ sql, args })`, `batch(stmts, mode)`, and `transaction(mode)`.

## 4. SQL Compatibility Matrix

| Feature | Status | Notes |
| --- | --- | --- |
| Schema v1 & v2 DDL (`CREATE TABLE/INDEX IF NOT EXISTS`) | **COMPATIBLE** | Standard SQLite DDL; run via `client.batch()` |
| `PRIMARY KEY`, `UNIQUE`, `FOREIGN KEY ... ON DELETE CASCADE/SET NULL` | **COMPATIBLE** | Supported by libSQL |
| `INSERT OR IGNORE`, `ON CONFLICT ... DO UPDATE SET` | **COMPATIBLE** | Standard SQLite upsert syntax |
| Positional `?` parameter binding | **COMPATIBLE** | Map `.run(...args)` → `{ sql, args }` |
| `BEGIN;` / `COMMIT;` / `ROLLBACK;` via `exec()` | **REQUIRES ADAPTATION** | Replace with `client.batch(stmts, 'write')` or `client.transaction('write')` |
| `PRAGMA journal_mode = WAL;` / `busy_timeout` | **REQUIRES ADAPTATION** | Managed server-side by Turso; skip on remote `libsql://` URLs |
| Synchronous `getDb()` / `prepare()` API | **REQUIRES ADAPTATION** | Must convert DB layer & callers to `async/await` |

## 5. Turso SDK & Node.js Compatibility (`VERIFIED`)
- **Official SDK:** `@libsql/client` (`createClient({ url, authToken })`).
- **Node.js compatibility:** Supports Node.js LTS/22+ (no experimental `node:sqlite` warning needed for remote Turso connections).
- **Auth:** `TURSO_DATABASE_URL` (`libsql://...`) + `TURSO_AUTH_TOKEN` (keep strictly server-side; never expose to Vercel/client).
- **Local dev option:** Same `@libsql/client` works with `file:./sketchrush.db` (no token needed) — or keep `node:sqlite` adapter for zero-network tests.

## 6. Transaction & Concurrency Analysis
- **Multi-step atomic writes** (`server/db.js` migrations, `server/auth.js` guest upgrade, `server/chase/persistence.js` `saveChaseMatch`): map cleanly to `client.batch(..., 'write')` or `const tx = await client.transaction('write')` with `try/commit/catch/rollback`.
- **Network latency & failures:** Remote HTTPS/WebSocket round-trips add latency (vs. local sub-ms SQLite) and can transiently fail. Add request timeouts and graceful `dbOk: false` handling on `/health` (`503`) so transient outages do not crash active in-memory games.

## 7. Hall of Fame Migration Assessment (`COMPATIBLE` — Optional)
- Current `server/hallOfFame.js` uses a JSON file (`HALL_OF_FAME_PATH`), which **still requires a persistent disk** on Render Free unless migrated to Turso!
- **Recommended migration:** Add an additive `v3` table (`hall_of_fame_scores` + `hall_of_fame_records` key-value for `fastestGuess`).
  - Seed existing JSON entries once idempotently (`INSERT OR IGNORE` keyed on `(name, score, played_at)`).
  - Eliminates concurrent file-write corruption and removes the **last** filesystem persistence dependency on Render Free.
  - Keep `server/hallOfFame.js` returning the exact `{ topScores, fastestGuess }` structure expected by `gameEngine.js`.

## 8. Active Multiplayer State Recovery Assessment (`VERIFIED` — Critical Limitation)
**Turso alone does NOT recover interrupted live matches on Render Free spin-down/restart.**
The following remain strictly **in memory**:
- Active SketchRush rooms, strokes, scores, and timers (`roomStore`).
- Active CHASE INDIA rooms, player membership, `displays`, `pendingPairings`, turn & reconnect timers (`chaseRoomStore`).
- Live Socket.IO session registry (`sessionRegistry`).

When Render Free sleeps (after idle) or restarts:
- **Survives in Turso:** Registered accounts, sessions, friendships, achievements, daily claims, tournaments, SketchRush match history, CHASE INDIA completed matches, and (once migrated) Hall of Fame.
- **Lost on sleep/restart:** Active in-memory matches, active TV pairings, and timers. Recovering active games across restarts would be a separate architectural phase (periodic encrypted state snapshots + timer reconstruction).

## 9. Turso Free Starter Plan Operational Assessment (`VERIFIED` via official docs)

| Metric | Free Starter Plan Allowance | Notes |
| --- | --- | --- |
| Databases | Up to **500** databases | Only **1** needed |
| Total Storage | **5 GB – 9 GB** pooled *(verify exact quota on signup)* | SketchRush + CHASE INDIA uses a few MB |
| Rows Read / mo | **500M – 1B** | Indexed queries keep usage tiny |
| Rows Written / mo | **10M** | Very ample for party-game workloads |
| Over-limit behavior | Queries return `BLOCKED` (no surprise billing on free tier) | Safe for hobby/free use |
| Backups / PITR | Extended PITR reserved for paid tiers (Hobby/Scaler) | Use periodic SQL export/dump script for free-tier backups |

*Note: Exact current quota numbers can shift slightly; verify on Turso's dashboard at account creation (`NOT VERIFIED` for user's account).*

## 10. Option A vs Option B Comparison

| Criterion | Option A — Replace `node:sqlite` directly | Option B — Lightweight DB Adapter (Recommended) |
| --- | --- | --- |
| Code diff | Smaller short-term | Slightly larger up front, much cleaner long-term |
| Local/offline tests | Requires `libsql` file URL or mock | Keeps existing fast local SQLite option alongside Turso |
| Provider lock-in | High | Low (single module `server/db/` boundary) |
| Risk of breaking SketchRush | Medium | Low (can test both adapters against identical contract) |

## 11. Recommended Migration Architecture
- **Option B (minimal async adapter)** behind `server/db.js`:
  - `getDb()` returns an async interface (`get(sql, args)`, `all(sql, args)`, `run(sql, args)`, `batch(stmts)`, `transaction(fn)`, `healthCheck()`).
  - Driver selected by env var: `TURSO_DATABASE_URL` present → `@libsql/client`; otherwise local SQLite (`file:...` or `node:sqlite` wrapper).
  - Migrate **all 6** production modules to `async/await` (`auth.js`, `progression.js`, `social.js`, `chase/persistence.js`, `apiRoutes.js` route callbacks, `index.js`).
  - Add additive migration `v3` to move Hall of Fame into Turso (removing the last persistent-disk need).

## 12. Estimated Implementation Phases
1. **Phase A — Adapter & Migrations:** Add `@libsql/client`, build async adapter + v3 Hall of Fame tables + unit tests.
2. **Phase B — Module Conversion:** Convert `auth.js`, `progression.js`, `social.js`, `chase/persistence.js`, `hallOfFame.js`, `routes/apiRoutes.js`, and `index.js` (`/health`).
3. **Phase C — Regression & Parity Testing:** Run all SketchRush & CHASE INDIA suites against local file DB + optional staging Turso DB.
4. **Phase D — Render Free Env Setup & Smoke Test:** Set `TURSO_DATABASE_URL` & `TURSO_AUTH_TOKEN`, verify `/health` and persistence across Render sleep/restart.

## 13. Testing & Rollback Plan
- **Testing:** Run `test-halloffame.js`, `npm test`, `test-phase5.js`, `test-phase7-2.js`, `test-phase7-4.js`, `chase/test-phase1/2/4/6-2/6-4.js`, and `client/npm run build`.
- **Rollback:** Keep the previous commit (`c75026a`) intact so Render can roll back cleanly; keep local JSON/SQLite backup prior to cutover.

## 14. Blockers & Unresolved Questions
- Converting sync → async touches `apiRoutes.js` and `auth.js` callers — must be done carefully with full regression testing.
- Render Free still spins down after idle, interrupting active in-memory games (Turso solves **data persistence**, not **always-on compute**).
- Free-tier Turso backup/PITR limits mean periodic logical exports are recommended.

---

**Final Recommendation: `FEASIBLE WITH CONDITIONS`** — Turso/libSQL is well-suited to remove the Render persistent-disk requirement for **all persistent data** (SketchRush accounts/history, CHASE INDIA completed matches, and Hall of Fame via v3 migration). Proceed only as a dedicated async-adapter migration phase with full regression testing and clear acceptance that Render Free idle spin-downs still reset in-memory active games.
