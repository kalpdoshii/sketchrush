# SketchRush 2.0 — Phase 6 UI Audit

## 1. Current Screen Structure
- `/` (`Home` in `client/src/App.jsx`): Nickname input, Quick Play, Create Private Room (`/tv`), Player Hub link (`/hub`), 4-letter Join Room code input, collapsible How to Play.
- `/tv` (`TVView.jsx`, 796 lines): Shared big-screen display with QR code lobby, live drawing canvas, scoreboard, reactions, round splash, Turn Reveal, Relay/Copycat/Spy/Art Vote screens, and Game Over podium.
- `/play/:code` (`MobileController.jsx`, 1306 lines): Phone controller with avatar join, lobby/host controls, drawing toolbar, word selection, guessing input, reactions, mode selectors, and end-of-match export actions.
- `/hub` (`components/PlayerHub.jsx`, 432 lines, lazy-loaded): Auth (login/register/guest/upgrade), Profile + XP bar + daily claim + privacy settings, Friends, Leaderboards, Match History, Achievements, Tournaments.

## 2. Existing Component Architecture
- **Shared primitives:** Only `Avatar.jsx` (SVG avatars + frames + icons) and `DrawingCanvas.jsx` (offscreen-cached canvas + replay/export helpers).
- **Missing reusable components:** Buttons, Cards, StatCards, XPProgress, AchievementCard, EmptyState, ErrorState, LoadingState, Toast, and Modal are currently duplicated inline with ad-hoc Tailwind strings across `App.jsx`, `PlayerHub.jsx`, `MobileController.jsx`, and `TVView.jsx`.

## 3. Visual Inconsistencies
- `index.css` defines only `.glass`, `.btn`, `.field` and keyframe animations without semantic CSS custom properties (`--sr-*`) for surfaces, accents, borders, spacing, radii, or shadows.
- `App.jsx` lacks daily challenge entry, clear branding badge, and visual hierarchy distinguishing primary Quick Play from secondary actions.
- `PlayerHub.jsx` uses raw inline `<select>` and button styles, does **not** yet expose:
  - Outgoing friend requests (with cancel action),
  - Block / unblock & report controls in the UI,
  - Explicit stats breakdown (wins, losses, win rate, correct guesses, favourite mode),
  - Clear disclosure that tournament advancement is creator-controlled (not yet linked to in-game matches),
  - Explicit empty/loading/error card components and toast dismissal.

## 4. Mobile Usability Problems
- Safe-area bottom padding (`env(safe-area-inset-bottom)`) should be reinforced on sticky headers/controls and focus-visible rings added globally so keyboard and touch navigation are crisp.
- Tab bars in `PlayerHub.jsx` wrap loosely on narrow phones (`<380px`); a horizontal scroll container with clean active indicator improves one-handed navigation.

## 5. Accessibility Issues
- Missing global `:focus-visible` outline token for keyboard navigation across buttons, links, and selects.
- Several icon-only buttons and tab controls benefit from clearer `aria-current`, `aria-pressed`, and `role="tablist"` / `role="tab"` semantics.
- `prefers-reduced-motion` already disables keyframe animations in `index.css`, and should also disable transitions (`transition-duration: 0.01ms !important`) for new polish utilities.

## 6. Performance Bottlenecks
- DrawingCanvas offscreen caching (Phase 2) is already fast and must **not** be altered.
- `TVView`, `MobileController`, and `PlayerHub` are already lazy-loaded via `React.lazy` + `Suspense` — preserve this code splitting.
- Avoid heavy particle/blur animations inside active drawing loops.

## 7. Features That Must Remain Functional
- Guest & registered auth, guest upgrade preserving XP/history, logout & account deletion.
- Daily UTC challenge claim & streak.
- Friends search/request/accept/reject/cancel/remove, block/unblock, report.
- Leaderboards (global/friends, weekly/monthly/all-time, XP/wins).
- Match history & 11 achievements.
- Tournament create/join foundation.
- All Socket.IO game modes (Classic, Speed, Chaos, Team, Co-Op, Relay, Spy, Copycat, Blind, Battle Royale, Daily Challenge).
- Canvas drawing, undo/redo, fill, shapes, stamps, mirror, grid, replay, PNG/video export.
