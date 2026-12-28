# CHASE INDIA — Phase 8.4: Pre-Deployment Go/No-Go Review

**Repository:** `kalpdoshii/sketchrush`  
**Root:** `C:/Users/kalpd/OneDrive/Desktop/sketchrush`  
**Branch:** `feature/sketchrush-2.0`  
**HEAD Commit:** `0d8c28878d0ccd1ad9e2acb48c86492b684693de` (`0d8c288`)  
**Previous Phase:** Phase 8.3 (`READY WITH CONDITIONS`)  
**Final Decision:** **`CONDITIONAL GO — ACTIONS REQUIRED`**

> **Read-only confirmation:** No deployments, dashboard changes, secret edits, disk purchases/attachments, source/config edits, database migrations/backups/restores, or Git staging/commits/pushes/merges/branch switches were performed. Only this report was created.

---

## 1. Repository & Git State
- Repository / Branch: `kalpdoshii/sketchrush` / `feature/sketchrush-2.0`
- Exact HEAD: `0d8c28878d0ccd1ad9e2acb48c86492b684693de`
- `git diff --check`: Clean (zero whitespace issues; standard LF→CRLF notice only)
- Tracked modified (`4` files, unchanged since Phase 8.2): `client/src/App.jsx`, `server/config.js`, `server/db.js`, `server/index.js`
- Untracked: `client/src/chase/` (`13`), `server/chase/` (`23`), `docs/CHASE_INDIA_*.md` (`22` including Phase 8.2 & 8.3 reports; Phase 8.4 brings total to `23`)

## 2. Hall of Fame Persistence Investigation (`BLOCKED` until resolved or confirmed non-critical)

### Exact Source Findings
- **File:** `server/hallOfFame.js` (`HOF_FILE = join(import.meta.dirname, 'halloffame.json')`)
- **Only consumer:** `server/gameEngine.js` (lines `8`, `193`, `584–587`). **Not used by CHASE INDIA.**
- **Lifecycle:**
  - Read once synchronously at module startup (`readFileSync`); defaults to `{ topScores: [], fastestGuess: null }` if missing/invalid.
  - Served from memory via `getHallOfFame()` inside SketchRush room state (`gameEngine.js:193`).
  - Updated and written synchronously via `writeFileSync(HOF_FILE, ...)` at match end (`gameEngine.js:584–587`); silently swallows write errors.
  - Automatically recreated on next SketchRush match finish if missing.
  - Single-process Node.js avoids multi-thread write races, though `writeFileSync` is non-atomic on crash.
  - Ignored by `.gitignore` (`server/halloffame.json`).
  - **Ephemerality risk:** On Render, `import.meta.dirname` lives on the ephemeral container filesystem, so `halloffame.json` is **lost on every restart/redeploy** and is **not** automatically covered by a `/data/sketchrush.db` backup.

### Options Compared (No Implementation Done)

| Option | Advantages | Risks / Effort | Source / Data Changes | Backup & SketchRush Effect |
| --- | --- | --- | --- | --- |
| **A — Move JSON to persistent `/data` path** (`HOF_PATH` env var or `join(dirname(DB_PATH), 'halloffame.json')`) | Minimal diff (3–5 lines), zero DB schema change, keeps exact JSON format & backward compat | Non-atomic `writeFileSync` remains unless write-temp+rename added | Tiny change in `server/hallOfFame.js` (optional `HOF_PATH` env var) | Backed up alongside `/data/sketchrush.db`; **no change to SketchRush behavior** |
| **B — Migrate into SQLite** | Atomic transactional writes, single backup artifact (`sketchrush.db`) | Requires schema migration v3, migration logic for existing JSON, and new tests | New migration in `server/db.js`, rewrite `server/hallOfFame.js`, add tests | Single backup covers both; slight risk of regression if rushed pre-deploy |
| **C — Retain existing ephemeral path** | Zero code changes | **Loses SketchRush Hall of Fame on every restart/redeploy** | None | Not durable unless treated as explicitly ephemeral/non-critical |

### Recommendation
**Option A (configurable persistent path under `/data`, e.g., `process.env.HALL_OF_FAME_PATH || join(dirname(DB_PATH), 'halloffame.json')`)** — smallest safe change, preserves exact SketchRush behavior and JSON format, requires zero DB schema changes, and co-locates all persistent data on the single Render `/data` disk. *(Note: Not implemented in this read-only phase.)*

## 3. Render Dashboard Findings
Dashboard access is unavailable in this environment — all account-specific settings remain **`NOT VERIFIED`**:
- Service plan, Persistent Disk attachment/mount (`/data`)/size/usage, instance count (must be **`1`**), Node runtime version (`>=22.5.0`), and env vars (`NODE_ENV`, `TRUST_PROXY`, `SERVE_CLIENT`, `CLIENT_URL`, `DB_PATH`).
- Source-code requirements are fully verified (`node index.js`, `0.0.0.0:$PORT`, shared Express + Socket.IO, `/health`, `resolveCorsOrigin()`).

## 4. Vercel Dashboard Findings
Dashboard access is unavailable — all account-specific settings remain **`NOT VERIFIED`**:
- Root Directory (`client`), Framework (`Vite`), Build Command (`npm run build`), Output Directory (`dist`), production domain, and `VITE_SERVER_URL`.
- Repo config verified: `client/vercel.json` rewrites `/(.*) -> /index.html` covering `/`, `/tv`, `/play/:code`, `/hub`, `/chase`, `/chase/:code`, `/chase/join/:code`, and `/chase/display/:code`.

## 5. Backend, Database, Backup & Restoration Readiness
- **SQLite persistence:** `DB_PATH` respected (`server/db.js:201`), WAL/SHM colocated, migrations `v1` + additive `v2` transactional & idempotent, `/health` reports `dbOk` (`200` / `503`).
- **Single-instance constraint:** In-memory `roomStore`, `chaseRoomStore`, `displays`, `pendingPairings`, `sessionRegistry`, and timers require **exactly `1` Render instance**. Restarts clear active matches/pairings while preserving SQLite records on `/data`.
- **Backup procedure (documented, not executed):** SQLite online backup (`VACUUM INTO` or `sqlite3 .backup`) + `halloffame.json` (once resolved) + SHA-256 + `PRAGMA integrity_check;` stored off-container.
- **Restore procedure (documented, not executed):** Stop writes → preserve current `.db`/`-wal`/`-shm` → copy verified backup (clear stale `-wal`/`-shm`) → verify ownership/permissions → start → check `/health` + `schema_migrations` + table counts + smoke tests.

## 6. Git Release Preparation
- The Phase 8.2 **4-group commit plan** remains appropriate:
  1. **Group A:** `server/chase/` (`23` files)
  2. **Group B:** `client/src/chase/` (`13` files)
  3. **Group C:** `4` modified SketchRush integration files (`client/src/App.jsx`, `server/config.js`, `server/db.js`, `server/index.js`)
  4. **Group D:** `docs/CHASE_INDIA_*.md` (now **`23` files** — includes Phase 8.2, 8.3, and 8.4 reports)
- **New files since Phase 8.2:** `docs/CHASE_INDIA_PHASE8_3_REPORT.md` and `docs/CHASE_INDIA_PHASE8_4_REPORT.md` (docs only; Group D).
- **Files to exclude from commit:** Ignored local DBs (`server/sketchrush.db*`), `server/halloffame.json`, `node_modules/`, `client/dist/`.

## 7. Complete Go/No-Go Checklist

| # | Area | Status | Notes |
| --- | --- | --- | --- |
| 1 | Application source readiness | **PASS** | Phases 1–8.1 complete; all 6 backend suites + `client/npm run build` pass (`EXIT 0`) |
| 2 | Hall of Fame durability | **FAIL (ephemeral)** | Hardcoded to `import.meta.dirname/halloffame.json`; Option A recommended |
| 3 | Render persistent disk | **NOT VERIFIED** | No dashboard access; required at `/data` with `DB_PATH=/data/sketchrush.db` |
| 4 | Render single-instance setting | **NOT VERIFIED** | Must be exactly `1` instance |
| 5 | Render environment variables | **NOT VERIFIED** | Must confirm `NODE_ENV`, `TRUST_PROXY`, `SERVE_CLIENT`, `CLIENT_URL`, `DB_PATH` |
| 6 | Vercel project configuration | **NOT VERIFIED** | Must confirm Root Directory `client`, `VITE_SERVER_URL` |
| 7 | SQLite backup readiness | **PASS** | Documented WAL-safe online backup & integrity-check procedure |
| 8 | Database restoration readiness | **PASS** | Documented safe restore & validation procedure |
| 9 | Git commit preparation | **PASS** | Clean 4-group commit plan; zero secrets or tracked DBs |
| 10 | Security and privacy | **PASS** | Unicast state, allowlisted TV, hashed tokens, zero secrets, rate limits |
| 11 | SketchRush regression risk | **PASS** | Minimal `+85/-2` integration diff; `npm test` passes |
| 12 | CHASE INDIA multiplayer & TV readiness | **PASS** | 3p/8p, abilities, reconnect, capture/ENDED/rematch verified (`ChaseResults.jsx` TV button fix visually recheck on post-deploy smoke test) |

## 8. Exact Actions Required Before Separate Deployment Approval
1. **Hall of Fame persistence:** Decide Option A (recommended: move to `DB_PATH` directory / `HALL_OF_FAME_PATH`), Option B (SQLite), or explicitly accept ephemeral `halloffame.json` (Option C).
2. **Render dashboard confirmation:** Verify plan supports persistent disk, `/data` mount attached, `DB_PATH=/data/sketchrush.db`, Node `>=22.5.0`, **1 instance**, `NODE_ENV=production`, `TRUST_PROXY=1`, `SERVE_CLIENT=false`, `CLIENT_URL=https://<vercel-domain>`.
3. **Vercel dashboard confirmation:** Verify Root Directory `client`, Build `npm run build`, Output `dist`, `VITE_SERVER_URL=https://<render-domain>`.
4. **Git commit & push (separate explicit approval):** Execute the 4-group commit plan on `feature/sketchrush-2.0`.
5. **Pre-deploy backup:** Take & verify SQLite online backup (and `halloffame.json` if present) before deploying.

## 9. Final Decision
### **`CONDITIONAL GO — ACTIONS REQUIRED`**
The CHASE INDIA codebase, security/privacy model, migrations, and test suites are ready. Deployment should proceed **only after** the actions in Section 8 are completed and deployment is explicitly authorized in a separate step.

## 10. Explicit Confirmation
No deployment, dashboard modification, secret change, disk purchase/attachment, source/config edit, DB migration/backup/restore, or Git staging/commit/push/merge/branch switch occurred in Phase 8.4.
