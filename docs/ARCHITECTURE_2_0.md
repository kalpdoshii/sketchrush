# SketchRush 2.0 — Target Architecture

## 1. High-Level System Overview

```text
┌─────────────────────────────────────────────────────────────────┐
│                     React 18 + Vite Client                      │
│  ┌─────────────┐  ┌──────────────────┐  ┌────────────────────┐  │
│  │ Landing /   │  │ TV Display View  │  │ Mobile Controller  │  │
│  │ Profile /   │  │ (lazy chunk)     │  │ (lazy chunk)       │  │
│  │ Leaderboard │  │                  │  │ + Drawing Studio 2 │  │
│  └──────┬──────┘  └────────┬─────────┘  └─────────┬──────────┘  │
│         └──────────────────┴──────────────────────┘             │
│                      socket.js + Stroke Store                   │
│             (Offscreen Layer Cache + Replay Engine)             │
└───────────────────────────────┬─────────────────────────────────┘
                                │ WebSocket / Socket.IO
┌───────────────────────────────▼─────────────────────────────────┐
│                     Node.js + Express Server                    │
│  ┌──────────────┐  ┌──────────────────┐  ┌───────────────────┐  │
│  │ Rate Limiter │  │ Input Validation │  │ Error Wrapper /   │  │
│  │ (per-socket) │  │ & Auth Guards    │  │ Structured Logger │  │
│  └──────┬───────┘  └────────┬─────────┘  └─────────┬─────────┘  │
│         └───────────────────┴──────────────────────┘            │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Game Engine (Authoritative Server State Machine)        │   │
│  │  - Room Store (in-memory Map; Redis-adapter ready)       │   │
│  │  - Mode Registry (Classic, Chaos, Spy, Relay, Battle...) │   │
│  │  - Bot Coordinator (Personalities, Difficulty, AI Hook)  │   │
│  └──────────────────────────┬───────────────────────────────┘   │
│                             │                                   │
│  ┌──────────────────────────▼───────────────────────────────┐   │
│  │  Optional Adapters (Zero Mandatory Paid Services)        │   │
│  │  - Local AI Sketch Classifier / Quick, Draw! Loader      │   │
│  │  - Optional Gemini Sketch Cache (env-gated, fallback ok) │   │
│  │  - Persistence Layer (JSON/SQLite default → PostgreSQL)  │   │
│  └──────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 2. Backend Module Layout (Phase 1 Target)

```text
server/
  index.js              # Bootstraps Express, Socket.IO, CORS, graceful shutdown
  config.js             # Env config, timers, room caps, rate limit thresholds
  validation.js         # Pure sanitizers for names, words, strokes, relay, IDs
  rateLimiter.js        # Per-socket & per-event sliding-window rate limiter
  roomStore.js          # Room Map, idle GC, max room cap, safe create/delete
  gameEngine.js         # Phase transitions, turns, scoring, awards, tie-breaks
  handlers/
    roomHandlers.js     # tv:open, room:info, player:join/rejoin/leave/kick, lock
    drawHandlers.js     # draw:start/move/fill/stamp/undo/redo/clear/theme
    gameHandlers.js     # game:start/again, word:*, guess, relay:*, votes, hints
    socialHandlers.js   # react, taunt, chat:quick, mood:set, frame:set
  botDraw.js            # Existing modular bot drawing engine (extended in Phase 3)
  botProfiles.js        # Phase 3: bot personalities & difficulty configs
  aiRecognizer.js       # Phase 3: decoupled local stroke recognizer
  hallOfFame.js         # Safe JSON/DB persistence wrapper
  words.js              # Word bank & categories
  test.js               # Unit + Socket.IO integration tests
```

---

## 3. Frontend Module Layout (Phase 6 Target)

```text
client/src/
  App.jsx               # Routes (/, /tv, /play/:code) with lazy chunks
  socket.js             # Socket client, stroke store, hooks
  sound.js              # Web Audio SFX, music loop, TTS
  Avatar.jsx            # Built-in SVG/emoji avatars + aura frames
  DrawingCanvas.jsx     # Studio 2.0 canvas with offscreen base layer cache
  canvas/
    renderer.js         # Pure stroke/shape/gradient/texture/fill renderer
    export.js           # PNG, 2x2 Collage, and WebM video replay exporter
  components/
    tv/                 # TVHeader, TVLobby, TVCanvasStage, TVFeed, TVPodium, TVSettings
    mobile/             # JoinScreen, HostLobby, PlayerLobby, DrawingStudio, GuessPanel, GameOverCard
```

---

## 4. Drawing Synchronization & Performance Design

- **Stroke Format (Backward Compatible):**
  ```json
  {
    "id": "string (max 64 chars)",
    "layer": 0,
    "type": "stroke | fill | stamp",
    "color": "#rrggbb | rainbow",
    "size": 0.018,
    "shape": "free | line | circle | box | triangle | star | arrow",
    "brushType": "pen | spray | marker | gradient | texture",
    "pressure": [0.8, 0.9],
    "points": [[0.2, 0.3], [0.25, 0.35]],
    "mirror": false
  }
  ```
- **Offscreen Base-Layer Caching (Phase 2):**
  - Maintain a separate offscreen `<canvas>` holding all *completed* strokes & flood fills.
  - While the user drags an active stroke, composite the cached bitmap (`drawImage`) and draw *only* the active stroke on top — turning `O(N strokes + 1M fill pixels)` per frame into `O(1)`.
  - Rebuild the cache only on `undo`, `redo`, `clear`, `sync`, `theme` change, or when a `fill` completes.

---

## 5. Security Model

- **Server-Authoritative State:** Clients never submit scores, winners, word reveals, or phase transitions. Secret words are stripped in `view(r, playerId)` — the sole state serializer.
- **Session Recovery Token:** Issue a cryptographically random `sessionToken` on join, required (alongside `playerId`) for `player:rejoin`.
- **Rate Limiting:** Per-socket sliding windows for drawing (`draw:move` burst-friendly, `draw:fill` strict), guessing (`guess` max ~4/sec), room creation, and chat/reactions.
- **Payload Caps:** Strict bounds on string lengths (`name <= 14`, `word <= 24`, `guess <= 40`, `id <= 64`), stroke count (`<= 1000`), points per stroke (`<= 3000`), and normalized coordinates (`[0, 1]`).
- **CORS & Headers:** Honor `CLIENT_URL` allowlist in production; avoid hardcoded secrets; log errors without leaking tokens or stack traces to clients.

---

## 6. Storage Evolution Strategy

| Stage | Storage | Use Case |
|---|---|---|
| Current / Phase 1–4 | In-memory `Map` + `server/halloffame.json` (+ gitignored `bot-cache.json`) | Fast zero-setup hosting, single-node games |
| Phase 5 (Lightweight) | SQLite (single file, zero ops) | Accounts, profiles, match history, leaderboards, friends |
| Phase 5+ (Scale-Out) | PostgreSQL + Redis Socket.IO Adapter | Multi-instance horizontal scaling, persistent rooms |

Using a repository interface (`db/playerRepo.js`, `db/matchRepo.js`) lets SQLite and PostgreSQL share the same business logic without premature infrastructure complexity.

---

## 7. Non-Goals / Constraints

- Do not break existing room join flows (`/tv`, `/play/:code`, Quick Play).
- Do not require paid APIs for core gameplay or AI bot turns.
- Do not deploy or push to remote without explicit user permission.
