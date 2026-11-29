import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { permit } from '../../middleware/auth.js';
import { publicWriteLimiter } from '../../middleware/rateLimit.js';
import { parse } from '../../middleware/validate.js';
import { ah, badRequest, notFound } from '../../utils/http.js';
import { idParams } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { addDays, isDate, localNow, toUtc } from '../../utils/time.js';
import { registerDashboardWidget } from '../analytics/dashboard.js';
import { audit } from '../audit/audit.js';
import { sha256 } from '../auth/tokens.js';
import { Customer, nextSeq, upsertCustomer } from '../customers/customer.model.js';
import { sendMail } from '../notifications/mailer.js';
import { redeemCoupon, releaseCoupon } from '../offers/coupon.model.js';
import { getSettings } from '../settings/settings.js';
import { checkoutInput, orderSlots, quote } from './checkout.js';
import { ORDER_STATUS, Order, Payment, type OrderDoc, type OrderStatus } from './order.models.js';
import { createPaymentIntent, refundPayment, setOnPaid, stripeReady } from './payments.js';

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Realtime hook, set by the notifications module. */
let emitOrder: ((o: OrderDoc, event: string) => void) | undefined;
export const setOrderEmitter = (fn: typeof emitOrder) => (emitOrder = fn);

function trackUrl(o: { publicId: string }, token: string) {
  return `${env.PUBLIC_SITE_URL}/order/${o.publicId}?t=${token}`;
}

async function announce(o: OrderDoc, token?: string) {
  const s = await getSettings();
  const lines = o.items.map((i: any) => `${i.qty} × ${i.name}${i.variation?.name ? ` (${i.variation.name})` : ''}${i.options.length ? ` [${i.options.map((x: any) => x.name).join(', ')}]` : ''} — ${money(i.lineTotalCents)}`).join('\n');
  const where = o.fulfilment === 'delivery' ? `Delivery to ${o.address?.street}, ${o.address?.suburb}` : `Pickup from ${s.address?.line1}, ${s.address?.suburb}`;
  const n = s.notifications;
  if (o.contact!.email && n?.emailCustomers !== false) {
    await sendMail({
      to: o.contact!.email,
      kind: 'order_confirmation',
      subject: `${s.name} order ${o.number}`,
      text: `Thanks ${o.contact!.name}! We've got your order.\n\n${lines}\n\nTotal ${money(o.totalCents)} (GST incl. ${money(o.gstCents)})\n${where}, ${o.scheduledLabel}.\n${o.paymentMethod === 'in_store' ? 'Pay at the counter when you collect.' : 'Paid by card.'}\n${token ? `\nTrack your order: ${trackUrl(o, token)}\n` : ''}\n${s.name}${s.phone ? ` · ${s.phone}` : ''}`,
    });
  }
  if (s.email && n?.emailStaffOnOrder !== false) {
    await sendMail({ to: s.email, kind: 'order_new_staff', subject: `New order ${o.number} · ${money(o.totalCents)}`, text: `${o.contact!.name} (${o.contact!.phone})\n${where}, ${o.scheduledLabel}\n\n${lines}\n${o.notes ? `\nNotes: ${o.notes}` : ''}` });
  }
  emitOrder?.(o, 'created');
}

async function countForCustomer(o: OrderDoc) {
  if (o.customer) await Customer.updateOne({ _id: o.customer }, { $inc: { orderCount: 1, totalSpentCents: o.totalCents }, $set: { lastOrderAt: new Date() } });
}

setOnPaid(async (orderId) => {
  const o = await Order.findById(orderId);
  if (!o) return;
  await countForCustomer(o);
  await announce(o);
});

const publicView = (o: Record<string, any>) => ({
  number: o.number,
  publicId: o.publicId,
  status: o.status,
  statusHistory: (o.statusHistory ?? []).map((h: any) => ({ status: h.status, at: h.at })),
  fulfilment: o.fulfilment,
  address: o.address,
  scheduledLabel: o.scheduledLabel,
  scheduledFor: o.scheduledFor,
  name: o.contact.name,
  items: o.items.map((i: any) => ({ name: i.name, qty: i.qty, variation: i.variation?.name, options: i.options.map((x: any) => x.name), lineTotalCents: i.lineTotalCents })),
  subtotalCents: o.subtotalCents,
  discountCents: o.discountCents,
  couponCode: o.couponCode,
  deliveryFeeCents: o.deliveryFeeCents,
  totalCents: o.totalCents,
  gstCents: o.gstCents,
  paymentMethod: o.paymentMethod,
  paymentStatus: o.paymentStatus,
  createdAt: o.createdAt,
});

/* ================= public ================= */
export const ordersPublicRouter = Router();

ordersPublicRouter.get(
  '/slots',
  ah(async (req, res) => {
    const { fulfilment } = parse(z.object({ fulfilment: z.enum(['pickup', 'delivery']).default('pickup') }), req.query);
    res.json({ days: await orderSlots(fulfilment), card: stripeReady(), publishableKey: stripeReady() ? env.STRIPE_PUBLISHABLE_KEY : null });
  }),
);

ordersPublicRouter.post(
  '/quote',
  ah(async (req, res) => {
    const body = parse(checkoutInput, req.body);
    const q = await quote(body);
    res.json({
      lines: q.lines.map((l) => ({ name: l.name, qty: l.qty, unitPriceCents: l.unitPriceCents, lineTotalCents: l.lineTotalCents, variation: l.variation?.name, options: l.options.map((o) => o.name) })),
      subtotalCents: q.subtotalCents,
      discountCents: q.discountCents,
      couponCode: q.couponCode,
      deliveryFeeCents: q.deliveryFeeCents,
      totalCents: q.totalCents,
      gstCents: q.gstCents,
      scheduledLabel: q.scheduledLabel,
    });
  }),
);

ordersPublicRouter.post(
  '/',
  publicWriteLimiter,
  ah(async (req, res) => {
    const body = parse(checkoutInput.extend({ website: z.string().max(0).optional() }), req.body);
    if (!body.contact) throw badRequest('Add your name and mobile number.', { fields: { 'contact.name': 'Required.' } });
    const method = body.paymentMethod ?? 'in_store';
    const s = await getSettings();
    if (method === 'in_store' && (!s.ordering?.payAtPickup || body.fulfilment === 'delivery')) throw badRequest('Please pay by card for this order.');
    if (method === 'card' && !stripeReady()) throw badRequest('Card payment is not available. Choose pay at pickup.');

    const q = await quote(body);
    if (q.couponId) await redeemCoupon(q.couponId);
    const customer = await upsertCustomer(body.contact);
    const token = crypto.randomBytes(24).toString('base64url');
    let o: OrderDoc;
    try {
      o = await Order.create({
        number: 'S-' + String(await nextSeq('order')).padStart(6, '0'),
        publicId: crypto.randomBytes(12).toString('base64url'),
        trackingTokenHash: sha256(token),
        customer: customer!._id,
        contact: body.contact,
        fulfilment: body.fulfilment,
        address: body.fulfilment === 'delivery' ? { street: body.address!.street, suburb: q.suburb!.name, postcode: q.suburb!.postcode } : undefined,
        scheduledFor: q.scheduledFor,
        scheduledLabel: q.scheduledLabel,
        asap: q.asap,
        items: q.lines,
        subtotalCents: q.subtotalCents,
        discountCents: q.discountCents,
        deliveryFeeCents: q.deliveryFeeCents,
        totalCents: q.totalCents,
        gstCents: q.gstCents,
        coupon: q.couponId,
        couponCode: q.couponCode,
        notes: body.notes,
        paymentMethod: method,
        paymentStatus: method === 'card' ? 'awaiting_payment' : 'unpaid',
        statusHistory: [{ status: 'PENDING', at: new Date(), by: 'customer' }],
      });
    } catch (e) {
      if (q.couponId) await releaseCoupon(q.couponId);
      throw e;
    }

    let clientSecret: string | undefined;
    if (method === 'card') {
      const pi = await createPaymentIntent(String(o._id), o.number, o.totalCents, s.currency ?? 'AUD');
      const p = await Payment.create({ order: o._id, provider: 'stripe', providerRef: pi.id, amountCents: o.totalCents, currency: s.currency ?? 'AUD' });
      o.payment = p._id;
      await o.save();
      clientSecret = pi.client_secret ?? undefined;
      // Staff are told once the webhook confirms payment.
    } else {
      const p = await Payment.create({ order: o._id, provider: 'in_store', amountCents: o.totalCents, currency: s.currency ?? 'AUD' });
      o.payment = p._id;
      await o.save();
      await countForCustomer(o);
      await announce(o, token);
    }
    res.status(201).json({ ...publicView(o.toObject()), token, clientSecret });
  }),
);

ordersPublicRouter.get(
  '/track/:publicId',
  ah(async (req, res) => {
    const { publicId } = parse(z.object({ publicId: z.string().regex(/^[\w-]{16}$/) }), req.params);
    const { t } = parse(z.object({ t: z.string().min(20).max(100) }), req.query);
    const o = await Order.findOne({ publicId }).select('+trackingTokenHash').lean();
    if (!o || !crypto.timingSafeEqual(Buffer.from(o.trackingTokenHash), Buffer.from(sha256(t)))) throw notFound('Order not found.');
    const s = await getSettings();
    res.json({ ...publicView(o), pickupAddress: o.fulfilment === 'pickup' ? `${s.address?.line1}, ${s.address?.suburb}` : undefined, phone: s.phone });
  }),
);

/* ================= admin ================= */
const FLOW: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['COMPLETED', 'OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['COMPLETED'],
  COMPLETED: ['REFUNDED'],
  CANCELLED: ['REFUNDED'],
  REFUNDED: [],
};

export const ordersAdminRouter = Router();

ordersAdminRouter.get(
  '/',
  permit('orders.read'),
  ah(async (req, res) => {
    const q = parse(
      pageQuery.extend({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        status: z.string().optional(),
        active: z.enum(['true']).optional(),
        date: z.string().refine(isDate).optional(),
        q: z.string().trim().max(60).optional(),
      }),
      req.query,
    );
    const filter: Record<string, unknown> = {};
    if (q.active) filter.status = { $in: ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'] };
    else if (q.status) {
      const list = q.status.split(',').filter((x): x is OrderStatus => (ORDER_STATUS as readonly string[]).includes(x));
      if (list.length) filter.status = { $in: list };
    }
    // Card orders appear once paid (or if payment failed so staff can follow up).
    filter.paymentStatus = { $ne: 'awaiting_payment' };
    if (q.date) {
      const tz = (await getSettings()).timezone;
      filter.createdAt = { $gte: toUtc(q.date, 0, tz), $lt: toUtc(q.date, 1440, tz) };
    }
    if (q.q) filter.$or = [{ number: q.q.toUpperCase() }, { 'contact.name': new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
    const [items, total] = await Promise.all([
      Order.find(filter).sort(q.active ? { scheduledFor: 1 } : { createdAt: -1 }).skip(skip(q)).limit(q.limit).lean(),
      Order.countDocuments(filter),
    ]);
    res.json(paged(items, total, q));
  }),
);

ordersAdminRouter.get(
  '/:id',
  permit('orders.read'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const o = await Order.findById(id).populate('payment').lean();
    if (!o) throw notFound();
    res.json(o);
  }),
);

ordersAdminRouter.patch(
  '/:id/status',
  permit('orders.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { status, note } = parse(z.object({ status: z.enum(ORDER_STATUS), note: z.string().trim().max(300).optional() }).strict(), req.body);
    if (status === 'REFUNDED') throw badRequest('Use refund to refund an order.');
    const o = await Order.findById(id);
    if (!o) throw notFound();
    if (!FLOW[o.status as OrderStatus].includes(status)) throw badRequest(`Can't move an order from ${o.status} to ${status}.`);
    if (status === 'OUT_FOR_DELIVERY' && o.fulfilment !== 'delivery') throw badRequest('Only delivery orders go out for delivery.');
    if (status === 'CANCELLED' && o.paymentStatus === 'paid' && !req.user!.permissions.has('orders.refund')) {
      throw badRequest('This order is paid. Ask a manager to cancel and refund it.');
    }
    const before = o.status;
    o.status = status;
    o.statusHistory.push({ status, at: new Date(), by: req.user!.email, note });
    await o.save();
    if (status === 'CANCELLED' && o.coupon) await releaseCoupon(o.coupon);
    await audit(req, { action: `order.${status.toLowerCase()}`, entity: 'Order', entityId: o._id, before: { status: before }, after: { status } });
    if (o.contact!.email && ['READY', 'CANCELLED', 'OUT_FOR_DELIVERY'].includes(status)) {
      const s = await getSettings();
      const msg: Record<string, string> = {
        READY: o.fulfilment === 'pickup' ? `Your order ${o.number} is ready to collect from ${s.address?.line1}.` : `Your order ${o.number} is ready.`,
        OUT_FOR_DELIVERY: `Your order ${o.number} is on its way.`,
        CANCELLED: `Your order ${o.number} has been cancelled.${o.paymentStatus === 'paid' ? ' Any payment will be refunded.' : ''} Questions? Call ${s.phone}.`,
      };
      await sendMail({ to: o.contact!.email, kind: `order_${status.toLowerCase()}`, subject: `${s.name} order ${o.number}`, text: msg[status]! });
    }
    emitOrder?.(o, 'status');
    res.json(o);
  }),
);

ordersAdminRouter.post(
  '/:id/refund',
  permit('orders.refund'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { amountCents, reason } = parse(z.object({ amountCents: z.number().int().min(1).optional(), reason: z.string().trim().max(300).default('') }).strict(), req.body);
    const o = await Order.findById(id);
    if (!o) throw notFound();
    if (!['COMPLETED', 'CANCELLED'].includes(o.status)) throw badRequest('Cancel or complete the order before refunding.');
    if (o.paymentStatus !== 'paid') throw badRequest('Only paid orders can be refunded.');
    if (amountCents && amountCents > o.totalCents) throw badRequest('Refund is more than the order total.');
    const p = await refundPayment(o.payment, amountCents);
    const full = !amountCents || amountCents >= o.totalCents || (p && p.refundedCents >= p.amountCents);
    if (full) {
      o.status = 'REFUNDED';
      o.paymentStatus = 'refunded';
    }
    o.statusHistory.push({ status: full ? 'REFUNDED' : o.status, at: new Date(), by: req.user!.email, note: `Refund ${money(amountCents ?? o.totalCents)}${reason ? `: ${reason}` : ''}` });
    await o.save();
    await audit(req, { action: 'order.refund', entity: 'Order', entityId: o._id, after: { amountCents: amountCents ?? o.totalCents, reason } });
    emitOrder?.(o, 'status');
    res.json(o);
  }),
);

/* "Mark paid" for pay-at-pickup orders once the customer pays at the counter. */
ordersAdminRouter.post(
  '/:id/mark-paid',
  permit('orders.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const o = await Order.findById(id);
    if (!o) throw notFound();
    if (o.paymentMethod !== 'in_store' || o.paymentStatus !== 'unpaid') throw badRequest('Only unpaid pay-at-pickup orders can be marked paid.');
    o.paymentStatus = 'paid';
    await o.save();
    await Payment.updateOne({ _id: o.payment }, { status: 'paid' });
    await audit(req, { action: 'order.mark_paid', entity: 'Order', entityId: o._id });
    emitOrder?.(o, 'status');
    res.json(o);
  }),
);

/* ================= dashboard ================= */
registerDashboardWidget({
  key: 'orders',
  permission: 'orders.read',
  load: async () => {
    const s = await getSettings();
    const today = localNow(s.timezone).date;
    // "Today" means the café's day (restaurant time zone), same as analytics.
    const from = toUtc(today, 0, s.timezone);
    const weekFrom = toUtc(addDays(today, -6), 0, s.timezone);
    const sale = { status: { $nin: ['CANCELLED', 'REFUNDED'] }, paymentStatus: { $nin: ['awaiting_payment', 'failed'] } };
    const [active, week] = await Promise.all([
      Order.countDocuments({ status: { $in: ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'] }, paymentStatus: { $ne: 'awaiting_payment' } }),
      Order.find({ createdAt: { $gte: weekFrom }, ...sale }).select('totalCents createdAt').lean(),
    ]);
    const todays = week.filter((o) => o.createdAt >= from);
    return {
      enabled: !!s.ordering?.enabled,
      active,
      date: today,
      today: todays.length,
      salesTodayCents: todays.reduce((n, o) => n + o.totalCents, 0),
      week: week.length,
      salesWeekCents: week.reduce((n, o) => n + o.totalCents, 0),
      newPending: await Order.countDocuments({ status: 'PENDING', paymentStatus: { $ne: 'awaiting_payment' } }),
    };
  },
});
