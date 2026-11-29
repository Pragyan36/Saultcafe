import { Router, type Request } from 'express';
import Stripe from 'stripe';
import { env, features } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { ah, HttpError } from '../../utils/http.js';
import { Order, Payment } from './order.models.js';

/**
 * Stripe is used only when STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PUBLISHABLE_KEY are set.
 * Orders are marked paid ONLY from a signature-verified webhook, never from the browser.
 *
 * Practices followed: PaymentIntents + Payment Element with automatic payment methods, amount set
 * server-side, idempotency keys on every write, raw-body signature verification, idempotent event
 * handling, amount/currency re-check, refunds synced from the Dashboard (charge.refunded),
 * abandoned intents cancelled, and late payments on cancelled orders refunded automatically.
 */
type StripeLike = Pick<Stripe, 'paymentIntents' | 'refunds'>;
let client: StripeLike | null = features.stripe ? new Stripe(env.STRIPE_SECRET_KEY!, { maxNetworkRetries: 2, appInfo: { name: 'sault-cafe' } }) : null;
/** Tests swap in a fake that never touches the network. */
export const setStripeClient = (c: StripeLike | null) => (client = c);
export const stripeReady = () => !!client && features.stripe;
export const stripeMode = () => (!features.stripe ? 'off' : env.STRIPE_SECRET_KEY!.startsWith('sk_live_') ? 'live' : 'test');

export async function createPaymentIntent(orderId: string, number: string, amountCents: number, currency: string) {
  if (!client) throw new HttpError(400, 'PAYMENTS_OFF', 'Card payment is not available. Choose pay at pickup.');
  const pi = await client.paymentIntents.create(
    {
      amount: amountCents,
      currency: currency.toLowerCase(),
      automatic_payment_methods: { enabled: true },
      metadata: { orderId, number },
      description: `Order ${number}`,
    },
    { idempotencyKey: `order-${orderId}` },
  );
  return pi;
}

/** Cancel an unpaid intent so it can no longer be charged (used when an abandoned checkout expires). */
export async function cancelPaymentIntent(providerRef: string) {
  if (!client) return;
  try {
    await client.paymentIntents.cancel(providerRef, undefined, { idempotencyKey: `cancel-${providerRef}` });
  } catch (err) {
    // Already succeeded/canceled: nothing to do; the webhook handles a late success.
    logger.warn({ err, pi: providerRef }, 'could not cancel payment intent');
  }
}

export async function refundPayment(paymentId: unknown, amountCents?: number) {
  const p = await Payment.findById(paymentId);
  if (!p) return null;
  const amount = amountCents ?? p.amountCents - p.refundedCents;
  if (p.provider === 'stripe') {
    if (!client) throw new HttpError(400, 'PAYMENTS_OFF', 'Stripe is not configured, so this card payment must be refunded in the Stripe dashboard.');
    await client.refunds.create(
      { payment_intent: p.providerRef!, ...(amountCents ? { amount: amountCents } : {}) },
      { idempotencyKey: `refund-${p._id}-${p.refundedCents}-${amount}` },
    );
  }
  p.refundedCents += amount;
  p.status = p.refundedCents >= p.amountCents ? 'refunded' : 'partially_refunded';
  await p.save();
  return p;
}

/** Hook used by orders.ts to react to payment results (emails, kitchen alerts). */
let onPaid: ((orderId: string) => Promise<void>) | null = null;
export const setOnPaid = (fn: (orderId: string) => Promise<void>) => (onPaid = fn);

async function handlePaymentIntent(event: Stripe.Event) {
  const pi = event.data.object as Stripe.PaymentIntent;
  const payment = await Payment.findOne({ providerRef: pi.id });
  if (!payment) return logger.warn({ pi: pi.id }, 'webhook for unknown payment');
  if (payment.events.some((e: any) => e.id === event.id)) return 'duplicate';

  if (event.type === 'payment_intent.succeeded') {
    if (pi.amount_received !== payment.amountCents || pi.currency.toUpperCase() !== payment.currency) {
      logger.error({ pi: pi.id }, 'payment amount mismatch');
      payment.events.push({ id: event.id, type: 'amount_mismatch', at: new Date() });
      await payment.save();
      return;
    }
    payment.status = 'paid';
    payment.events.push({ id: event.id, type: event.type, at: new Date() });
    await payment.save();
    const order = await Order.findById(payment.order);
    if (order?.status === 'CANCELLED') {
      // Paid after the checkout had expired: give the money straight back.
      logger.warn({ pi: pi.id, order: order.number }, 'late payment on cancelled order — refunding');
      await Order.updateOne({ _id: order._id }, { paymentStatus: 'paid' });
      await refundPayment(payment._id);
      await Order.updateOne(
        { _id: order._id },
        { status: 'REFUNDED', paymentStatus: 'refunded', $push: { statusHistory: { status: 'REFUNDED', at: new Date(), by: 'system', note: 'Paid after checkout expired; refunded automatically' } } },
      );
      return;
    }
    await Order.updateOne({ _id: payment.order }, { paymentStatus: 'paid' });
    if (onPaid) await onPaid(String(payment.order));
    return;
  }
  // payment_failed / canceled
  payment.status = 'failed';
  payment.events.push({ id: event.id, type: event.type, at: new Date() });
  await payment.save();
  await Order.updateOne({ _id: payment.order, paymentStatus: 'awaiting_payment' }, { paymentStatus: 'failed' });
}

/** Refunds made in the Stripe Dashboard are mirrored onto the order. */
async function handleChargeRefunded(event: Stripe.Event) {
  const ch = event.data.object as Stripe.Charge;
  const piId = typeof ch.payment_intent === 'string' ? ch.payment_intent : ch.payment_intent?.id;
  if (!piId) return;
  const payment = await Payment.findOne({ providerRef: piId });
  if (!payment || payment.events.some((e: any) => e.id === event.id)) return;
  payment.refundedCents = Math.max(payment.refundedCents, ch.amount_refunded);
  payment.status = payment.refundedCents >= payment.amountCents ? 'refunded' : 'partially_refunded';
  payment.events.push({ id: event.id, type: event.type, at: new Date() });
  await payment.save();
  if (payment.status === 'refunded') {
    await Order.updateOne(
      { _id: payment.order, status: { $ne: 'REFUNDED' } },
      { status: 'REFUNDED', paymentStatus: 'refunded', $push: { statusHistory: { status: 'REFUNDED', at: new Date(), by: 'stripe', note: 'Refunded in Stripe' } } },
    );
  }
}

export const paymentsWebhookRouter = Router();
paymentsWebhookRouter.post(
  '/stripe/webhook',
  ah(async (req: Request, res) => {
    if (!features.stripe) throw new HttpError(503, 'PAYMENTS_OFF', 'Payments are not configured.');
    const sig = req.get('stripe-signature');
    let event: Stripe.Event;
    try {
      // req.body is the raw Buffer here (see app.ts) — required for signature verification.
      event = Stripe.webhooks.constructEvent(req.body as Buffer, sig ?? '', env.STRIPE_WEBHOOK_SECRET!);
    } catch (err) {
      logger.warn({ err }, 'stripe webhook signature rejected');
      throw new HttpError(400, 'BAD_SIGNATURE', 'Invalid signature.');
    }
    let result: unknown;
    switch (event.type) {
      case 'payment_intent.succeeded':
      case 'payment_intent.payment_failed':
      case 'payment_intent.canceled':
        result = await handlePaymentIntent(event);
        break;
      case 'charge.refunded':
        await handleChargeRefunded(event);
        break;
      default:
        break; // acknowledge anything else so Stripe doesn't retry it
    }
    res.json({ received: true, ...(result === 'duplicate' ? { duplicate: true } : {}) });
  }),
);
