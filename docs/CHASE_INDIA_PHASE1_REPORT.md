# CHASE INDIA — Phase 1 Completion Report

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (`0d8c288`)  
**Result:** **`READY FOR PHASE 2`**  
**Confirmation:** Zero new dependencies, zero SketchRush code modified, zero DB/Socket.IO integration, zero frontend edits, zero commits/pushes/merges/deployments. Phase 2 has **not** started.

---

## 1. Implemented Files (`server/chase/`)
- **Map dataset (`server/chase/map/`):**
  - `version.json` (`ahmedabad-v1`, normalized `0..1000 × 0..700` board & geo coordinate docs)
  - `regions.json` (**6 regions**: Old Ahmedabad, Sabarmati Riverfront, Central, Western, Eastern, Northern)
  - `nodes.json` (**45 nodes**: 8 Old Ahmedabad, 8 Riverfront, 6 Central, 10 Western, 7 Eastern, 6 Northern; **4 escape nodes**: `science_city`, `motera`, `naroda`, `vatva`)
  - `edges.json` (**80 undirected edges** using `walk`, `bus`, `metro`; all honestly tagged `basis: "gameplay_abstraction"` so no real-world BRTS/Metro routes are fabricated)
- **Core engine modules:**
  - `errors.js` (`ChaseError`)
  - `config.js` (defaults + `validateChaseConfig`)
  - `mapLoader.js` (`validateMapDataset`, `loadChaseMap`, BFS connectivity & exit checks)
  - `revealSchedule.js` (`isRevealRound`, `createClueEntry`)
  - `rules.js` (`findCapturingDetective`, `canFugitiveEscape`, `evaluateEndConditions`)
  - `stateFactory.js` (`createInitialState`, 3–8 players, exactly 1 Fugitive, distinct non-escape starts)
  - `movement.js` (`getActivePlayer`, `getLegalMovesForPlayer`, `validateMove`, `applyValidatedMove`)
  - `engine.js` (`createGame`, `getLegalMoves`, `submitMove`, `skipTurnOnTimeout`)
  - `serializer.js` (`serializeForFugitive`, `serializeForDetective`, `serializePublicState` — strict allowlists, fresh cloned objects)
  - `test-phase1.js` (unit, invalid-map, lifecycle & adversarial recursive privacy tests)

## 2. Core Game Rules & Ticket Quantities
- **Players:** `3–8` (exactly `1` Fugitive, remaining Detectives).
- **Rounds / Timers:** `maxRounds: 12`, `turnTimerSec: 45`, `discussionSec: 30`, `reconnectGraceSec: 90`, `escapeUnlockRound: 8`.
- **Reveal schedule:** Rounds **`1, 3, 5, 8, 11`** (Fugitive start revealed on round 1; hidden on non-reveal rounds).
- **Starting tickets:**
  - Fugitive: `{ walk: 12, bus: 5, metro: 5, black: 3, double: 2 }`
  - Detective (each): `{ walk: 15, bus: 5, metro: 5 }`
- **End conditions:** Capture (Detective reaches Fugitive's actual node), Escape (Fugitive reaches an escape node at `round >= 8`), or Survival (Fugitive survives past `maxRounds`).

## 3. Privacy & Security Guarantees
- Strict **allowlist** serializers never spread internal engine state.
- Adversarial recursive inspection verified Detective and Public payloads contain **zero** references to: hidden Fugitive `nodeId`, unrevealed `fugitiveHistory`, `rejoinSecret`, Fugitive `black`/`double` tickets, or masked black-ticket transport types.
- Mutating serialized payloads cannot mutate internal engine state.
- Post-game `fugitiveRoute` is emitted **only** when `phase === 'ENDED'`.

## 4. Test & Build Results
- `cd server; node chase/test-phase1.js`: **EXIT 0 — `ALL 9 CHASE INDIA PHASE 1 TESTS PASSED`**
- `cd server; npm test`: **EXIT 0 — `All Phase 1-4 tests passed: room RMAT word Crow`** (`2.51ms` AI benchmark)
- `cd server; node test-phase5.js`: **EXIT 0 — `ALL 16 PHASE 5 TESTS PASSED`**
- `cd client; npm run build`: **EXIT 0 — `2282 modules transformed`, built in `5.10s`**

## 5. Known Limitations & Next Step (Phase 2)
- Socket.IO room lifecycle, `chase:*` handlers, `roomStore.js`, SQLite migration v2 persistence, and special abilities are intentionally deferred to **Phase 2+**.
- Ticket balance and `escapeUnlockRound` are initial defaults ready for simulation tuning once rooms are wired up.
