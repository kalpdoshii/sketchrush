# SketchRush 2.0 — Phased Roadmap

All work happens on branch `feature/sketchrush-2.0`, one phase at a time, preserving all existing features and passing tests after every phase.

---

## PHASE 0 — Repository Audit & Planning *(Current)*
- Full codebase, event, security, and performance audit.
- Baseline test & build verification.
- Create `docs/SKETCHRUSH_AUDIT.md`, `docs/SKETCHRUSH_2_ROADMAP.md`, and `docs/ARCHITECTURE_2_0.md`.
- **Gate:** User approval before modifying source code.

---

## PHASE 1 — Architecture & Backend Reliability
**Goal:** Break up monoliths, harden security, eliminate rate-limit gaps, and add shared protocol definitions.
- Create root `README.md` with setup, scripts, env vars, and deployment notes.
- Extract shared constants (`shared/` or `server/constants.js` + `client/src/constants.js`) for phases, limits, frames, and modes.
- Split `server/index.js` into focused modules:
  - `server/config.js` (env, constants, limits)
  - `server/validation.js` (stroke, relay, word, name, ID sanitization)
  - `server/rateLimiter.js` (per-socket token-bucket/sliding-window limiter)
  - `server/roomStore.js` (room lifecycle, cleanup, max room cap, safe lookup)
  - `server/gameEngine.js` (phases, turns, scoring, bots, awards, sudden death)
  - `server/hallOfFame.js` (persistence helper)
- Harden security:
  - Per-socket rate limits for `draw:start`, `draw:move`, `draw:fill`, `draw:stamp`, `guess`, `word:submit`, `player:join`, `quick:join`, `tv:open`.
  - Deep validation for `relay:draw`, stroke IDs, and malformed payloads.
  - Session token check for `player:rejoin` (backward-compatible fallback or clean token issuance).
  - Structured error logging and safe handler wrapper.
- Expand `server/test.js` with tests for rate limiting, invalid payloads, relay validation, reconnects, and concurrent transitions.

---

## PHASE 2 — Drawing Studio 2.0 & Canvas Performance
**Goal:** Make drawing faster, richer, and smoother without breaking sync or replay.
- **Performance fix first:** Offscreen base-layer caching for committed strokes/fills so `floodFill()` never re-runs on every pointer move!
- Stylus pressure support (`e.pointerType === 'pen'` / `e.pressure`) with graceful fallback.
- Custom saved color palettes (`localStorage`) + advanced color picker.
- Gradient & texture brushes + improved spray brush randomness (seeded by stroke ID so TV & phone match identically!).
- Multiple drawing layers (e.g., Background / Ink / Highlights) with visibility toggle.
- Drawing templates / faint tracing guides (optional local-only overlay).
- Better undo/redo history (including layer-aware stack).
- Additional shapes (triangle, star, arrow) + expanded custom stickers/stamps.
- Maintain full backward compatibility with existing `draw:*` events and `.webm` / PNG replay exports.

---

## PHASE 3 — Local/Free AI-Powered Gameplay
**Goal:** Smarter, unpredictable bots and progressive AI sketch assistance — zero mandatory paid APIs.
- **Bot Personalities & Difficulties (`beginner`, `intermediate`, `expert`):**
  - Distinct personas (e.g., *Speedster*, *Perfectionist*, *Joker*, *Sniper*) with varied reaction times, drawing speeds, colors, quips, and guessing accuracy.
- **Local/Progressive Sketch Recognition (Decoupled Service/Worker):**
  - Feature-based stroke classifier (bounding box, aspect ratio, stroke count, curvature, symmetry, Quick, Draw! template matching via cosine/DTW similarity) running in a separate module/worker with progressive confidence hints.
- **Optional AI Drawing Assistant:**
  - Client-side drawing tips (e.g., *"Try adding bigger shapes!"*, *"Keep strokes centered!"*), canvas coverage meter, and daily drawing prompt suggestions.
- All AI remains strictly optional — normal multiplayer always works with zero external API calls.

---

## PHASE 4 — Advanced Competitive Game Modes
**Goal:** Add high-value modes incrementally, each with full server validation, mobile UI, TV UI, and tests.
- Priority order:
  1. **Speed Draw** *(rapid-fire 15s micro-rounds, instant scoring)*
  2. **Blind Artist** *(drawer cannot see their own canvas while everyone else watches on TV!)*
  3. **Copycat Challenge** *(reference drawing flashes for 5s, players recreate from memory, voted/scored)*
  4. **Guess the Fake** *(all players draw the real word except 1 faker with a related/missing prompt; group votes)*
  5. **Battle Royale** *(lowest scorer(s) eliminated each round until 1 champion remains)*
  6. **AI vs Humans** *(humans compete together against a team of Expert bots)*
  7. **Tournament Mode** *(bracket/multi-match series with cumulative standings)*
  8. **Daily Drawing Challenge** *(seeded daily prompt + streak + shareable PNG/WebM)*

---

## PHASE 5 — Accounts, Social Features & Progression
**Goal:** Persistent platform foundation using free/open-source tooling.
- Modular persistence adapter (SQLite for lightweight self-hosted default, PostgreSQL-ready schema for production scale; Redis adapter documented for multi-instance Socket.IO).
- Guest-first + optional account registration/login (`scrypt`/Argon2 password hashing, JWT/signed HTTP-only cookie).
- Player profiles, lifetime stats, match history, XP, levels, achievements, collectible badges, customizable avatars.
- Friends & friend requests, private room invites, player reporting & blocking.
- Global & regional leaderboards.

---

## PHASE 6 — Premium UI/UX & Component Modularization
**Goal:** Split monolithic UI files and deliver a cohesive, cinematic gaming interface.
- Split `TVView.jsx` into `components/tv/{TVHeader,TVLobby,TVCanvasStage,TVFeed,TVPodium,TVSettings}.jsx`.
- Split `MobileController.jsx` into `components/mobile/{JoinScreen,HostLobby,PlayerLobby,DrawingStudio,GuessPanel,GameOverCard,SpecialModes}.jsx`.
- Upgrade landing page, leaderboard, profile, spectator interface, and transitions.
- Cinematic round transitions, countdown animations, player entrance animations, and winner podium — respecting `prefers-reduced-motion`.

---

## PHASE 7 — Performance, Security & Production Readiness
**Goal:** Hardened, verified, deployment-ready SketchRush 2.0.
- Comprehensive security review (rate limits, XSS/CSP headers, CORS enforcement, payload limits, auth guards).
- Automated E2E browser testing (Playwright simulating TV + 2 mobile clients).
- Load/concurrency test script (multiple rooms, rapid drawing + guessing).
- Delta-friendly `state:sync` optimization and memory/room-leak checks.
- Production deployment guide (Docker Compose optional, Render/Railway/Vercel instructions).
