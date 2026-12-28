# CHASE INDIA — Release Readiness Summary

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (PR `#2` open, ready for review, and unmerged; commit `6a1a940` latest pushed HEAD)  
**Status:** **`READY FOR DEPLOYMENT REVIEW`** *(not authorization to deploy)*

> **Verification distinction:** Passing automated CI verifies build and test suites only. It is **not** independent human code review, production approval, or authorization to merge or deploy to Production.

## 1. Architecture Summary
- Second independent hidden-movement game living alongside SketchRush with **zero new npm dependencies**.
- **Backend (`server/chase/`):** Map dataset (`ahmedabad-v1`: 6 regions, 45 nodes, 80 edges, 4 escape nodes), pure deterministic engine, 8 server-authoritative abilities (`abilities/`), independent `roomStore`, strict-allowlist per-player unicast `serializer`, namespaced `chase:*` Socket.IO handlers, and idempotent SQLite migration v2 persistence (`chase_matches`, `chase_match_players`).
- **Frontend (`client/src/chase/`):** Lazy-loaded `/chase` & `/chase/:code` route (`57.70 kB` JS / `15.29 kB` gzip) reusing the existing Socket.IO singleton, dual-mode interactive SVG Ahmedabad map (`Illustrated Board` & `City Layout`), live server-driven `turnDeadline` countdown, movement/ticket/ability panels, clue timeline, chat, and post-game results.

## 2. Game Rules & Abilities
- **Players:** `3–8` (1 Fugitive, remaining Detectives).
- **Default settings:** `12` max rounds, `45s` turn timer, `8` escape unlock round, reveals at rounds `1, 3, 5, 8, 11`.
- **Tickets:** Fugitive `{ walk: 12, bus: 5, metro: 5, black: 3, double: 2 }`; Detective `{ walk: 15, bus: 5, metro: 5 }`.
- **8 Special Abilities:** Fugitive (`Smoke Screen`, `Decoy`, `Shortcut`, `Disguise`); Detective (`Roadblock`, `Surveillance`, `Team Search` shared 1/team, `Rapid Response`). See `docs/CHASE_INDIA_ABILITY_DESIGN.md`.

## 3. Environment & Startup
Uses the exact same runtime & env vars as SketchRush 2.0 (`docs/DEPLOYMENT.md`):
- **Node.js:** `>=22.5.0`
- **Server env:** `NODE_ENV`, `PORT`, `DB_PATH`, `CLIENT_URL`, `TRUST_PROXY`, `SERVE_CLIENT`.
- **Client env:** `VITE_SERVER_URL` (empty for single-origin; explicit URL for split-origin).
- **Local startup:** `cd server && npm start` and `cd client && npm run dev`.
- **Build & test:**
  - `cd client && npm run build`
  - `cd server && npm test`
  - `cd server && node test-db-adapter.js && node test-halloffame.js && node test-phase5.js && node test-phase7-2.js`
  - `cd server && node chase/test-phase1.js && node chase/test-phase2.js && node chase/test-phase4.js && node chase/test-phase6-2.js && node chase/test-phase6-4.js`

## 4. Security, Persistence & Limitations
- **Privacy:** `chase:state` is strictly unicast per player via `io.to('chase:priv:' + player.id)`. Detective & Public payloads never expose hidden Fugitive positions, route history, `rejoinSecret`/`tokenHash`, or `black`/`double` tickets.
- **Session security:** `sessionToken` stored strictly in memory on client (`useRef`) and SHA-256 hashed on server (`timingSafeEqual`).
- **Persistence:** Only completed match aggregates persist in SQLite v2; active game rooms remain in memory (single-instance).
- **Map honesty:** All 80 edges are explicitly labeled `gameplay_abstraction` (approximate city layout, not real transit routes).
- **Minor polish backlog:** Adjust a few overlapping SVG district watermark labels, assign distinct default avatars to joining players, and optionally add direct map-edge click selection for Roadblock.
