import { z } from 'zod';
import { badRequest, HttpError } from '../../utils/http.js';
import { phoneSchema } from '../../utils/phone.js';
import { addDays, fmtMin, isDate, localNow, toUtc } from '../../utils/time.js';
import { priceLines } from '../menu/pricing.js';
import { evaluateCoupon } from '../offers/coupon.model.js';
import { loadHours } from '../opening-hours/hours.js';
import { getSettings } from '../settings/settings.js';
import { Order } from './order.models.js';

export const SLOT_DAYS = 7;

export const lineInput = z
  .object({
    itemId: z.string().regex(/^[a-f\d]{24}$/i),
    variationId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    choiceIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(20).default([]),
    qty: z.number().int().min(1).max(50),
    note: z.string().trim().max(200).optional(),
  })
  .strict();

export const checkoutInput = z
  .object({
    lines: z.array(lineInput).min(1, 'Your order is empty.').max(60),
    fulfilment: z.enum(['pickup', 'delivery']),
    slot: z.object({ date: z.string().refine(isDate), min: z.number().int().min(0).max(1440) }).strict(),
    couponCode: z.string().trim().max(30).optional(),
    address: z.object({ street: z.string().trim().min(3, 'Add the street address for your delivery.').max(150), suburb: z.string().trim().min(1).max(60) }).strict().optional(),
    contact: z
      .object({
        name: z.string().trim().min(1, 'Add a name so we know whose order it is.').max(100),
        phone: phoneSchema,
        email: z.union([z.literal(''), z.string().trim().email('Enter a valid email.').max(254)]).default(''),
      })
      .strict()
      .optional(),
    notes: z.string().trim().max(500).default(''),
    paymentMethod: z.enum(['in_store', 'card']).optional(),
  })
  .strict();
export type CheckoutInput = z.infer<typeof checkoutInput>;

/** Pickup or delivery times for the next days: same 15-minute grid and lead time as the original UI. */
export async function orderSlots(fulfilment: 'pickup' | 'delivery') {
  const s = await getSettings();
  const o = s.ordering!;
  const now = localNow(s.timezone);
  const { periodsFor } = await loadHours(now.date, SLOT_DAYS);
  const lead = fulfilment === 'delivery' ? o.deliveryLeadMin : o.pickupLeadMin;
  const days: { date: string; label: string; times: { min: number; label: string }[] }[] = [];
  for (let k = 0; k < SLOT_DAYS; k++) {
    const date = addDays(now.date, k);
    const times: { min: number; label: string }[] = [];
    for (const p of periodsFor(date).periods) {
      const first = k === 0 ? Math.max(p.openMin, Math.ceil((now.min + lead) / o.slotMin) * o.slotMin) : p.openMin;
      for (let m = Math.ceil(first / o.slotMin) * o.slotMin; m <= p.closeMin - o.slotMin; m += o.slotMin) times.push({ min: m, label: fmtMin(m) });
    }
    if (times.length) {
      const label = k === 0 ? 'Today' : k === 1 ? 'Tomorrow' : new Date(date + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' });
      days.push({ date, label, times });
    }
  }
  return days;
}

export interface Quote {
  lines: Awaited<ReturnType<typeof priceLines>>;
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  gstCents: number;
  couponId?: unknown;
  couponCode?: string;
  scheduledFor: Date;
  scheduledLabel: string;
  asap: boolean;
  suburb?: { name: string; postcode: string };
}

/** The only place an order total is calculated. Browser-sent prices are never read. */
export async function quote(input: CheckoutInput): Promise<Quote> {
  const s = await getSettings();
  const o = s.ordering!;
  if (!o.enabled) throw new HttpError(403, 'ORDERING_OFF', 'Online ordering is not open right now.');
  if (input.fulfilment === 'pickup' && !o.pickupEnabled) throw badRequest('Pickup is not available right now.');
  if (input.fulfilment === 'delivery' && !o.deliveryEnabled) throw badRequest('Delivery is not available right now.');

  const days = await orderSlots(input.fulfilment);
  const day = days.find((d) => d.date === input.slot.date);
  if (!day?.times.some((t) => t.min === input.slot.min)) throw badRequest('That time is no longer available. Please choose another.', { fields: { slot: 'Choose another time.' } });

  const lines = await priceLines(input.lines);
  const subtotalCents = lines.reduce((n, l) => n + l.lineTotalCents, 0);

  let deliveryFeeCents = 0;
  let suburb: Quote['suburb'];
  if (input.fulfilment === 'delivery') {
    if (!input.address) throw badRequest('Add the street address for your delivery.', { fields: { 'address.street': 'Required.' } });
    const zone = (o.deliverySuburbs ?? []).find((z: any) => z.name!.toLowerCase() === input.address!.suburb.toLowerCase());
    if (!zone) throw badRequest("Sorry, we don't deliver to that suburb.", { fields: { 'address.suburb': 'Not in our delivery area.' } });
    suburb = { name: zone.name!, postcode: zone.postcode ?? '' };
    if (subtotalCents < (o.deliveryMinCents ?? 0)) {
      throw badRequest(`Delivery orders start at $${((o.deliveryMinCents ?? 0) / 100).toFixed(2)}.`, { fields: { lines: 'Below delivery minimum.' } });
    }
    deliveryFeeCents = zone.feeCents ?? o.deliveryFeeCents ?? 0;
    if (o.freeDeliveryOverCents && subtotalCents >= o.freeDeliveryOverCents) deliveryFeeCents = 0;
  }

  let discountCents = 0;
  let couponId: unknown;
  let couponCode: string | undefined;
  if (input.couponCode) {
    const r = await evaluateCoupon(input.couponCode, subtotalCents, input.contact?.phone, (id, phone) =>
      Order.countDocuments({ coupon: id, 'contact.phone': phone, status: { $nin: ['CANCELLED', 'REFUNDED'] } }),
    );
    discountCents = r.discountCents;
    couponId = r.coupon._id;
    couponCode = r.coupon.code;
  }

  const totalCents = subtotalCents - discountCents + deliveryFeeCents;
  const asap = day === days[0] && day.label === 'Today' && day.times[0]!.min === input.slot.min;
  return {
    lines,
    subtotalCents,
    discountCents,
    deliveryFeeCents,
    totalCents,
    gstCents: Math.round(totalCents / 11),
    couponId,
    couponCode,
    scheduledFor: toUtc(input.slot.date, input.slot.min, s.timezone),
    // Absolute wording so emails and the tracking page stay correct on later days.
    scheduledLabel: `${new Date(input.slot.date + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })} at ${fmtMin(input.slot.min)}`,
    asap,
    suburb,
  };
}
