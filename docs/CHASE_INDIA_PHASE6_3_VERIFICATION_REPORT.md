# CHASE INDIA — Phase 6.3 Verification: Mobile Controller Readiness Audit

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (`0d8c288`)  
**Mode:** Read-only code inspection, backend test execution, and live multi-tab Chrome QA  
**Confirmation:** Zero application source files modified, zero new npm dependencies, zero DB schema/data changes, zero Git/deployment actions. Phase 6.4 has **not** started.

---

## Overall Verdict: **`READY WITH CONDITIONS`**

Phase 6.3 delivers a genuinely functional, server-authoritative mobile controller with strict role separation, in-memory credential handling, working state preservation across mobile tabs, unread chat notifications, QR-based joining, and a verified read-only TV display. However, live mobile browser testing uncovered **one real horizontal overflow defect** on narrow mobile viewports (`360×800` and `390×844`), plus two smaller polish/UX findings documented below that should be resolved in Phase 6.4.

---

## 1. Safety & Baseline Checks

| Check | Status | Evidence |
| --- | --- | --- |
| Current branch | PASS | `feature/sketchrush-2.0` |
| Starting commit | PASS | `0d8c288` |
| Uncommitted CHASE INDIA changes preserved | PASS | `git status --short` unchanged (only this report added) |
| Isolated QA database | PASS | Temp SQLite DB in `$env:TEMP` (`chase-p63v-*.db`); existing local DBs untouched |
| Console / network errors (all 4 live tabs) | PASS | `0` console errors, `0` console warnings, `0` failed HTTP/network requests |

---

## 2. Mobile Navigation & Layout Inspection (`client/src/chase/ChaseApp.jsx`)

| Requirement | Status | Details |
| --- | --- | --- |
| Mobile bottom nav (`Map`, `Move`, `Abilities`, `Clues`) renders on `< lg` | PASS | Rendered and functional on `360×800`, `390×844`, `430×932`, and `768×1024`. |
| Component state preserved across tab switches | PASS | Uses CSS visibility (`hidden lg:block`) rather than unmounting. Live-verified: toggling Fugitive `Black` ticket ON, switching to `Abilities`, and returning to `Move` preserved `aria-pressed="true"`. |
| Unread chat dot indicator | PASS | Live-verified: sending `"Checking Nikol area!"` from Detective Tab 2 lit up the 8×8px `#ea580c` dot (`aria-label="New chat message"`) on Tab 1 (`Abilities`) and Tab 3 (`Map`). Tapping `Clues` cleared it immediately. |
| Active tab accessible & visually identifiable | PASS | Uses `bg-[#14213d] text-white` and `aria-current="page"` on the active `<nav>` button. |
| Desktop layout (`>= lg`) unchanged | PASS | Live-verified at `1280×800`: bottom nav hidden (`display: none`), 12-col side-by-side map (`lg:col-span-8`) + right panel (`lg:col-span-4`) visible with `scrollWidth: 1280`. |
| **`ENDED` phase mobile tab visibility** | **PARTIAL** | The bottom nav is rendered only when `s.phase === 'ACTIVE'` (`ChaseApp.jsx` L315). If a game ends while a mobile player is on `Move` or `Abilities`, `<ChaseResults />` still shows above the grid, but the lower grid area has no visible panel and no nav bar to switch back to `Map` (post-game Fugitive route) or `Clues`. |

---

## 3. Player Joining & Credential Security (`/chase/join/:code`)

| Requirement | Status | Details |
| --- | --- | --- |
| QR entry header & code prefill | PASS | `/chase/join/ZZZZ` rendered `JOINING ROOM ZZZZ` with code input prefilled to `ZZZZ`. |
| Invalid room code error | PASS | Submitting `"BadJoin"` displayed exact alert: `"CHASE INDIA room not found."` |
| Fresh browser sessions join valid room | PASS | Tab 2 (`PlayerB`, `360×800`, isolated context) and Tab 3 (`PlayerC`, `430×932`, isolated context) joined room `MNDY` via `/chase/join/MNDY`. |
| QR code payload safety | PASS | Tab 4 (`TV Display`) rendered a 210×210 compact SVG QR (`viewBox="0 0 29 29"`) encoding only `/chase/join/MNDY` (no tokens or secrets). |
| No credentials in URL / `localStorage` / `sessionStorage` | PASS | `useChaseSocket.js` keeps `sessionToken` strictly in `useRef`; `ChaseDisplay.jsx` keeps `displayToken` strictly in `useRef`. Verified empty `sessionStorage` and zero CHASE keys in `localStorage` on Host and TV tabs. |
| Reconnection without duplicate player | PASS | Automated test `test-phase2.js` and `test-phase6-2.js` verify `chase:room:rejoin` with `sessionToken` prevents duplicates and blocks identity switching. Note: a full browser page reload clears in-memory `useRef` credentials by security design (confirmed live during CDP viewport emulation reload on Tab 1). |

---

## 4. TV Display Pairing & Separation (`/chase/display/:code`)

| Requirement | Status | Details |
| --- | --- | --- |
| Host-approved 6-char pairing | PASS | Tab 4 showed `"Approve on Host Phone"` with code `VCTQC2`; Host approved from Tab 1 mobile lobby (`TV Displays (1/3) · TV 1`). |
| TV never occupies a player seat | PASS | TV lobby showed `"Players Joined (3/8)"` for HostA, PlayerB, PlayerC only. |
| TV active game view is read-only & leak-free | PASS | Showed Ahmedabad map, Round `1 / 12`, timer, active turn, player list, and clue timeline (`R1 Spotted: Nikol`). Zero private route, zero movement controls, zero ability buttons, zero chat input. |

---

## 5. Fugitive & Detective Controller Verification

| Requirement | Role | Status | Details |
| --- | --- | --- | --- |
| Private route strip (`Your Private Route`) | Fugitive | PASS | Visible on Tab 1 (`R1: Nikol`); absent on both Detective tabs and TV. |
| Walk, Bus, Metro, Black, 2× Move controls | Fugitive | PASS | Displayed with live ticket counts (`Walk 12`, `Bus 5`, `Metro 5`, `Black 3`, `2× Move 2`). |
| 4 Fugitive abilities | Fugitive | PASS | `Smoke Screen ×1`, `Decoy ×1`, `Shortcut ×1`, `Disguise ×1` rendered with `ci-touch-btn` (`>= 44px`). |
| Server-authoritative turn countdown | Both | PASS | Live timer ticked down (`42s → 24s → 20s → 17s`) and auto-advanced turn on timeout. |
| Tap reachable node auto-switches `Map → Move` | Both | PASS | Tapping `Bapunagar` on Fugitive Map tab switched to `Move` tab (`aria-current="page"`) showing `Walk`/`Bus` options. |
| Fugitive move submission via mobile UI | Fugitive | NOT TESTED | Round 2 timer reached `0s` before the Walk click executed in the live browser session. Legal move logic is covered by `test-phase1.js` and `test-phase2.js`. |
| Detective has NO hidden Fugitive info | Detective | PASS | Only public reveal (`Last spotted at Nikol (Round 1)`) shown; no `Your Private Route` or `Black`/`2× Move` controls. |
| 4 Detective abilities + selectors | Detective | PASS | `Roadblock ×1`, `Surveillance ×1`, `Team Search ×1`, `Rapid Response ×1` + `Roadblock edge` and `Team Search district` comboboxes verified. |
| Detective legal move submission | Detective | PASS | Live-verified on Tab 2 (`PlayerB`): moved `Kankaria Lake → Maninagar` via Walk; Walk tickets decremented `15 → 14`; turn advanced to `PlayerC`. |

---

## 6. Responsive Viewport & Overflow Results

| Viewport | Device Class | `innerWidth` | `scrollWidth` | Overflow? | Status |
| --- | --- | --- | --- | --- | --- |
| `360×800` | Small mobile (`PlayerB`, Map tab) | `414` (visual `360`) | `414` | **YES** (grid child expanded to `402px` + `12px` pad) | **FAIL** |
| `390×844` | Standard mobile (`HostA`, Map tab) | `414` (visual `390.4`) | `414` | **YES** (grid child expanded to `402px` + `12px` pad) | **FAIL** |
| `430×932` | Large mobile (`PlayerC`, Map tab) | `430` | `430` | No | PASS |
| `768×1024` | Tablet (`PlayerB`) | `768` | `768` | No | PASS |
| `1280×800` | Desktop (`PlayerB`, `>= lg`) | `1280` | `1280` | No | PASS |

### Confirmed Root Cause of Mobile Overflow (Do Not Fix in Audit)
In `client/src/chase/ChaseApp.jsx` (L255), the outer grid child wrapping `<AhmedabadMap />` (`lg:col-span-8 space-y-2.5 block`) lacks `min-w-0`. Inside `AhmedabadMap.jsx`, the toolbar's two flex groups (`Illustrated Board` / `City Layout` + zoom buttons) total `~400px` wide, forcing the grid track to `402px` (`414px` with outer padding). On `360px` and `390px` phones, this causes horizontal overflow and pushes the fixed bottom nav down (`y=867px` on `360×800`).

---

## 7. Automated Backend Regression Results

| Suite | Result |
| --- | --- |
| `cd server; node chase/test-phase1.js` | **PASS** (9/9, exit 0) |
| `cd server; node chase/test-phase2.js` | **PASS** (4/4, exit 0) |
| `cd server; node chase/test-phase4.js` | **PASS** (10/10, exit 0) |
| `cd server; node chase/test-phase6-2.js` | **PASS** (4/4, exit 0) |

---

## 8. Findings to Address in Phase 6.4

1. **Defect (Medium — Mobile Layout):** Add `min-w-0` to the grid children in `ChaseApp.jsx` (and allow compact wrapping/sizing on the `AhmedabadMap.jsx` toolbar) to eliminate horizontal overflow on `360×800` and `390×844` phones.
2. **Polish (Low — Touch Targets):** Zoom `-` / `+` / reset buttons in `AhmedabadMap.jsx` use `ci-btn-outline p-1.5` (smaller than the `44×44px` `.ci-touch-btn` target used on movement and ability buttons).
3. **Polish (Low — Post-Game Mobile UX):** In `ChaseApp.jsx`, when `s.phase === 'ENDED'`, reset `mobileTab` to `'map'` (or keep the nav bar available for `Map`/`Clues`) so mobile players who ended the game on `Move` or `Abilities` can still view the post-game Fugitive route and chat without being stuck on an empty lower panel.
4. **Test Coverage (Phase 6.4 QA):** Complete a live Fugitive move submission via mobile UI (avoiding turn timeout) and verify full end-of-game reveal + rematch on paired TV + mobile controllers.
