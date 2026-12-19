# SketchRush 2.0 — Database Schema (`SQLite`)

## Tables

### `schema_migrations`
Tracks applied migration versions (`version INTEGER PRIMARY KEY`, `applied_at INTEGER`).

### `users`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | UUID v4 |
| `username` | TEXT UNIQUE | Lowercase normalized (3–20 chars) |
| `display_name` | TEXT | Public name (1–20 chars) |
| `password_hash` | TEXT | `scrypt$<salt>$<hash>` (`NULL` for guests) |
| `is_guest` | INTEGER | `1` = guest, `0` = registered |
| `avatar` | INTEGER | Avatar index (`0..23`) |
| `frame` | TEXT | Aura frame (`none`, `gold`, `neon`, `fire`, `frost`) |
| `bio` | TEXT | Profile bio (`<= 160` chars) |
| `privacy` | TEXT | `public` \| `friends` \| `private` |
| `xp` | INTEGER | Authoritative total XP |
| `level` | INTEGER | Derived from `xp` |
| `matches_played` | INTEGER | Cached aggregate |
| `wins` | INTEGER | Cached aggregate |
| `losses` | INTEGER | Cached aggregate |
| `correct_guesses` | INTEGER | Cached aggregate |
| `avg_guess_ms` | INTEGER | Running average solve time |
| `favourite_mode` | TEXT | Most-played mode |
| `daily_streak` | INTEGER | Consecutive UTC daily completions |
| `last_daily_date` | TEXT | Last claimed UTC `YYYY-MM-DD` |
| `created_at` | INTEGER | Unix ms |

### `sessions`
`token_hash TEXT PK`, `user_id TEXT FK -> users(id) ON DELETE CASCADE`, `expires_at INTEGER`, `created_at INTEGER`.

### `matches` & `match_players`
- `matches`: `id TEXT PK`, `room_code TEXT`, `mode TEXT`, `duration_ms INTEGER`, `winner_user_id TEXT`, `player_count INTEGER`, `created_at INTEGER`.
- `match_players`: `match_id TEXT FK`, `user_id TEXT FK`, `display_name TEXT`, `score INTEGER`, `placement INTEGER`, `correct_guesses INTEGER`, `xp_earned INTEGER`, `PRIMARY KEY (match_id, user_id)`.

### `achievements` & `user_achievements`
- Seeded catalog of 11 achievements (`first_match`, `first_win`, `perfect_guess`, `speed_demon`, `artist`, `social_butterfly`, `game_explorer`, `comeback_champ`, `royale_champ`, `copycat_master`, `daily_challenger`).
- `user_achievements`: `(user_id, achievement_id)` PK to guarantee **zero duplicate unlocks**.

### `friendships`, `blocks`, `reports`
- `friendships`: `requester_id TEXT`, `addressee_id TEXT`, `status TEXT` (`pending` \| `accepted`), `created_at INTEGER`, `updated_at INTEGER`, PK `(requester_id, addressee_id)`.
- `blocks`: `blocker_id TEXT`, `blocked_id TEXT`, `created_at INTEGER`, PK `(blocker_id, blocked_id)`.
- `reports`: `id TEXT PK`, `reporter_id TEXT`, `reported_id TEXT`, `reason TEXT`, `details TEXT`, `created_at INTEGER`.

### `daily_claims`
`user_id TEXT FK`, `challenge_date TEXT` (`YYYY-MM-DD`), `word TEXT`, `xp_earned INTEGER`, `claimed_at INTEGER`, PK `(user_id, challenge_date)` — guarantees **one reward claim per UTC day**.

### `tournaments` & `tournament_entries` *(Foundation)*
- `tournaments`: `id TEXT PK`, `name TEXT`, `creator_id TEXT FK`, `status TEXT` (`open` \| `active` \| `finished`), `winner_id TEXT`, `bracket_json TEXT`, `created_at INTEGER`.
- `tournament_entries`: `tournament_id TEXT FK`, `user_id TEXT FK`, `seed INTEGER`, `eliminated INTEGER`, PK `(tournament_id, user_id)`.

## Indexes
- `idx_users_username` (UNIQUE via column)
- `idx_users_xp ON users(xp DESC, wins DESC)`
- `idx_users_wins ON users(wins DESC, xp DESC)`
- `idx_sessions_user ON sessions(user_id)`
- `idx_matches_created ON matches(created_at DESC)`
- `idx_match_players_user ON match_players(user_id)`
- `idx_friendships_addressee ON friendships(addressee_id, status)`
