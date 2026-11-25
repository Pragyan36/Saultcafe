import { logger } from '../../config/logger.js';
import { releaseCoupon } from '../offers/coupon.model.js';
import { Order, Payment } from './order.models.js';
import { cancelPaymentIntent } from './payments.js';

/**
 * Card checkouts that were started but never paid are cancelled after `maxAgeMin`, so they don't
 * hold coupon uses or clutter reports. The customer never saw them as placed.
 */
export async function expireUnpaidCardOrders(maxAgeMin = 60) {
  const cutoff = new Date(Date.now() - maxAgeMin * 60_000);
  const stale = await Order.find({ paymentStatus: 'awaiting_payment', status: 'PENDING', createdAt: { $lt: cutoff } }).limit(200);
  for (const o of stale) {
    o.status = 'CANCELLED';
    o.paymentStatus = 'failed';
    o.statusHistory.push({ status: 'CANCELLED', at: new Date(), by: 'system', note: 'Card payment not completed' });
    await o.save();
    if (o.coupon) await releaseCoupon(o.coupon);
    const p = await Payment.findOneAndUpdate({ _id: o.payment, status: 'pending' }, { status: 'failed' });
    if (p?.provider === 'stripe' && p.providerRef) await cancelPaymentIntent(p.providerRef);
  }
  if (stale.length) logger.info({ count: stale.length }, 'expired unpaid card checkouts');
  return stale.length;
}

export function startOrderCleanup(everyMin = 10) {
  const t = setInterval(() => void expireUnpaidCardOrders().catch((err) => logger.error({ err }, 'order cleanup failed')), everyMin * 60_000);
  t.unref();
  return t;
}
