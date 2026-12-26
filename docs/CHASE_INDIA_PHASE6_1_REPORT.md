# CHASE INDIA — Phase 6.1 Audit & Design Contract Report

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (`0d8c288` + uncommitted CHASE INDIA Phase 1–5 work)  
**Final Classification:** **`READY FOR PHASE 6.2`**

---

## 1. Initial Working-Tree Status
- Modified (from CHASE INDIA Phases 2–3): `client/src/App.jsx`, `server/config.js`, `server/db.js`, `server/index.js`.
- Untracked: `client/src/chase/`, `server/chase/`, and `docs/CHASE_INDIA_*.md`.
- **Phase 6.1 added ONLY:**
  - `docs/CHASE_INDIA_PHASE6_1_ARCHITECTURE.md`
  - `docs/CHASE_INDIA_PHASE6_1_REPORT.md`

## 2. Files Inspected
- `client/src/App.jsx`, `client/package.json` (confirmed `qrcode.react ^4.2.0` already installed)
- `server/chase/{handlers,roomStore,serializer,engine,stateFactory,movement,persistence}.js`
- `client/src/chase/{ChaseApp.jsx, hooks/useChaseSocket.js, components/AhmedabadMap.jsx, styles/chase.css}`
- `docs/CHASE_INDIA_{PHASE1,PHASE2,PHASE3,PHASE4,PHASE5}_*.md`

## 3. Key Architecture & Security Findings
- **Existing isolation is clean:** `chase:priv:${player.id}` unicast channel makes adding a parallel `chase:display:${code}` read-only channel straightforward and low-risk.
- **Zero new dependencies needed:** `qrcode.react` is already installed in `client/package.json` for local browser SVG QR generation.
- **Dedicated `serializeForDisplay` required:** Never reuse `serializePublicState` unreviewed for TV displays; maintain a strict allowlist verified by recursive privacy leak tests.
- **QR safety:** QR codes encode **only** `/chase/join/<CODE>` (no display tokens, player tokens, or cookies).
- **Host stays a normal player:** TV is strictly read-only and never required to act as host.

## 4. Unresolved Questions (Optional Tuning for Phase 6.2)
- Maximum concurrent TV displays per room (proposed default: `3`).
- Whether `displayToken` should be passed via URL hash fragment `#t=...` (never sent to servers/logs) or entered via a host-copied TV link.
- Whether Vercel already has a SPA rewrite `vercel.json` for deep links like `/chase/display/:code` and `/chase/join/:code`.

## 5. Safety Confirmations
- **Application source code modified:** **NO**
- **Dependencies installed:** **NO**
- **Database schema or data modified:** **NO**
- **Git commits / pushes / merges / branch switches:** **NO**
- **Deployments performed:** **NO**
- **Phase 6.2 started:** **NO**
