# Database design (Turso / libSQL)

Data lives in a Turso database (libSQL, SQLite-compatible). Each model below is one table with
`id TEXT PRIMARY KEY` (24-hex id), `v INTEGER` (write version) and `doc TEXT` (the record as JSON).
Unique and lookup indexes are expression indexes on `json_extract(doc, …)`; the unique and partial
indexes listed below are enforced by SQLite. Writes use optimistic concurrency on `v`, so conditional
updates (coupon uses, order numbers, booking capacity) are atomic. Tables are created automatically
on start. Code: `backend/src/db/`. Local development uses a SQLite file, tests use in-memory SQLite.

All tables have `createdAt`/`updatedAt` timestamps. Money is **integer cents (AUD)** in fields ending
`Cents`. Times of day are **minutes from midnight** in the restaurant timezone (`Australia/Hobart`).
List endpoints paginate with `page`/`limit` (max 100) and return `{ items, page, limit, total }`.
Soft delete (`deletedAt`) for menu items, categories, gallery, users, so history (orders) stays valid.

| Model | Key fields | Indexes / notes |
|---|---|---|
| **Permission** | `key` (e.g. `menu.write`), `description`, `group` | unique `key`. Seeded, not user-editable |
| **Role** | `name`, `description`, `permissions: [key]`, `isSystem` | unique `name`. System roles: Owner (all), Manager, Staff, Kitchen |
| **User** (staff) | `email`, `name`, `passwordHash` (argon2id), `role → Role`, `isActive`, `lastLoginAt`, `failedLogins`, `lockedUntil`, `passwordChangedAt`, `resetTokenHash`, `resetTokenExpires` | unique lower-case `email` |
| **RefreshToken** | `user → User`, `tokenHash` (sha256), `family`, `expiresAt`, `revokedAt`, `replacedBy`, `ip`, `userAgent` | unique `tokenHash`; TTL on `expiresAt`; reuse of a revoked token revokes the whole `family` |
| **RestaurantSettings** (singleton) | name, legalName, ABN, address{line1,suburb,state,postcode,country,lat,lng}, phone, email, timezone, currency, socials{facebook,instagram,tiktok,google}, mapsEmbedUrl, externalOrderingUrl, ordering{enabled,pickupEnabled,deliveryEnabled,pickupLeadMin,slotMin,deliveryLeadMin,deliveryFeeCents,deliveryMinCents,freeDeliveryOverCents,deliverySuburbs[{name,postcode,feeCents?}]}, reservations{enabled,slotMin,durationMin,maxPartySize,capacityPerSlot,leadMin,maxDaysAhead,autoConfirm}, payments{payAtPickup,online}, legal{privacyHtml,termsHtml} | one doc, `key:'default'` unique |
| **OpeningHours** | `day` 0–6, `periods: [{openMin, closeMin}]`, `closed` | unique `day` |
| **SpecialOpeningHours** | `date` (YYYY-MM-DD local), `label`, `closed`, `periods[]` | unique `date` |
| **MenuCategory** | `name`, `slug`, `description`, `sortOrder`, `isActive`, `image → FileAsset` | unique `slug`; `{isActive, sortOrder}` |
| **MenuItem** | `name`, `slug`, `description`, `category → MenuCategory`, `priceCents`, `image → FileAsset`, `badges[]` (Bestseller, Top seller, Vegetarian…), `dietary[]` (gf, v, df), `isAvailable`, `isFeatured` (Popular), `isSpecial`, `sortOrder`, `variations: [ProductVariation]`, `optionGroups: [→ ProductOption]` | unique `slug`; `{category, sortOrder}`; text index on name/description |
| **ProductVariation** (embedded) | `name` (e.g. Large), `priceCents` (absolute), `isDefault`, `isAvailable` | if present, replaces base price |
| **ProductOption** (option group, reusable) | `name` ("Sauce"), `min`, `max`, `choices: [{name, priceCents, isAvailable}]` | e.g. Sauce (min 0 max 1), Milkshake flavour (min 1 max 1) |
| **Customer** | `name`, `phone` (E.164), `email`, `marketingOptIn`, `orderCount`, `totalSpentCents`, `lastOrderAt`, `notes` | unique sparse `phone`; sparse `email` |
| **Order** | `number` (S-000123), `publicId` (random), `trackingTokenHash`, `customer → Customer`, `contact{name,phone,email}`, `fulfilment: pickup|delivery`, `address{}`, `scheduledFor`, `items: [{menuItem, name, unitPriceCents, variation{name,priceCents}, options[{group,name,priceCents}], qty, lineTotalCents, note}]`, `subtotalCents`, `discountCents`, `deliveryFeeCents`, `totalCents`, `gstCents`, `coupon → Coupon`, `status`, `statusHistory[{status, at, by}]`, `payment → Payment`, `paymentStatus`, `notes` | unique `number`, `publicId`; `{status, createdAt}`; `{customer, createdAt}`. Prices are snapshots |
| **Payment** | `order → Order`, `provider` (stripe|in_store), `providerRef`, `amountCents`, `currency`, `status` (pending, paid, failed, refunded), `events[]` | unique sparse `providerRef` (idempotent webhooks) |
| **Reservation** | `code`, `customer → Customer`, `contact{}`, `date` (local YYYY-MM-DD), `startMin`, `endMin`, `partySize`, `requests`, `status` (PENDING, CONFIRMED, REJECTED, CANCELLED, SEATED, COMPLETED, NO_SHOW), `cancelTokenHash`, `history[]` | `{date, startMin}`; partial unique `{phone, date, startMin}` for active statuses (duplicate prevention) |
| **GalleryItem** | `asset → FileAsset`, `caption`, `alt`, `sortOrder`, `isPublished` | `{isPublished, sortOrder}` |
| **HeroMedia** | `type: video|image`, `asset → FileAsset`, `poster → FileAsset`, `headline`, `isActive`, `isOriginal` | one active; the seeded original (`isOriginal:true`) cannot be deleted |
| **WebsiteContent** | `key` (home.hero, home.features, home.quality, about, …), `data` (validated per key by zod) | unique `key` |
| **Coupon** | `code` (upper), `type: percent|fixed`, `value`, `minSubtotalCents`, `maxDiscountCents`, `startsAt`, `endsAt`, `usageLimit`, `usedCount`, `perCustomerLimit`, `isActive` | unique `code` |
| **Promotion** | `title`, `body`, `image`, `coupon → Coupon?`, `startsAt`, `endsAt`, `isPublished`, `sortOrder` | `{isPublished, startsAt, endsAt}` |
| **Review** | `name`, `rating` 1–5, `body`, `order → Order?` (verified), `status: pending|approved|rejected`, `reply` | `{status, createdAt}`. Starts empty — no invented reviews |
| **Notification** | `type`, `title`, `body`, `link`, `audience` (permission key), `readBy[]` | `{createdAt}`; TTL 90 days |
| **AuditLog** | `actor → User`, `action`, `entity`, `entityId`, `before`, `after` (redacted), `ip`, `userAgent` | `{entity, entityId}`, `{createdAt}`. Append-only, no delete route |
| **FileAsset** | `provider: local|cloudinary`, `url`, `publicId`, `mime`, `bytes`, `width`, `height`, `durationSec`, `uploadedBy`, `isProtected` | `isProtected` for original hero/logo |
| **EmailOutbox** (extra) | `to`, `subject`, `html`, `status`, `error`, `sentAt` | lets emails work without SMTP |
| **Counter** (extra) | `_id`, `seq` | atomic order/reservation numbers |

## Order status machine

```
PENDING → ACCEPTED → PREPARING → READY → COMPLETED            (pickup)
                                READY → OUT_FOR_DELIVERY → COMPLETED (delivery)
PENDING|ACCEPTED|PREPARING → CANCELLED
COMPLETED|CANCELLED(paid) → REFUNDED
```
Transitions are validated server-side; every change appends `statusHistory` and an AuditLog.

## Seed

`npm run seed` (idempotent): permissions, system roles, owner account (email/password from env, forced
password change on first login), settings + hours + menu from the original UI (see phase-1-audit §6),
original hero video as protected HeroMedia, quality.jpg as content image. No reviews, coupons, socials or
email are seeded.
