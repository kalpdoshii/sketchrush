# SketchRush 2.0 — Phase 9, Stage 9.2: Read-Only Multiplayer Reliability Audit & Fix Design

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0`  
**HEAD:** `0e06809edcea8b288c046fc5519cdfd21d5bfd27` (`0e06809`)  
**Previous Stage:** `docs/CHASE_INDIA_PHASE9_STAGE9_1_REPORT.md`  
**Mode:** Strictly **READ-ONLY** audit & design *(creating this untracked report is the only filesystem change)*  
**Result:** **`PASS`**

> **Strict safety confirmation:** Zero edits to existing files, zero Git mutations, zero Production API/DB calls, zero dashboard/env changes, zero dependency installs, and zero test accounts/rooms created. All proposed fixes below are **NOT implemented**.

---

## 1. Baseline Verification & Files Inspected

- **Branch / HEAD:** `feature/sketchrush-2.0` @ `0e06809edcea8b288c046fc5519cdfd21d5bfd27` (matches expected).
- **Tracked working tree:** Clean (`MODIFIED_TRACKED=0`, `STAGED=0`).
- **Inspected files & functions:**
  - `server/handlers/roomHandlers.js` (`attach`, `tv:open`, `player:join`, `quick:join`, `player:rejoin`, `player:leave`, `disconnect`)
  - `server/auth.js` (`getUserFromToken`)
  - `server/roomStore.js` (`createRoom`, `getRoom`, `deleteRoom`, `findOpenPublicRoom`, `startIdleCleanup`)
  - `server/chase/handlers.js` (`hasActiveDisplayMembership`, `hasActivePlayerMembership`, `canStartNewPlayerMembership`, `joinSocketToPlayer`, `leaveSocketFromChase`, `joinSocketToDisplay`, `leaveDisplaySocket`, `chase:room:create`, `chase:room:join`, `chase:room:rejoin`, `chase:display:*`)
  - `server/index.js` (unified `on()` wrapper, single-ack guard, error isolation)
  - `client/src/chase/hooks/useChaseSocket.js` (`emitWithAck` & all callers)
  - `client/node_modules/socket.io-client/build/esm/socket.js` (Socket.IO `v4.8.4` ack & `timeout()` support)

---

## 2. Finding 1 (`HIGH`): SketchRush Async Join TOCTOU Race

### Evidence (Confirmed Source Behavior)
- **`player:join` (`server/handlers/roomHandlers.js:58–112`):**
  - Pre-`await` checks: room exists (`line 62`), `!r.locked` (`line 64`), `r.players.size >= maxPlayers || r.phase !== 'WAITING'` (`line 67`, redirects to spectator), avatar availability (`lines 83–88`).
  - **Async yield (`line 93`):** `const account = await getUserFromToken(rawCookieToken);` — hits Turso/SQLite (`server/auth.js:156–175`), yielding the Node.js event loop (latency can be tens to hundreds of ms over remote Turso).
  - **Post-`await` gap:** Only avatar collision is re-checked (`line 94`). It does **NOT** re-check:
    - Whether `roomStore.getRoom(clean) === r` (room deleted by idle cleanup).
    - Whether `r.locked` became `true`.
    - Whether `r.phase !== 'WAITING'` (host started the game during `await`).
    - Whether `r.players.size >= maxPlayers` (concurrent joins filled the room during `await`).
- **`quick:join` (`server/handlers/roomHandlers.js:114–144`):**
  - Finds/creates public room (`lines 117–122`), then yields on `await getUserFromToken(rawCookieToken)` (`line 125`).
  - **Post-`await` gap:** Re-computes `used` avatars (`line 126`), **never** re-checks room existence, `!r.locked`, `r.phase === 'WAITING'`, or `r.players.size < maxPlayers`!
- **`player:join` ack ordering (`line 109–110`):** Calls `ack({ playerId, sessionToken })` *before* `attach(r, p)` (whereas `quick:join` calls `attach` before `ack`).

### Race-Condition Timeline *(Theoretical — Not Yet Reproduced at Runtime)*
```text
T0: Socket A calls player:join (room has 9/10 players, WAITING, unlocked) -> passes pre-await checks
T1: Socket A yields at await getUserFromToken() (remote Turso round-trip)
T2: Socket B calls player:join -> room becomes 10/10 (OR host calls room:lock / game:start)
T3: Socket A resumes after await -> skips locked/phase/capacity/existence re-checks
T4: Socket A inserts player #11 into r.players (overfills room / joins locked or started game!)
```

### Proposed Minimal Fix Design *(NOT Implemented)*
1. Extract a small synchronous helper `canJoinAsPlayer(r, maxPlayers)` returning `{ ok: true }` or `{ ok: false, error, spectate }`.
2. In **`player:join`**, after `await getUserFromToken(rawCookieToken)` resolves, synchronously (no further `await` before mutation!):
   - Re-verify `const liveRoom = roomStore.getRoom(clean); if (!liveRoom || liveRoom !== r) return ack({ error: 'Room is no longer available.' });`
   - Re-verify `if (r.locked) return ack({ error: 'Room is locked by the host.' });`
   - Re-verify `if (r.players.size >= roomStore.maxPlayersFor(r) || r.phase !== 'WAITING')` → return clear error (or safely transition to spectator branch if desired).
   - Re-verify avatar collision (existing check).
   - Perform `r.players.set(p.id, p)`, `attach(r, p)`, `bindSocketAuth(...)`, and `ack(...)` synchronously in the same event-loop turn (so Node's single-threaded event loop guarantees atomicity!).
3. In **`quick:join`**, after `await getUserFromToken(rawCookieToken)`:
   - Re-verify `roomStore.getRoom(r.code) === r`, `!r.locked`, `r.phase === 'WAITING'`, and `r.players.size < roomStore.maxPlayersFor(r)`.
   - If the room closed/filled/locked/started during `await`, atomically fall back to `findOpenPublicRoom()` or create a new public room (`generateCode()`/`createRoom()`), returning room-limit error if full.
   - Recompute `used` avatar synchronously right before `r.players.set(...)`.

---

## 3. Finding 2 (`HIGH`): Cross-Room & Cross-Game Socket Membership Isolation

### Evidence (Confirmed Source Behavior)
- **SketchRush overwrites `socket.data` wholesale (`server/handlers/roomHandlers.js`):**
  - `attach()` (`line 25`): `socket.data = { code: r.code, id: p.id };` — **silently erases** `chaseRole`, `chaseCode`, `chasePlayerId`, `chaseDisplayCode`, `chaseDisplayId`, and `chasePendingPairCode` while leaving the socket subscribed to `chase:priv:*` / `chase:room:*` / `chase:display:*` Socket.IO rooms!
  - `tv:open` (`line 45`): `socket.data = { code: r.code };` — same overwrite.
  - Spectator join (`line 76`): `socket.data = { code: r.code, id: sp.id };` — same overwrite.
  - `player:leave` (`lines 233, 245`): `socket.data = {};` — erases unrelated `accountId`/`sessionHash` and any `chase*` fields.
- **No prior-room leave or CHASE check:** SketchRush `player:join`, `quick:join`, and `tv:open` never check whether the socket is already in another SketchRush room (or CHASE INDIA room) and never call `socket.leave(oldCode)` / `socket.leave(oldPlayerId)`.
- **One-way CHASE guard (`server/chase/handlers.js:99–138`):** `canStartNewPlayerMembership()` only checks CHASE fields (`chaseRole`, `chaseCode`, `chasePlayerId`, `chaseDisplay*`) — it does **not** check SketchRush membership (`socket.data.code`, `socket.data.id`)!

### Shared Socket Membership Policy *(Proposed — NOT Implemented)*
1. **Mutually exclusive active roles per socket:** A socket may hold **at most one** active room/game membership at a time:
   - `SketchRush player` / `SketchRush spectator` / `SketchRush TV` (`socket.data.code`), **OR**
   - `CHASE INDIA player` (`socket.data.chaseRole === 'player'`), **OR**
   - `CHASE INDIA display` (`socket.data.chaseRole === 'display'`).
2. **Preserve unrelated fields:** Never replace `socket.data = { ... }`. Always mutate/delete specific owned keys only (`code`, `id`), preserving `accountId`, `sessionHash`, and foreign game keys.
3. **Cross-game & multi-room checks (both directions):**
   - **SketchRush `player:join` / `quick:join` / `tv:open`:** Reject if socket holds active CHASE membership (`chaseRole === 'player'` or `'display'` or live `chasePendingPairCode`), or active membership in a *different* SketchRush room (`code !== targetCode` where room still exists). Clean up purely stale metadata pointing to deleted rooms/players.
   - **CHASE `canStartNewPlayerMembership()` & `chase:display:pair:request`:** Reject if socket holds active SketchRush membership (`socket.data.code` where `roomStore.getRoom(code)` still exists and either player/spectator exists or socket is a TV for that room).
   - **Re-join / same-room compatibility:** Allow `player:rejoin` into the *same* SketchRush `(code, playerId)` and allow `tv:open` re-opening the *same* SketchRush `code`.

---

## 4. Finding 3 (`MEDIUM`): `useChaseSocket.emitWithAck` Timeout & Disconnect Handling

### Evidence (Confirmed Source Behavior)
- `client/src/chase/hooks/useChaseSocket.js:19–27`:
  ```js
  const emitWithAck = useCallback((eventName, payload = {}) => {
    return new Promise(resolve => {
      if (!socket.connected) {
        resolve({ error: 'Disconnected from server. Reconnecting…' });
        return;
      }
      socket.emit(eventName, payload, ack => resolve(ack || {}));
    });
  }, []);
  ```
- **Risk:** If `socket.connected` is `true` at emit time, but the connection drops before the server ack arrives (or the server never acks), the returned `Promise` **never settles**, leaving `busy === true` permanently (`createRoom`, `joinRoom`, `leaveRoom`).
- Multiple concurrent calls are safe in Socket.IO (each gets a unique packet ack ID), *provided* each call independently cleans up its timer/listener and settles once.

### Proposed Compatible Design *(NOT Implemented)*
- Keep the exact return contract: always resolves to `{ ok: ... }` or `{ error: '...' }` (never throws unhandled rejections to existing callers).
- Use a **per-call** single-settlement wrapper (default timeout `8000ms`, matching server/Render latency with headroom for cold-start? Keep `10000ms` so Render doesn't falsely timeout slightly slow Turso calls while never hanging forever):
  1. Check `if (!socket.connected)` → resolve immediately with `{ error: 'Disconnected from server. Reconnecting…' }`.
  2. Attach a temporary `disconnect` listener (rejecting/resolving `{ error: 'Connection lost before server responded.' }`) and a `setTimeout` (resolving `{ error: 'Request timed out. Please try again.' }`).
  3. Settle strictly once (`settled` boolean), clear timer and remove `disconnect` listener on every exit path.
  4. **Alternative note:** Socket.IO `v4.8.4` supports `socket.timeout(ms).emit(ev, payload, (err, res) => ...)` — using `socket.timeout(ms).emit` + `disconnect` listener is clean, standard, and avoids changing server `ack()` signature (note: server `on()` passes 1 arg `ack(payload)`, which matches `socket.timeout().emit`'s `(err, res)` convention).

---

## 5. Detailed Regression-Test Matrix

| # | Scenario | Setup | Action | Expected Result | Files | Test Type |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Concurrent joins at room capacity | Private room at `maxPlayers - 1` (`9/10`), delayed auth hook | Fire `player:join` from 2 sockets simultaneously | Exactly 1 joins as player; 2nd becomes spectator (never `11/10`) | `server/handlers/roomHandlers.js` | Integration |
| 2 | Room locked during `await` | Unlocked room, delayed auth hook | Start `player:join`, lock room mid-`await` | Join rejected with `'Room is locked by the host.'` | `server/handlers/roomHandlers.js` | Integration |
| 3 | Game started during `await` | `WAITING` room, delayed auth hook | Start `player:join`, start game mid-`await` | Player not inserted into active game (rejected or spectator) | `server/handlers/roomHandlers.js` | Integration |
| 4 | Room deleted during `await` | Room exists, delayed auth hook | Start `player:join`/`quick:join`, delete room mid-`await` | `player:join` rejects cleanly; `quick:join` creates/picks new room | `server/handlers/roomHandlers.js` | Integration |
| 5 | SketchRush join while already in another SketchRush room | Socket in room `AAAA` | Emit `player:join` / `quick:join` for `BBBB` | Rejected cleanly; `socket.data` and room `AAAA` intact | `server/handlers/roomHandlers.js` | Integration |
| 6 | SketchRush join while holding CHASE player seat | Socket is CHASE player | Emit `player:join` / `quick:join` / `tv:open` | Rejected cleanly; `chaseRole` & `chase:*` rooms intact | `roomHandlers.js`, `chase/handlers.js` | Integration |
| 7 | CHASE join while holding SketchRush seat | Socket in SketchRush room | Emit `chase:room:create` / `join` | Rejected cleanly; SketchRush membership intact | `chase/handlers.js`, `roomHandlers.js` | Integration |
| 8 | TV display transitions | Socket is SketchRush TV (`tv:open`) or CHASE display | Re-open same TV; attempt player join | Same TV reconnect works; cross-room/player overwrite blocked | `roomHandlers.js`, `chase/handlers.js` | Integration |
| 9 | Reconnect & leave cleanup | Player disconnects & rejoins; player leaves | Verify `player:leave` preserves `accountId`/`sessionHash` | Leaves cleanly, can subsequently join new room in either game | `roomHandlers.js`, `chase/handlers.js` | Integration |
| 10 | Missing server ack timeout | Mock client socket that never invokes ack | Call `emitWithAck('chase:room:create', ...)` | Resolves `{ error: 'Request timed out...' }` after timeout; `busy` resets to `false` | `useChaseSocket.js` | Unit |
| 11 | Disconnect during pending ack | Mock client socket connected, disconnects mid-flight | Call `emitWithAck(...)`, emit `disconnect` | Resolves immediately with `{ error: 'Connection lost...' }`; listeners/timers cleared | `useChaseSocket.js` | Unit |
| 12 | Baseline happy paths | Normal SketchRush Quick Play, TV+Mobile, CHASE 3–8p, reconnect | Run existing suites | All existing suites remain green | `test.js`, `test-phase5.js`, `chase/test-phase*.js` | Integration / Manual |

---

## 6. Compatibility, Security, Order & Acceptance Criteria

- **Backward compatibility:** Preserves all existing event names, ack shapes (`{ ok }` / `{ error }`), TV QR flow, and `sessionStorage` / `useRef` reconnect flows.
- **Security:** Prevents cross-room hijacking, stale `socket.data` privilege confusion, and post-lock/post-start room infiltration; preserves `accountId`/`sessionHash` on `player:leave`.
- **Recommended implementation order (Stage 9.3, awaiting explicit approval):**
  1. **Step 1:** Post-`await` re-checks + synchronous commit in `server/handlers/roomHandlers.js` (`player:join`, `quick:join`) + non-destructive `socket.data` updates.
  2. **Step 2:** Shared cross-game/multi-room membership helper used by both `server/handlers/roomHandlers.js` and `server/chase/handlers.js`.
  3. **Step 3:** Per-call timeout + disconnect settlement in `client/src/chase/hooks/useChaseSocket.js` (`emitWithAck`).
  4. **Step 4:** Add targeted regression tests covering Matrix items #1–#11 and verify existing suites remain green.
- **Unresolved questions:**
  - Should `player:join` when room locks/starts mid-`await` reject outright or fall back to spectator? (Recommend **reject** on `locked`; **spectator or reject** on `phase !== 'WAITING'` — clarify before Stage 9.3.)
  - Exact timeout value for `useChaseSocket.emitWithAck`: `8000ms` vs. `10000ms` (recommend `10000ms` to avoid false timeouts on Render Free Turso latency).

---

## 7. Verification Confirmation

- **Only file created:** `docs/CHASE_INDIA_PHASE9_STAGE9_2_REPORT.md` (untracked, uncommitted).
- **Tracked Git files:** Unchanged (`MODIFIED_TRACKED=0`, `STAGED=0`).
- **Branch / HEAD:** Unchanged (`feature/sketchrush-2.0` @ `0e06809edcea8b288c046fc5519cdfd21d5bfd27`).
- **No Production access, config edits, dependency installs, or fixes implemented.**

Stopped and waiting for explicit approval before Stage 9.3 or any implementation.
