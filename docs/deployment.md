# Deployment

One Node server serves both the API and the built React website from the same domain. That keeps sign-in
cookies first-party and needs only one service. MongoDB runs on Atlas; images/videos on Cloudinary
(optional); payments on Stripe (optional); email over SMTP (optional).

```
Browser ──HTTPS──▶ host (Render / Railway / Fly / VPS + Caddy/Nginx)
                     └─ node backend/dist/server.js   (API + /socket.io + website from frontend/dist)
                          ├─ MongoDB Atlas
                          ├─ Cloudinary (if configured, else local ./uploads on a persistent disk)
                          ├─ Stripe (if configured)
                          └─ SMTP (if configured, else emails saved in EmailOutbox)
```

## 1. Accounts to create (owner)

| Service | Needed for | Free tier |
|---|---|---|
| MongoDB Atlas | **required** — all data | M0 is fine to start; M10+ adds automatic backups |
| A host with Node 22.22+ | **required** — runs the site | Render/Railway/Fly have small plans |
| A domain + HTTPS | **required** for production | HTTPS is automatic on Render/Railway/Fly/Caddy |
| Cloudinary | image/video hosting & CDN | yes |
| Stripe | card payments, delivery | pay per transaction |
| Email (Postmark, Mailgun, SendGrid, Google Workspace SMTP…) | confirmations and alerts | most have a free tier |

## 2. MongoDB Atlas

1. Create a project and a cluster (region close to Hobart, e.g. Sydney `ap-southeast-2`).
2. **Database Access → Add user**: username e.g. `sault-app`, strong password, built-in role `readWrite`
   on database `sault` only. Do not use an Atlas admin user for the app.
3. **Network Access**: add your host's outbound IP(s). Avoid `0.0.0.0/0` unless your host has no fixed IP.
4. **Connect → Drivers** → copy the `mongodb+srv://…` string and set the database name to `sault`:
   `mongodb+srv://sault-app:<password>@<cluster>.mongodb.net/sault?retryWrites=true&w=majority`
5. Backups: on M10+ enable Cloud Backup. On M0, schedule `mongodump` from a trusted machine.

## 3. Environment variables (server only — never put these in the frontend)

See `backend/.env.example`. Production values:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (Secure cookies, HSTS, no error details) |
| `PORT` | what the host gives you (often set automatically) |
| `MONGODB_URI` | from step 2 |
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
Until SMTP is set, every email is still recorded in the `emailoutboxes` collection with status `not_configured`.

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
