# API documentation

Base: `/api`. JSON. Errors: `{ error: { code, message, details? } }`. Paginated lists:
`?page=1&limit=20` → `{ items, page, limit, total }`. Non-GET requests need header `X-CSRF-Token`
(value of the `sault_csrf` cookie, obtained from `GET /api/auth/csrf`).

Status of each group is updated as phases land. `planned` = designed, not built yet.

## Health
| Method | Path | Auth | Status |
|---|---|---|---|
| GET | `/api/health` | – | ✅ P2 |

## Auth (`/api/auth`)
| Method | Path | Notes | Status |
|---|---|---|---|
| GET | `/csrf` | sets/returns CSRF token | ✅ P2 |
| POST | `/login` | `{email,password,remember?}` → sets cookies, returns user + permissions | ✅ P2 |
| POST | `/refresh` | rotates refresh token | ✅ P2 |
| POST | `/logout` | revoke current | ✅ P2 |
| POST | `/logout-all` | revoke all sessions | ✅ P2 |
| GET | `/me` | current user + permissions | ✅ P2 |
| POST | `/password/forgot` | `{email}` always 204 | ✅ P2 |
| POST | `/password/reset` | `{token,password}` | ✅ P2 |
| POST | `/password/change` | `{currentPassword,newPassword}` | ✅ P2 |

## Public site (`/api/public`)
| Method | Path | Status |
|---|---|---|
| GET | `/settings` (public subset) | P5 |
| GET | `/hours` (weekly + upcoming special days + open-now) | P6 |
| GET | `/menu` (active categories with available items) | P4 |
| GET | `/menu/items/:slug` | P4 |
| GET | `/content/:key`, `/hero`, `/gallery` | P5 |
| GET | `/promotions` | P8 |
| GET | `/reviews` (approved) · POST `/reviews` | P8 |
| POST | `/contact` | P5 |

## Orders
| Method | Path | Status |
|---|---|---|
| POST | `/api/orders/quote` — server price calculation | P7 |
| POST | `/api/orders` — create (returns tracking token) | P7 |
| GET | `/api/orders/track/:publicId?t=token` | P7 |
| POST | `/api/payments/stripe/webhook` | P7 |

## Reservations
| Method | Path | Status |
|---|---|---|
| GET | `/api/reservations/availability?date=&party=` | P6 |
| POST | `/api/reservations` | P6 |
| GET/POST | `/api/reservations/:code?t=` · `/:code/cancel` | P6 |

## Admin (`/api/admin`, all require auth + permission)
| Resource | Endpoints | Permission | Status |
|---|---|---|---|
| dashboard | GET `/dashboard` | `dashboard.read` | ✅ P3 |
| staff | CRUD `/staff` | `staff.*` | ✅ P3 |
| roles | CRUD `/roles`, GET `/permissions` | `roles.*` | ✅ P3 |
| audit | GET `/audit-logs` | `audit.read` | ✅ P3 |
| categories | CRUD `/categories`, PATCH `/categories/reorder` | `menu.*` | P4 |
| items | CRUD `/items`, PATCH `/items/:id/availability` | `menu.*` | P4 |
| option groups | CRUD `/option-groups` | `menu.*` | P4 |
| uploads | POST `/uploads` | `media.write` | P5 |
| hero | CRUD `/hero`, POST `/hero/:id/activate` | `content.write` | P5 |
| content | GET/PUT `/content/:key` | `content.*` | P5 |
| gallery | CRUD `/gallery` | `content.*` | P5 |
| hours | GET/PUT `/hours`, CRUD `/special-hours` | `settings.write` | P6 |
| reservations | list, PATCH status/edit | `reservations.*` | P6 |
| orders | list, GET, PATCH `/orders/:id/status`, POST refund | `orders.*` | P7 |
| customers | list, GET, PATCH | `customers.*` | P8 |
| coupons, promotions | CRUD | `offers.*` | P8 |
| reviews | list, PATCH moderate/reply | `reviews.*` | P8 |
| notifications | list, mark read | any staff | P8 |
| analytics | GET `/analytics/sales?from&to&group` | `analytics.read` | P9 |
| settings | GET/PUT `/settings` | `settings.*` | P3/P5 |
