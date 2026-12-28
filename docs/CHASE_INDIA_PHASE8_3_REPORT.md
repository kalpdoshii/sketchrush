# CHASE INDIA — Phase 8.3: Hosting Configuration & Backup Preparation Report

**Repository:** `kalpdoshii/sketchrush`  
**Root:** `C:/Users/kalpd/OneDrive/Desktop/sketchrush`  
**Branch:** `feature/sketchrush-2.0`  
**HEAD Commit:** `0d8c28878d0ccd1ad9e2acb48c86492b684693de` (`0d8c288`)  
**Previous Phase:** Phase 8.2 (`READY FOR PHASE 8.3`)  
**Final Status:** **`READY WITH CONDITIONS`**

> **Read-only confirmation:** No deployments, dashboard changes, service creations/restarts, secret changes, disk purchases/attachments, Git staging/commits/pushes/merges/branch switches, database migrations, or application code edits were performed. Only this report was created.

---

## 1. Repository Identity & Git State
- Repository / Branch: `kalpdoshii/sketchrush` / `feature/sketchrush-2.0`
- Exact HEAD: `0d8c28878d0ccd1ad9e2acb48c86492b684693de`
- Modified tracked files (`4`): `client/src/App.jsx`, `server/config.js`, `server/db.js`, `server/index.js`
- Untracked: `client/src/chase/`, `server/chase/`, `docs/CHASE_INDIA_*.md` (including Phase 8.2 report)

## 2. Verified Application Hosting Requirements (from source)
- **Node.js engine:** `server/package.json` specifies `"engines": { "node": ">=22.5.0" }` (local: `v22.14.0`) for built-in `node:sqlite`.
- **Start command:** `node index.js` from `server/` (`server/package.json` `"start": "node index.js"`).
- **Network binding:** `http.listen(PORT, '0.0.0.0', ...)` using `resolvePort(process.env.PORT)` (`1–65535`, fallback `3001`).
- **Shared server:** Express REST (`/api`, `/health`) and Socket.IO v4 share `http.createServer(app)`.
- **Health endpoint:** `GET /health` returns HTTP `200` (`dbOk: true, status: 'ok'`) or `503` (`dbOk: false, status: 'degraded'`) with no secrets or paths.
- **SQLite path:** `process.env.DB_PATH || join(import.meta.dirname, 'sketchrush.db')` (`server/db.js:201`). WAL & SHM files sit beside `DB_PATH`.
- **Migrations:** Transactional (`BEGIN/COMMIT/ROLLBACK`) and idempotent via `schema_migrations` (`v1` SketchRush + additive `v2` CHASE INDIA).
- **SPA rewrites:** `client/vercel.json` rewrites `/(.*) -> /index.html`, covering `/`, `/tv`, `/play/:code`, `/hub`, `/chase`, `/chase/:code`, `/chase/join/:code`, and `/chase/display/:code`.
- **API & Socket origin:** `client/src/socket.js`, `client/src/App.jsx`, and `client/src/components/PlayerHub.jsx` read `import.meta.env.VITE_SERVER_URL`. Backend `resolveCorsOrigin()` strictly enforces `CLIENT_URL` in `NODE_ENV=production`.
- **SketchRush `halloffame.json` note:** `server/hallOfFame.js` reads/writes `join(import.meta.dirname, 'halloffame.json')` (not `DB_PATH`), so it does **not** sit on `/data` unless symlinked/moved in a future change.

## 3. Render Backend Configuration Checklist

| Setting | Required Value | Repo Check | Dashboard Status |
| --- | --- | --- | --- |
| Runtime | Node.js | **VERIFIED** (`server/package.json`) | **NOT VERIFIED** (no dashboard access) |
| Node version | `>=22.5.0` | **VERIFIED** (`engines.node`) | **NOT VERIFIED** |
| Root directory | `server` | **VERIFIED** | **NOT VERIFIED** |
| Start command | `node index.js` | **VERIFIED** | **NOT VERIFIED** |
| Instance count | **Exactly `1`** | **VERIFIED** (in-memory stores) | **NOT VERIFIED** |
| `NODE_ENV` | `production` | **VERIFIED** | **NOT VERIFIED** |
| `TRUST_PROXY` | `1` | **VERIFIED** (`resolveTrustProxy`) | **NOT VERIFIED** |
| `SERVE_CLIENT` | `false` | **VERIFIED** (`index.js:71`) | **NOT VERIFIED** |
| `CLIENT_URL` | Exact Vercel HTTPS origin | **VERIFIED** (`resolveCorsOrigin`) | **NOT VERIFIED** |
| `DB_PATH` | `/data/sketchrush.db` | **VERIFIED** (`db.js:201`) | **NOT VERIFIED** |
| Persistent disk mount | `/data` | **NOT APPLICABLE** (no `render.yaml`) | **NOT VERIFIED** |

## 4. Actual Render Plan & Persistent Disk Findings
- **Dashboard access:** Unavailable in this environment.
- **Actual Render service plan:** **`NOT VERIFIED`**
- **Persistent disk availability / mount / size / usage:** **`NOT VERIFIED`**
- **Platform requirement:** Render's ephemeral container filesystem does **not** survive restarts or redeploys. A Render Persistent Disk mounted at `/data` with `DB_PATH=/data/sketchrush.db` is required for persistent accounts, match history, and CHASE INDIA stats (`chase_matches`, `chase_match_players`).

## 5. Single-Instance Architecture & Restart Limitations
- **Why exactly `1` instance is required:** The following live state is stored strictly in process memory (`Map`s and Node timers):
  - SketchRush `roomStore` (rooms, players, spectators, drawing state, timers).
  - CHASE INDIA `chaseRoomStore` (rooms, player membership, `displays`, `pendingPairings`, turn & reconnect timers).
  - `sessionRegistry` (live Socket.IO account/session mapping).
  - Multiple instances without a shared state layer (e.g., Redis) would split sockets across processes and break rooms, TV pairing, turn sync, and revocation.
- **What happens on backend restart:**
  - **Lost:** Active in-memory SketchRush & CHASE INDIA rooms, pending pairings, active display sessions, and active timers. (Clients must re-create/re-join/re-pair.)
  - **Survives (with persistent disk at `/data`):** Accounts, sessions, friendships, achievements, daily claims, tournaments, SketchRush match history, and CHASE INDIA completed-match history (`chase_matches`, `chase_match_players`).

## 6. Vercel Frontend Configuration Checklist

| Setting | Required Value | Repo Check | Dashboard Status |
| --- | --- | --- | --- |
| Root directory | `client` | **VERIFIED** | **NOT VERIFIED** |
| Framework preset | Vite | **VERIFIED** (`vite ^6.0.0`) | **NOT VERIFIED** |
| Build command | `npm run build` | **VERIFIED** (`client/package.json`) | **NOT VERIFIED** |
| Output directory | `dist` | **VERIFIED** | **NOT VERIFIED** |
| SPA rewrite rule | `/(.*) -> /index.html` | **VERIFIED** (`client/vercel.json`) | **NOT VERIFIED** |
| `VITE_SERVER_URL` | `https://<render-domain>` (no trailing `/`) | **VERIFIED** (`socket.js`, `App.jsx`, `PlayerHub.jsx`) | **NOT VERIFIED** |

- Client-side routes (`/chase`, `/chase/:code`, `/chase/join/:code`, `/chase/display/:code`) expose zero private data in URLs or QR codes.

## 7. Environment Variable Inventory

### Render Backend
| Variable | Required? | Expected Value / Placeholder | Secret? | Dashboard Verified? |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | Required | `production` | No | **NOT VERIFIED** |
| `PORT` | Platform-assigned | Managed by Render | No | **NOT VERIFIED** |
| `TRUST_PROXY` | Recommended | `1` | No | **NOT VERIFIED** |
| `SERVE_CLIENT` | Recommended | `false` (split-origin Vercel) | No | **NOT VERIFIED** |
| `CLIENT_URL` | Required | `https://<vercel-domain>` | No | **NOT VERIFIED** |
| `DB_PATH` | Required (disk) | `/data/sketchrush.db` | No | **NOT VERIFIED** |
| `MAX_ROOMS`, `MAX_PLAYERS_PRIVATE`, `MAX_PLAYERS_PUBLIC`, `ROOM_IDLE_MINUTES` | Optional | Defaults `200`, `10`, `8`, `10` | No | **NOT VERIFIED** |
| `RL_TV_OPEN`, `RL_JOIN`, `RL_QUICK_JOIN`, `RL_WORD_SUBMIT`, `RL_GUESS` | Optional | Numeric overrides | No | **NOT VERIFIED** |
| `GEMINI_API_KEY` | Optional | SketchRush bot drawing only (unused by CHASE) | **Yes** | **NOT VERIFIED** |

### Vercel Frontend
| Variable | Required? | Expected Value / Placeholder | Secret? | Dashboard Verified? |
| --- | --- | --- | --- | --- |
| `VITE_SERVER_URL` | Required | `https://<render-domain>` | No | **NOT VERIFIED** |

## 8. SQLite Migration & Persistence Review
- **Schema version:** `2` (`schema_migrations` table).
- **Migration `v1`:** SketchRush core tables (`users`, `sessions`, `matches`, `match_players`, `achievements`, `user_achievements`, `friendships`, `blocks`, `reports`, `daily_claims`, `tournaments`, `tournament_entries`).
- **Migration `v2` (CHASE INDIA, additive & idempotent):**
  - `chase_matches` (`idx_chase_matches_created`)
  - `chase_match_players` (`idx_chase_match_players_user`, `ON DELETE CASCADE` on `match_id`, `ON DELETE SET NULL` on `user_id`)
- **WAL implications:** Active writes live in `sketchrush.db-wal` until checkpointed; copying only `sketchrush.db` while running risks an inconsistent/stale snapshot.

## 9. Safe Backup Procedure (Do Not Execute in Phase 8.3)
1. Confirm actual production `DB_PATH` on Render (e.g., `/data/sketchrush.db`).
2. Take a consistent backup using SQLite's online backup API (`VACUUM INTO '/data/backups/sketchrush-YYYYMMDD-HHMMSS.db';` or `sqlite3 "$DB_PATH" ".backup '<backup-path>'"`) — **never** copy only the live `.db` file without WAL checkpointing/online backup.
3. Also copy `server/halloffame.json` if actively used in production.
4. Record timestamp, file size, and SHA-256 checksum.
5. Verify the backup opens cleanly and passes `PRAGMA integrity_check;` plus a row-count check on `schema_migrations` and `users`.
6. Store a protected copy outside the Render container/deployment directory.

## 10. Safe Restoration Procedure (Do Not Execute in Phase 8.3)
1. Stop application writes (pause/stop the Render service).
2. Move/preserve the current `.db`, `-wal`, and `-shm` files to a timestamped recovery folder.
3. Copy the verified backup file to `DB_PATH` (removing stale `-wal`/`-shm` files).
4. Confirm file ownership and read/write permissions for the Node service user.
5. Start the application and check `GET /health` (`HTTP 200`, `dbOk: true`).
6. Verify `schema_migrations` version and key table counts (`users`, `matches`, `chase_matches`).
7. Run quick SketchRush + CHASE INDIA smoke tests.

## 11. Future Deployment Sequence (Do Not Execute Yet)
1. **[User approval]** Approve Phase 8.2 commit plan (4 atomic commits on `feature/sketchrush-2.0`).
2. **[Local]** Commit reviewed files cleanly.
3. **[User approval]** Push to GitHub.
4. **[Render dashboard]** Verify service plan, Node `>=22.5.0`, instance count = `1`, and `/data` Persistent Disk.
5. **[Render shell / backup]** Create and verify pre-deploy SQLite backup (plus `halloffame.json` if present).
6. **[Render dashboard]** Confirm env vars (`NODE_ENV`, `TRUST_PROXY`, `SERVE_CLIENT`, `CLIENT_URL`, `DB_PATH`).
7. **[Render]** Deploy backend and confirm clean startup logs.
8. **[HTTP check]** Confirm `GET https://<render-domain>/health` returns `200` + `dbOk: true`.
9. **[Render]** Verify SQLite file exists on `/data` (not ephemeral container dir).
10. **[Vercel dashboard]** Confirm Root Directory `client`, Build `npm run build`, Output `dist`, and `VITE_SERVER_URL`.
11. **[Vercel]** Deploy frontend.
12. **[Browser]** Hard-refresh `/`, `/chase`, `/chase/join/TEST`, `/chase/display/TEST` and confirm SPA loads + Socket.IO connects.
13. **[Browser]** Run 3-player + TV (`1920×1080`) smoke test (including quick check that TV `ENDED` screen hides `Rematch`/`Leave Room`).
14. **[Browser]** Verify SketchRush Quick Play, `/hub`, `/tv`, `/play/:code`.
15. **[Optional, approved]** Verify persistence after one controlled Render restart.

## 12. Rollback Plans
- **Backend (Render):** Redeploy previous healthy commit (`0d8c288`). Migration `v2` is purely additive, so older code ignores `chase_matches` / `chase_match_players` safely without dropping data.
- **Frontend (Vercel):** Promote the previous healthy Vercel deployment. Verify `VITE_SERVER_URL` still points to the live Render origin.
- **Database (only if corruption/data loss occurs):** Preserve current DB files first, stop writes, restore the verified pre-deploy backup (noting that writes created after the backup timestamp would be lost), verify `PRAGMA integrity_check;`, and restart.

## 13. Outstanding User Decisions
1. Confirm actual **Render service plan**, **Node version (`>=22.5.0`)**, **instance count (`1`)**, and whether a **Persistent Disk at `/data`** is already attached (or approve adding one).
2. Confirm **Vercel Root Directory (`client`)** and exact production **`VITE_SERVER_URL`** / **`CLIENT_URL`** origins.
3. Approve the **4-commit plan** from Phase 8.2 before any Git commit/push.

## 14. Actions Not Performed
No deployments, dashboard edits, service restarts, secret changes, disk purchases/attachments, DNS/billing changes, DB migrations/backups/restores, Git operations, or source/config edits were performed.
