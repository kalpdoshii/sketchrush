# CHASE INDIA — Phase 0: Repository Audit Revalidation

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (commit `0d8c288`)  
**Mode:** Audit & Planning Only — **no application code, map files, database, dependencies, or Git state modified.**

---

## 1. Repository Status
- **Branch:** `feature/sketchrush-2.0`, clean working tree at `0d8c288` (`SketchRush 2.0: Phases 0-7.5`).
- **Local ignored files present:** `server/sketchrush.db` (`-wal`/`-shm`) and `server/halloffame.json` (untouched).
- **Test baseline:** All SketchRush test scripts (`test.js`, `test-phase4.js`, `test-phase5.js`, `test-phase7-1..4b.js`, `bench-phase7-3.js`) and `client/npm run build` are intact.

## 2. Existing Architecture Findings
1. **Frontend Routing (`client/src/App.jsx`):** Uses `location.pathname.split('/')` with `React.lazy` + `Suspense` for `/tv`, `/play/:code`, and `/hub`. Adding `/chase` and `/chase/:code` fits natively without adding React Router.
2. **Home Screen (`client/src/App.jsx`):** Renders Quick Play, Room Code Join, Create Private Room (`/tv`), Player Hub (`/hub`), Daily Challenge banner, and How to Play. A clean secondary `CHASE INDIA` entry card can sit cleanly beneath/beside Player Hub without crowding SketchRush.
3. **Shared UI & Tokens:** `client/src/components/ui.jsx` (`Card`, `Button`, `Badge`, `StatCard`, `Modal`, `Toast`, `LoadingState`, `EmptyState`, `ErrorState`), `client/src/Avatar.jsx`, and `client/src/index.css` (`--sr-*`, `:focus-visible`, `prefers-reduced-motion`, `.safe-bottom`).
4. **Socket.IO Client (`client/src/socket.js`):** Singleton `io(SERVER_URL, { withCredentials: true })` with same-origin fallback when `VITE_SERVER_URL` is unset — directly reusable for `chase:*` events (no second WebSocket needed).
5. **Backend Entry (`server/index.js`):** Express 4 + Socket.IO 4 + `node:sqlite`, security headers, `TRUST_PROXY`, `/api` CORS/CSRF, `/health` (`200`/`503` with `dbOk`), single-origin SPA serving, unified `on(eventName, fn)` wrapper (rate limit + `isPlainObject` + error isolation), and graceful `SIGINT`/`SIGTERM` shutdown.
6. **Validation & Rate Limiting:** `server/validation.js` (`isPlainObject`, `cleanName`, `cleanRoomCode`, `generateSessionToken`, `verifySessionToken` with `timingSafeEqual`) and `server/rateLimiter.js` (`WeakMap` sliding-window limiter driven by `RATE_LIMITS` in `server/config.js`).
7. **Auth & Session Registry:** `server/auth.js` (`sr_session` `HttpOnly; SameSite=Lax` cookie, SHA-256 hashed tokens, `scryptSync`) and `server/sessionRegistry.js` (multi-socket revocation + single shared expiry timer).
8. **Database (`server/db.js`):** Built-in `node:sqlite` (`DatabaseSync`, requires Node `>=22.5.0`), WAL mode, `foreign_keys = ON`, `busy_timeout = 5000`, transactional `schema_migrations` currently at **v1**.
9. **Build & Test Commands:** `cd client && npm run build` (Vite 6); `cd server && npm test` (`node test.js`).
10. **Hosting & Runtime:** Single-instance Node `>=22.5.0` with persistent SQLite disk and WebSocket upgrade forwarding (compatible with existing `docs/DEPLOYMENT.md` architecture).

## 3. Differences From Previous Audit
- **Dual Map Display Modes (New Finalized Requirement):** The previous audit planned a single coordinate layout (`x`, `y`). Revalidation confirms the clean approach is **one shared graph** (`id`, `name`, `region`, `edges.json`) with **two client-side coordinate projections per node** — `board: { x, y }` (illustrated board-game layout optimized for readability & mobile touch targets) and `geo: { x, y }` (geographic-inspired city layout oriented around the Sabarmati River) — selectable in UI with **zero** gameplay or server-logic duplication.
- **Explicit `server/chase/map/` verification:** Node coordinates remain strictly presentation-only; the server uses only graph adjacency (`edges.json`) and never relies on client coordinates.
- **Clean working tree confirmed:** At commit `0d8c288` (previous audit referenced pre-commit state).

## 4. Recommended Architecture
All proposed modules remain fully compatible and isolated from SketchRush:
- **Backend:** `server/chase/{config.js, mapLoader.js, engine.js, serializer.js, roomStore.js, handlers.js, persistence.js, map/}`.
- **Frontend:** `client/src/chase/{ChaseApp.jsx, ChaseHome.jsx, ChaseLobby.jsx, ChaseGame.jsx, AhmedabadMap.jsx, RoleDashboard.jsx, ClueTimeline.jsx, ChaseResults.jsx}`.
- **Integration touchpoints (minimal):**
  - `server/config.js`: add `chase:*` rules to `RATE_LIMITS`.
  - `server/index.js`: register `registerChaseHandlers(deps)` and include `chaseRoomStore` idle cleanup.
  - `server/db.js`: additive migration **v2** (`chase_matches`, `chase_match_players`).
  - `client/src/App.jsx`: lazy `/chase` & `/chase/:code` routes + Home screen entry card.

## 5. Security Concerns & Mitigations
- **Fugitive position leakage:** **Never** broadcast `chase:state` to the room. Always unicast per player via `io.to(playerId).emit('chase:state', serializeForPlayer(room, player))` using a strict **allowlist** serializer for Detectives.
- **Unauthorized moves / invalid transport / teleportation:** Pure server-side graph adjacency, turn-ownership, roadblock, and ticket validation in `engine.js`. Client sends only `{ toNodeId, transport, useBlack, useDouble, actionId }`.
- **Duplicate / replayed moves:** Per-turn idempotency via `actionId` / sequence check.
- **Room access & reconnect hijacking:** Per-player random `sessionToken` verified via `timingSafeEqual` on `chase:room:rejoin`.
- **Event spam:** `chase:*` rules in `RATE_LIMITS` via existing `WeakMap` `rateLimiter.js` + `512 KB` buffer limit.
- **Hidden state in browser storage / logs:** `sessionStorage` stores **only** `{ code, playerId, sessionToken }`. Never persist `chase:state`, secret node IDs, or hidden move history in logs, REST APIs, or storage.

## 6. Ahmedabad Map Feasibility
- **6 regions, 44–48 nodes:** Feasible in pure custom SVG with CSS-transform zoom/pan and zero third-party mapping libraries.
- **Graph validation (`mapLoader.js`):** Startup check asserting unique node IDs, valid region refs, valid edge endpoints, full connectivity (BFS/DFS), and `>=1` exit per node.
- **Dual display modes over one graph:** Each node carries `board: { x, y }` and `geo: { x, y }`; toggling map style switches SVG layout coordinates & background layer without changing graph edges or game state.
- **Honest transport corridors:** Tag every edge in `edges.json` with `basis: "verified_corridor"` or `"gameplay_abstraction"` so real Ahmedabad BRTS/Metro routes are never fabricated.

## 7. Dependencies Required
- **Zero (0) new npm dependencies.** Uses existing React 18, custom SVG, Lucide icons, Express 4, Socket.IO 4, and built-in `node:sqlite`.

## 8. Exact Phase 1 Implementation Plan
*(To begin only after explicit approval)*
1. Create `server/chase/map/{version.json, regions.json, nodes.json, edges.json}` (44–48 nodes across 6 districts, dual `board`/`geo` coords, honest `basis` tags on edges).
2. Create `server/chase/config.js` (roles for 3–8 players, ticket budgets, reveal schedule `[3, 5, 8, 11]`, round/turn limits).
3. Create `server/chase/mapLoader.js` (startup loader, adjacency index, connectivity & integrity validator).
4. Create `server/chase/engine.js` (pure deterministic server-authoritative game engine: create/start, role assignment, valid/invalid moves, ticket consumption, black & double tickets, reveal schedule, capture, escape).
5. Create `server/chase/serializer.js` (strict allowlist role-specific view serializers).
6. Create `server/chase/test-phase1.js` (deterministic unit tests + map connectivity + recursive privacy-leak assertions for every hidden turn).
7. Leave SketchRush application code completely untouched in Phase 1.

## 9. Risks & Unresolved Decisions
- **Exact ticket balance & round limit** (proposed defaults: 13–15 max rounds, reveals at turns 3/5/8/11) will need playtest/simulation tuning in Phase 4.
- **Real-world BRTS/Metro corridor accuracy:** Because we must not invent routes, edges without confirmed public transit links will be explicitly tagged `gameplay_abstraction` and documented cleanly for easy editing in `edges.json`.
- **Same-origin vs. `*.vercel.app` + `*.onrender.com` account cookies:** Existing `SameSite=Lax` note still applies if linking registered SketchRush accounts across separate sites (guest CHASE INDIA play is unaffected).

## 10. Final Recommendation
**`READY FOR PHASE 1`** — Repository, dependencies, auth/validation primitives, SQLite migration system, Socket.IO server, and frontend routing cleanly support CHASE INDIA with zero breaking changes to SketchRush.
