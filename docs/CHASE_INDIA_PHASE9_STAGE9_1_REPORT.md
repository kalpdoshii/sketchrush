# SketchRush 2.0 — Phase 9, Stage 9.1: Read-Only Repository & Multiplayer Architecture Inventory

**Repository:** `kalpdoshii/sketchrush` (`C:\Users\kalpd\OneDrive\Desktop\sketchrush`)  
**Branch:** `feature/sketchrush-2.0` (`0e06809edcea8b288c046fc5519cdfd21d5bfd27`, local/remote-tracking `0/0`)  
**Latest Production `main` Commit (prior Stage 19.44/19.48 evidence):** `14b29609951dab430d2138614d332b02a272a677` (`14b2960`)  
**Mode:** Strictly **READ-ONLY** inventory *(creating this untracked report is the only filesystem change)*  
**Final Status:** **`PASS`**

> **Strict boundary confirmation:** Zero source/doc edits (other than this report), zero Git mutations, zero Production API or database calls, zero dashboard/env changes, zero dependency installs, and zero test accounts/rooms created.

---

## 1. Executive Summary

SketchRush 2.0 hosts **two distinct real-time multiplayer game platforms** on a **single Node.js + Express + Socket.IO backend** (`server/index.js`) and **single React + Vite frontend** (`client/src/App.jsx`), backed by **one Turso/libSQL (prod) or `node:sqlite` (dev/test) database** (`server/db.js`):

1. **SketchRush (Drawing & Guessing Party Game)** — `10+` modes (Classic, Speed, Party Chaos, Team Co-Op, Relay, Undercover Spy, Ink Limit, Fog, No Blanks, One-Line, Blind, Royale, Copycat, Mystery 2X, Sudden Death), TV + Mobile QR flow, Quick Play, bots, Player Hub, Daily Challenge, Tournaments, and Hall of Fame.
2. **CHASE INDIA — Ahmedabad Edition (Hidden-Movement Game)** — `3–8` players (1 Fugitive vs. Detectives), 8 server-authoritative abilities, `ahmedabad-v1` map (`45` nodes, `80` edges), strict unicast privacy, and host-approved read-only TV display pairing (`max 3` displays/room).

Both share the same **default Socket.IO namespace (`/`)**, unified `on()` wrapper (`rateLimiter` + plain-object normalization + single-ack + async error isolation), and **single-instance in-memory room stores** (`roomStore` + `chaseRoomStore`).

---

## 2. Verified Repository Baseline

- **Path:** `C:\Users\kalpd\OneDrive\Desktop\sketchrush`
- **Branch / HEAD:** `feature/sketchrush-2.0` @ `0e06809edcea8b288c046fc5519cdfd21d5bfd27` (`origin/feature/sketchrush-2.0` in sync `0/0`)
- **Tracked working tree:** Clean (`MODIFIED_TRACKED=0`, `STAGED=0`)
- **Untracked reports:** `57` prior untracked reports preserved untouched (`58` with this report)

---

## 3. Architecture Overview

```mermaid
flowchart LR
    Browser["Browser (React + Vite)\nsketchrush-nine.vercel.app"]
    VercelProxy["Vercel Rewrite Proxy\n/api/:path*"]
    Render["Render Node 22 Server\nsketchrush-5b73.onrender.com"]
    SocketIO["Socket.IO Server (default '/')\nUnified on() wrapper + RateLimiter"]
    SRStore["SketchRush roomStore\n(in-memory, max 200)"]
    CHStore["CHASE INDIA chaseRoomStore\n(in-memory, max 200)"]
    REST["Express /api Router\nauth, profile, daily, social, tournaments"]
    DB["Async DB Adapter (server/db.js)\nTurso libSQL (prod) / node:sqlite (dev)"]

    Browser -- "HTTPS /api/* (same-origin)" --> VercelProxy --> REST
    Browser -- "WSS /socket.io/*" --> SocketIO
    Render --> REST
    Render --> SocketIO
    SocketIO --> SRStore
    SocketIO --> CHStore
    REST --> DB
    SRStore -- "end-of-match / HOF" --> DB
    CHStore -- "completed match" --> DB
```

---

## 4. Complete Game Inventory

| Experience | Frontend Entry / Components | Backend Handlers / Store | Capacity | Classification | DB Dependencies | Status / Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **SketchRush** (`Classic`, `Speed`, `Chaos`, `Team/Co-Op`, `Relay`, `Spy`, `Ink`, `Fog`, `No Blanks`, `One-Line`, `Blind`, `Royale`, `Copycat`, `Mystery 2X`, `Sudden Death`) | `/`, `/tv` (`TVView.jsx`), `/play/:code` (`MobileController.jsx`), `DrawingCanvas.jsx`, `canvas/renderer.js`, `canvas/export.js`, `Avatar.jsx`, `sound.js` | `handlers/roomHandlers.js`, `drawHandlers.js`, `gameHandlers.js`, `socialHandlers.js`, `gameEngine.js`, `roomStore.js`, `botDraw.js`, `modes.js`, `hintEngine.js`, `aiRecognizer.js` | Private `10`, Quick Play `8` (bots fill) | Multiplayer (party TV+Mobile or Quick Play; Copycat supports 1 human) | `matches`, `match_players`, `hall_of_fame_scores`, `hall_of_fame_records`, `users`, `achievements` | Live in Production; active rooms in-memory only |
| **CHASE INDIA (Ahmedabad Edition)** | `/chase`, `/chase/:code`, `/chase/join/:code` (`ChaseApp.jsx`), `/chase/display/:code` (`ChaseDisplay.jsx`), `AhmedabadMap.jsx`, `MovementPanel.jsx`, `AbilityPanel.jsx`, `ClueTimeline.jsx`, `GameChat.jsx`, `ChaseLobby.jsx`, `ChaseResults.jsx`, `useChaseSocket.js` | `chase/handlers.js`, `chase/roomStore.js`, `chase/engine.js`, `chase/serializer.js`, `chase/persistence.js`, `chase/abilities/*`, `chase/map/*.json` | `3–8` players + up to `3` read-only TV displays | Multiplayer (hidden movement, strict unicast) | `chase_matches`, `chase_match_players` (completed matches only) | Live in Production; active rooms in-memory only; credentials in `useRef` (lost on hard refresh) |
| **Daily Drawing Challenge** | Home banner (`App.jsx`) + `/hub` (`PlayerHub.jsx`) | `GET /api/daily`, `POST /api/daily/claim` (`routes/apiRoutes.js`) | `1` player/claim per UTC day | Single-player / persistent progression | `daily_claims`, `users` | Live in Production; verified in Stage 19.46 |
| **Player Hub / Social / Tournaments** | `/hub` (`PlayerHub.jsx`) | `routes/apiRoutes.js`, `auth.js`, `progression.js`, `social.js` | Account-scoped / tournament brackets | Persistent meta-platform | `users`, `sessions`, `friendships`, `blocks`, `reports`, `tournaments`, `tournament_entries` | Live in Production; auth/profile/daily verified in Stage 19.46 |

---

## 5. Backend Architecture

- **Entry point:** `server/index.js` — awaits `initAsyncDatabase()` and `loadHallOfFameFromDb()` before `http.listen(PORT, '0.0.0.0')`. Fails closed if `TURSO_DATABASE_URL` is configured and init fails; falls back to guest-only mode only if local SQLite fails.
- **Express REST API:** `server/routes/apiRoutes.js` (`28` routes covering auth, profile, search, history, achievements, daily, friends, blocks, reports, leaderboards, tournaments). Wrapped in `asyncHandler()`. CSRF/Origin checks (`requireOriginForCookies`) + `TRUST_PROXY=1` IP rate limiting.
- **Socket.IO server (`server/index.js:52–61`):** Single default `/` namespace, `maxHttpBufferSize: 512 KB`, `connectionStateRecovery: { maxDisconnectionDuration: 120000 }`. Unified `on(eventName, fn)` wrapper enforces:
  1. Per-socket sliding-window rate limiting (`server/rateLimiter.js`, `WeakMap`).
  2. Plain-object payload normalization (`isPlainObject`).
  3. Single-ack guard (`acked` boolean).
  4. Async rejection isolation (redacted error label logged, `ack({ error: 'Unexpected server error.' })`).
- **Hosting config:** Render `server/` (`npm install` / `node index.js`, `NODE_VERSION=22.14.0`, `WEB_CONCURRENCY=1`, `/health` check). Vercel `client/` (`vite build`, `client/vercel.json` `/api/:path*` rewrite with `Cache-Control: private, no-store` before SPA fallback).

---

## 6. Multiplayer Architecture Comparison

| Mechanism | SketchRush | CHASE INDIA |
| --- | --- | --- |
| Room store & cap | `server/roomStore.js` (`MAX_ROOMS = 200`, 4-letter code) | `server/chase/roomStore.js` (`MAX_ROOMS = 200`, 4-letter code) |
| Idle cleanup | `60s` interval, deletes after `ROOM_IDLE_MINUTES` (`10m`) | `startIdleCleanup()`, `15m` idle timeout |
| Reconnect token storage | `sessionStorage` (`client/src/App.jsx`) | In-memory `useRef` (`useChaseSocket.js`) — **lost on refresh** |
| Token verification | `verifySessionToken` (`timingSafeEqual`) | SHA-256 `tokenHash` + `timingSafeEqual` |
| State broadcast | `state:sync` per-room / viewer projection | **Strict unicast** `chase:priv:${playerId}` + `chase:display:${code}` |
| TV display auth | Open `tv:open` (joins `code + ':tv'`, no pairing) | Host-approved pairing code, hashed display token, `max 3`/room |
| Multi-room / cross-game guard | **Missing** (overwrites `socket.data`) | **Enforced** (`canStartNewPlayerMembership()`) |
| Disconnect grace timer | `10.5s` (`p.dropTimer`) | `90s` (`player.graceTimer`) |
| Duplicate action guard | Phase/set checks (`copycatSubs`, `artVotes`, `spyVotes`) | Explicit `actionId` deduplication |

---

## 7. Database & Persistence Dependencies

- **Adapter:** `server/db.js` — dual driver (`@libsql/client` when `TURSO_DATABASE_URL` set; local `node:sqlite` otherwise). Serialized FIFO `opChain` queue for SQLite transaction isolation.
- **Schema migrations (`17` app tables + `schema_migrations`):**
  - **v1:** `users`, `sessions`, `matches`, `match_players`, `achievements`, `user_achievements`, `friendships`, `blocks`, `reports`, `daily_claims`, `tournaments`, `tournament_entries`.
  - **v2:** `chase_matches`, `chase_match_players`.
  - **v3:** `hall_of_fame_scores`, `hall_of_fame_records`.
- **Transient vs. Persistent:** All active lobbies, turns, strokes, chat, timers, and TV pairings are **transient in-memory**. Only accounts, progression, social records, daily claims, tournaments, Hall of Fame, and **completed** matches persist.

---

## 8. Frontend & Device Architecture

- **Routing:** Manual `location.pathname.split('/')` in `client/src/App.jsx` with `React.lazy()` + `<Suspense>` code-splitting (`/`, `/tv`, `/play/:code`, `/hub`, `/chase`, `/chase/:code`, `/chase/join/:code`, `/chase/display/:code`).
- **Socket singleton:** `client/src/socket.js` connects eagerly on import (`io(SERVER_URL, { withCredentials: true })`) and maintains a module-level `strokes` buffer outside React.
- **UI primitives:** Shared `components/ui.jsx`, `Avatar.jsx`, `sound.js`, Tailwind v4 (`index.css`), and CHASE-specific `chase/styles/chase.css`.

---

## 9. Infrastructure & Dependency Inventory

- **Server (`server/package.json`):** Node `>=22.5.0` (prod `22.14.0`), `@libsql/client ^0.18.0`, `express ^4.21.2`, `socket.io ^4.8.1` (resolved `4.8.4`).
- **Client (`client/package.json`):** `react ^18.3.1`, `react-dom ^18.3.1`, `socket.io-client ^4.8.1` (resolved `4.8.4`), `vite ^6.0.0`, `tailwindcss ^4.0.0`, `@tailwindcss/vite ^4.0.0`, `@vercel/analytics ^2.0.1`, `lucide-react ^1.94.0`, `qrcode.react ^4.2.0`.
- **Hosting:** Render Free (single instance, no persistent disk, `Auto-Deploy: On Commit`, `/health` configured) + Vercel (`sketchrush-nine.vercel.app`, `/api` rewrite proxy).
- **Monitoring:** Render failure notifications only; Vercel Analytics (`@vercel/analytics/react`); no external uptime monitor or structured APM/error tracker.

---

## 10. Preliminary Risk Assessment

| Severity | Issue | Exact Location | Evidence & Impact | Status |
| --- | --- | --- | --- | --- |
| **HIGH** | Async TOCTOU race in `player:join` & `quick:join` | `server/handlers/roomHandlers.js:90–143` | Checks `r.locked`, `maxPlayers`, and `r.phase` *before* `await getUserFromToken()`; does not re-check room existence, lock, capacity, or phase afterward (can overfill/join locked or started room under concurrent joins). | Confirmed in source; needs runtime test |
| **HIGH** | Missing multi-room / cross-game socket membership guard in SketchRush | `server/handlers/roomHandlers.js:99–143` | `player:join`, `quick:join`, and `tv:open` overwrite `socket.data` without leaving previous room or checking `chaseRole`, unlike CHASE INDIA's `canStartNewPlayerMembership()`. | Confirmed in source; needs runtime test |
| **MEDIUM** | `useChaseSocket.emitWithAck` lacks timeout & disconnect rejection | `client/src/chase/hooks/useChaseSocket.js:19–27` | Pending action promise can hang indefinitely if socket disconnects after emit before server ack arrives. | Confirmed in source |
| **MEDIUM** | Single-instance in-memory room state & Render Free spin-down | `server/roomStore.js`, `server/chase/roomStore.js` | No shared state adapter; spin-down or deploy drops all active SketchRush & CHASE INDIA matches (accepted under `B-17`). | Confirmed architectural constraint |
| **MEDIUM** | `game:start` silently drops invalid starts (no `ack`) | `server/handlers/gameHandlers.js:35–42` | Returns `undefined` on unmet preconditions without notifying host UI. | Confirmed in source |
| **LOW** | Eager Socket.IO connection on landing page `/` | `client/src/socket.js:17` | Connects WebSocket even for users only viewing `/` or `/hub` (extra cold-start/connection load on Render Free). | Confirmed in source |
| **LOW** | CHASE INDIA reconnect credentials lost on page reload | `client/src/chase/hooks/useChaseSocket.js:17` | Intentional security choice (`useRef` only), but mobile browser tab reloads cannot rejoin an active match. | Confirmed trade-off |
| **LOW** | No external uptime monitor / structured error tracking | Render / Vercel config | Only Render deploy/failure alerts; idle or silent regressions may go unnoticed. | Confirmed operational gap |

---

## 11. Recommended Next Audit Stage & Files Changed

- **Recommended Stage 9.2 (NOT started; awaiting explicit approval):** Focused multiplayer reliability design & audit targeting the two **HIGH** findings (`player:join`/`quick:join` post-`await` re-checks and cross-game/multi-room socket membership isolation) plus `useChaseSocket.emitWithAck` timeout/disconnect handling — preserving existing gameplay and zero breaking changes.
- **Exact files changed:** Only `docs/CHASE_INDIA_PHASE9_STAGE9_1_REPORT.md` (untracked, uncommitted).

Stopped after Stage 9.1. Waiting for explicit user review and approval before Stage 9.2.
