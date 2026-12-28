# SketchRush 2.0 — Phase 7.3 Performance & Scalability Report

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (no commits, pushes, merges, or deployments performed; Phase 7.4 not started)

---

## 1. Executive Summary
Executed real, reproducible benchmarks across SQLite, `RoomStore`, Socket.IO concurrency (5–50 clients), and client production bundle sizes using an isolated temporary SQLite database and synthetic players via [server/bench-phase7-3.js](file:///c:/Users/kalpd/OneDrive/Desktop/sketchrush/server/bench-phase7-3.js).

**Key finding:** No severe bottleneck was observed at single-instance target scale. All SQLite queries ran in **<6 ms p95**, 50 rooms (300 players + 2,500 strokes) consumed **1.02 MB** heap delta, and 50 concurrent WebSocket clients joined cleanly (`50/50`) with **7.26 ms p95** ack latency and **20.92 ms p95** event-loop delay. Therefore, **no speculative code optimizations** were introduced.

## 2. Testing Hardware & Runtime Environment
- **Runtime:** Node.js `v22.14.0`
- **OS:** Windows (`win32 10.0.22631`)
- **CPU:** Intel Core i5-10300H @ 2.50 GHz (8 logical cores)
- **RAM:** `8029.01 MB` (~8 GB)
- **Database:** Isolated temporary SQLite DB (`os.tmpdir()`), cleaned up after run. `server/hall_of_fame.json` untouched.

## 3. SQLite Performance Results
Synthetic dataset: **500 users, 1,000 matches, 4,000 `match_players` rows, 25 friendships** (seeded in `21.62 ms`).

| Query / Operation | Runs | p50 | p95 | max |
|---|---|---|---|---|
| Match history (`user 0`, limit 20) | 50 | `0.11 ms` | `0.18 ms` | `0.46 ms` |
| Leaderboard global all-time XP | 50 | `0.38 ms` | `0.70 ms` | `1.89 ms` |
| User search (`"user_12"`) | 50 | `0.53 ms` | `1.08 ms` | `1.49 ms` |
| Daily challenge claim (unique date) | 10 | `0.85 ms` | `2.54 ms` | `2.54 ms` |
| Leaderboard global weekly XP | 50 | `1.15 ms` | `1.71 ms` | `6.01 ms` |
| `recordMatchResult` (4-player tx + achievements) | 25 | `1.39 ms` | `1.73 ms` | `10.18 ms` |
| Leaderboard friends monthly wins | 50 | `3.68 ms` | `5.55 ms` | `6.21 ms` |

## 4. RoomStore Scalability Results
- 50 rooms (6 players + 50 strokes each = 300 players, 2,500 strokes): **`1.02 MB` heap delta** (~`21 KB` per room).
- After `deleteRoom()` cleanup: `rooms=0`.

## 5. Socket.IO Concurrency Benchmark (Real Child Server + WebSocket Clients)
Method: Spawned real `node index.js` on port `3299`, created 1 TV room per 5 players, joined `N` concurrent WebSocket clients, and issued 5 rapid `room:info` ack calls per client.

| Clients | Rooms | Joined | `join_p95` | `info_p50` | `info_p95` | `eld_p95` | Elapsed |
|---|---|---|---|---|---|---|---|
| 5 | 1 | `5/5` | `5.37 ms` | `1.19 ms` | `3.31 ms` | `27.72 ms` | `57 ms` |
| 10 | 2 | `10/10` | `0.78 ms` | `1.50 ms` | `2.34 ms` | `19.69 ms` | `42 ms` |
| 25 | 5 | `25/25` | `0.61 ms` | `2.83 ms` | `3.13 ms` | `21.35 ms` | `85 ms` |
| 50 | 10 | `50/50` | `0.71 ms` | `6.37 ms` | `7.26 ms` | `20.92 ms` | `183 ms` |

*(Note: `rooms` count in `/health` accumulates across stages because empty rooms wait for the configured idle-room timer before deletion.)*

## 6. Short Soak Burst
- **20 sequential connect → `quick:join` → disconnect cycles:** completed in **`59 ms`, `0` errors**.
- **Duration limitation:** This was a fast local burst, not a multi-hour production soak test.

## 7. Frontend Bundle Sizes (Production Build — `5.37s`)
| Chunk | Raw Size | Gzip Size |
|---|---|---|
| `dist/index.html` | `0.93 kB` | `0.55 kB` |
| `dist/assets/index-DpgNZJbW.css` | `114.33 kB` | `16.04 kB` |
| `dist/assets/index-DaaXi6JR.js` (shell/lobby) | `211.24 kB` | `68.28 kB` |
| `dist/assets/PlayerHub-CvPgeEAr.js` (lazy) | `23.97 kB` | `6.94 kB` |
| `dist/assets/TVView-DknhPjyE.js` (lazy) | `66.41 kB` | `19.41 kB` |
| `dist/assets/MobileController-CJNsBsn_.js` (lazy) | `77.72 kB` | `21.17 kB` |
| `dist/assets/sound-D0VUT1cf.js` | `13.69 kB` | `5.70 kB` |
| `dist/assets/Avatar-Tysz3tE6.js` | `6.23 kB` | `2.22 kB` |

*(Note: `DrawingCanvas.jsx` already uses offscreen base-layer caching from Phase 2 — eliminating repeated `floodFill()` rescans on animation frames — and was deliberately left unchanged.)*

## 8. Files Created / Modified
- **Created:** `server/bench-phase7-3.js`, `docs/PHASE7_3_PERFORMANCE_REPORT.md`
- **Modified:** None (evidence showed no confirmed bottleneck justifying risky changes).

## 9. Recommended Safe Single-Instance Operating Limits
- `MAX_ROOMS`: keep default **`200`** (well within memory budget at ~21 KB/room idle/light).
- Concurrent WebSocket players: **50+ verified** comfortably in local loopback testing; monitor `eld_p95` and RSS in production before exceeding ~150–200 concurrent active drawers.
- SQLite dataset: comfortably fast at thousands of matches; revisit PostgreSQL / Redis only if scaling beyond a single Node process.

## 10. Regression Test & Build Results
- `cd server; node test-phase7-2.js`: **EXIT 0 — `ALL 5 PHASE 7.2 TESTS PASSED`**
- `cd server; node test-phase7-1.js`: **EXIT 0 — `ALL 4 PHASE 7.1 TESTS PASSED`**
- `cd server; node test-phase5.js`: **EXIT 0 — `ALL 16 PHASE 5 TESTS PASSED`**
- `cd server; npm test`: **EXIT 0 — `All Phase 1-4 tests passed: room DVSN word Pigeon`** (`3.09ms` AI benchmark)
- `cd client; npm run build`: **EXIT 0 — `2282 modules transformed`, built in `5.37s`**
- `cd server; node test-phase4.js`: verified in final run (see chat summary).

## 11. Known Limitations & Unchanged Areas
- **Deliberately unchanged:** `DrawingCanvas.jsx`, DB schema/indexes, Socket.IO event contracts, rate limits, `scryptSync`, and `server/hall_of_fame.json`.
- **Unverified:** Multi-hour soak testing, WAN latency, and >50 simultaneous active drawing strokes over real mobile networks were not simulated locally.
