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
| GET | `/settings` (public subset) | ✅ P4 |
| GET | `/hours` (weekly, special days for 60 days, server-computed open status in restaurant TZ) | ✅ P6 |
| GET | `/menu` (active categories, items incl. sold-out flag, option groups) | ✅ P4 |
| GET | `/menu/items/:slug` | ✅ P4 |
| GET | `/content/:key` (home, about, contact, privacy, terms), `/hero`, `/gallery` | ✅ P5 |
| GET | `/promotions` (published, inside date window) | ✅ P8 |
| GET | `/reviews` (approved + average) · POST `/reviews` (pending until approved; optional `order{publicId,token}` marks verified) | ✅ P8 |
| POST | `/contact` (honeypot field `website`, rate limited) | ✅ P5 |

## Orders
| Method | Path | Status |
|---|---|---|
| GET | `/api/orders/slots?fulfilment=pickup|delivery` → days/times, `card` flag, Stripe publishable key | ✅ P7 |
| POST | `/api/orders/quote` — server price calculation (lines = ids + qty only) | ✅ P7 |
| POST | `/api/orders` — create; `paymentMethod` `in_store`|`card`; returns `token` (+ Stripe `clientSecret`) | ✅ P7 |
| GET | `/api/orders/track/:publicId?t=token` | ✅ P7 |
| POST | `/api/payments/stripe/webhook` — raw body, Stripe signature verified, idempotent by event id | ✅ P7 |

## Reservations
| Method | Path | Status |
|---|---|---|
| GET | `/api/reservations/availability?date=&party=` | ✅ P6 |
| POST | `/api/reservations` → `{code, token, status…}` | ✅ P6 |
| GET/POST | `/api/reservations/:code?t=` · POST `/:code/cancel {t}` | ✅ P6 |

## Admin (`/api/admin`, all require auth + permission)
| Resource | Endpoints | Permission | Status |
|---|---|---|---|
| dashboard | GET `/dashboard` | `dashboard.read` | ✅ P3 |
| staff | CRUD `/staff` | `staff.*` | ✅ P3 |
| roles | CRUD `/roles`, GET `/permissions` | `roles.*` | ✅ P3 |
| audit | GET `/audit-logs` | `audit.read` | ✅ P3 |
| categories | `/menu/categories` CRUD, PATCH `/menu/categories/reorder` | `menu.*` | ✅ P4 |
| items | `/menu/items` CRUD (+ `?category&q&available`), PATCH `/menu/items/reorder`; availability = PATCH `{isAvailable}` | `menu.*` | ✅ P4 |
| option groups | `/menu/option-groups` GET/POST/PUT/DELETE | `menu.*` | ✅ P4 |
| uploads | POST `/uploads` | `media.write` | ✅ P5 |
| hero | CRUD `/hero`, POST `/hero/:id/activate` | `content.write` | ✅ P5 |
| content | GET/PUT `/content/:key` | `content.*` | ✅ P5 |
| gallery | CRUD `/gallery` | `content.*` | ✅ P5 |
| messages | GET `/messages`, PATCH `/messages/:id` {status} | `customers.*` | ✅ P5 |
| hours | GET `/hours`, PUT `/hours/weekly` (7 days), POST/PATCH/DELETE `/hours/special` | `settings.*` | ✅ P6 |
| reservations | GET `/reservations?date|from&status&q`, GET `/reservations/availability`, POST (phone booking), PATCH `/:id/status`, PATCH `/:id` | `reservations.*` | ✅ P6 |
| orders | GET `/orders?active|status|date|q`, GET `/:id`, PATCH `/:id/status`, POST `/:id/mark-paid`, POST `/:id/refund` (`orders.refund`) | `orders.*` | ✅ P7 |
| customers | GET `/customers?q&sort`, GET `/:id` (orders + bookings), PATCH notes/tags/opt-in | `customers.*` | ✅ P8 |
| coupons, promotions | `/offers/coupons` and `/offers/promotions` CRUD (used codes can't be deleted) | `offers.*` | ✅ P8 |
| reviews | GET `/reviews?status`, PATCH status/reply, DELETE | `reviews.*` | ✅ P8 |
| notifications | GET `/notifications` (by your permissions, unread count), POST `/:id/read`, POST `/read-all` | signed-in staff | ✅ P8 |
| analytics | GET `/analytics/sales?from&to&group=day|week|month` → totals, series, best sellers, hours, coupons, booking counts | `analytics.read` | ✅ P9 |
| settings | GET/PUT `/settings` (whole document, strict) | `settings.*` | ✅ P4 (UI in P5) |

## Pricing rule (Phase 4)
`modules/menu/pricing.ts → priceLines()` is the only place item prices are calculated. Input lines carry
`itemId`, `variationId?`, `choiceIds[]`, `qty`. It loads prices from the database, checks availability, category
visibility, option min/max and that every choice belongs to the item, and returns snapshot lines in cents.

## Uploads (Phase 5)
`POST /api/admin/uploads` multipart field `file` (+ optional `alt`). Type is detected from the file's bytes,
not its name or browser MIME. Allowed: JPEG, PNG, WebP, AVIF (re-encoded to WebP, EXIF stripped, max 2400px,
8 MB) and MP4, WebM, MOV (60 MB). Stored on Cloudinary when `CLOUDINARY_*` is set, else in `backend/uploads/`
served at `/uploads/<random>.<ext>` with `nosniff` and a sandbox CSP. Assets still referenced by the menu,
hero, content or gallery cannot be deleted; protected originals (hero video, poster, quality photo) never.

## Reservations rules (Phase 6)
- Off until the owner sets capacity and ticks "Take bookings" (Settings → Reservations).
- Slots every `slotMin` inside open periods (special days override weekly); last seating ends by closing time.
- Capacity = guests seated at once: a slot is offered only if overlapping active bookings + party ≤ `capacityPerSlot`.
- Duplicate prevention: one active booking per phone per day (409), plus a unique DB index on phone+date+time.
- Races for the last seats: optimistic re-count after insert; the later booking is withdrawn with a 409.
- Status flow: PENDING → CONFIRMED/REJECTED/CANCELLED; CONFIRMED → SEATED/NO_SHOW/CANCELLED/COMPLETED; SEATED → COMPLETED.
- Customers manage bookings via `/reservation/<code>?t=<token>` (token stored hashed).

## Ordering rules (Phase 7)
- Off until the owner ticks "Take orders on the website" (Settings → Online ordering).
- Times: `slotMin` grid inside opening hours (special days respected), `pickupLeadMin` / `deliveryLeadMin` notice, next 7 days.
- Totals: `priceLines()` + delivery zone fee / default fee / free-over threshold + coupon, GST = total ÷ 11. Browser prices are never read; unknown fields are rejected.
- Coupons: percent (optional cap) or fixed, min spend, date window, total and per-customer limits; redeemed atomically at order time, released on cancel.
- Card: Stripe PaymentIntent for the server total; order hidden from the kitchen until a verified `payment_intent.succeeded` with matching amount/currency. Without Stripe keys only pay-at-pickup is offered (delivery then unavailable).
- Status flow: PENDING → ACCEPTED → PREPARING → READY → COMPLETED (pickup) or → OUT_FOR_DELIVERY → COMPLETED; PENDING/ACCEPTED/PREPARING → CANCELLED; paid COMPLETED/CANCELLED → REFUNDED.
- Customers track orders by an unguessable link; "Your orders" lists orders placed from that browser.

## Real-time (Phase 8)
Socket.IO on the API server (`/socket.io`). Staff sockets are authenticated from the HttpOnly access cookie and
join `perm:<permission>` rooms. Events: `notification` (new order, booking request, review, message),
`order:update`, `reservation:update`. Customers emit `track {publicId, token}` to receive `order:status`
for their own order only.
