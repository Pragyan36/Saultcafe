# SAULT Café Moonah — website, online ordering, bookings & admin

React + TypeScript + Vite website (ported from the original design, original hero video kept), Node +
Express + TypeScript API, Turso (libSQL / SQLite) database, Socket.IO live notifications, optional Cloudinary,
Stripe and SMTP.

| Folder | What |
|---|---|
| `original-ui/` | Original static design (frozen reference, do not edit) |
| `frontend/` | Customer website + admin panel (`/admin`) |
| `backend/` | REST API, auth, real-time, seed |
| `docs/` | Audit, architecture, database, API, security, deployment, owner's guide |

## Try it locally (no accounts needed)

```powershell
cd backend;  npm install; npm run dev:memory
```
```powershell
cd frontend; npm install; npm run dev
```
Open http://localhost:5173 — admin at http://localhost:5173/admin with the one-time login printed by the
first command. Data is temporary in this mode.

## Docs
- [Phase 1 audit](docs/phase-1-audit.md) · [Architecture](docs/architecture.md) · [Database](docs/database-design.md)
- [API](docs/api-documentation.md) · [Security](docs/security.md) · [Deployment](docs/deployment.md)
- [Owner's guide](docs/owner-guide.md)

## Checks
`npm run typecheck` and `npm test` in `backend/` (82 tests) and `frontend/`.
