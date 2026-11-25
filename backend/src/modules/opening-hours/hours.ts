import { Router } from 'express';
import mongoose, { Schema } from 'mongoose';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse, parsePatch } from '../../middleware/validate.js';
import { ah, badRequest, notFound } from '../../utils/http.js';
import { idParams } from '../../utils/objectId.js';
import { addDays, dayOfWeek, isDate, localNow } from '../../utils/time.js';
import { audit } from '../audit/audit.js';
import { getSettings } from '../settings/settings.js';

/* ---------- models ---------- */
const periodSchema = new Schema(
  {
    openMin: { type: Number, required: true, min: 0, max: 1440 },
    closeMin: { type: Number, required: true, min: 0, max: 1440 },
  },
  { _id: false },
);
const hoursSchema = new Schema(
  {
    day: { type: Number, required: true, unique: true, min: 0, max: 6 },
    closed: { type: Boolean, default: false },
    periods: { type: [periodSchema], default: [] },
  },
  { timestamps: true },
);
export const OpeningHours = mongoose.model('OpeningHours', hoursSchema);

const specialSchema = new Schema(
  {
    date: { type: String, required: true, unique: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    label: { type: String, default: '', maxlength: 80 },
    closed: { type: Boolean, default: false },
    periods: { type: [periodSchema], default: [] },
  },
  { timestamps: true },
);
export const SpecialOpeningHours = mongoose.model('SpecialOpeningHours', specialSchema);

export type Period = { openMin: number; closeMin: number };

/* ---------- seed: the hours in original-ui/index.html ---------- */
export async function seedHours() {
  if (await OpeningHours.exists({})) return { created: false };
  // [day, open, close] — Sun 8–4, Mon closed, Tue–Fri 7–4, Sat 7:30–4
  const H: [number, number | null, number | null][] = [
    [0, 480, 960],
    [1, null, null],
    [2, 420, 960],
    [3, 420, 960],
    [4, 420, 960],
    [5, 420, 960],
    [6, 450, 960],
  ];
  await OpeningHours.insertMany(
    H.map(([day, o, c]) => ({ day, closed: o === null, periods: o === null ? [] : [{ openMin: o, closeMin: c! }] })),
  );
  return { created: true };
}

/* ---------- service ---------- */
export async function loadHours(from: string, days: number) {
  const weekly = await OpeningHours.find().lean();
  const byDay = new Map(weekly.map((w) => [w.day, w]));
  const to = addDays(from, days);
  const specials = await SpecialOpeningHours.find({ date: { $gte: from, $lte: to } }).lean();
  const byDate = new Map(specials.map((s) => [s.date, s]));
  /** Open periods for a local date: a special day wins over the weekly pattern. */
  const periodsFor = (date: string): { periods: Period[]; special?: { label: string } } => {
    const sp = byDate.get(date);
    if (sp) return { periods: sp.closed ? [] : sp.periods, special: { label: sp.label } };
    const w = byDay.get(dayOfWeek(date));
    return { periods: !w || w.closed ? [] : w.periods };
  };
  return { weekly, specials, periodsFor };
}

export async function openStatus(at = new Date()) {
  const s = await getSettings();
  const now = localNow(s.timezone, at);
  const { periodsFor } = await loadHours(now.date, 14);
  const today = periodsFor(now.date).periods;
  const current = today.find((p) => now.min >= p.openMin && now.min < p.closeMin);
  if (current) return { open: true, closesAt: current.closeMin, now };
  for (let k = 0; k < 14; k++) {
    const date = addDays(now.date, k);
    const next = periodsFor(date).periods.filter((p) => k > 0 || p.openMin > now.min).sort((a, b) => a.openMin - b.openMin)[0];
    if (next) return { open: false, nextOpen: { date, inDays: k, openMin: next.openMin }, now };
  }
  return { open: false, nextOpen: null, now };
}

/* ---------- validation ---------- */
const periods = z
  .array(z.object({ openMin: z.number().int().min(0).max(1440), closeMin: z.number().int().min(0).max(1440) }).strict())
  .max(4)
  .superRefine((ps, ctx) => {
    const sorted = [...ps].sort((a, b) => a.openMin - b.openMin);
    sorted.forEach((p, i) => {
      if (p.closeMin <= p.openMin) ctx.addIssue({ code: 'custom', message: 'Closing time must be after opening time.' });
      if (i && p.openMin < sorted[i - 1]!.closeMin) ctx.addIssue({ code: 'custom', message: 'Opening periods overlap.' });
    });
  });

/* ---------- routes ---------- */
export const hoursPublicRouter = Router();
hoursPublicRouter.get(
  '/',
  ah(async (_req, res) => {
    const s = await getSettings();
    const now = localNow(s.timezone);
    const { weekly, specials } = await loadHours(now.date, 60);
    res.set('Cache-Control', 'public, max-age=30');
    res.json({
      timezone: s.timezone,
      weekly: [0, 1, 2, 3, 4, 5, 6].map((d) => {
        const w = weekly.find((x) => x.day === d);
        return { day: d, closed: !w || w.closed, periods: w?.periods ?? [] };
      }),
      specials: specials.sort((a, b) => a.date.localeCompare(b.date)).map((x) => ({ date: x.date, label: x.label, closed: x.closed, periods: x.periods })),
      status: await openStatus(),
    });
  }),
);

export const hoursAdminRouter = Router();
hoursAdminRouter.get(
  '/',
  permit('settings.read'),
  ah(async (_req, res) => {
    const weekly = await OpeningHours.find().sort({ day: 1 }).lean();
    const today = localNow((await getSettings()).timezone).date;
    const specials = await SpecialOpeningHours.find({ date: { $gte: addDays(today, -7) } }).sort({ date: 1 }).lean();
    res.json({ weekly, specials });
  }),
);

hoursAdminRouter.put(
  '/weekly',
  permit('settings.write'),
  ah(async (req, res) => {
    const body = parse(
      z.array(z.object({ day: z.number().int().min(0).max(6), closed: z.boolean(), periods }).strict()).length(7),
      req.body,
    );
    if (new Set(body.map((d) => d.day)).size !== 7) throw badRequest('Give hours for each day once.');
    for (const d of body) if (!d.closed && !d.periods.length) throw badRequest('Add opening hours or mark the day closed.');
    const before = await OpeningHours.find().lean();
    await OpeningHours.bulkWrite(
      body.map((d) => ({ updateOne: { filter: { day: d.day }, update: { closed: d.closed, periods: d.closed ? [] : d.periods }, upsert: true } })),
    );
    await audit(req, { action: 'hours.update', entity: 'OpeningHours', before, after: body });
    res.json(await OpeningHours.find().sort({ day: 1 }).lean());
  }),
);

const specialBody = z
  .object({ date: z.string().refine(isDate, 'Use a valid date.'), label: z.string().trim().max(80).default(''), closed: z.boolean(), periods: periods.default([]) })
  .strict()
  .refine((v) => v.closed || v.periods.length > 0, { path: ['periods'], message: 'Add opening hours or mark the day closed.' });

hoursAdminRouter.post(
  '/special',
  permit('settings.write'),
  ah(async (req, res) => {
    const body = parse(specialBody, req.body);
    const sp = await SpecialOpeningHours.create({ ...body, periods: body.closed ? [] : body.periods });
    await audit(req, { action: 'special_hours.create', entity: 'SpecialOpeningHours', entityId: sp._id, after: sp });
    res.status(201).json(sp);
  }),
);

hoursAdminRouter.patch(
  '/special/:id',
  permit('settings.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parsePatch(z.object({ label: z.string().trim().max(80), closed: z.boolean(), periods }).partial().strict(), req.body);
    const sp = await SpecialOpeningHours.findById(id);
    if (!sp) throw notFound();
    const before = sp.toObject();
    sp.set(body);
    if (sp.closed) sp.set('periods', []);
    if (!sp.closed && !sp.periods.length) throw badRequest('Add opening hours or mark the day closed.');
    await sp.save();
    await audit(req, { action: 'special_hours.update', entity: 'SpecialOpeningHours', entityId: sp._id, before, after: sp });
    res.json(sp);
  }),
);

hoursAdminRouter.delete(
  '/special/:id',
  permit('settings.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const sp = await SpecialOpeningHours.findByIdAndDelete(id);
    if (!sp) throw notFound();
    await audit(req, { action: 'special_hours.delete', entity: 'SpecialOpeningHours', entityId: sp._id, before: sp });
    res.status(204).end();
  }),
);
