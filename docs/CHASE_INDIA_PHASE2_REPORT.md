# CHASE INDIA — Phase 2 Completion Report

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (`0d8c288`)  
**Result:** **`READY FOR PHASE 3`**  
**Confirmation:** Zero new dependencies, zero commits/pushes/merges/deployments, zero frontend changes, zero special abilities. Phase 3 has **not** started.

---

## 1. Files Created & Modified
- **Created (`server/chase/`):**
  - `roomStore.js` — independent in-memory room store (`maxRooms: 200`, unambiguous 4-char codes, collision retries, 3–8 players, host reassignment, voluntary leave, disconnect/grace timers, bounded chat history `50`, idle room cleanup)
  - `persistence.js` — transactional, idempotent `saveChaseMatch()` writing completed match aggregates only
  - `handlers.js` — namespaced `chase:*` Socket.IO handlers with strict per-player unicast
  - `test-phase2.js` — room lifecycle, 3-player & 8-player Socket.IO integration, security, privacy & SQLite v2 tests
- **Modified (additive only — `49 insertions(+)` across 3 files, `0 deletions`):**
  - `server/config.js` (`+11` lines: `chase:*` entries in `RATE_LIMITS`)
  - `server/db.js` (`+32` lines: additive transactional migration v2: `chase_matches`, `chase_match_players`)
  - `server/index.js` (`+6` lines: `chaseRoomStore`, `registerChaseHandlers`, idle cleanup on shutdown)

## 2. Socket.IO Event Contracts (Namespaced `chase:*`)
- **Client → Server:** `chase:room:create`, `chase:room:join`, `chase:room:rejoin`, `chase:room:leave`, `chase:player:ready`, `chase:config:update`, `chase:game:start`, `chase:move:request`, `chase:chat:send`, `chase:game:rematch`.
- **Server → Client:**
  - `chase:state` — **STRICT PER-PLAYER UNICAST** via `io.to('chase:priv:' + player.id).emit(...)` (never broadcast to room!)
  - `chase:chat` — room broadcast (server attaches authoritative `playerId`/`name`, trims & caps at 140 chars)
  - `chase:error` — requesting socket
  - `chase:ended` — room summary (`winnerRole`, `endReason`)

## 3. Security, Privacy & Persistence Guarantees
- **Rejoin tokens:** Random 32-byte tokens stored **only as SHA-256 hashes** (`tokenHash`) and verified via `crypto.timingSafeEqual`. Cross-player and invalid tokens rejected.
- **Turn/move integrity:** Server validates turn ownership, adjacency, transport, ticket availability, and `actionId` deduplication. Forged `role`, `round`, `nodeId`, or `tickets` are ignored.
- **Turn sequence:** Fugitive moves first each round, then Detectives in seat order; timeout guards check `(expectedRound, expectedTurn)` so stale timers cannot double-advance.
- **SQLite migration v2:** Additive & idempotent; `chase_matches` + `chase_match_players` (`user_id` FK `users.id ON DELETE SET NULL`). Saves **only** after `phase === 'ENDED'` using `INSERT OR IGNORE`; never persists active Fugitive positions, hidden routes, tokens, or socket IDs.

## 4. Test & Build Results
- `cd server; node chase/test-phase2.js`: **EXIT 0 — `ALL 4 CHASE INDIA PHASE 2 TESTS PASSED`**
- `cd server; node chase/test-phase1.js`: **EXIT 0 — `ALL 9 CHASE INDIA PHASE 1 TESTS PASSED`**
- `cd server; npm test`: **EXIT 0 — `All Phase 1-4 tests passed: room SJNJ word Sloth`** (`3.4ms` AI benchmark)
- `cd server; node test-phase5.js`: **EXIT 0 — `ALL 16 PHASE 5 TESTS PASSED`**
- `cd server; node test-phase7-2.js`: **EXIT 0 — `ALL 5 PHASE 7.2 TESTS PASSED`**
- `cd server; node test-phase7-4b.js`: **EXIT 0 — `ALL 5 PHASE 7.4B CHECKS PASSED`**
- `cd client; npm run build`: **EXIT 0 — `2282 modules transformed`, built in `5.13s`**

## 5. Known Limitations & Next Step (Phase 3)
- Frontend screens (`client/src/chase/*`), interactive dual-mode Ahmedabad SVG map, and `/chase` route are deferred to **Phase 3**.
- Special abilities (Smoke Screen, Decoy, Shortcut, Disguise, Roadblock, Surveillance, Team Search, Rapid Response) are deferred to **Phase 4**.
