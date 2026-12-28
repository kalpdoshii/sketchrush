# SketchRush 2.0 — Phase 5 Architecture

## 1. Database Selection: SQLite (`node:sqlite`)

**Why SQLite:**
- Built directly into Node.js 22.14 (`node:sqlite` `DatabaseSync`) — zero paid services, zero native compilation, zero extra npm dependencies.
- Supports full ACID transactions, WAL mode, foreign keys, and B-tree indexes.
- Single portable file (`server/sketchrush.db`, configurable via `DB_PATH`).
- **PostgreSQL Migration Path:** All SQL lives inside `server/db/` repositories; switching to PostgreSQL later requires swapping only the adapter layer.

### Initialization, Migrations & Backups
- `server/db.js` opens the DB with `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`.
- Versioned migrations stored in a `schema_migrations` table run automatically on startup.
- **Backups:** Copy `server/sketchrush.db` (or run SQLite `VACUUM INTO 'backup.db'`).
- **Graceful Degradation:** If DB initialization fails (e.g., read-only filesystem), the server logs a clear warning and continues running normal guest multiplayer gameplay without crashing.

---

## 2. Authentication & Session Security

- **Guest-First Play:** Everyone can still join rooms immediately with zero registration.
- **Guest Identity (`POST /api/auth/guest`):** Creates a persistent `users` row with `is_guest = 1` and a unique handle (`guest_xxxx`), preserving XP, match history, and achievements.
- **Upgrade Path (`POST /api/auth/upgrade`):** Converts a guest account to a registered account (`is_guest = 0`) in place — **preserving 100% of XP, level, stats, achievements, and match history**.
- **Password Hashing:** Node built-in `crypto.scryptSync(password, salt, 64)` with random 16-byte salt per user and `crypto.timingSafeEqual` verification. Plain-text passwords are never stored or logged.
- **Session Management:**
  - Cryptographically random 32-byte `base64url` session token.
  - Stored in the `sessions` table as a **SHA-256 hash** (never raw!).
  - Sent to the client via **`HttpOnly; SameSite=Lax`** cookie (`sr_session`; `Secure` in production) — never stored in `localStorage`.
  - Configurable TTL (default `30` days), server-side expiration check, and instant revocation on logout or account deletion.
- **Rate Limiting:** Auth endpoints (`register`, `login`, `upgrade`) are rate-limited per IP via `server/httpRateLimit.js`.

---

## 3. Progression Formula (XP & Levels)

- **Level Formula (Deterministic):**
  - `xpForLevel(level) = 100 * level * (level - 1) / 2`
  - Level 1: `0 XP`, Level 2: `100 XP`, Level 3: `300 XP`, Level 4: `600 XP`, Level 5: `1000 XP`, ...
  - Inverse: `levelFromXp(xp) = Math.floor((1 + Math.sqrt(1 + (8 * xp) / 100)) / 2)`
- **Authoritative XP Rules (Server-Side Only):**
  - Match completion: `+40 XP`
  - Match win: `+60 XP`
  - Correct guess: `+15 XP` (capped per match to prevent farming)
  - Daily challenge completion: `+75 XP` (once per UTC date)
  - Achievement unlock: `+25` to `+150 XP`

---

## 4. Data Retention & Privacy Policy

- **Never Exposed:** `password_hash`, `token_hash`, private profile fields when `privacy = 'private'`, blocked user details, or sensitive auth metadata.
- **Profile Privacy Levels:** `public`, `friends`, `private`.
- **Account Deletion (`DELETE /api/auth/me`):** Cascades deletion of sessions, friendships, blocks, match participant links, achievements, and daily claims (or anonymizes historical match rows cleanly via `ON DELETE CASCADE`).
