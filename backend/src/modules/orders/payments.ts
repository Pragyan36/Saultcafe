import { Router, type Request } from 'express';
import Stripe from 'stripe';
import { env, features } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { ah, HttpError } from '../../utils/http.js';
import { Order, Payment } from './order.models.js';

/**
 * Stripe is used only when STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PUBLISHABLE_KEY are set.
 * Orders are marked paid ONLY from a signature-verified webhook, never from the browser.
 */
type StripeLike = Pick<Stripe, 'paymentIntents' | 'refunds'>;
let client: StripeLike | null = features.stripe ? new Stripe(env.STRIPE_SECRET_KEY!) : null;
/** Tests swap in a fake that never touches the network. */
export const setStripeClient = (c: StripeLike | null) => (client = c);
export const stripeReady = () => !!client && features.stripe;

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

export async function refundPayment(paymentId: unknown, amountCents?: number) {
  const p = await Payment.findById(paymentId);
  if (!p) return null;
  if (p.provider === 'stripe') {
    if (!client) throw new HttpError(400, 'PAYMENTS_OFF', 'Stripe is not configured, so this card payment must be refunded in the Stripe dashboard.');
    await client.refunds.create({ payment_intent: p.providerRef!, ...(amountCents ? { amount: amountCents } : {}) });
  }
  p.refundedCents += amountCents ?? p.amountCents - p.refundedCents;
  p.status = p.refundedCents >= p.amountCents ? 'refunded' : 'partially_refunded';
  await p.save();
  return p;
}

/** Hook used by orders.ts to react to payment results (emails, kitchen alerts). */
let onPaid: ((orderId: string) => Promise<void>) | null = null;
export const setOnPaid = (fn: (orderId: string) => Promise<void>) => (onPaid = fn);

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
    if (event.type === 'payment_intent.succeeded' || event.type === 'payment_intent.payment_failed') {
      const pi = event.data.object as Stripe.PaymentIntent;
      const payment = await Payment.findOne({ providerRef: pi.id });
      if (!payment) {
        logger.warn({ pi: pi.id }, 'webhook for unknown payment');
        return res.json({ received: true });
      }
      if (payment.events.some((e) => e.id === event.id)) return res.json({ received: true, duplicate: true });
      const ok = event.type === 'payment_intent.succeeded';
      if (ok && (pi.amount_received !== payment.amountCents || pi.currency.toUpperCase() !== payment.currency)) {
        logger.error({ pi: pi.id }, 'payment amount mismatch');
        payment.events.push({ id: event.id, type: 'amount_mismatch', at: new Date() });
        await payment.save();
        return res.json({ received: true });
      }
      payment.status = ok ? 'paid' : 'failed';
      payment.events.push({ id: event.id, type: event.type, at: new Date() });
      await payment.save();
      await Order.updateOne({ _id: payment.order }, { paymentStatus: ok ? 'paid' : 'failed' });
      if (ok && onPaid) await onPaid(String(payment.order));
    }
    res.json({ received: true });
  }),
);
