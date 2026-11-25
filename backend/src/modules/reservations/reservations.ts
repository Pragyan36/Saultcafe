import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose, { Schema, Types } from 'mongoose';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { permit } from '../../middleware/auth.js';
import { publicWriteLimiter } from '../../middleware/rateLimit.js';
import { parse, parsePatch } from '../../middleware/validate.js';
import { ah, badRequest, conflict, HttpError, notFound } from '../../utils/http.js';
import { idParams } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { phoneSchema } from '../../utils/phone.js';
import { addDays, daysBetween, fmtMin, isDate, localNow, toUtc } from '../../utils/time.js';
import { registerDashboardWidget } from '../analytics/dashboard.js';
import { audit } from '../audit/audit.js';
import { sha256 } from '../auth/tokens.js';
import { sendMail } from '../notifications/mailer.js';
import { loadHours } from '../opening-hours/hours.js';
import { getSettings } from '../settings/settings.js';
import { Customer, upsertCustomer } from '../customers/customer.model.js';

/* ---------- model ---------- */
export const RES_STATUS = ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'SEATED', 'COMPLETED', 'NO_SHOW'] as const;
export type ResStatus = (typeof RES_STATUS)[number];
/** Statuses that hold a table. */
export const ACTIVE: ResStatus[] = ['PENDING', 'CONFIRMED', 'SEATED'];

const reservationSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    contact: {
      name: { type: String, required: true, maxlength: 100 },
      phone: { type: String, required: true, maxlength: 20 },
      email: { type: String, default: '', maxlength: 254 },
    },
    customer: { type: Schema.Types.ObjectId, ref: 'Customer' },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    startMin: { type: Number, required: true, min: 0, max: 1440 },
    endMin: { type: Number, required: true, min: 0, max: 2880 },
    startsAt: { type: Date, required: true },
    partySize: { type: Number, required: true, min: 1, max: 200 },
    requests: { type: String, default: '', maxlength: 500 },
    status: { type: String, enum: RES_STATUS, default: 'PENDING' },
    source: { type: String, enum: ['website', 'staff'], default: 'website' },
    cancelTokenHash: { type: String, select: false },
    staffNote: { type: String, default: '', maxlength: 500 },
    history: [{ status: String, at: Date, by: String, note: String, _id: false }],
  },
  { timestamps: true },
);
reservationSchema.index({ date: 1, startMin: 1 });
reservationSchema.index({ status: 1, startsAt: 1 });
// Duplicate prevention at the database level: same phone, same date and time, while active.
reservationSchema.index(
  { 'contact.phone': 1, date: 1, startMin: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ACTIVE } }, name: 'uniq_active_booking' },
);
export const Reservation = mongoose.model('Reservation', reservationSchema);

/* ---------- availability ---------- */
type Cfg = Awaited<ReturnType<typeof getSettings>>['reservations'];

async function bookedCovers(date: string, excludeId?: Types.ObjectId) {
  return Reservation.find({ date, status: { $in: ACTIVE }, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })
    .select('startMin endMin partySize')
    .lean();
}

/** Every bookable start time on a date with remaining covers. Last seating ends by closing time. */
export async function availability(date: string, party: number, opts: { ignoreLead?: boolean; excludeId?: Types.ObjectId } = {}) {
  const s = await getSettings();
  const cfg = s.reservations as NonNullable<Cfg>;
  const now = localNow(s.timezone);
  const ahead = daysBetween(now.date, date);
  if (ahead < 0 || (!opts.ignoreLead && ahead > cfg.maxDaysAhead)) return { date, slots: [] as { min: number; label: string; left: number }[] };
  const { periodsFor } = await loadHours(date, 0);
  const { periods, special } = periodsFor(date);
  const booked = await bookedCovers(date, opts.excludeId);
  const slots: { min: number; label: string; left: number }[] = [];
  for (const p of periods) {
    for (let m = Math.ceil(p.openMin / cfg.slotMin) * cfg.slotMin; m + cfg.durationMin <= p.closeMin; m += cfg.slotMin) {
      if (!opts.ignoreLead && ahead === 0 && m < now.min + cfg.leadMin) continue;
      const end = m + cfg.durationMin;
      const used = booked.filter((b) => b.startMin < end && b.endMin > m).reduce((n, b) => n + b.partySize, 0);
      const left = cfg.capacityPerSlot - used;
      if (left >= party) slots.push({ min: m, label: fmtMin(m), left });
    }
  }
  return { date, slots, closedLabel: periods.length ? undefined : special?.label || 'Closed' };
}

async function assertBookable(date: string, startMin: number, party: number, opts: { ignoreLead?: boolean; excludeId?: Types.ObjectId } = {}) {
  const s = await getSettings();
  const cfg = s.reservations!;
  if (party > cfg.maxPartySize && !opts.ignoreLead) {
    throw badRequest(`For groups over ${cfg.maxPartySize}, please call us${s.phone ? ` on ${s.phone}` : ''}.`);
  }
  const a = await availability(date, party, opts);
  if (!a.slots.some((x) => x.min === startMin)) throw conflict('Sorry, that time is no longer available. Please pick another.');
  return { s, cfg };
}

const newCode = () => 'R-' + crypto.randomBytes(4).toString('hex').toUpperCase();

function describe(r: { date: string; startMin: number; partySize: number }) {
  const d = new Date(r.date + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return `${d} at ${fmtMin(r.startMin)} for ${r.partySize} ${r.partySize === 1 ? 'person' : 'people'}`;
}

async function notify(r: InstanceType<typeof Reservation>, kind: 'received' | 'confirmed' | 'rejected' | 'cancelled' | 'changed', token?: string) {
  const s = await getSettings();
  const manage = token ? `${env.PUBLIC_SITE_URL}/reservation/${r.code}?t=${token}` : `${env.PUBLIC_SITE_URL}/reservation/${r.code}`;
  const lines: Record<typeof kind, string> = {
    received: `Thanks ${r.contact!.name}. We've received your booking request for ${describe(r)}. We'll confirm it shortly.`,
    confirmed: `Your table is confirmed: ${describe(r)}. See you soon!`,
    rejected: `Sorry ${r.contact!.name}, we can't take your booking for ${describe(r)}. Please call us${s.phone ? ` on ${s.phone}` : ''} to find another time.`,
    cancelled: `Your booking for ${describe(r)} has been cancelled.`,
    changed: `Your booking has been updated: ${describe(r)}.`,
  };
  if (r.contact!.email && s.notifications?.emailCustomers !== false) {
    await sendMail({
      to: r.contact!.email,
      kind: `reservation_${kind}`,
      subject: `${s.name} booking ${r.code}`,
      text: `${lines[kind]}\n\nBooking ${r.code}\n${token || kind !== 'cancelled' ? `View or cancel: ${manage}\n` : ''}\n${s.name}${s.phone ? ` · ${s.phone}` : ''}`,
    });
  }
  if (kind === 'received' && s.email && s.notifications?.emailStaffOnReservation !== false) {
    await sendMail({
      to: s.email,
      kind: 'reservation_new_staff',
      subject: `New booking request ${r.code}`,
      text: `${r.contact!.name} (${r.contact!.phone}) requested ${describe(r)}.${r.requests ? `\nRequests: ${r.requests}` : ''}`,
    });
  }
  emitReservation?.(r);
}

/** Set by the realtime module (Phase 8) to push changes to staff screens. */
export let emitReservation: ((r: unknown) => void) | undefined;
export const setReservationEmitter = (fn: (r: unknown) => void) => (emitReservation = fn);

const publicView = (r: Record<string, any>) => ({
  code: r.code,
  name: r.contact.name,
  date: r.date,
  startMin: r.startMin,
  time: fmtMin(r.startMin),
  partySize: r.partySize,
  requests: r.requests,
  status: r.status,
});

/* ---------- public routes ---------- */
export const reservationsPublicRouter = Router();

reservationsPublicRouter.get(
  '/availability',
  ah(async (req, res) => {
    const s = await getSettings();
    if (!s.reservations?.enabled) throw new HttpError(404, 'RESERVATIONS_OFF', 'Online bookings are not open.');
    const q = parse(z.object({ date: z.string().refine(isDate, 'Use a valid date.'), party: z.coerce.number().int().min(1).max(200) }), req.query);
    res.json(await availability(q.date, q.party));
  }),
);

const bookingBody = z
  .object({
    name: z.string().trim().min(1, 'Enter your name.').max(100),
    phone: phoneSchema,
    email: z.union([z.literal(''), z.string().trim().email('Enter a valid email.').max(254)]).default(''),
    date: z.string().refine(isDate, 'Choose a date.'),
    startMin: z.number().int().min(0).max(1440),
    partySize: z.number().int().min(1).max(200),
    requests: z.string().trim().max(500).default(''),
    website: z.string().max(0).optional(),
  })
  .strict();

reservationsPublicRouter.post(
  '/',
  publicWriteLimiter,
  ah(async (req, res) => {
    const s0 = await getSettings();
    if (!s0.reservations?.enabled) throw new HttpError(404, 'RESERVATIONS_OFF', 'Online bookings are not open.');
    const b = parse(bookingBody, req.body);
    const { s, cfg } = await assertBookable(b.date, b.startMin, b.partySize);
    const dup = await Reservation.exists({ 'contact.phone': b.phone, date: b.date, status: { $in: ACTIVE } });
    if (dup) throw conflict('You already have a booking that day. Call us if you need to change it.');

    const token = crypto.randomBytes(24).toString('base64url');
    const status: ResStatus = cfg.autoConfirm ? 'CONFIRMED' : 'PENDING';
    const customer = await upsertCustomer({ name: b.name, phone: b.phone, email: b.email });
    let r;
    try {
      r = await Reservation.create({
        code: newCode(),
        contact: { name: b.name, phone: b.phone, email: b.email },
        date: b.date,
        startMin: b.startMin,
        endMin: b.startMin + cfg.durationMin,
        startsAt: toUtc(b.date, b.startMin, s.timezone),
        partySize: b.partySize,
        requests: b.requests,
        status,
        cancelTokenHash: sha256(token),
        customer: customer!._id,
        history: [{ status, at: new Date(), by: 'customer' }],
      });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw conflict('You already have a booking at that time.');
      throw e;
    }
    // Optimistic capacity check: if two bookings raced for the last seats, the later one backs out.
    const used = (await bookedCovers(b.date)).filter((x) => x.startMin < r.endMin && x.endMin > r.startMin).reduce((n, x) => n + x.partySize, 0);
    if (used > cfg.capacityPerSlot) {
      await r.deleteOne();
      throw conflict('Sorry, that time just filled up. Please pick another.');
    }
    await Customer.updateOne({ _id: customer!._id }, { $inc: { reservationCount: 1 }, $set: { lastVisitAt: r.startsAt } });
    await notify(r, status === 'CONFIRMED' ? 'confirmed' : 'received', token);
    res.status(201).json({ ...publicView(r.toObject()), token });
  }),
);

async function byCodeAndToken(code: string, token: string) {
  const r = await Reservation.findOne({ code }).select('+cancelTokenHash');
  if (!r || !r.cancelTokenHash || !crypto.timingSafeEqual(Buffer.from(r.cancelTokenHash), Buffer.from(sha256(token)))) throw notFound('Booking not found.');
  return r;
}
const codeParams = z.object({ code: z.string().regex(/^R-[A-F0-9]{8}$/) });
const tokenQ = z.object({ t: z.string().min(20).max(100) });

reservationsPublicRouter.get(
  '/:code',
  ah(async (req, res) => {
    const { code } = parse(codeParams, req.params);
    const { t } = parse(tokenQ, req.query);
    res.json(publicView((await byCodeAndToken(code, t)).toObject()));
  }),
);

reservationsPublicRouter.post(
  '/:code/cancel',
  publicWriteLimiter,
  ah(async (req, res) => {
    const { code } = parse(codeParams, req.params);
    const { t } = parse(tokenQ, req.body);
    const r = await byCodeAndToken(code, t);
    if (!['PENDING', 'CONFIRMED'].includes(r.status)) throw badRequest('This booking can no longer be cancelled online.');
    if (r.startsAt < new Date()) throw badRequest('This booking has already started.');
    r.status = 'CANCELLED';
    r.history.push({ status: 'CANCELLED', at: new Date(), by: 'customer' });
    await r.save();
    await notify(r, 'cancelled');
    res.json(publicView(r.toObject()));
  }),
);

/* ---------- admin routes ---------- */
const TRANSITIONS: Record<ResStatus, ResStatus[]> = {
  PENDING: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['SEATED', 'CANCELLED', 'NO_SHOW', 'COMPLETED'],
  SEATED: ['COMPLETED'],
  REJECTED: [],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export const reservationsAdminRouter = Router();

reservationsAdminRouter.get(
  '/',
  permit('reservations.read'),
  ah(async (req, res) => {
    const q = parse(
      pageQuery.extend({
        limit: z.coerce.number().int().min(1).max(200).default(100),
        date: z.string().refine(isDate).optional(),
        from: z.string().refine(isDate).optional(),
        status: z.enum(RES_STATUS).optional(),
        q: z.string().trim().max(60).optional(),
      }),
      req.query,
    );
    const filter: Record<string, unknown> = {};
    if (q.date) filter.date = q.date;
    else if (q.from) filter.date = { $gte: q.from };
    if (q.status) filter.status = q.status;
    if (q.q) filter.$or = [{ code: q.q.toUpperCase() }, { 'contact.name': new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
    const [items, total] = await Promise.all([
      Reservation.find(filter).sort({ date: 1, startMin: 1 }).skip(skip(q)).limit(q.limit).lean(),
      Reservation.countDocuments(filter),
    ]);
    res.json(paged(items, total, q));
  }),
);

reservationsAdminRouter.get(
  '/availability',
  permit('reservations.read'),
  ah(async (req, res) => {
    const q = parse(z.object({ date: z.string().refine(isDate), party: z.coerce.number().int().min(1).max(200) }), req.query);
    res.json(await availability(q.date, q.party, { ignoreLead: true }));
  }),
);

reservationsAdminRouter.post(
  '/',
  permit('reservations.write'),
  ah(async (req, res) => {
    const b = parse(bookingBody.omit({ website: true }).extend({ staffNote: z.string().trim().max(500).default('') }), req.body);
    const { s, cfg } = await assertBookable(b.date, b.startMin, b.partySize, { ignoreLead: true });
    const r = await Reservation.create({
      code: newCode(),
      contact: { name: b.name, phone: b.phone, email: b.email },
      date: b.date,
      startMin: b.startMin,
      endMin: b.startMin + cfg.durationMin,
      startsAt: toUtc(b.date, b.startMin, s.timezone),
      partySize: b.partySize,
      requests: b.requests,
      staffNote: b.staffNote,
      status: 'CONFIRMED',
      source: 'staff',
      history: [{ status: 'CONFIRMED', at: new Date(), by: req.user!.email }],
    });
    await audit(req, { action: 'reservation.create', entity: 'Reservation', entityId: r._id, after: r });
    await notify(r, 'confirmed');
    res.status(201).json(r);
  }),
);

reservationsAdminRouter.patch(
  '/:id/status',
  permit('reservations.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { status, note } = parse(z.object({ status: z.enum(RES_STATUS), note: z.string().trim().max(300).optional() }).strict(), req.body);
    const r = await Reservation.findById(id);
    if (!r) throw notFound();
    if (!TRANSITIONS[r.status as ResStatus].includes(status)) throw badRequest(`A ${r.status.toLowerCase()} booking can't be marked ${status.toLowerCase()}.`);
    const before = r.status;
    r.status = status;
    r.history.push({ status, at: new Date(), by: req.user!.email, note });
    await r.save();
    await audit(req, { action: `reservation.${status.toLowerCase()}`, entity: 'Reservation', entityId: r._id, before: { status: before }, after: { status } });
    if (status === 'CONFIRMED') await notify(r, 'confirmed');
    if (status === 'REJECTED') await notify(r, 'rejected');
    if (status === 'CANCELLED') await notify(r, 'cancelled');
    if (!['CONFIRMED', 'REJECTED', 'CANCELLED'].includes(status)) emitReservation?.(r);
    res.json(r);
  }),
);

reservationsAdminRouter.patch(
  '/:id',
  permit('reservations.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const b = parsePatch(
      z
        .object({
          date: z.string().refine(isDate),
          startMin: z.number().int().min(0).max(1440),
          partySize: z.number().int().min(1).max(200),
          requests: z.string().trim().max(500),
          staffNote: z.string().trim().max(500),
          name: z.string().trim().min(1).max(100),
          phone: phoneSchema,
          email: z.union([z.literal(''), z.string().trim().email().max(254)]),
        })
        .partial()
        .strict(),
      req.body,
    );
    const r = await Reservation.findById(id);
    if (!r) throw notFound();
    if (!ACTIVE.includes(r.status as ResStatus)) throw badRequest('Only active bookings can be changed.');
    const before = r.toObject();
    const date = b.date ?? r.date;
    const startMin = b.startMin ?? r.startMin;
    const party = b.partySize ?? r.partySize;
    const timeChanged = date !== r.date || startMin !== r.startMin || party !== r.partySize;
    if (timeChanged) {
      const { s, cfg } = await assertBookable(date, startMin, party, { ignoreLead: true, excludeId: r._id });
      r.date = date;
      r.startMin = startMin;
      r.endMin = startMin + cfg.durationMin;
      r.partySize = party;
      r.startsAt = toUtc(date, startMin, s.timezone);
    }
    if (b.requests !== undefined) r.requests = b.requests;
    if (b.staffNote !== undefined) r.staffNote = b.staffNote;
    if (b.name) r.contact!.name = b.name;
    if (b.phone) r.contact!.phone = b.phone;
    if (b.email !== undefined) r.contact!.email = b.email;
    await r.save();
    await audit(req, { action: 'reservation.update', entity: 'Reservation', entityId: r._id, before, after: r });
    if (timeChanged) await notify(r, 'changed');
    res.json(r);
  }),
);

/* ---------- dashboard ---------- */
registerDashboardWidget({
  key: 'reservations',
  permission: 'reservations.read',
  load: async () => {
    const s = await getSettings();
    const today = localNow(s.timezone).date;
    const [todayList, pending] = await Promise.all([
      Reservation.find({ date: today, status: { $in: ['PENDING', 'CONFIRMED', 'SEATED'] } }).sort({ startMin: 1 }).lean(),
      Reservation.countDocuments({ status: 'PENDING', date: { $gte: today } }),
    ]);
    return {
      enabled: !!s.reservations?.enabled,
      today: todayList.length,
      covers: todayList.reduce((n, r) => n + r.partySize, 0),
      pending,
      next: todayList.slice(0, 5).map((r) => ({ code: r.code, name: r.contact!.name, time: fmtMin(r.startMin), partySize: r.partySize, status: r.status })),
      tomorrow: addDays(today, 1),
    };
  },
});
