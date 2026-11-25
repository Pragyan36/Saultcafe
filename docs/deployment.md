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
