# Phase 1 — Project inspection & audit

Date: 2026-11-25
Scope: everything that existed for SAULT Café Moonah before any backend/React work.

## 1. What was found

The project folder `SAULT Café Moonah/` was **empty**. The UI lives in `Desktop/SAULT Café Moonah.zip`
(6 files, 1.45 MB). It was extracted, unchanged, into [`original-ui/`](../original-ui). That folder is the
**design reference** and must not be edited. The zip itself was left untouched on the Desktop.

| File | Size | What it is |
|---|---|---|
| `index.html` | 164 KB, 675 lines | Home page. All CSS + JS inline. ~111 KB of it is the logo, as 7 base64 WebP layers (`LAYERS` const) |
| `menu.html` | 47 KB, 617 lines | Menu & order page with cart, checkout steps, mobile bottom sheet. All inline |
| `hero.mp4` | 1.09 MB | **Original hero video.** H.264, 720×1280 (portrait), 4.1 s, looped. MD5 `663a245ca54759df92a3e745a63a8b92` (identical copy also on Desktop) |
| `hero-poster.jpg` | 46 KB | Poster frame for the hero video |
| `logo-160.png` | 26 KB | Flat logo, used in menu.html header/footer |
| `quality.jpg` | 76 KB | "Why Moonah loves us" photo (drink on Main Road) |

### Framework
**None.** Two hand-written static HTML pages, vanilla JS, no build step, no `package.json`, no git repo.
Fonts from Google Fonts: **Archivo** (variable width/weight) and **Kaushan Script**.
So the requested React + TypeScript + Vite frontend is a **port**, not an extension. See §7.

## 2. UI audit (design system to preserve)

Design tokens (identical in both pages):

| Token | Value | Use |
|---|---|---|
| `--red` | `#D00020` | Brand red, primary buttons, prices, accents |
| `--red-deep` | `#A3001A` | Button hover |
| `--dark` | `#151010` | Nav, hero, footer |
| `--dark-2` | `#221917` | Feature strip, quality, visit bands |
| `--cream` | `#F5EBD8` | Intro background, number outlines |
| `--soft` | `#FBF6EE` | Light section backgrounds, menu page body |
| `--ink` / `--ink-2` | `#1E1412` / `#6B5750` | Text / secondary text |
| `--line` / `--line-d` | 12% ink / 14% white | Dashed dividers |
| menu only: `--ok` `#1F8A50`, `--warn-bg` `#FFF4D6`, `--warn` `#7A5200` | | Status, preview notice |
| `--head` | Archivo | All text; headings 750–900 weight, uppercase, `font-stretch:104%` |
| `--script` | Kaushan Script | Red script eyebrows ("Moonah's local café") |
| `--maxw` | 1220px | Content width; gutters `clamp(18px,4vw,56px)` with safe-area insets |

Visual language: bold food-shop look, dark bands alternating with light/soft bands, dashed rings and
dividers, round red badges ("price tag", "stamp"), uppercase heavy headings, 8px radius buttons
(`btn-red`, `btn-line`, `btn-dark`, `btn-white`, `btn-plain`), 16–18px radius cards.

Motion: logo intro (red disc drops and bounces, S-a-u-l-t letters wipe in, arcs sweep via a registered
`--sweep` CSS property, then the logo flies into the nav brand slot). Runs once per session
(`sessionStorage 'sault-intro'`), "Replay intro" button in footer, honours `prefers-reduced-motion`.
Hero ring spins (50 s). Cards lift on hover. Sticky nav gains shadow after 40px scroll.

Responsive breakpoints: 1100 / 960 / 820 (nav → drawer) / 560 on home; 980px (panel → bottom sheet) on menu.

Accessibility already present: focus-visible outlines, `aria-*` on toggles, reduced-motion support,
pause button for video, `aria-current` on nav. Good base to keep.

## 3. Route inventory

| Current URL | Content | Planned React route |
|---|---|---|
| `index.html` | Home | `/` |
| `index.html#popular` | Popular items section | `/` (anchor) |
| `index.html#specials` | Specials section | `/` (anchor) |
| `index.html#visit` | Address + hours | `/` (anchor) and `/contact` |
| `menu.html` | Menu + cart + checkout | `/menu` (browse + cart), `/checkout` |
| — | external: TuckerFox ordering link (current real ordering channel) | kept as configurable "external ordering URL" setting |
| — | external: Google Maps directions | kept, built from settings address |

## 4. Component inventory

### index.html
| Section | Element ids/classes | Data source today |
|---|---|---|
| Logo intro overlay | `#intro`, `#stage`, `buildLogo()` | `LAYERS` (inline base64) |
| Top bar | `.topbar` — address, "Tue–Sun · Closed Mondays", phone | hard-coded |
| Nav | `.nav`, `.brand`, `.links`, `.nav-call`, "Order online" btn, `.menu-toggle`, `#drawer` | hard-coded |
| Hero | `.hero`, blurred bg video `#heroBlur`, circle video `#heroVideo`, `.ring`, `.price-tag` (Hash brown $4.10), `.award-tag` (2023 Local Legend, Toby's Estate), CTA buttons, live open/closed `#status`, `#pauseVideo` | hard-coded + `HOURS` |
| Feature strip | `.features` × 4 (Made fresh, Order ahead, Great coffee, Dine in) | hard-coded |
| Popular | `#pops` cards: photo slot (dummy SVG "Photo coming soon"), badge, name, desc, price, order button | `POPULAR` const |
| Quality | `.quality`, `quality.jpg`, "Local Legend 2023" stamp, body copy, 6 checks, "Visit us" btn | hard-coded |
| Specials | `#specialsList` + sauce note + CTA | `SPECIALS` const |
| Order band | `.order-band` | hard-coded |
| Visit | address, phone + Copy button, pickup row, Get directions, hours table `#hoursBody` with today highlight, open status | hard-coded + `HOURS` |
| Footer | brand mark, explore links, visit list, Replay intro, fine print | hard-coded |
| Unused CSS | `.cats`/`.cat` (category tiles), `.tabs`/`.menu-grid`/`.item` (tabbed menu list) — styled but **not rendered**. Reusable for new pages |

### menu.html
| Section | Element | Behaviour |
|---|---|---|
| Top bar, nav | as home + `.cart-btn` with `#navCount` | |
| Order hero `.ohero` | title, open chip `#openChip`, "Pickup only", address chip | live open state |
| Preview notice `.notice` | says payments not on, links TuckerFox + phone | honest placeholder |
| Category bar `.catbar` | sticky, scroll-spy via IntersectionObserver | |
| Menu list `#menuList` | `.cat-sec` → `.card`: photo slot, name, badge (`veg`), desc, option `<select>`, price, Add / stepper | `MENU` const |
| Order panel `#panel` | steps Order → Details → Pay; lines with steppers; totals (subtotal, delivery, GST incl. = total/11, total) | `localStorage 'sault-cart'` |
| Details step | name, AU mobile (regex `^(\+?61|0)4\d{8}$`), delivery street + suburb (code present, `mode` fixed to `pickup`), pickup time slots (15-min, 20-min lead, Hobart TZ), kitchen note | client-only |
| Pay step | Card / Apple Pay / Google Pay / Pay at pickup radio, "Preview only" notice | **fake** — no provider |
| Done | random ref `S-####`, "No payment was taken" notice | **fake** |
| Mobile | `.mbar` bottom bar, `.scrim`, sheet open/close, Esc closes | |

## 5. Asset inventory

| Asset | Where used | Keep? |
|---|---|---|
| `hero.mp4` | Home hero (twice: blurred bg + circle) | **Yes — original hero video. Default HeroMedia record.** |
| `hero-poster.jpg` | Hero poster | Yes |
| `logo-160.png` | menu.html brand | Yes |
| Logo layers (7 base64 WebP in `index.html`) | Animated intro + nav + footer logo | Yes — extract to files, keep animation |
| `quality.jpg` | Quality section | Yes, becomes first gallery/content image |
| SVG sprite (`i-*` icons, `d-*` dish illustrations) | Both pages | Yes, becomes `<Icon>` component |
| Dish photos | none exist — every card shows "Photo coming soon" | Owner uploads via admin later |

Other media on the Desktop (`SAULT_motion.mp4`, `Cozy Heritage Café Portrait.png`, WhatsApp videos) are
**not** part of the UI and are not used.

## 6. Business data found in the UI

This data is already in the owner's UI, so it is used as **seed data** (tagged `source: original-ui`), not
invented. Owner can change all of it in admin.

- Name: SAULT Café, Moonah. Address: 110 Main Road, Moonah TAS 7009. Phone: (03) 6273 8833.
- Timezone: Australia/Hobart. Currency: AUD, prices GST-inclusive.
- Hours: Sun 8:00–16:00, Mon closed, Tue–Fri 7:00–16:00, Sat 7:30–16:00.
- Award copy: "Local Legend 2023 — Toby's Estate". **Owner confirmed (2026-11-25) this award was never won** — removed from all seed copy and replaced with a slogan; `original-ui/` keeps the old text only as the frozen design reference.
- Menu: 8 groups (Popular, Sault's specials, Pasta, Burgers, All day, Salads, Sides, Drinks), ~50 items with prices.
  Options: specials take sauce (No / Mushroom / Diane / Pepper); Milkshake flavour; Fresh juice type. Option
  surcharges are **not** stated → seeded at $0, owner sets real values.
  Small mismatches between pages (index lists Carbonara/Boscaiola/Calamari/Fish under menu tabs; menu.html
  "Poached, fried or boiled egg" split into two) — menu.html is treated as the canonical list.
- External ordering: TuckerFox link.

Explicitly **marked placeholder** in the UI, so NOT treated as real: delivery fee $5, minimum $25, 45-min lead,
delivery suburb list ("placeholders for SAULT to confirm"). Delivery is seeded **disabled** with those values
blank until the owner confirms.

Not present anywhere (must be configurable, not invented): email, social media links, about-page story,
reviews, gallery, offers/coupons, holiday hours, reservation capacity/table count, privacy policy and terms
text, ABN, payment provider.

## 7. Missing feature report

| Required | Status in original UI |
|---|---|
| Homepage | ✅ exists (static) |
| About page | ❌ missing (quality section copy can seed it) |
| Dynamic menu, categories | ⚠️ static JS arrays |
| Product details | ❌ missing |
| Gallery | ❌ missing |
| Contact page | ⚠️ "Visit" section only, no form |
| Opening hours | ⚠️ hard-coded, but live open/closed logic is good — port it |
| Google Maps | ⚠️ directions link only, no embed |
| Social links | ❌ none |
| Reservations | ❌ missing entirely |
| Online ordering | ⚠️ full UI, no backend, fake payment |
| Variations / add-ons | ⚠️ single option select only, no surcharges |
| Delivery + charges | ⚠️ code present, disabled, placeholder values |
| Discount codes, offers | ❌ missing |
| Order confirmation / history / tracking | ⚠️ fake confirmation only |
| Reviews | ❌ missing |
| Privacy policy, terms | ❌ missing |
| Admin panel (all 21 areas) | ❌ missing |
| Backend, DB, auth, security | ❌ none |
| Tests, CI, git | ❌ none |

Non-functional elements today: Pay step + "Place order" (fake), Apple/Google Pay options, popular-card
order buttons just link to menu.html. All will be wired to real behaviour or hidden until configured.

## 8. Environment

- Windows 10, Node v24.12.0, npm 11.6.2, git 2.49, Docker 29 installed (daemon not running).
- No local MongoDB. Dev/test plan: `mongodb-memory-server` for automated tests; Atlas (or local Docker Mongo)
  via `MONGODB_URI` for running the app.
- Project sits in **OneDrive**. `node_modules` in a synced folder is slow and can cause file-lock errors.
  Recommend marking the folder "Always keep on this device" or excluding `node_modules`.

## 9. Technical implementation plan

See [architecture.md](architecture.md), [database-design.md](database-design.md),
[api-documentation.md](api-documentation.md), [security.md](security.md).

Key decisions:
1. **Root folder = `sault-cafe/`** from the brief: `frontend/`, `backend/`, `docs/` sit directly in
   `SAULT Café Moonah/`. `original-ui/` stays as the frozen reference.
2. **Port, don't redesign.** Both pages' CSS is moved verbatim into `frontend/src/styles/` (tokens, base,
   home, menu). Markup is split into React components keeping the same class names, so the look is
   pixel-equivalent. The logo intro animation is ported as-is into a `LogoIntro` component.
3. **Hero video**: `original-ui/hero.mp4` is copied to `frontend/public/media/hero.mp4` and seeded as the
   active `HeroMedia` record. Admin can upload a replacement (Cloudinary when configured, local disk
   otherwise) but the original stays the default and is never deleted.
4. **Money in integer cents** (AUD). Backend computes every total; client prices are display only.
5. **Credentials optional.** Every integration (Atlas, Cloudinary, SMTP, Stripe) is env-driven with an
   explicit "not configured" state: uploads fall back to local disk, email falls back to a logged outbox,
   online payment is hidden and "Pay at pickup" is the only method until Stripe keys exist. No fake success.
6. Phases run 2 → 10 as in the brief, each ending with typecheck + tests + a summary.
