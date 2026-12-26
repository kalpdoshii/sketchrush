# CHASE INDIA — Phase 6.3.1: Mobile Layout and Endgame Polish Report

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (`0d8c288`)  
**Result:** **`READY FOR PHASE 6.4`**  
**Confirmation:** Zero server/auth/serializer/rule/map/DB schema changes, zero new npm dependencies, zero deployment or Git actions. Phase 6.4 has **not** started.

---

## 1. Root Cause of the 414px Mobile Overflow
In `client/src/chase/ChaseApp.jsx`, the outer 12-column CSS Grid wrapper (`grid gap-3 lg:grid-cols-12 items-start pb-20 lg:pb-0`) contained child column divs without `min-w-0`. Because CSS Grid items default to `min-width: auto`, the `<AhmedabadMap />` toolbar's two non-wrapping flex groups (`Illustrated Board` / `City Layout` + zoom buttons) expanded the grid track to `~402px` (`414px` with outer page padding), causing horizontal overflow on `360×800` and `390×844` viewports and displacing the fixed bottom nav bar.

## 2. Exact Files Modified
- `client/src/chase/ChaseApp.jsx`
- `client/src/chase/components/AhmedabadMap.jsx`

(No backend files, stylesheets, serializers, or unrelated SketchRush components were modified.)

## 3. CSS / Layout & Touch-Control Changes
- **Overflow fix (`ChaseApp.jsx`):** Added `min-w-0` to both grid children (`lg:col-span-8` map column and `lg:col-span-4` side panel column).
- **Overflow fix (`AhmedabadMap.jsx`):** Added `min-w-0 w-full` on the map card root, allowed the toolbar mode toggle group to wrap (`flex-wrap max-w-full`), and applied compact responsive padding/type (`px-2 sm:px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-xs whitespace-nowrap`).
- **44×44px map touch controls (`AhmedabadMap.jsx`):** Upgraded `Zoom out`, `Zoom in`, and `Reset map view` buttons to use `.ci-touch-btn` (`min-height: 44px; min-width: 44px; inline-flex items-center justify-center p-0`) with `h-4 w-4` icons, preserving existing zoom bounds (`0.8×`–`2.2×`), reset behavior, `aria-label` attributes, and `:focus-visible` outlines.

## 4. Endgame Navigation Behavior (`ChaseApp.jsx`)
- Added a phase transition effect: when `chase.state?.phase` changes to `'ENDED'` or `'WAITING'` (rematch), `mobileTab` resets to `'map'`, so mobile players are never left on a stale `'move'` or `'abilities'` tab.
- Extended the `< lg` bottom navigation bar to render a compact 2-tab bar (`Map`, `Clues`) during `phase === 'ENDED'`, allowing players to inspect both the post-game Fugitive route map and post-game clues/chat alongside `<ChaseResults />`.
- Server-side results and post-game Fugitive route privacy are unchanged.

## 5. Live Fugitive Walk Movement Test (Room `TECM`, isolated temp DB)
- Setup: 3 isolated player contexts (`HostA` at `360×800`, `PlayerB` at `390×844`, `PlayerC` at `430×932`) + read-only TV display (`1280×720`, paired via host-approved code `V9FW2R`).
- Assigned role: `HostA` = `ROLE: FUGITIVE`; `PlayerB` & `PlayerC` = `ROLE: DETECTIVE`.
- Action (Round 2, HostA's turn — Round 1 elapsed while inspecting SVG nodes):
  - Before: `At: Nehru Bridge`, `Walk: 12`, `Bus: 5`, `Metro: 5`, `Black: 3`, `2× Move: 2`, Private Route: `R1: Nehru Bridge`.
  - Tapped reachable node `riverfront_west` on Map tab → auto-switched to Move tab (`Riverfront West (Sabarmati Riverfront)` with `Walk` button) → clicked `Walk`.
- Verified results:
  - No error alert.
  - Fugitive position updated: `At: Nehru Bridge` → `At: Riverfront West`.
  - Walk tickets decremented: `12` → `11` (`Bus: 5`, `Metro: 5` unchanged).
  - Private Route strip updated: `R1: Nehru Bridge`, `R2: Riverfront West`.
  - Turn advanced to `PlayerB`.
  - Detective (`PlayerB`) and TV (`1280×720`) Clue Timeline showed only `R2: Walk` (hidden destination **not** leaked) and `R1: Spotted: Nehru Bridge` (scheduled reveal round). Neither displayed `YOUR PRIVATE ROUTE` or secret tickets. TV remained strictly read-only.

## 6. Viewport-by-Viewport Live QA Results

| Viewport | `scrollWidth` | `clientWidth` | `innerWidth` | Overflow? | Bottom Nav / Layout | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `360×800` | `360` | `360` | `360` | No | Fixed `top: 741.2, bottom: 800`; no clipping | **PASS** |
| `390×844` | `390` | `390` | `390` | No | Fixed `top: 785.2, bottom: 844`; no clipping | **PASS** |
| `430×932` | `430` | `430` | `430` | No | Fixed `top: 873.2, bottom: 932`; no clipping | **PASS** |
| `768×1024` | `768` | `768` | `768` | No | Fixed `top: 965.2, bottom: 1024`; single-row toolbar | **PASS** |
| `1280×800` | `1280` | `1280` | `1280` | No | Mobile nav `display: none`; 12-col side-by-side (`Map` 826px, sidebar left 869px) | **PASS** |

### Map Touch Target Measurements (`360×800`)
- `Zoom out`: `44 × 44 px`
- `Zoom in`: `44 × 44 px`
- `Reset map view`: `44 × 44 px`
- Live click sequence verified: `100% → Zoom in → 120% → Zoom out → 100% → Zoom in → 120% → Reset → 100%`.

### Console & Network (All 4 Tabs)
- Console errors: `0`
- Console warnings: `0`
- Failed HTTP requests: `0` (`HostA`: 126, `PlayerB`: 84, `PlayerC`: 84, `TV`: 38 — all `200`/`304`)

## 7. Automated Regression & Build Results

| Command | Exit Code | Result |
| --- | --- | --- |
| `cd server; node chase/test-phase1.js` | `0` | `ALL 9 CHASE INDIA PHASE 1 TESTS PASSED` |
| `cd server; node chase/test-phase2.js` | `0` | `ALL 4 CHASE INDIA PHASE 2 TESTS PASSED` |
| `cd server; node chase/test-phase4.js` | `0` | `ALL 10 CHASE INDIA PHASE 4 TESTS PASSED` |
| `cd server; node chase/test-phase6-2.js` | `0` | `ALL 4 CHASE INDIA PHASE 6.2 TESTS PASSED` |
| `cd server; npm test` | `0` | `All Phase 1-4 tests passed: room YBLH word Cat` (`2.23ms` AI benchmark) |
| `cd client; npm run build` | `0` | `2299 modules transformed`, built in `4.88s` (`ChaseApp-CwQmylG0.js` `35.26 kB`, gzip `10.47 kB`) |

## 8. Known Limitations (Non-Blocking)
- One minor DevTools accessibility issue (`A form field element should have an id or name attribute`) was flagged on Detective tabs (`PlayerB`/`PlayerC`) — likely the `Team Search district` `<select>` in `AbilityPanel.jsx`. Safe to address during Phase 6.4 polish.
- Full live end-of-game transition (`ACTIVE → ENDED`) + rematch click-through in a paired TV + mobile browser session remains part of the Phase 6.4 full integration QA scope.
