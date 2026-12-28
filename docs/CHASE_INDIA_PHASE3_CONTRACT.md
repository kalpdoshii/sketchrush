# CHASE INDIA — Phase 3 Frontend/Backend Integration Contract

Verified directly against `server/chase/handlers.js`, `server/chase/roomStore.js`, `server/chase/serializer.js`, and `server/chase/map/*.json`.

## 1. Socket.IO Singleton & Events
Reuses `client/src/socket.js` (`withCredentials: true`, same-origin fallback). No second Socket.IO connection is created.

### Client → Server (with ack callback)
| Event | Payload | Ack Response |
|---|---|---|
| `chase:room:create` | `{ name, avatar }` | `{ ok, code, playerId, sessionToken }` \| `{ error }` |
| `chase:room:join` | `{ code, name, avatar }` | `{ ok, code, playerId, sessionToken }` \| `{ error }` |
| `chase:room:rejoin` | `{ code, playerId, sessionToken }` | `{ ok, code, playerId }` \| `{ error }` |
| `chase:room:leave` | `{}` | `{ ok }` \| `{ error }` |
| `chase:player:ready` | `{ ready }` | `{ ok, ready }` \| `{ error }` |
| `chase:config:update` | `{ maxRounds, turnTimerSec, escapeUnlockRound, revealRounds }` | `{ ok, config }` \| `{ error }` |
| `chase:game:start` | `{}` | `{ ok }` \| `{ error }` |
| `chase:move:request` | `{ toNodeId, transport, useBlack, useDouble, actionId }` | `{ ok, awaitingSecondMove }` \| `{ error, code }` |
| `chase:chat:send` | `{ text }` | `{ ok }` \| `{ error }` |
| `chase:game:rematch` | `{}` | `{ ok }` \| `{ error }` |

### Server → Client
- `chase:state` (unicast per player):
  - **Lobby (`phase: 'WAITING'`):** `{ phase, roomCode, hostId, viewerId, config, players, chat }`
  - **Active/Ended (`phase: 'ACTIVE' | 'ENDED'`):** `{ phase, roomCode, hostId, mapVersion, round, maxRounds, escapeUnlockRound, revealRounds, activePlayerId, fugitiveName, fugitiveAvatar, detectives, clues, lastRevealedFugitive, turnOrder, viewerRole, viewerId, self, playersMeta, chat, result? }`
    - `self` for Detective: `{ id, name, role: 'detective', nodeId, tickets: { walk, bus, metro }, movesMade }`
    - `self` for Fugitive: `{ id, name, role: 'fugitive', nodeId, tickets: { walk, bus, metro, black, double }, pendingDoubleMove, movesMade, routeHistory }`
    - `result` (only when `phase === 'ENDED'`): `{ winnerRole, endReason, capturedByPlayerId, captureNodeId, fugitiveRoute }`
- `chase:chat`: `{ id, playerId, name, text, ts }`
- `chase:error`: `{ code, message }`
- `chase:ended`: `{ roomCode, winnerRole, endReason }`

## 2. Backend Contract Gaps (Documented Honestly)
1. `turnDeadline` / `discussionDeadline` timestamps are **not** included in `chase:state` yet — UI shows server-authoritative `turnTimerSec` rule and active player turn without fabricating client-side clocks.
2. `legalMoves` are not pre-sent in `chase:state`; the client computes *display highlights* strictly from the shared `edges.json` adjacency for the viewer's own `self.nodeId` and `self.tickets` — **the server remains 100% authoritative** and rejects any illegal move.
3. No `sessionStorage` / `localStorage` persistence of `sessionToken` — credentials live in React memory (`useRef`) during the session only.
