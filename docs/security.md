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
| Input | zod on every body/query/param, `strict()` objects; `express-mongo-sanitize` strips `$`/`.` keys; `sanitize-html` for the few owner-edited rich text fields (legal pages); React escapes everything else. |
| Uploads | multer memory storage, size limits (images 8 MB, video 60 MB), MIME allowlist **and** magic-byte check, random file names, images re-encoded with sharp (strips EXIF). Never served from a path the user controls. |
| Prices | Server recalculates every order from DB prices, variations, options, coupon and delivery rules. Client totals ignored. |
| Payments | Stripe PaymentIntent created server-side for the server total; webhook verified with `STRIPE_WEBHOOK_SECRET` raw-body signature, idempotent by event id. Order marked paid only from webhook. |
| Secrets | `.env` only on the server, validated at boot with zod; `.env.example` committed; frontend only gets `VITE_*` public values. |
| Audit | Every admin create/update/delete, login, logout, role change and refund writes AuditLog (passwords/tokens redacted). |
| DB access | Atlas user with readWrite on one database only, IP allowlist, TLS. App never uses an admin DB user. |
| Errors | central handler; no stack traces in prod responses; request id in logs. |
| Customer endpoints | order tracking and reservation cancel use unguessable tokens, not sequential ids. |
