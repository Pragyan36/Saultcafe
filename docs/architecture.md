# Architecture

Modular monolith: one Express API, one React SPA, one Turso (libSQL) database. Built so a second restaurant can
reuse it by changing `RestaurantSettings` + seed data, not code.

```
SAULT Café Moonah/            (= sault-cafe/)
├─ original-ui/               frozen design reference (do not edit)
├─ frontend/                  React 18 + TS + Vite
│  ├─ public/media/           hero.mp4, hero-poster.jpg, logo, quality.jpg (copied from original-ui)
│  └─ src/
│     ├─ assets/              logo layers, icon sprite
│     ├─ styles/              tokens.css, base.css, home.css, menu.css (ported verbatim), admin.css
│     ├─ components/          Nav, TopBar, Footer, LogoIntro, Hero, HoursTable, MenuCard, CartPanel, Icon…
│     ├─ pages/               Home, About, Menu, Product, Checkout, OrderStatus, Reserve, Gallery,
│     │                       Contact, Offers, Reviews, Privacy, Terms, NotFound
│     ├─ admin/               admin panel (own lazy-loaded bundle: AdminApp.tsx)
│     ├─ layouts/             SiteLayout, AdminLayout
│     ├─ hooks/               useSettings, useOpenStatus, useCart, useAuth, useSocket
│     ├─ services/            api client (fetch + CSRF + refresh), query keys
│     ├─ stores/              cart store (localStorage), auth store
│     ├─ types/               shared DTO types
│     └─ utils/               money, time (Hobart), slug
├─ backend/                   Node + Express + TS + libSQL (src/db)
│  └─ src/
│     ├─ config/              env (zod-validated), db, logger, cors
│     ├─ middleware/          auth, permit(perm), csrf, rateLimit, validate(zod), error, audit, upload
│     ├─ modules/<name>/      model(s), schema (zod), service, controller, routes, *.test.ts
│     │    auth users staff menu orders reservations customers gallery hero content
│     │    opening-hours offers reviews analytics notifications settings uploads payments audit
│     ├─ utils/               money, time, pagination, slug, tokens
│     ├─ app.ts               builds the Express app (no listen) — used by tests
│     └─ server.ts            connects DB, Socket.IO, listens
└─ docs/
```

## Request flow

```
Browser ──HTTPS──> Express
                    helmet → cors(strict allowlist) → cookie-parser → json(limit) → key sanitizer
                    → rateLimit → csrf (unsafe methods) → route → auth? → permit(perm)? → zod validate
                    → controller → service → models (src/db) → Turso
                    service emits → Socket.IO (admin room) + Notification + email outbox
                    audit middleware writes AuditLog for admin mutations
```

## Frontend data

- TanStack Query for all server data (`/api/public/*` for the site, `/api/admin/*` for admin).
- Cart lives in a small store persisted to `localStorage` (same key idea as the original `sault-cart`),
  holding only item ids, option ids and quantities. Prices shown come from the menu query; the order total
  shown at checkout comes from `POST /api/orders/quote` (server-calculated).
- React Hook Form + Zod for every form; schemas mirror backend zod schemas.
- Dev: Vite proxies `/api` and `/socket.io` to the backend, so cookies are same-origin.
  Prod: Express serves the built SPA, or SPA on a CDN with API on a subdomain (see deployment.md).

## Integrations (all optional, env-driven)

| Integration | Env | When missing |
|---|---|---|
| Turso | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | production refuses to start; development uses a local SQLite file, tests use in-memory SQLite |
| Cloudinary | `CLOUDINARY_*` | uploads stored in `backend/uploads/`, served at `/uploads` |
| Email (SMTP) | `SMTP_*`, `MAIL_FROM` | emails written to `EmailOutbox` + log; admin sees "email not configured" |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | online payment hidden; "Pay at pickup" only |
| Google Maps embed | `VITE_MAPS_EMBED` setting or address | uses keyless `maps?q=` embed |

## Real-time

Socket.IO on the same server. Staff sockets authenticate with the access-token cookie and join rooms by
permission (`orders`, `reservations`). Customers can join `order:<publicId>` with the order's tracking token
to see status changes live.

## Reuse for other restaurants

Nothing business-specific is hard-coded in React: name, address, phone, hours, socials, hero, copy blocks,
legal text and menu all come from the API. Brand colours stay in `tokens.css` (one file to re-theme).

## As built (Phase 10)

- 21 admin areas, all behind `requireAuth` + `permit(...)`; sidebar entries appear only with the matching permission.
- Public pages: `/`, `/menu`, `/menu/:slug`, `/about`, `/gallery`, `/contact`, `/offers`, `/reviews`, `/reserve`,
  `/reservation/:code`, `/order/:publicId`, `/orders`, `/privacy`, `/terms`.
- Original CSS lives unchanged in `frontend/src/styles/{home,menu}.css`, generated and scoped by
  `frontend/scripts/scope-css.mjs` (re-run with `npm run css`).
- Customer bundle ~91 kB gzip; admin (~29 kB gzip) and secondary pages load on demand.
- Production: `backend/dist/server.js` serves `/api`, `/socket.io`, `/uploads` and the website (`FRONTEND_DIST`).
