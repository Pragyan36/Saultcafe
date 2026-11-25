import { Router } from 'express';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { ah, badRequest } from '../../utils/http.js';
import { addDays, daysBetween, isDate, localNow, toUtc } from '../../utils/time.js';
import { Order } from '../orders/order.models.js';
import { Reservation } from '../reservations/reservations.js';
import { getSettings } from '../settings/settings.js';

/** Counted as a sale: not cancelled/refunded and not an abandoned card checkout. */
const SALE = { status: { $nin: ['CANCELLED', 'REFUNDED'] }, paymentStatus: { $nin: ['awaiting_payment', 'failed'] } };

export const analyticsRouter = Router();

analyticsRouter.get(
  '/sales',
  permit('analytics.read'),
  ah(async (req, res) => {
    const s = await getSettings();
    const tz = s.timezone;
    const today = localNow(tz).date;
    const q = parse(
      z.object({
        from: z.string().refine(isDate).default(addDays(today, -29)),
        to: z.string().refine(isDate).default(today),
        group: z.enum(['day', 'week', 'month']).default('day'),
      }),
      req.query,
    );
    if (q.from > q.to) throw badRequest('Start date must be before end date.');
    if (daysBetween(q.from, q.to) > 400) throw badRequest('Choose a range of about a year or less.');
    const match = { ...SALE, createdAt: { $gte: toUtc(q.from, 0, tz), $lt: toUtc(addDays(q.to, 1), 0, tz) } };
    const fmt = { day: '%Y-%m-%d', week: '%G-W%V', month: '%Y-%m' }[q.group];

    const [series, totals, byFulfilment, byPayment, topItems, byHour, coupons, statuses, reservations] = await Promise.all([
      Order.aggregate([
        { $match: match },
        { $group: { _id: { $dateToString: { format: fmt, date: '$createdAt', timezone: tz } }, orders: { $sum: 1 }, revenueCents: { $sum: '$totalCents' } } },
        { $sort: { _id: 1 } },
      ]),
      Order.aggregate([
        { $match: match },
        {
          $group: {
            _id: null,
            orders: { $sum: 1 },
            revenueCents: { $sum: '$totalCents' },
            gstCents: { $sum: '$gstCents' },
            discountCents: { $sum: '$discountCents' },
            deliveryFeeCents: { $sum: '$deliveryFeeCents' },
            customers: { $addToSet: '$customer' },
          },
        },
        { $project: { _id: 0, orders: 1, revenueCents: 1, gstCents: 1, discountCents: 1, deliveryFeeCents: 1, customers: { $size: '$customers' } } },
      ]),
      Order.aggregate([{ $match: match }, { $group: { _id: '$fulfilment', orders: { $sum: 1 }, revenueCents: { $sum: '$totalCents' } } }]),
      Order.aggregate([{ $match: match }, { $group: { _id: '$paymentMethod', orders: { $sum: 1 }, revenueCents: { $sum: '$totalCents' } } }]),
      Order.aggregate([
        { $match: match },
        { $unwind: '$items' },
        { $group: { _id: '$items.name', qty: { $sum: '$items.qty' }, revenueCents: { $sum: '$items.lineTotalCents' } } },
        { $sort: { qty: -1, revenueCents: -1 } },
        { $limit: 15 },
      ]),
      Order.aggregate([
        { $match: match },
        { $group: { _id: { $hour: { date: '$createdAt', timezone: tz } }, orders: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Order.aggregate([
        { $match: { ...match, couponCode: { $ne: null } } },
        { $group: { _id: '$couponCode', orders: { $sum: 1 }, discountCents: { $sum: '$discountCents' }, revenueCents: { $sum: '$totalCents' } } },
        { $sort: { orders: -1 } },
      ]),
      Order.aggregate([
        { $match: { createdAt: match.createdAt, paymentStatus: { $ne: 'awaiting_payment' } } },
        { $group: { _id: '$status', n: { $sum: 1 } } },
      ]),
      Reservation.aggregate([
        { $match: { date: { $gte: q.from, $lte: q.to } } },
        { $group: { _id: '$status', bookings: { $sum: 1 }, covers: { $sum: '$partySize' } } },
      ]),
    ]);

    const t = totals[0] ?? { orders: 0, revenueCents: 0, gstCents: 0, discountCents: 0, deliveryFeeCents: 0, customers: 0 };
    res.json({
      range: q,
      timezone: tz,
      totals: { ...t, averageOrderCents: t.orders ? Math.round(t.revenueCents / t.orders) : 0 },
      series: series.map((x) => ({ period: x._id, orders: x.orders, revenueCents: x.revenueCents })),
      byFulfilment: Object.fromEntries(byFulfilment.map((x) => [x._id, { orders: x.orders, revenueCents: x.revenueCents }])),
      byPayment: Object.fromEntries(byPayment.map((x) => [x._id, { orders: x.orders, revenueCents: x.revenueCents }])),
      topItems: topItems.map((x) => ({ name: x._id, qty: x.qty, revenueCents: x.revenueCents })),
      byHour: byHour.map((x) => ({ hour: x._id, orders: x.orders })),
      coupons: coupons.map((x) => ({ code: x._id, orders: x.orders, discountCents: x.discountCents, revenueCents: x.revenueCents })),
      statuses: Object.fromEntries(statuses.map((x) => [x._id, x.n])),
      reservations: Object.fromEntries(reservations.map((x) => [x._id, { bookings: x.bookings, covers: x.covers }])),
    });
  }),
);
