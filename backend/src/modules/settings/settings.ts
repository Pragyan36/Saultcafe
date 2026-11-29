import { Router } from 'express';
import { model, Schema } from '../../db/index.js';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { ah } from '../../utils/http.js';
import { audit } from '../audit/audit.js';

/* ---------- model: one document per restaurant ---------- */
const settingsSchema = new Schema(
  {
    key: { type: String, default: 'default', unique: true },
    name: { type: String, required: true, maxlength: 100 },
    shortName: { type: String, default: '', maxlength: 40 },
    locality: { type: String, default: '', maxlength: 60 },
    legalName: { type: String, default: '', maxlength: 150 },
    abn: { type: String, default: '', maxlength: 20 },
    tagline: { type: String, default: '', maxlength: 200 },
    address: {
      line1: { type: String, default: '' },
      suburb: { type: String, default: '' },
      state: { type: String, default: '' },
      postcode: { type: String, default: '' },
      country: { type: String, default: 'Australia' },
    },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    timezone: { type: String, default: 'Australia/Hobart' },
    currency: { type: String, default: 'AUD' },
    socials: {
      facebook: { type: String, default: '' },
      instagram: { type: String, default: '' },
      tiktok: { type: String, default: '' },
      google: { type: String, default: '' },
    },
    mapsEmbedUrl: { type: String, default: '' },
    externalOrderingUrl: { type: String, default: '' },
    ordering: {
      enabled: { type: Boolean, default: false },
      pickupEnabled: { type: Boolean, default: true },
      deliveryEnabled: { type: Boolean, default: false },
      pickupLeadMin: { type: Number, default: 20 },
      deliveryLeadMin: { type: Number, default: 45 },
      slotMin: { type: Number, default: 15 },
      deliveryFeeCents: { type: Number, default: 0 },
      deliveryMinCents: { type: Number, default: 0 },
      freeDeliveryOverCents: { type: Number, default: 0 },
      deliverySuburbs: { type: [{ name: String, postcode: String, feeCents: Number }], default: [] },
      payAtPickup: { type: Boolean, default: true },
    },
    reservations: {
      enabled: { type: Boolean, default: false },
      slotMin: { type: Number, default: 30 },
      durationMin: { type: Number, default: 90 },
      maxPartySize: { type: Number, default: 8 },
      capacityPerSlot: { type: Number, default: 0 },
      leadMin: { type: Number, default: 60 },
      maxDaysAhead: { type: Number, default: 60 },
      autoConfirm: { type: Boolean, default: false },
    },
    notifications: {
      emailStaffOnOrder: { type: Boolean, default: true },
      emailStaffOnReservation: { type: Boolean, default: true },
      emailStaffOnContact: { type: Boolean, default: true },
      emailCustomers: { type: Boolean, default: true },
    },
  },
  { timestamps: true },
);
export const RestaurantSettings = model('RestaurantSettings', settingsSchema);

export async function getSettings() {
  const s = await RestaurantSettings.findOne({ key: 'default' }).lean();
  if (!s) throw new Error('Restaurant settings missing: run the seed');
  return s;
}

/* ---------- seed: values copied from original-ui (not invented) ---------- */
export async function seedSettings() {
  if (await RestaurantSettings.exists({ key: 'default' })) return { created: false };
  await RestaurantSettings.create({
    key: 'default',
    name: 'SAULT Café',
    shortName: 'SAULT',
    locality: 'Moonah',
    tagline: "Moonah's local café for hearty food and proper good coffee, right on Main Road.",
    address: { line1: '110 Main Road', suburb: 'Moonah', state: 'TAS', postcode: '7009', country: 'Australia' },
    phone: '(03) 6273 8833',
    timezone: 'Australia/Hobart',
    currency: 'AUD',
    externalOrderingUrl: 'https://www.TuckerFox.com.au/takeaway-delivery/sault-cafe-moonah',
    // Original UI: pickup only, 20-min lead, 15-min slots. Delivery values were marked placeholders → left off/blank.
    ordering: { enabled: false, pickupEnabled: true, deliveryEnabled: false, pickupLeadMin: 20, slotMin: 15 },
  });
  return { created: true };
}

/* ---------- public subset ---------- */
export function publicSettings(s: Awaited<ReturnType<typeof getSettings>>) {
  return {
    name: s.name,
    shortName: s.shortName,
    locality: s.locality,
    tagline: s.tagline,
    address: s.address,
    phone: s.phone,
    email: s.email,
    timezone: s.timezone,
    currency: s.currency,
    socials: s.socials,
    mapsEmbedUrl: s.mapsEmbedUrl,
    externalOrderingUrl: s.externalOrderingUrl,
    ordering: {
      enabled: s.ordering?.enabled ?? false,
      pickupEnabled: s.ordering?.pickupEnabled ?? true,
      deliveryEnabled: s.ordering?.deliveryEnabled ?? false,
      pickupLeadMin: s.ordering?.pickupLeadMin,
      deliveryLeadMin: s.ordering?.deliveryLeadMin,
      slotMin: s.ordering?.slotMin,
      deliveryFeeCents: s.ordering?.deliveryFeeCents,
      deliveryMinCents: s.ordering?.deliveryMinCents,
      freeDeliveryOverCents: s.ordering?.freeDeliveryOverCents,
      deliverySuburbs: (s.ordering?.deliverySuburbs ?? []).map((d: any) => ({ name: d.name, postcode: d.postcode })),
      payAtPickup: s.ordering?.payAtPickup ?? true,
    },
    reservations: { enabled: s.reservations?.enabled ?? false, maxPartySize: s.reservations?.maxPartySize },
  };
}

export const settingsPublicRouter = Router();
settingsPublicRouter.get(
  '/',
  ah(async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=30');
    const { WebsiteContent } = await import('../content/content.js');
    const legal = await WebsiteContent.find({ key: { $in: ['privacy', 'terms'] }, 'data.body': { $nin: ['', null] } }).select('key').lean();
    const has = new Set(legal.map((d) => d.key));
    res.json({ ...publicSettings(await getSettings()), hasPrivacy: has.has('privacy'), hasTerms: has.has('terms') });
  }),
);

/* ---------- admin ---------- */
const url = z.union([z.literal(''), z.string().trim().url().max(500).refine((u) => /^https:\/\//i.test(u), 'Use an https:// link.')]);
const str = (max: number) => z.string().trim().max(max);
const mins = z.number().int().min(0).max(24 * 60);
const cents = z.number().int().min(0).max(1_000_000);

const settingsBody = z
  .object({
    name: str(100).min(1),
    shortName: str(40),
    locality: str(60),
    legalName: str(150),
    abn: str(20),
    tagline: str(200),
    address: z.object({ line1: str(120), suburb: str(60), state: str(20), postcode: str(10), country: str(60) }).strict(),
    phone: str(30),
    email: z.union([z.literal(''), z.string().trim().email().max(254)]),
    timezone: str(60).refine((tz) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Unknown time zone'),
    currency: z.string().trim().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code.'),
    socials: z.object({ facebook: url, instagram: url, tiktok: url, google: url }).strict(),
    mapsEmbedUrl: z.union([z.literal(''), z.string().trim().url().refine((u) => u.startsWith('https://www.google.com/maps/embed'), 'Paste the Google Maps "Embed a map" link.')]),
    externalOrderingUrl: url,
    ordering: z
      .object({
        enabled: z.boolean(),
        pickupEnabled: z.boolean(),
        deliveryEnabled: z.boolean(),
        pickupLeadMin: mins,
        deliveryLeadMin: mins,
        slotMin: z.number().int().min(5).max(120),
        deliveryFeeCents: cents,
        deliveryMinCents: cents,
        freeDeliveryOverCents: cents,
        deliverySuburbs: z.array(z.object({ name: str(60).min(1), postcode: str(10), feeCents: cents.optional() }).strict()).max(60),
        payAtPickup: z.boolean(),
      })
      .strict(),
    reservations: z
      .object({
        enabled: z.boolean(),
        slotMin: z.number().int().min(15).max(120),
        durationMin: z.number().int().min(30).max(360),
        maxPartySize: z.number().int().min(1).max(100),
        capacityPerSlot: z.number().int().min(0).max(1000),
        leadMin: mins,
        maxDaysAhead: z.number().int().min(1).max(365),
        autoConfirm: z.boolean(),
      })
      .strict(),
    notifications: z
      .object({ emailStaffOnOrder: z.boolean(), emailStaffOnReservation: z.boolean(), emailStaffOnContact: z.boolean(), emailCustomers: z.boolean() })
      .strict()
      .optional(),
  })
  .strict();

export const settingsAdminRouter = Router();

settingsAdminRouter.get(
  '/',
  permit('settings.read'),
  ah(async (_req, res) => {
    res.json(await getSettings());
  }),
);

settingsAdminRouter.put(
  '/',
  permit('settings.write'),
  ah(async (req, res) => {
    const body = parse(settingsBody, req.body);
    const before = await getSettings();
    const after = await RestaurantSettings.findOneAndUpdate({ key: 'default' }, { $set: body }, { new: true, runValidators: true }).lean();
    await audit(req, { action: 'settings.update', entity: 'RestaurantSettings', entityId: String(before._id), before, after });
    res.json(after);
  }),
);
