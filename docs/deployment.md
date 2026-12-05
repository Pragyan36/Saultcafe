# Deployment

One Node server serves both the API and the built React website from the same domain. That keeps sign-in
cookies first-party and needs only one service. The database is on Turso; images/videos on Cloudinary
(optional); payments on Stripe (optional); email over SMTP (optional).

```
Browser ──HTTPS──▶ host (Render / Railway / Fly / VPS + Caddy/Nginx)
                     └─ node backend/dist/server.js   (API + /socket.io + website from frontend/dist)
                          ├─ Turso (libSQL database)
                          ├─ Cloudinary (if configured, else local ./uploads on a persistent disk)
                          ├─ Stripe (if configured)
                          └─ SMTP (if configured, else emails saved in EmailOutbox)
```

## 1. Accounts to create (owner)

| Service | Needed for | Free tier |
|---|---|---|
| Turso | **required** — all data | free plan is plenty to start; includes point-in-time restore |
| A host with Node 22.22+ | **required** — runs the site | Render/Railway/Fly have small plans |
| A domain + HTTPS | **required** for production | HTTPS is automatic on Render/Railway/Fly/Caddy |
| Cloudinary | image/video hosting & CDN | yes |
| Stripe | card payments, delivery | pay per transaction |
| Email (Postmark, Mailgun, SendGrid, Google Workspace SMTP…) | confirmations and alerts | most have a free tier |

## 2. Turso database

1. At https://app.turso.tech create a database (e.g. `sault`) in a location close to your host
   (Sydney if the host is in Australia).
2. Copy its URL (`libsql://sault-<org>.turso.io`) → `TURSO_DATABASE_URL`.
3. Create a token for that database only (**Generate Token** in the dashboard, or
   `turso db tokens create sault`) → `TURSO_AUTH_TOKEN`. Keep it in the host's secret env, never in git.
4. Tables and indexes are created automatically when the server (or `npm run seed`) first connects.
5. Backups: Turso keeps point-in-time history; you can also run `turso db shell sault .dump > backup.sql`.

## 3. Environment variables (server only — never put these in the frontend)

See `backend/.env.example`. Production values:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (Secure cookies, HSTS, no error details) |
| `PORT` | what the host gives you (often set automatically) |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | from step 2 |
| `JWT_ACCESS_SECRET` | 64 random chars: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `CORS_ORIGINS` | your site origin(s), e.g. `https://saultcafe.com.au,https://www.saultcafe.com.au` — **must include the site's own origin** |
| `PUBLIC_SITE_URL` | `https://saultcafe.com.au` (used in emails) |
| `FRONTEND_DIST` | `../frontend/dist` |
| `TRUST_PROXY` | `1` on Render/Railway/Fly/behind Nginx (correct client IPs for rate limits) |
| `SEED_OWNER_EMAIL`, `SEED_OWNER_PASSWORD` | first owner login, used once by the seed; remove afterwards |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | optional email |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | optional media hosting |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PUBLISHABLE_KEY` | optional card payments (all three) |

`GET /api/health` shows which optional integrations are switched on.

## 4. Build and start

```bash
# from the project root
cd frontend && npm ci && npm run build && cd ..
cd backend  && npm ci && npm run build
npm run seed:prod      # first deploy only (safe to re-run: it never overwrites your edits)
npm start              # node dist/server.js
```

Verified locally on 2026-11-25: the compiled build seeds a fresh database, boots in `production` mode,
serves the website, `/menu` and the API from one port, and sends HSTS.

Render example: **Build command** `cd frontend && npm ci && npm run build && cd ../backend && npm ci && npm run build`,
**Start command** `cd backend && npm start`, add the env vars, and add a persistent disk mounted at
`backend/uploads` if you are not using Cloudinary.

Docker: a `Dockerfile` is in the project root (not built here because Docker Desktop wasn't running):
```bash
docker build -t sault .
docker run -p 4000:4000 --env-file backend/.env -v sault-uploads:/app/backend/uploads sault
```

## 5. After the first deploy

1. Open `https://<domain>/admin`, sign in with the seed owner, set your own password (forced).
2. Remove `SEED_OWNER_PASSWORD` from the host's environment.
3. **Settings**: check business details, add email and social links; set seat capacity and switch on bookings;
   switch on online ordering; set the real delivery fee, minimum and suburbs before enabling delivery.
4. **Pages**: paste your privacy policy and terms (they stay hidden until filled in).
5. **Staff**: create accounts for your team with the right roles.

## 6. Stripe (card payments)

1. Stripe Dashboard → Developers → API keys: copy the **secret** (`sk_live_…`) and **publishable** (`pk_live_…`) keys.
2. Developers → Webhooks → Add endpoint `https://<domain>/api/payments/stripe/webhook`, events
   `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled` and `charge.refunded`.
   Copy the signing secret (`whsec_…`).
3. Set the three `STRIPE_*` variables and restart. Card payment appears at checkout automatically.
4. Test first with `sk_test_` / `pk_test_` keys and Stripe's test card `4242 4242 4242 4242`.
   Locally: `stripe listen --forward-to localhost:4000/api/payments/stripe/webhook` prints a `whsec_…` to use as
   `STRIPE_WEBHOOK_SECRET` while developing.
5. Refunds can be made in admin (Orders → Refund) or in the Stripe Dashboard; Dashboard refunds sync back to the order.

## 7. Email

Set `SMTP_HOST`, `SMTP_PORT` (587 STARTTLS or 465 TLS), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`
(e.g. `SAULT Café <orders@saultcafe.com.au>`). Add the provider's SPF/DKIM DNS records so mail isn't marked as spam.
Until SMTP is set, every email is still recorded in the `emailoutboxes` table with status `not_configured`.

## 8. Operations

- Logs: JSON (pino) to stdout; secrets and cookies are redacted.
- Health check path for the host: `/api/health`.
- Updating: pull the new code, rebuild both, restart. The seed can be re-run safely.
- Unpaid card checkouts are cancelled automatically after 60 minutes.
- Scaling: one instance is plenty for a café. For more than one instance, Socket.IO needs a shared adapter
  (e.g. `@socket.io/redis-adapter`) and uploads must use Cloudinary.

## Local development

```powershell
cd backend;  npm install; npm run dev:memory   # API on :4000, temporary DB, prints a one-time owner login
cd frontend; npm install; npm run dev          # site on http://localhost:5173, admin at /admin
```
or with a real database: fill `backend/.env`, then `npm run seed` and `npm run dev`.

Checks: `npm run typecheck` and `npm test` in both `backend` and `frontend`.

## Public website on Vercel (no "waking up" screen)

Render's free plan puts the server to sleep after 15 minutes without visitors, and the next visitor
sees Render's loading screen for up to a minute. So the public website is served by Vercel (always
on), while the API, the staff admin and the database stay on Render.

- `frontend/vercel.json` builds the site (Vercel project Root Directory: `frontend`).
- Before building, `frontend/scripts/snapshot.mjs` reads the live menu, settings, hours, hero, gallery,
  offers and page text from the Render API and bakes them into the site. Pages show that copy instantly,
  then refresh from the API in the background once Render answers. Open/closed is worked out in the browser.
- `/api/*` and `/uploads/*` are proxied by Vercel to Render, so cookies and CSRF work as before.
  `/admin` redirects to `https://saultcafe.onrender.com/admin` (live order alerts need a direct connection).
- Opening the site also pings Render so it is awake by the time someone orders or books.
- When staff change the menu, hours, settings, page text, hero, gallery, offers or reviews, the server asks
  Vercel to rebuild (`SITE_DEPLOY_HOOK`, ~90s after the last edit) so the baked-in copy stays current.

Setup:

| Where | Variable | Value |
|---|---|---|
| Vercel → Project → Settings → Environment Variables | `EDGE_PROXY_SECRET` | 40+ random characters |
| Render → Environment | `EDGE_PROXY_SECRET` | the same value (lets the API see each visitor's real IP for rate limits) |
| Render → Environment | `SITE_DEPLOY_HOOK` | Vercel → Project → Settings → Git → Deploy Hooks (branch `main`) |
| Render → Environment | `CORS_ORIGINS` | add the Vercel address, e.g. `https://saultcafe.vercel.app` (comma-separated) |
| Render → Environment | `PUBLIC_SITE_URL` | the Vercel address (links in customer emails) |
