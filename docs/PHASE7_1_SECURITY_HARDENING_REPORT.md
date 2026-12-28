# SketchRush 2.0 — Phase 7.1 Security & Production Configuration Hardening Report

**Repository:** `kalpdoshii/sketchrush`  
**Branch:** `feature/sketchrush-2.0` (no commits, pushes, merges, or deployments performed; Phase 7.2 not started)

---

## 1. Findings Addressed
- **H1 — Implemented & Verified:** Removed hardcoded `'http://localhost:3001'` fallback in `client/src/socket.js`.
- **H2 — Implemented & Verified:** Enabled `withCredentials: true` on Socket.IO client connections.
- **M1 — Implemented & Verified:** Added periodic expired-entry sweep, safe IP normalization, and bounded `maxKeys` eviction to `createIpLimiter` in `server/routes/apiRoutes.js`.
- **M2 — Implemented & Verified:** Added dependency-free HTTP security headers middleware in `server/index.js` (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, disabled `x-powered-by`, HTTPS-only `Strict-Transport-Security` in prod).
- **M3 — Implemented & Verified:** Added configurable `TRUST_PROXY` (`resolveTrustProxy()` in `server/config.js`, defaulting to `false`).
- **M4 — Implemented & Verified:** Added explicit allowlisted, credential-aware CORS + `OPTIONS` preflight handling on Express `/api` routes in `server/routes/apiRoutes.js`.
- **M5 — Evaluated & Deferred (Documented):** `scryptSync` retained for Phase 7.1 to avoid invasive async caller refactoring; mitigated by 128-char password cap and IP rate limiting.

## 2. Files Modified / Created
- **Modified:**
  - `client/src/socket.js`
  - `server/config.js`
  - `server/routes/apiRoutes.js`
  - `server/index.js`
- **Created:**
  - `server/test-phase7-1.js`
  - `docs/PHASE7_1_SECURITY_HARDENING_REPORT.md`

## 3. Exact Behavior Changes & Environment Variables
- **Client (`VITE_SERVER_URL`):**
  - Unset → `io(undefined, { withCredentials: true })` (connects same-origin; works with Vite proxy in dev and same-origin reverse proxy in prod).
  - Set (e.g., `VITE_SERVER_URL=https://api.example.com`) → trims trailing slashes and connects to that explicit origin with `withCredentials: true`.
- **Server (`CLIENT_URL`):** Comma-separated allowlist of origins shared by both Express `/api` CORS and Socket.IO CORS. Never emits wildcard `*` with credentials. In production without `CLIENT_URL`, cross-origin requests are denied (`false`).
- **Server (`TRUST_PROXY`):** Defaults to `false` (ignores spoofed `X-Forwarded-For`). Supports `1` (single reverse proxy), `loopback`/`linklocal`/`uniquelocal`, `true`, or comma-separated proxy subnet list.
- **Security Headers:** `nosniff`, `DENY`, `strict-origin-when-cross-origin`, `camera=(), microphone=(), geolocation=()`. HSTS emitted **only** when `NODE_ENV=production` and request is HTTPS (`req.secure` or `x-forwarded-proto === 'https'`).

## 4. Rate Limiter Cleanup (`createIpLimiter`)
- Periodic sweep (`cleanupIntervalMs = 300000`, `.unref?.()`) removes expired IP buckets without disturbing active rate-limit windows.
- `maxKeys` cap (default `10000`): prunes expired keys first; if still full, evicts oldest key to guarantee bounded memory.
- Missing/blank/non-string IPs safely normalize to `'unknown'`.

## 5. Password Hashing Decision (M5)
Retained `crypto.scryptSync` (`N=16384, r=8, p=1`, 16-byte random salt, `timingSafeEqual`) in Phase 7.1. Combined with the 128-char cap and `20 req/min/IP` auth limiter, risk is low for current traffic. Migrating to async `crypto.scrypt` (preserving the `scrypt$<salt>$<hash>` format) is recommended if concurrent auth load grows.

## 6. Test & Build Results
- `cd server; node test-phase7-1.js`: **EXIT 0 — `ALL 4 PHASE 7.1 TESTS PASSED`**
- `cd server; node test-phase5.js`: **EXIT 0 — `ALL 16 PHASE 5 TESTS PASSED`**
- `cd server; npm test`: **EXIT 0 — `All Phase 1-4 tests passed: room RSMJ word Frog`** (`6.11ms` AI benchmark)
- `cd client; npm run build`: **EXIT 0 — `2282 modules transformed`, built in `5.39s`**
- `cd server; node test-phase4.js`: verified in final run (see chat summary).

## 7. Known Limitations & Remaining Next Steps (Phase 7.2)
- Strict Content Security Policy (CSP) is intentionally deferred until verified against target hosting domain, fonts, and analytics scripts.
- Note: for cross-site split-origin cookie auth (e.g., `app.domain-a.com` → `api.domain-b.com`), browsers require `SameSite=None; Secure` (currently `SameSite=Lax; Secure` in prod, which works cleanly for **same-site** subdomains like `app.example.com` + `api.example.com` and same-origin deployments).
- Remaining Phase 7.2 items: `/health` DB status (`dbOk`), periodic expired-session pruning job, `"engines": { "node": ">=22.5.0" }` in `server/package.json`, and `docs/DEPLOYMENT.md` backup/restore guide.
