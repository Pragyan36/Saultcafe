# Security design

| Area | Implementation |
|---|---|
| Passwords | argon2id (`argon2` package, m=19 MiB, t=2, p=1). Min 10 chars, checked against common-password list. |
| Access token | JWT HS256, 15 min, in `HttpOnly; Secure; SameSite=Lax` cookie `sault_at`, path `/`. Contains `sub`, `role`, `pv` (permission version). |
| Refresh token | 256-bit random, stored as sha256 hash, 7-day expiry (30 with "remember me"), cookie `sault_rt` path `/api/auth`. Rotated on every refresh; reusing an old token revokes the family and logs it. |
| Logout | revokes refresh token, clears both cookies. "Log out everywhere" revokes all families. |
| Lockout | 5 failed logins → 15-min lock; login limited to 10/15 min per IP. Same error text for wrong email or password. |
| Password reset | single-use token (sha256 stored), 30 min, emailed; resets revoke all refresh tokens. Response is identical whether the email exists or not. |
| RBAC | `permit('orders.write')` middleware checks the user's role permissions loaded from DB (cached per `pv`). Owner role can't be removed from the last owner. Frontend hides UI by permission but the server is the authority. |
| CSRF | double-submit token: `sault_csrf` readable cookie + `X-CSRF-Token` header required on every non-GET request; plus `SameSite=Lax` and Origin check. Webhooks are exempt (signature verified instead). |
| CORS | allowlist from `CORS_ORIGINS`, credentials on, no wildcard. |
| Headers | helmet with CSP (self + Google Fonts + Cloudinary + Stripe + maps embed), HSTS in prod, frame-ancestors none. |
| Rate limiting | global 300/15 min/IP; auth, order, reservation, review and contact endpoints stricter. |
| Input | zod on every body/query/param, `strict()` objects; a key sanitizer strips `$`/`.` keys (no operator injection); `sanitize-html` for the few owner-edited rich text fields (legal pages); React escapes everything else. |
| Uploads | multer memory storage, size limits (images 8 MB, video 60 MB), MIME allowlist **and** magic-byte check, random file names, images re-encoded with sharp (strips EXIF). Never served from a path the user controls. |
| Prices | Server recalculates every order from DB prices, variations, options, coupon and delivery rules. Client totals ignored. |
| Payments | Stripe PaymentIntent created server-side for the server total; webhook verified with `STRIPE_WEBHOOK_SECRET` raw-body signature, idempotent by event id. Order marked paid only from webhook. |
| Secrets | `.env` only on the server, validated at boot with zod; `.env.example` committed; frontend only gets `VITE_*` public values. |
| Audit | Every admin create/update/delete, login, logout, role change and refund writes AuditLog (passwords/tokens redacted). |
| DB access | Turso over TLS with a database-scoped auth token (one database only). The token lives only in server env. |
| Errors | central handler; no stack traces in prod responses; request id in logs. |
| Customer endpoints | order tracking and reservation cancel use unguessable tokens, not sequential ids. |

## Phase 9 security review — results

Automated (`backend/test/security.test.ts`, run with `npm test`):

| Check | Result |
|---|---|
| All 21 admin areas refuse anonymous access (401) | pass |
| Kitchen role refused on every area outside its 5 permissions (403) | pass |
| Forged JWTs (`alg: none`, wrong key, expired) rejected | pass |
| Staff cannot raise their own role/permissions | pass |
| CSRF token required on admin writes; foreign `Origin` rejected | pass |
| CORS only allows configured origins, with credentials | pass |
| Helmet headers: CSP, nosniff, frame protection, no-referrer | pass |
| NoSQL operators stripped + strict schemas reject unknown keys; 200 kB body cap (413) | pass |
| Script-like text stored as plain text, only returned as JSON; React escapes on display; no HTML rendering of user content anywhere | pass |
| Sign-in rate limit returns 429 | pass |
| Uploads: magic-byte check, SVG/HTML refused, images re-encoded, sandbox CSP on `/uploads` | pass (content.test.ts) |
| Order totals ignore client prices; unknown fields rejected | pass (orders.test.ts) |
| Stripe webhook: bad signature 400, replay ignored, amount mismatch ignored | pass (stripe.test.ts) |
| Customer order tracking / booking cancel need the secret token | pass |
| Realtime: anonymous sockets get no staff events; customers only their own order | pass (phase8.test.ts) |

`npm audit --omit=dev`: 0 vulnerabilities in backend and frontend (2026-11-25).

Housekeeping: card checkouts not paid within 60 minutes are cancelled automatically and their coupon use returned.

Residual items for the owner / host (cannot be done in code):
- Use HTTPS only; set `NODE_ENV=production` (enables Secure cookies + HSTS) and `TRUST_PROXY=1` behind a proxy.
- Turso: create the app token for the `sault` database only (`turso db tokens create <db>`), rotate it if it ever leaks.
- Keep `.env` out of git (already ignored) and rotate `JWT_ACCESS_SECRET` if it is ever exposed (this signs everyone out).
- Enable 2-factor sign-in on the Turso, Cloudinary, Stripe and email-provider accounts.
