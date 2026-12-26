# CHASE INDIA — Phase 6.1: Party Mode Architecture & Design Contract

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (`0d8c288` + uncommitted Phase 1–5 CHASE INDIA work)  
**Mode:** Architecture & Design Contract Only — **no application code modified.**

---

## 1. Current Architecture Audit
- **Server (`server/chase/`):**
  - `roomStore.js` stores rooms in memory (`maxRooms: 200`), 4-char unambiguous codes, 3–8 players, SHA-256 hashed `tokenHash` verified via `crypto.timingSafeEqual`.
  - `handlers.js` uses two Socket.IO channel patterns: `chase:room:${code}` (public chat & `chase:ended`) and `chase:priv:${player.id}` (strict per-player unicast `chase:state`).
  - `serializer.js` provides strict allowlists: `serializePublicState`, `serializeForDetective`, `serializeForFugitive`. **Important inspection note:** `serializePublicState` already excludes hidden Fugitive `nodeId`, `fugitiveHistory`, `black`/`double` tickets, and `rejoinSecret` — however, for TV displays, a **dedicated** `serializeForDisplay(room)` allowlist must be created and independently tested rather than blindly forwarding `serializePublicState`.
  - `handlers.js` already attaches server-authoritative `turnDeadline` and `turnTimerSec` to `chase:state`.
- **Client (`client/src/chase/`):**
  - `App.jsx` parses `location.pathname.split('/')` (`[, page, code]`) with lazy-loaded `ChaseApp`.
  - `client/package.json` **already includes `qrcode.react` (`^4.2.0`)** — local browser SVG QR generation requires **zero new dependencies**.
  - `AhmedabadMap.jsx` renders the dual-mode SVG map (`board` and `geo`) directly from `server/chase/map/*.json` with zoom/pan/reset, Roadblocks, reported sightings, Detective tokens, and Fugitive reveal pulse.
  - `useChaseSocket.js` reuses the singleton `socket` (`withCredentials: true`) and stores `sessionToken` strictly in memory (`useRef`).

## 2. Current Routes & Connection Model
- `/` — SketchRush Home (with `CHASE INDIA` entry card).
- `/chase` — CHASE INDIA Create/Join entry screen.
- `/chase/:code` — CHASE INDIA room/game (auto-selects Join tab with `code`).
- Currently, **all** Socket.IO connections in a CHASE room occupy one of the 3–8 player seats. There is no read-only display/spectator channel yet.

## 3. Proposed Party Mode Connection Model (3 Distinct Types)
| Connection Type | Occupies Seat? | Socket Channel | Permissions | Auth Credential |
|---|---|---|---|---|
| **Player (Detective / Fugitive)** | Yes (1 of 3–8) | `chase:room:${code}` + `chase:priv:${player.id}` | Ready, move, abilities, chat, leave, rejoin | Existing `player.tokenHash` (`timingSafeEqual`) |
| **TV Display (Spectator)** | **No** | `chase:room:${code}` + `chase:display:${code}` | **Read-only** (no moves, abilities, ready, config, start, or chat send) | Dedicated random `displayToken` (SHA-256 hashed in `room.displays`, scoped to 1 room) |
| **Host (Normal Player)** | Yes (1 of 3–8) | Same as Player | Manages lobby, config, `start`, `rematch`, **and** can open TV Display link | Existing player `tokenHash` |

**Design decision:** The **Host remains a normal player on their phone** — the TV is strictly a read-only display and is never required to act as host.

## 4. Proposed TV Public Display State Schema (`serializeForDisplay(room)`)
Dedicated **strict allowlist** (never spreads internal engine state or player objects):

| Field | Source | Visible When |
|---|---|---|
| `viewerRole: 'display'` | Static | Always |
| `roomCode` | `room.code` | Always |
| `phase` | `room.phase` (`WAITING` \| `ACTIVE` \| `ENDED`) | Always |
| `mapVersion` | `gs.mapVersion` | `ACTIVE` / `ENDED` |
| `round`, `maxRounds`, `escapeUnlockRound`, `revealRounds` | `room.config` / `gs` | Always |
| `turnDeadline`, `turnTimerSec` | `room.turnDeadline` / `room.config.turnTimerSec` | `ACTIVE` |
| `activePlayerName`, `activePlayerId` | Public turn order lookup | `ACTIVE` |
| `players` | Array of `{ id, name, avatar, ready, online, isHost }` (NO `tokenHash`, NO `accountId`) | `WAITING` / `ACTIVE` / `ENDED` |
| `detectives` | Array of `{ id, name, avatar, nodeId, movesMade }` (NO secret ticket counts required, or public `walk/bus/metro` only) | `ACTIVE` / `ENDED` |
| `clues` | Array of `{ round, step, transport, revealedNodeId }` (already black/disguise-masked) | `ACTIVE` / `ENDED` |
| `lastRevealedFugitive` | `{ round, step, nodeId }` or `null` | `ACTIVE` / `ENDED` |
| `activeRoadblocks` | Array of `{ edgeId, round, expiresAtRound }` | `ACTIVE` / `ENDED` |
| `reportedSighting` | `{ nodeId, round }` or `null` (**never** labeled fake/decoy) | `ACTIVE` / `ENDED` |
| `lastSurveillanceDistrict` | `{ regionId, regionName, round }` or `null` | `ACTIVE` / `ENDED` |
| `abilityLog` | Sanitized public `{ round, abilityId, actorName, message }` | `ACTIVE` / `ENDED` |
| `chat` | Public room chat (last 20) | Always |
| `result` | `{ winnerRole, endReason, capturedByPlayerId, captureNodeId, fugitiveRoute }` | **ONLY when `phase === 'ENDED'`** |

**Explicitly EXCLUDED from TV payload (verified recursively in future tests):**
- Current hidden Fugitive `nodeId` or coordinates
- Unrevealed `fugitiveHistory` / `routeHistory`
- Fugitive ticket inventory (`walk`, `bus`, `metro`, `black`, `double`)
- Fugitive private ability flags (`smokeScreenActive`, `disguiseActive`, `activeShortcut`)
- Internal `decoyClue` metadata
- Player `tokenHash`, `sessionToken`, `rejoinSecret`, `accountId`, socket IDs

## 5. Mobile Controller Architecture
- **Shared Core:** Reuses `useChaseSocket.js`, `MovementPanel.jsx`, `AbilityPanel.jsx`, `ClueTimeline.jsx`, `GameChat.jsx`, `ChaseLobby.jsx`, `ChaseResults.jsx`, and `AhmedabadMap.jsx` (compact touch mode).
- **Detective View:** Own position, legal destinations, Walk/Bus/Metro tickets, public clues, Detective abilities (`Roadblock`, `Surveillance`, `Team Search`, `Rapid Response`), chat, turn timer, lobby controls.
- **Fugitive View:** Own exact position, legal destinations, all 5 tickets (`Walk`, `Bus`, `Metro`, `Black`, `2× Move`), Fugitive abilities (`Smoke Screen`, `Decoy`, `Shortcut`, `Disguise`), escape unlock indicator, private `routeHistory`, turn timer, lobby controls.
- Zero game-rule duplication — all actions emit existing `chase:*` events to the authoritative server.

## 6. QR Joining & Display Authorization Flow
1. Host creates a normal room from phone (`/chase`) or lobby → server stores room & returns player credentials.
2. Host taps **"Open TV Display"** (emits `chase:display:authorize`, host-only) → server generates a random `displayToken` (stored as SHA-256 hash in `room.displays`, TTL tied to room lifetime) and returns `/chase/display/:code`.
3. TV opens `/chase/display/:code`, emits `chase:display:join` `{ code, displayToken? }` (note: room code alone may join as public display **only if** host enables public display mode, or requires `displayToken` issued by host; recommended: **host-issued `displayToken` in memory or short-lived fragment `#t=`** never logged on server!).
4. TV renders local SVG QR code via **existing `qrcode.react`** pointing to:  
   `https://<origin>/chase/join/<CODE>`  
   *(Contains ONLY the 4-letter room code — **never** a player rejoin token, auth cookie, or display secret!)*
5. Players scan QR → land on `/chase/join/<CODE>` → enter display name → join via normal `chase:room:join`.
6. Host starts game from phone → TV receives `chase:display:state` (public-only) and phones receive `chase:state` (unicast role-specific).
7. When room closes or host revokes displays, `room.displays` is cleared and all sockets in `chase:display:${code}` receive `chase:display:revoked`.

## 7. Proposed Routes & Component Tree
Keep `App.jsx` routing minimal — parse `const [, page, sub, maybeCode] = location.pathname.split('/');` inside `App.jsx` or inside `ChaseApp.jsx`:
- `/chase` → `ChaseApp` (entry/create/join)
- `/chase/:code` → `ChaseApp` (player room/game)
- `/chase/join/:code` → `ChaseApp` (QR mobile quick-join — pre-fills `code` and opens Join tab)
- `/chase/display/:code` → `ChaseDisplay.jsx` (lazy-loaded full-screen TV view reusing `AhmedabadMap`, `ClueTimeline`, `ChaseResults`, and `qrcode.react`)

## 8. Proposed Socket.IO Event Contract (Design Only)
| Event | Direction | Payload | Auth / Validation | Rate Limit |
|---|---|---|---|---|
| `chase:display:authorize` | C→S (ack) | `{}` | Host only, active room | `6 / 10s` |
| `chase:display:join` | C→S (ack) | `{ code, displayToken }` | Valid room code + `timingSafeEqual` display token hash; marks `socket.data.chaseRole = 'display'` | `10 / 30s` |
| `chase:display:rejoin` | C→S (ack) | `{ code, displayToken }` | Valid room + unexpired token hash | `15 / 30s` |
| `chase:display:revoke` | C→S (ack) | `{}` | Host only; clears display tokens & emits `chase:display:revoked` | `6 / 10s` |
| `chase:display:state` | S→C | `serializeForDisplay(room)` | Sent **only** to `chase:display:${code}` | Server push |
| `chase:display:revoked` | S→C | `{ reason }` | Sent to `chase:display:${code}` | Server push |

**Action Guard:** Every player event (`chase:move:request`, `chase:ability:use`, `chase:player:ready`, `chase:config:update`, `chase:game:start`, `chase:game:rematch`, `chase:chat:send`) checks `socket.data.chaseRole !== 'display'` and never relies on `chase:priv:*` for display sockets.

## 9. Synchronization & Reconnect Behavior
- Disconnecting a TV display **never** pauses the game, consumes a turn, or alters player seats.
- Reconnecting TV sends `chase:display:rejoin` and receives a fresh `serializeForDisplay(room)` snapshot.
- Reconnecting players continue using existing `chase:room:rejoin` with their in-memory `sessionToken`.
- Countdowns continue using server-authoritative `turnDeadline` (no invented discussion deadline).

## 10. Security Threat Model
| Threat | Mitigation |
|---|---|
| TV attempting to read Fugitive private state | Dedicated `serializeForDisplay` allowlist + never joining `chase:priv:*` + adversarial recursive privacy test |
| Display sending move/ability/chat actions | `chaseRole === 'display'` rejected at top of every player handler + not present in `room.players` |
| Display token theft/replay | Random 32-byte token, SHA-256 hashed at rest, `timingSafeEqual`, cleared on room close/revoke |
| QR URL leaking secrets | QR encodes ONLY `/chase/join/<CODE>` (no tokens, cookies, or credentials) |
| Multiple TV displays | Supported safely with a bounded cap (e.g., max `3` displays per room) |
| XSS via player names/chat | React plain-text escaping everywhere (no `dangerouslySetInnerHTML`) |
| Room closed while TV connected | Room deletion emits `chase:display:revoked` and clears timers |

## 11. Performance & Responsive Design
- **TV (`1920×1080`, `1366×768`):** Full-screen map centerpiece (~70% width), side rail with room code/QR (in lobby), compact player strip, clue timeline, and round/turn countdown. Large legible labels & reduced-motion support.
- **Mobile (`390×844`, `360×800`):** Compact single-column controller keeping `AhmedabadMap`, `MovementPanel`, and `AbilityPanel` touch-friendly (`>=40px` targets) with zero horizontal overflow.
- **Zero repeated map downloads:** Map dataset (`ahmedabad-v1`) is bundled once with the lazy `ChaseApp` / `ChaseDisplay` chunk — never re-transmitted on every `chase:display:state`.

## 12. Deployment Considerations (Vercel + Render)
- **Vercel SPA fallback:** Ensure `vercel.json` (or existing SPA rewrite rule) rewrites `/chase/*`, `/chase/display/*`, and `/chase/join/*` to `index.html`.
- **Render WebSocket / CORS:** Uses existing `CLIENT_URL` allowlist, `withCredentials: true`, and `TRUST_PROXY=1`.
- **Render sleep/restart:** In-memory rooms & display sessions are lost on process restart (display shows clean "Room ended / expired" message).

## 13. Known Implementation Risks & Recommended Order (Phase 6.2+)
1. Implement `serializeForDisplay` + unit/recursive privacy tests.
2. Add `room.displays` token management in `roomStore.js` + `chase:display:*` handlers + display-socket action guards + multi-client security tests.
3. Build `ChaseDisplay.jsx` (reusing `qrcode.react` & `AhmedabadMap.jsx`) and `/chase/display/:code` + `/chase/join/:code` routes in `App.jsx`.
4. Live Chrome QA with 1 TV tab + 3 mobile player tabs.
