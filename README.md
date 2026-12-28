# SketchRush

A real-time multiplayer drawing & guessing party game built with **React + Vite + Tailwind CSS v4** and **Node.js + Express + Socket.IO**. Features a shared **TV Display** (`/tv`) and **Mobile Controllers** (`/play/:code`) plus **Quick Play**.

---

## Features

- **TV + Mobile Party Flow:** Scan the QR code on the TV to join from phones with no app install.
- **Game Modes:** Classic Draw & Guess, Speed Mode (25s), Party Chaos (sabotages), Team Co-Op (Blaze vs Frost), Relay (draw → rotate → guess → reveal), Undercover Spy, Ink Limit, Fog, No Blanks, One-Line Challenge, Mystery 2X turns, and Sudden Death tie-breakers.
- **Drawing Studio:** Smooth Bezier curves, Pen/Spray/Marker brushes, Free/Line/Circle/Box shapes, Flood Fill, Mirror mode with symmetry guide, Eyedropper, Stamps, Rainbow + custom color picker, White/Chalk/Neon themes, PNG/Collage export, and WebM video replay export.
- **Bot Drawing Engine:** Modular `server/botDraw.js` with live point-by-point `draw:move` animation, 37 built-in sketches, Quick, Draw! dataset importer (`server/importQuickDraw.js`), optional Gemini API cache (`GEMINI_API_KEY`), and procedural fallback.
- **Host Moderation & Social:** Room Lock, Kick Player, Force-Skip, Ready checks, Spectator Lounge, Lobby Graffiti Wall, Avatar Aura Frames, live reactions, quick chat, typing indicator, persistent Hall of Fame (`server/halloffame.json`), and synthesized Web Audio SFX + music.
- **Security & Reliability (Phase 1):** Modular backend, per-socket sliding-window rate limiting, session-token-protected reconnects (`timingSafeEqual`), configurable room/player limits, strict `relay:draw` payload validation, production CORS enforcement, and `/health` endpoint.

---

## Project Structure

```text
sketchrush/
├── client/                  # React + Vite + Tailwind v4 frontend
│   └── src/
│       ├── App.jsx          # Landing page & lazy-loaded routes
│       ├── TVView.jsx       # Living-room TV display
│       ├── MobileController.jsx
│       ├── DrawingCanvas.jsx
│       ├── Avatar.jsx
│       ├── socket.js
│       └── sound.js
├── server/                  # Modular Node.js + Express + Socket.IO backend
│   ├── index.js             # Server bootstrap, CORS, rate limit & error wrapper
│   ├── config.js            # Env vars, timers, limits, allowlists
│   ├── validation.js        # Sanitizers, session tokens, relay:draw validator
│   ├── rateLimiter.js       # Per-socket sliding-window rate limiter
│   ├── roomStore.js         # Room lifecycle, caps, idle cleanup
│   ├── hallOfFame.js        # Persistent Hall of Fame helper
│   ├── gameEngine.js        # Authoritative state machine, scoring, bots
│   ├── botDraw.js           # Live bot drawing engine
│   ├── importQuickDraw.js   # Quick, Draw! category importer CLI
│   ├── words.js             # 900 words across 3 tiers & 11 categories
│   ├── handlers/
│   │   ├── roomHandlers.js
│   │   ├── drawHandlers.js
│   │   ├── gameHandlers.js
│   │   └── socialHandlers.js
│   └── test.js              # Integration & security test suite
├── docs/                    # SketchRush 2.0 audit, roadmap, architecture
└── .github/workflows/ci.yml # CI running server tests & client build
```

---

## Getting Started

### Prerequisites
- **Node.js** `>=22.5.0` (required for built-in `node:sqlite`; Node `22.14.0`+ recommended)

### Installation

```bash
cd server && npm install
cd ../client && npm install
```

### Development

Run both the server and client in separate terminals:

```bash
# Terminal 1 — Server (http://localhost:3001)
cd server
npm start

# Terminal 2 — Client (http://localhost:5173)
cd client
npm run dev
```

Open:
- Landing page: `http://localhost:5173/`
- TV Display: `http://localhost:5173/tv`
- Mobile Controller: `http://localhost:5173/play/ROOMCODE`

---

## Configuration (Environment Variables)

### Server (`server/`)
| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | HTTP & WebSocket server port |
| `NODE_ENV` | `development` | Set to `production` to enforce strict CORS |
| `CLIENT_URL` | localhost in dev; required in prod | Comma-separated allowed origins (e.g. `https://app.example.com`) |
| `MAX_ROOMS` | `200` | Maximum concurrent rooms allowed |
| `MAX_PLAYERS_PRIVATE` | `10` | Max players in private rooms |
| `MAX_PLAYERS_PUBLIC` | `8` | Max players in Quick Play rooms |
| `ROOM_IDLE_MINUTES` | `10` | Minutes before empty rooms are deleted |
| `GEMINI_API_KEY` | *(optional)* | Enables AI-generated bot sketches cached in `server/bot-cache.json` |

### Client (`client/`)
| Variable | Default | Description |
|---|---|---|
| `VITE_SERVER_URL` | `http://localhost:3001` | Backend Socket.IO server URL |

### Health Check
`GET /health` returns `{ ok, rooms, maxRooms, uptime }`.

---

## Testing & Building

```bash
# Run server integration & security tests
cd server && npm test

# Run database adapter, Hall of Fame, and async DB/API tests
cd server && node test-db-adapter.js && node test-halloffame.js && node test-phase5.js && node test-phase7-2.js

# Run CHASE INDIA unit, integration, and E2E tests
cd server && node chase/test-phase1.js && node chase/test-phase2.js && node chase/test-phase4.js && node chase/test-phase6-2.js && node chase/test-phase6-4.js

# Build client for production
cd client && npm run build
```

### Optional: Import Quick, Draw! Doodles
```bash
cd server
node importQuickDraw.js
```
Pass custom categories as arguments (e.g., `node importQuickDraw.js elephant guitar helicopter`).
