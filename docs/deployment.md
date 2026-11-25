# Deployment

Full guide is written in Phase 10. Planned shape:

- **Database:** MongoDB Atlas cluster, one database `sault`, app user with `readWrite` on it only,
  network access limited to the API host.
- **API:** Node 20+ host (Render / Railway / Fly / VPS). `npm ci && npm run build && npm start` in `backend/`.
  Env from the host's secret store (see `backend/.env.example`).
- **Frontend:** `npm run build` in `frontend/` → static `dist/`. Either served by Express (single origin,
  simplest cookies) or a CDN with the API on `api.` subdomain of the same site.
- **Media:** Cloudinary when configured; otherwise a persistent disk for `backend/uploads/`.
- **Stripe:** webhook endpoint `https://<api>/api/payments/stripe/webhook`.
- HTTPS required (cookies are `Secure` in production).

## Local development (Phase 2)

```powershell
cd backend
npm install
npm run dev:memory   # no Atlas needed: in-memory MongoDB, seeded, prints a temporary owner login
# or, with MONGODB_URI etc. in backend/.env:
npm run seed
npm run dev
npm test             # vitest + in-memory MongoDB
npm run typecheck
```
`backend/.env` was created from `.env.example` with a random `JWT_ACCESS_SECRET`. It is git-ignored.

## Running the admin panel locally (Phase 3)

Two terminals:
```powershell
cd backend;  npm run dev:memory     # API on :4000, prints a temporary owner login
cd frontend; npm install; npm run dev   # site on http://localhost:5173, admin at /admin
```
Vite proxies `/api` to the API so cookies stay same-origin. The first sign-in forces a password change.
