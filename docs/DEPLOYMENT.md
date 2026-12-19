# SketchRush 2.0 — Production Deployment & Operations Runbook

> **Important:** Do not deploy until explicitly approved. Never commit real secrets or database files.

## 1. Recommended Architecture (Single-Origin)
- **Preferred:** Single Node.js server (`server/index.js`) serving:
  - Built React/Vite frontend (`client/dist`) with SPA fallback for `/`, `/tv`, `/play/:code`, `/hub`
  - Express REST API (`/api/*`)
  - Socket.IO WebSocket server (`/socket.io/*`)
  - Health endpoint (`/health`)
  - Persistent SQLite database (`DB_PATH` on a mounted volume)
- Place a TLS-terminating reverse proxy (Nginx / Caddy / host proxy) in front for HTTPS + WebSocket upgrades.
- **Alternative (Split-Origin, same-site):** Host `client/dist` on a static CDN (`app.example.com`) and the Node server separately (`api.example.com`), setting `VITE_SERVER_URL=https://api.example.com` and `CLIENT_URL=https://app.example.com`.
- **Unsuitable platforms:** Serverless functions or ephemeral-only hosts without persistent disk and long-lived WebSocket support cannot safely host SketchRush's SQLite DB or real-time rooms.

## 2. Runtime Requirements
- **Node.js:** `>=22.5.0` (verified on `v22.14.0`, required for built-in `node:sqlite`).
- Expected notice: `ExperimentalWarning: SQLite is an experimental feature`.

## 3. Environment Variables
Copy examples (never put real secrets in Git):
- `server/.env.example` — `NODE_ENV=production`, `PORT`, `DB_PATH`, `CLIENT_URL`, `TRUST_PROXY`, `SERVE_CLIENT`, `MAX_ROOMS`, `MAX_PLAYERS_PRIVATE`, `MAX_PLAYERS_PUBLIC`, `ROOM_IDLE_MINUTES`.
- `client/.env.example` — `VITE_SERVER_URL` (leave empty for single-origin).

## 4. Build & Startup Commands
```bash
# 1. Build frontend
cd client && npm install && npm run build

# 2. Start production server (single-origin)
cd ../server && npm install
NODE_ENV=production \
SERVE_CLIENT=true \
TRUST_PROXY=1 \
CLIENT_URL=https://app.example.com \
DB_PATH=/data/sketchrush.db \
npm start
```

## 5. Reverse-Proxy & WebSocket Configuration (Nginx Example)
```nginx
location / {
  proxy_pass http://127.0.0.1:3001;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header Origin $http_origin;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
```
- Forwarding `Host`, `Origin`, `X-Forwarded-For`, and `X-Forwarded-Proto` is required for CSRF validation, `TRUST_PROXY=1` rate limiting, and HTTPS-only HSTS.

## 6. HTTPS, Cookies & CORS
- Cookies: `sr_session` (`HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000; Secure` in prod).
- Cross-**site** split origins (unrelated domains) would require `SameSite=None; Secure`; same-origin and same-site subdomains work out of the box with `SameSite=Lax`.
- Production CSRF rejects cookie-authenticated `POST`/`PATCH`/`DELETE` requests with missing `Origin` (`403`) or `Sec-Fetch-Site: cross-site` (`403`).

## 7. SQLite Persistence, Backup & Restore
- Mount `DB_PATH` on persistent storage (`server/db.js` automatically creates missing parent directories via `mkdirSync(..., { recursive: true })`).
- WAL mode, foreign keys (`ON`), and `busy_timeout = 5000` are enabled automatically.
- **Recommended backup schedule:** Daily automated `VACUUM INTO` snapshot retaining 7 daily + 4 weekly backups off-host where available:
  ```bash
  node -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.env.DB_PATH); db.exec(\"VACUUM INTO '/backups/sketchrush-backup.db'\"); db.close();"
  ```
- **Restore procedure:**
  1. Stop the server cleanly (`SIGTERM`).
  2. Move the existing `DB_PATH` and any `-wal`/`-shm` sidecars aside as a rollback copy.
  3. Copy the verified backup into `DB_PATH`.
  4. Start the server and confirm `GET /health` returns `200` with `dbOk: true`.

## 8. Health Checks, Logging & Troubleshooting
- **`GET /health`:**
  - `200 OK`: `{ "ok": true, "dbOk": true, "status": "ok", ... }`
  - `503 Service Unavailable`: `{ "ok": true, "dbOk": false, "status": "degraded", ... }` (check persistent volume mount, permissions, disk space).
- Never log passwords, cookies, session tokens, or private user fields. Avoid per-drawing-event logging in production.

## 9. Graceful Shutdown, Rollback & Migration Precautions
- `SIGINT` / `SIGTERM` clears room/session/socket expiry timers, closes SQLite, and closes Socket.IO.
- **Before schema migrations:** Take a `VACUUM INTO` backup first.
- **Rollback:** Redeploy the prior release artifact and restore the pre-deploy DB backup if a migration was applied.
