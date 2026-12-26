# CHASE INDIA / SketchRush — Phase 8.9: Render & Vercel Hosting Configuration Audit

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0`  
**HEAD:** `c75026a8e9c421414eeb36dc4c240b5b2ac708de` (`c75026a`)  
**Mode:** Read-only hosting audit  
**Final Status:** **`READY WITH CONDITIONS`**

> **Read-only & access note:** No Render or Vercel dashboard access, CLI authentication, or API tokens are available in this environment. No settings, env vars, secrets, disks, Git commits, pushes, merges, or deployments were modified. All account-specific dashboard values are marked **`NOT VERIFIED`** and require manual inspection by the repository owner.

---

## 1. Repository Baseline (`VERIFIED`)
- Root: `C:/Users/kalpd/OneDrive/Desktop/sketchrush`
- Branch: `feature/sketchrush-2.0` (exact match)
- HEAD: `c75026a8e9c421414eeb36dc4c240b5b2ac708de` (exact match)
- Working tree: Clean (`git status --short` empty before creating this report)
- Approved commits present:
  - `61bc6a5` `feat(chase): add multiplayer game and integrate persistent storage`
  - `c75026a` `docs(chase): document implementation and deployment readiness`

## 2. Render Service Identification & Configuration

| Setting | Required Value | Source Code | Render Dashboard |
| --- | --- | --- | --- |
| Service name / ID / plan | Existing SketchRush Web Service | `NOT APPLICABLE` | **NOT VERIFIED** |
| Service type | Web Service | **VERIFIED** (`express` + `socket.io`) | **NOT VERIFIED** |
| Runtime | Node.js | **VERIFIED** | **NOT VERIFIED** |
| Node version | `>=22.5.0` | **VERIFIED** (`server/package.json` `engines.node`) | **NOT VERIFIED** |
| Instance count | **Exactly `1`** | **VERIFIED** (in-memory stores/timers) | **NOT VERIFIED** |
| Start command | `node index.js` (from `server/`) | **VERIFIED** (`server/package.json`) | **NOT VERIFIED** |
| Port & bind address | `$PORT` on `0.0.0.0` | **VERIFIED** (`server/index.js:145`) | **NOT VERIFIED** |
| Persistent disk exists & mounted | `/data` on backend service | `NOT APPLICABLE` (no `render.yaml`) | **NOT VERIFIED** |
| Disk capacity & write permissions | Sufficient free space, Node writable | `NOT APPLICABLE` | **NOT VERIFIED** |

### Render Environment Variables Presence Check (No Values Printed)

| Variable | Required Value | Source Code | Render Dashboard |
| --- | --- | --- | --- |
| `NODE_ENV` | `production` | **VERIFIED** | **NOT VERIFIED** |
| `TRUST_PROXY` | `1` | **VERIFIED** | **NOT VERIFIED** |
| `SERVE_CLIENT` | `false` | **VERIFIED** | **NOT VERIFIED** |
| `CLIENT_URL` | `https://<actual-vercel-domain>` | **VERIFIED** (`resolveCorsOrigin()`, no `*` fallback) | **NOT VERIFIED** |
| `DB_PATH` | `/data/sketchrush.db` | **VERIFIED** (`server/db.js:201`) | **NOT VERIFIED** |
| `HALL_OF_FAME_PATH` | `/data/halloffame.json` *(optional if `DB_PATH=/data/sketchrush.db`)* | **VERIFIED** (`server/hallOfFame.js` auto-derives `dirname(DB_PATH)/halloffame.json`) | **NOT VERIFIED** |

## 3. Vercel Project Configuration

| Setting | Required Value | Source Code | Vercel Dashboard |
| --- | --- | --- | --- |
| Project / domain | Existing SketchRush Vercel project | `NOT APPLICABLE` | **NOT VERIFIED** |
| Root directory | `client` | **VERIFIED** | **NOT VERIFIED** |
| Framework | Vite | **VERIFIED** (`vite ^6.0.0`) | **NOT VERIFIED** |
| Build command | `npm run build` | **VERIFIED** (`client/package.json`) | **NOT VERIFIED** |
| Output directory | `dist` | **VERIFIED** | **NOT VERIFIED** |
| SPA rewrite | `/(.*) -> /index.html` (covers `/chase/*`) | **VERIFIED** (`client/vercel.json`) | **NOT VERIFIED** |
| `VITE_SERVER_URL` (Production) | `https://<actual-render-domain>` | **VERIFIED** (`socket.js`, `App.jsx`, `PlayerHub.jsx`) | **NOT VERIFIED** |
| `VITE_SERVER_URL` (Preview) | Intended preview/staging URL | `NOT APPLICABLE` | **NOT VERIFIED** |

## 4. Cross-Service Compatibility
- **Source-level (`VERIFIED`):** Credentialed CORS matches `CLIENT_URL`; Socket.IO uses `withCredentials: true` and `VITE_SERVER_URL`; HTTPS upgrades Socket.IO to `wss://`; no wildcard CORS in production; single-instance requirement documented; persistent storage covers both SQLite (`DB_PATH`) and Hall of Fame (`HALL_OF_FAME_PATH` / `dirname(DB_PATH)`).
- **Dashboard-level (`NOT VERIFIED`):** Actual `CLIENT_URL` ↔ Vercel domain match, actual `VITE_SERVER_URL` ↔ Render domain match, Preview env scope, and Render disk mount require owner confirmation in the dashboards.

## 5. Production Data Safety
- Whether current production backend uses the same Render service & persistent storage: **`NOT VERIFIED`**.
- **Pre-deploy backup required:** Yes — run SQLite online backup (`VACUUM INTO` or `sqlite3 .backup`) and back up existing `halloffame.json` if present before deploying.
- **Manual Hall of Fame migration:** If production currently has a `halloffame.json` outside `/data`, copy it to `/data/halloffame.json` before the first restart after deploying.
- **Branch/merge impact:** Merging `feature/sketchrush-2.0` into the Vercel/Render production branch will trigger deployment if auto-deploy is enabled (`NOT VERIFIED`).

## 6. Blockers & Required Manual Actions (Owner Checklist)
1. Confirm on **Render dashboard**: service plan supports Persistent Disk, disk mounted at **`/data`**, instance count = **`1`**, Node **`>=22.5.0`**, and all 5–6 env vars above are set.
2. Confirm on **Vercel dashboard**: Root Directory = **`client`**, Build = **`npm run build`**, Output = **`dist`**, and Production **`VITE_SERVER_URL`** matches the Render HTTPS URL (no trailing slash).
3. Take & verify a **pre-deploy backup** of production SQLite DB (and `halloffame.json` if present).
4. Notice: `docs/CHASE_INDIA_PHASE8_9_HOSTING_AUDIT.md` is now an untracked doc file locally (not committed or pushed, per read-only boundaries).

## 7. Overall Hosting Readiness
**`READY WITH CONDITIONS`** — Application source code, runtime config, CORS/Socket.IO contracts, SPA rewrites, and persistent storage logic are **all verified in the repository**. Deployment awaits owner confirmation of the `NOT VERIFIED` Render & Vercel dashboard settings above.
