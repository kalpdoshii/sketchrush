# CHASE INDIA — Phase 6.2 Public TV Display Contract

**Serializer:** `serializeForDisplay(room)` in `server/chase/serializer.js`  
**Delivery channel:** `chase:display:${roomCode}` via event `chase:display:state` (never sent through player-private channels `chase:priv:*`).

## 1. Exact Permitted Display Schema (Strict Allowlist)
- `viewerRole`: `'display'`
- `roomCode`: 4-char string
- `phase`: `'WAITING' | 'ACTIVE' | 'ENDED'`
- `mapVersion`: string | `null`
- `round`, `maxRounds`, `escapeUnlockRound`, `revealRounds`
- `turnDeadline` (ms timestamp | `null`), `turnTimerSec`
- `activePlayerId`, `activePlayerName`
- `players[]`: `{ id, name, avatar, ready, online, isHost }`
- `detectives[]`: `{ id, name, avatar, nodeId, movesMade }`
- `clues[]`: `{ round, step, transport, revealedNodeId }` (already black/disguise-masked)
- `lastRevealedFugitive`: `{ round, step, nodeId } | null`
- `activeRoadblocks[]`: `{ edgeId, round, expiresAtRound }`
- `reportedSighting`: `{ nodeId, round } | null` (never labeled decoy/fake)
- `lastSurveillanceDistrict`: `{ regionId, regionName, round } | null`
- `abilityLog[]`: `{ round, abilityId, actorName, message }`
- `chat[]`: last 20 `{ id, playerId, name, text, ts }`
- `result` (**ONLY when `phase === 'ENDED'`**): `{ winnerRole, endReason, capturedByPlayerId, captureNodeId, fugitiveRoute[] }`

## 2. Explicitly Forbidden Fields
Never included at any nesting level:
- Current hidden Fugitive `nodeId` or coordinates
- Unrevealed `fugitiveHistory` / `routeHistory`
- Fugitive or Detective `tickets` (`walk`, `bus`, `metro`, `black`, `double`)
- `smokeScreenActive`, `disguiseActive`, `activeShortcut`, `decoyClue`
- `tokenHash`, `sessionToken`, `rejoinSecret`, `accountId`, `displayToken`
- Internal room/engine objects or Socket.IO socket IDs

## 3. Socket.IO Display Event Contract
- **C→S:** `chase:display:pair:request`, `chase:display:pair:approve` (host-only), `chase:display:pair:cancel`, `chase:display:join`, `chase:display:rejoin`, `chase:display:revoke` (host-only), `chase:display:revoke-all` (host-only).
- **S→C:** `chase:display:pair:pending`, `chase:display:pair:approved` (direct socket only, carries in-memory `displayToken`), `chase:display:pair:expired`, `chase:display:state`, `chase:display:revoked`.

## 4. QR Code Safety
QR encodes **only** `https://<origin>/chase/join/<CODE>` using local `qrcode.react`. Zero tokens, cookies, or secrets are ever placed in URLs or QR codes.
