# SketchRush 2.0 — Phase 0 Repository Audit

**Date:** 2026-12-19  
**Branch:** `feature/sketchrush-2.0`  
**Base Commit:** `1a12fcd`  
**Baseline Status:** All existing server smoke tests and client production build pass.

---

## 1. Repository Inventory

| File | Lines | Role |
|---|---:|---|
| `server/index.js` | 888 | Monolithic Express + Socket.IO game server, room state, all 44 socket handlers |
| `server/botDraw.js` | 368 | Modular bot drawing engine (AI cache, Quick, Draw!, 37 built-ins, Gemini optional, procedural fallback, live `draw:move` animation) |
| `server/words.js` | 166 | 900 words (`EASY`: 300, `MEDIUM`: 300, `HARD`: 300) + 11 categories |
| `server/test.js` | 126 | Socket.IO end-to-end smoke test suite |
| `server/importQuickDraw.js` | 47 | CLI importer for Google Quick, Draw! simplified NDJSON categories |
| `client/src/MobileController.jsx` | 1,147 | Monolithic mobile player/host/spectator controller (all phases in one component) |
| `client/src/TVView.jsx` | 715 | Monolithic TV display view (all phases in one component) |
| `client/src/DrawingCanvas.jsx` | 422 | HTML5 2D Canvas (`1200x900`), Bezier smoothing, flood fill, replay, PNG & WebM export |
| `client/src/sound.js` | 119 | Zero-dependency Web Audio synthesizer + music loop + TTS announcer |
| `client/src/Avatar.jsx` | 98 | 24 built-in avatars (12 inline SVG + 12 emoji badges) + 5 aura frames |
| `client/src/App.jsx` | 96 | Home landing screen + route-based lazy loading (`/tv`, `/play/:code`) |
| `client/src/socket.js` | 50 | Socket.IO singleton, external stroke store, React hooks |
| `client/src/index.css` | 42 | Tailwind CSS v4 theme, glassmorphism, animations |
| `.github/workflows/ci.yml` | 26 | GitHub Actions CI running `server` `npm test` and `client` `npm run build` |

**Note:** No root `README.md` currently exists in the repository.

---

## 2. Current Stack & Dependencies

- **Server (`server/package.json`):** `express ^4.21.2`, `socket.io ^4.8.1` (Node ESM, zero DB dependencies).
- **Client (`client/package.json`):** `react ^18.3.1`, `react-dom ^18.3.1`, `socket.io-client ^4.8.1`, `qrcode.react ^4.2.0`, `lucide-react`, `@vercel/analytics ^2.0.1`, `tailwindcss ^4.0.0`, `vite ^6.0.0`.
- **Deployment:** Vercel SPA rewrite (`client/vercel.json`), standalone Node server (`PORT || 3001`), CORS configured via `CLIENT_URL` env var.

---

## 3. Existing Socket.IO Event Architecture (44 Events)

- **Room & Session:** `tv:open`, `room:info`, `player:join`, `quick:join`, `player:rejoin`, `player:leave`, `player:ready`, `player:kick`, `room:lock`, `bot:add`, `disconnect`.
- **Game Lifecycle:** `game:start`, `game:again`, `turn:skip`, `turn:continue`, `word:choose`, `word:reroll`, `word:submit`, `word:remove`, `hint:reveal`.
- **Drawing Sync:** `draw:start`, `draw:move`, `draw:stamp`, `draw:fill`, `draw:undo`, `draw:redo`, `draw:clear`, `draw:theme`.
- **Gameplay & Social:** `guess`, `guess:typing`, `bet:place`, `allin:place`, `sabotage`, `spy:vote`, `art:vote`, `react`, `taunt`, `chat:quick`, `mood:set`, `frame:set`.
- **Relay Mode:** `relay:draw`, `relay:guess`, `relay:done`.

---

## 4. Existing Game Modes & Features (Must Be Preserved)

- Classic Draw & Guess (1–3 rounds, 2X Blitz final round, Sudden Death tie-breaker).
- Speed Mode (25s turns), Party Chaos (sabotages: flip/blind/tiny/gray), Team Co-Op (Blaze vs Frost + co-drawer), Relay (draw → rotate → guess → reveal), Undercover Spy (decoy word + vote), Ink Limit, Fog, No Blanks, One-Line Challenge.
- Crowd Choice Art Vote (+150 bonus), Custom Words (up to 30, optional Custom Only), 11 Word Categories (up to 4), Word Difficulty Packs (`all`, `family`, `hard`).
- Mystery 2X bonus turns, Final Turn All-In, Pre-turn 50pt Bet, Streak bonuses, Lightning Guess (<8s).
- Synonym matching (`SYNONYMS`), close-guess temperature (`hot`/`warm`/`cold`), live `guess:typing` indicator on TV.
- Spectator Lounge, Lobby Graffiti Wall, Avatar Auras (5 frames), Persistent Hall of Fame (`server/halloffame.json`).
- Host moderation (`room:lock`, `player:kick`, `turn:skip`).
- Drawing Studio: Pen/Spray/Marker, Free/Line/Circle/Box, Flood Fill, Mirror (with symmetry guide), Eyedropper, Stamps, Rainbow + Custom Color Picker, White/Chalk/Neon themes, Bezier smoothing, PNG & Collage & WebM Video Replay export.
- Audio: SFX, music loop, TTS announcer, TV Settings popover, round splash intro, floating score deltas, Final Standings podium.

---

## 5. Findings: Bugs, Technical Debt, Security & Performance

### A. Architecture & Maintainability
1. **Monolithic Files:** `server/index.js` (888 lines), `MobileController.jsx` (1,147 lines), and `TVView.jsx` (715 lines) each combine routing, state, rendering, and business logic. Adding 8 new game modes or social accounts directly into these files will become unmanageable.
2. **In-Memory Room State Only:** All active rooms reside in `const rooms = new Map()`. Any server restart drops all live matches.
3. **No Shared Protocol / Schema Constants:** Event names, phase enums, avatar/frame lists, and mode definitions are duplicated across `server/index.js`, `MobileController.jsx`, and `TVView.jsx`.
4. **Missing `README.md`:** Setup, env vars (`PORT`, `CLIENT_URL`, `VITE_SERVER_URL`, optional `GEMINI_API_KEY`), scripts, and architecture are undocumented.
5. **Local `server/index.js` Error Logging:** Minimal structured logging or centralized error boundary for socket handlers.

### B. Security & Validation Weaknesses
1. **Missing Rate Limiting on High-Frequency Events:** `draw:start`, `draw:move`, `draw:fill`, `draw:stamp`, `guess`, `word:submit`, and `player:join` lack per-socket/IP rate limits. Only `react`, `taunt`, `chat:quick`, and `guess:typing` are throttled.
2. **Unbounded Stroke IDs & Fill Spam:** `draw:start`/`draw:stamp`/`draw:fill` cast `String(id)` without length capping or uniqueness checks.
3. **Unauthenticated `player:rejoin`:** Rejoining requires only `{ code, playerId }` without a separate session token/secret (though UUID v4 reduces guessing risk, a signed/random session token is cleaner).
4. **Open Default CORS:** When `CLIENT_URL` is unset, `origin: '*'` is allowed.
5. **Duplicate `room:join` / Room Flooding:** No cap on total concurrent rooms created via `tv:open` or `quick:join`.
6. **Input Validation Gaps:** Several handlers skip explicit `ack` error responses or type checks when payloads are malformed (e.g., `draw:undo`/`draw:redo`/`game:start` non-object payloads, though `on()` wraps `data || {}`).
7. **Relay Draw Payload Validation:** `relay:draw` slices `st.slice(0, 500)` without deep-validating stroke colors, sizes, or coordinate bounds.

### C. Performance Bottlenecks
1. **Flood Fill Re-Computation on Every Paint (`DrawingCanvas.jsx`):** `paint()` replays *every* stroke including `floodFill()` (`getImageData`/`putImageData` over `1200×900 = 1.08M` pixels) on every animation frame while drawing after a fill. A single fill followed by fast strokes causes noticeable frame drops on lower-end phones.
2. **Full Stroke List Re-Broadcast:** `draw:undo`, `draw:redo`, and `draw:clear` emit the entire `r.strokes` array (`draw:sync`). For complex drawings this wastes bandwidth.
3. **Client `stroke` Store Mutation:** `socket.js` mutates the `strokes` array in-place and notifies all subscribers on every `draw:move`.
4. **Broad `state:sync` Emissions:** Every `guess`, `chat:quick`, or `draw:start` (in `WAITING`) re-emits the entire room view (including `feed` and `players` arrays) individually to every player and spectator.

### D. Gameplay & UX Gaps
1. **No AI Sketch Recognition Yet:** Bot guessing currently uses random quips + timed coin-flip correctness rather than inspecting drawn strokes.
2. **No Bot Difficulty/Personalities:** All bots share the same reaction timing and guess probability (`45%`).
3. **No Layers / Templates / Palettes / Stylus Pressure** in Drawing Studio yet.
4. **No Persistent Player Accounts / Profiles / Friends / Global Leaderboard** yet.
5. **No Automated Browser E2E Tests** (only Socket.IO integration tests exist in `server/test.js`).
6. **Single-Word `botDraw.js` Dependency:** Optional Gemini API is present; SketchRush 2.0 should prioritize free/local inference and not depend on paid APIs.

---

## 6. Baseline Test & Build Results

Executed on `feature/sketchrush-2.0` (`2026-12-19`):

- **`cd server; npm test`** — **PASSED** (exit code `0`)
  - Output: `Smoke test passed: room WHCX word Otter`
  - Covers: `quick:join`, `tv:open`, `player:join`, spectator join/leave, `word:submit`/`word:remove`, `room:lock`/`player:kick`, `player:ready` gating, `game:start` with categories & Speed Mode, `draw:start`/`draw:undo`/`draw:redo`, `guess`, `turn:continue`, `art:vote`, `GAME_OVER` score breakdown reconciliation.
- **`cd client; npm run build`** — **PASSED** (exit code `0`, `3.16s`)
  - Output: `2278 modules transformed`
  - `dist/index.html`: `0.52 kB` (gzip `0.36 kB`)
  - `dist/assets/index-B2Q1c12Q.css`: `98.52 kB` (gzip `14.14 kB`)
  - `dist/assets/sound-ONyP0jo3.js`: `21.26 kB` (gzip `8.31 kB`)
  - `dist/assets/TVView-Bps3hWe5.js`: `62.88 kB` (gzip `18.70 kB`)
  - `dist/assets/MobileController-D0eYwdJp.js`: `66.81 kB` (gzip `18.00 kB`)
  - `dist/assets/index-CyH9Us2J.js`: `199.51 kB` (gzip `64.80 kB`)

**Note:** During Phase 0, no application source code was modified.
