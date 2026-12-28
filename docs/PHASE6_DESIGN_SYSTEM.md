# SketchRush 2.0 — Phase 6 Design System

## 1. Visual Identity
**Theme:** Premium playful party-gaming platform — warm ember-and-plum night studio (`#120914` → `#241023` deep navy/plum foundation) accented by energetic **amber/orange** (`#fb923c`), **coral-rose** (`#f43f5e`), **electric indigo** (`#818cf8`), and **emerald** (`#34d399`).

This preserves SketchRush's recognizable brand identity while elevating contrast, depth, typography, and component consistency across Lobby, Player Hub, Mobile Controller, and TV Display.

## 2. Design Tokens (`client/src/index.css`)
- **Surfaces:** `--sr-bg`, `--sr-surface`, `--sr-surface-elevated`, `--sr-surface-sunken`, `--sr-border`, `--sr-border-strong`
- **Accents:** `--sr-primary` (`#fb923c`), `--sr-secondary` (`#f43f5e`), `--sr-indigo` (`#818cf8`), `--sr-success` (`#34d399`), `--sr-warning` (`#fbbf24`), `--sr-danger` (`#fb7185`)
- **Text:** `--sr-text` (`#fff7ed`), `--sr-text-muted` (`rgba(255,247,237,0.7)`), `--sr-text-subtle` (`rgba(255,247,237,0.52)`)
- **Radii:** `--sr-radius-sm` (`0.75rem`), `--sr-radius-md` (`1rem`), `--sr-radius-lg` (`1.25rem`), `--sr-radius-pill` (`9999px`)
- **Shadows:** `--sr-shadow-card`, `--sr-shadow-glow`, `--sr-shadow-focus`
- **Motion:** `--sr-ease` (`cubic-bezier(0.2, 1.2, 0.35, 1)`), `--sr-dur-fast` (`150ms`), `--sr-dur-med` (`260ms`) — fully respecting `prefers-reduced-motion: reduce`.

## 3. Reusable Components (`client/src/components/ui.jsx`)
- `Card` — elevated frosted surface container
- `Button` — `primary`, `secondary`, `ghost`, `danger`, `indigo` variants with crisp active/disabled/focus states
- `Badge` — compact status/tier pill
- `StatCard` — consistent metric card (value + label + optional accent)
- `XPProgress` — animated accessible `role="progressbar"` XP bar with level & percentage
- `AchievementCard` — locked/unlocked badge card with XP reward
- `LoadingState` / `EmptyState` / `ErrorState` — standardized feedback states (with optional retry)
- `Toast` — accessible status/alert banner with dismiss button
- `Modal` — accessible dialog (`role="dialog"`, `aria-modal="true"`, Escape to close)

## 4. Typography & Accessibility
- Display & UI font: `Baloo 2` (weights 500, 700, 800) with crisp hierarchy and `tabular-nums` for scores, timers, XP, and rankings.
- Global `:focus-visible` ring (`2px solid #fb923c` with offset).
- Safe-area padding helper `.safe-bottom` using `env(safe-area-inset-bottom)`.
- Minimum comfortable touch targets (`>=40px`) on mobile actions.
