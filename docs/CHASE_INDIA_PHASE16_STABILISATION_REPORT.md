# SketchRush 2.0 / CHASE INDIA — Phase 16 Stabilisation Report

**Date:** 2026-12-29  
**Branch:** `feature/sketchrush-2.0`  
**Baseline HEAD (unchanged):** `2e487219887cc6172b9662d6c5e23e050b6b8ab2` (`2e48721`)  
**Staged changes:** `0` (all changes left local, unstaged, and uncommitted)  
**Production / cloud / real DB / firewall:** Untouched

---

## 1. Summary of Changes

### Stage 2 — Requested Stabilisation Fixes
1. **SketchRush party TV route (`/tv/:code`):**
   - `server/party/gameAdapters.js`: changed `displayRoute` from `'/tv'` to `` `/tv/${room.code}` ``.
   - `server/handlers/roomHandlers.js`: added optional `mustExist` flag to `tv:open`. When `mustExist: true`, returns `{ error: 'Room not found or already closed.' }` instead of creating a new room; normal `/tv` keeps existing behavior.
   - `client/src/App.jsx`: passes `initialCode={(code || '').toUpperCase()}` to `<TVView />`.
   - `client/src/TVView.jsx`: accepts `initialCode = ''`, sends `{ code: initialCode, mustExist: true }` when present, and displays a clean `Room Unavailable` screen with links to `/party` and `/tv` if missing.
   - `server/test-phase12-tv-mobile.js`: updated assertion to expect `` `/tv/${start.roomCode}` ``.
   - `server/test-phase16-stabilisation.js` *(new)*: 4 tests verifying `displayRoute`, `tv:open` with `mustExist: true` (exact room + missing room rejection), and normal `tv:open`.
2. **`server/test.js` `TempGuest` race condition:**
   - Attached a `state:sync` listener waiting specifically for `TempGuest` (with 5s timeout and listener cleanup) **before** calling `await emit(spectator, 'player:join', ...)`.
3. **CI (`.github/workflows/ci.yml`):**
   - Now runs on `push` to `[main, feature/sketchrush-2.0]` (and PRs to `main`).
   - Builds `client` **before** running server tests.
   - Runs **all 17** server test files (including Phase 9, 10, 11, 12, 13, 15, and 16) with per-step `timeout-minutes: 2` and `timeout 60s` so a hanging test fails fast.

### Stage 4 — Bugs Caught & Fixed During Browser Simulation
4. **`Return to Lobby` no-op bug (`client/src/party/usePartySocket.js`, `client/src/party/PartyLobby.jsx`):**
   - **Root cause:** `onClick={onReturnToLobby}` passed React's `SyntheticEvent` as the first argument (`idempotencyKey`) to `returnToLobby(idempotencyKey)`, sending a non-string event object over Socket.IO.
   - **Fix:** Guarded `typeof idempotencyKey === 'string'` in both `startGame` and `returnToLobby` (`usePartySocket.js`), and wrapped `onClick={() => onReturnToLobby?.()}` in both buttons in `PartyLobby.jsx`.
5. **Oversized `Avatar` bug (`client/src/party/PartyEntry.jsx`, `PartyLobby.jsx`, `PartyDisplay.jsx`):**
   - **Root cause:** Passed `index` and `size` props, while `client/src/Avatar.jsx` expects `id` and `className`. Avatars always rendered avatar 0 with no width/height, overflowing cards and hiding names.
   - **Fix:** Changed to `<Avatar id={...} className="h-9 w-9" />` (entry/lobby) and `<Avatar id={...} className="h-12 w-12" />` (TV display).

### Stage 5 — Security Hardening (`npm audit`)
- `server`: **`found 0 vulnerabilities`** (no change needed).
- `client`: Found **2 high** (`ws` 8.0.0–8.22.2 → `engine.io-client` DoS via unbounded automatic pong). Applied non-breaking `npm audit fix` (updated `client/package-lock.json`, 2 packages changed).
- Re-checked `client`: **`found 0 vulnerabilities`**.

---

## 2. Verification Results

- **Server syntax checks (`node --check`):** **4/4 PASS** (`SYNTAX_OK (4/4)`).
- **All server test suites:** **17/17 PASS (`TOTAL SUITES: 17 | FAILURES: 0`)** (including new `server/test-phase16-stabilisation.js` 4/4 PASS and updated `server/test-phase12-tv-mobile.js` 5/5 PASS).
- **`server/test.js` stability check:** **5/5 consecutive runs PASS** (`TEST_JS_5X_PASS`).
- **Phase 15 & 16 re-run after Stage 4 fixes:** **9/9 PASS** (`test-phase15` 5/5 + `test-phase16` 4/4).
- **Client production build (`npm run build`):** **PASS** (`2305 modules transformed`, `✓ built in 3.91s` after final fixes).
- **Browser simulation on `http://localhost:3016` (temporary server, later stopped):**
  - *Note: Browser simulation is NOT a physical phone/TV test.*
  - Party create (`WUVJ`) & join: **PASS**
  - TV display pairing (`QCA7BG`), QR render, dynamic `1/3` capacity: **PASS**
  - Missing TV room (`/tv/ZZZZ` → `Room Unavailable`, no room created): **PASS**
  - SketchRush start → TV `Open Game Display →` `/tv/VMRF` → exact room loaded: **PASS**
  - SPA handoff (`Open Game`, URL stays `/party`, no tokens in URL), idle Player 2, Back to Party & reopen: **PASS**
  - Refresh check on Player 2 (cleanly returns to Party Entry with in-memory notice): **PASS**
  - CHASE INDIA 3-player party (`ANDZ` / room `GYVD`) SPA handoff: **PASS**
  - Re-test after fixes (`NWNU` / room `RCDS`): compact distinct Avatars (**PASS**), Lobby player rows (**PASS**), `Return to Lobby` transitioning both Host and Player back to `LOBBY` (**PASS**).
  - Console: Zero app JS errors, zero 404/500 app requests. (Expected local warning: `/_vercel/insights/script.js` MIME mismatch without Vercel analytics.)

---

## 3. Refresh Recovery Options (Policy Unchanged)

Per your rule, **the existing in-memory-only credential policy was NOT changed.** Options to consider for a future phase:

1. **Keep in-memory only (current, safest):** Zero risk of leaked tokens in browser storage; refreshing clears session and requires rejoining/re-pairing.
2. **Short-lived `sessionStorage` per tab:** Survives accidental F5 refresh within the same tab and clears when the tab closes or user leaves/closes the party. Slightly larger XSS blast radius if any XSS bug existed.
3. **Server-issued HttpOnly cookie + signed short-lived party recovery token:** Strongest UX + security for logged-in accounts, but requires backend cookie/CSRF scoping and a schema/TTL policy.

---

## 4. What Was Skipped / Not Run

- **Physical phone + Smart TV QA:** Not run by this agent (requires real phones and TV on your Wi-Fi).
- **Full end-to-end SketchRush/CHASE gameplay to natural win/loss inside browser simulation:** Only verified room launch, lobby handoff, TV route, back-to-party/reopen, and host `Return to Lobby`. Natural win/loss completion is covered by automated suites (`test-phase13`, `test-phase15`).
- **Port `3001`:** Was already in use on this machine, so the temporary simulation server used port `3016` and was cleanly stopped afterward.
- **No commits, pushes, merges, or deployments performed.**

---

## 5. Short Real Phone & TV Checklist

1. Build & start server on your laptop (`cd client; npm run build; cd ..; $env:SERVE_CLIENT='true'; node server/index.js`).
2. Find Wi-Fi IP (`Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -like '*Wi-Fi*' }`).
3. Open `http://<IP>:3001/party` on Phone 1 (Host), create party, verify compact distinct avatars.
4. Scan QR on Phones 2 & 3 to join.
5. Open `http://<IP>:3001/party/display/<CODE>` on TV/laptop, approve 6-char code on Host, confirm QR & `1/3` capacity.
6. Start **SketchRush** → tap **Open Game Display →** on TV → verify `/tv/<ROOMCODE>` opens the exact room.
7. Play a turn, try Wi-Fi off/on (10s), tap **Back to Party**, reopen game, then tap **Return to Lobby**.
8. Repeat with **CHASE INDIA** (3+ phones + TV).
9. Test accidental refresh on one phone (confirm it cleanly prompts to rejoin).
