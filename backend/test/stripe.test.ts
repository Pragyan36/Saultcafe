/**
 * Card payments with Stripe configured. Uses a fake Stripe client (no network) and real webhook
 * signature verification with Stripe's own test-header helper.
 */
process.env.STRIPE_SECRET_KEY = 'sk_test_fake_key_for_unit_tests_only';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret_for_unit_tests';
process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_fake_key_for_unit_tests_only';

import Stripe from 'stripe';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { createApp } = await import('../src/app.js');
const { setStripeClient } = await import('../src/modules/orders/payments.js');
const { Order, Payment } = await import('../src/modules/orders/order.models.js');
const { MenuItem } = await import('../src/modules/menu/menu.models.js');
const { seedMenu } = await import('../src/modules/menu/menu.seed.js');
const { seedHours } = await import('../src/modules/opening-hours/hours.js');
const { RestaurantSettings, seedSettings } = await import('../src/modules/settings/settings.js');
const { EmailOutbox } = await import('../src/modules/notifications/mailer.js');
const { client, loggedIn } = await import('./helpers.js');

let created: { amount: number; currency: string }[] = [];
let refunds: { payment_intent: string; amount?: number }[] = [];
let canceled: string[] = [];
setStripeClient({
  paymentIntents: {
    create: async (p: { amount: number; currency: string }) => {
      created.push(p);
      return { id: `pi_test_${created.length}`, client_secret: `pi_test_${created.length}_secret_x` };
    },
    cancel: async (id: string) => (canceled.push(id), { id, status: 'canceled' }),
  },
  // cancel is on paymentIntents
  refunds: { create: async (p: { payment_intent: string; amount?: number }) => (refunds.push(p), { id: 're_1' }) },
} as never);

const stripe = new Stripe('sk_test_x');
function signed(event: object) {
  const payload = JSON.stringify(event);
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });
  return { payload, header };
}
const hook = (payload: string, header: string) =>
  request(createApp()).post('/api/payments/stripe/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', header).send(payload);

describe('stripe card payments', () => {
  beforeEach(async () => {
    created = [];
    refunds = [];
    canceled = [];
    await seedSettings();
    await seedHours();
    await seedMenu();
    await RestaurantSettings.updateOne({}, { 'ordering.enabled': true, email: 'cafe@example.com' });
  });

  async function cardOrder() {
    const slots = await request(createApp()).get('/api/orders/slots');
    expect(slots.body.card).toBe(true);
    expect(slots.body.publishableKey).toMatch(/^pk_test_/);
    const day = slots.body.days.at(-1);
    const c = await client();
    const item = await MenuItem.findOne({ slug: 'carbonara' });
    const r = await c.post('/api/orders', {
      lines: [{ itemId: String(item!._id), qty: 2 }],
      fulfilment: 'pickup',
      slot: { date: day.date, min: day.times[0].min },
      contact: { name: 'Card', phone: '0412 555 000', email: 'card@example.com' },
      paymentMethod: 'card',
    });
    expect(r.status).toBe(201);
    return r.body;
  }

  it('creates a PaymentIntent for the server total and hides the order until paid', async () => {
    const o = await cardOrder();
    expect(created[0]).toMatchObject({ amount: 4470, currency: 'aud' });
    expect(o.clientSecret).toMatch(/secret/);
    expect(o.paymentStatus).toBe('awaiting_payment');
    const k = await loggedIn('Kitchen');
    expect((await k.get('/api/admin/orders?active=true')).body.total).toBe(0);
    expect(await EmailOutbox.countDocuments({ kind: 'order_new_staff' })).toBe(0);
  });

  it('rejects webhooks with a bad signature', async () => {
    const r = await hook(JSON.stringify({ id: 'evt_x' }), 't=1,v1=deadbeef');
    expect(r.status).toBe(400);
  });

  it('marks paid only on a verified succeeded event, once, and with the right amount', async () => {
    const o = await cardOrder();
    const evt = { id: 'evt_1', type: 'payment_intent.succeeded', data: { object: { id: 'pi_test_1', amount_received: 4470, currency: 'aud' } } };
    const { payload, header } = signed(evt);
    expect((await hook(payload, header)).status).toBe(200);
    expect((await Order.findOne({ number: o.number }))!.paymentStatus).toBe('paid');
    expect(await EmailOutbox.countDocuments({ kind: 'order_new_staff' })).toBe(1);
    // replay is ignored
    const again = signed(evt);
    expect((await hook(again.payload, again.header)).body.duplicate).toBe(true);
    expect(await EmailOutbox.countDocuments({ kind: 'order_new_staff' })).toBe(1);
    expect((await Payment.findOne({ providerRef: 'pi_test_1' }))!.events).toHaveLength(1);
  });

  it('ignores a succeeded event whose amount does not match', async () => {
    const o = await cardOrder();
    const { payload, header } = signed({ id: 'evt_2', type: 'payment_intent.succeeded', data: { object: { id: 'pi_test_1', amount_received: 1, currency: 'aud' } } });
    await hook(payload, header);
    expect((await Order.findOne({ number: o.number }))!.paymentStatus).toBe('awaiting_payment');
  });

  it('refunds through Stripe', async () => {
    const o = await cardOrder();
    const { payload, header } = signed({ id: 'evt_3', type: 'payment_intent.succeeded', data: { object: { id: 'pi_test_1', amount_received: 4470, currency: 'aud' } } });
    await hook(payload, header);
    const m = await loggedIn('Manager');
    const id = String((await Order.findOne({ number: o.number }))!._id);
    await m.patch(`/api/admin/orders/${id}/status`, { status: 'CANCELLED' });
    const r = await m.post(`/api/admin/orders/${id}/refund`, {});
    expect(r.status).toBe(200);
    expect(refunds[0]).toMatchObject({ payment_intent: 'pi_test_1' });
  });

  it('mirrors a full refund made in the Stripe Dashboard', async () => {
    const o = await cardOrder();
    const paid = signed({ id: 'evt_p', type: 'payment_intent.succeeded', data: { object: { id: 'pi_test_1', amount_received: 4470, currency: 'aud' } } });
    await hook(paid.payload, paid.header);
    const ref = signed({ id: 'evt_r', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_test_1', amount_refunded: 4470 } } });
    expect((await hook(ref.payload, ref.header)).status).toBe(200);
    const after = await Order.findOne({ number: o.number });
    expect(after!.status).toBe('REFUNDED');
    expect(after!.paymentStatus).toBe('refunded');
  });

  it('expired checkouts cancel the intent; a late payment is refunded automatically', async () => {
    const o = await cardOrder();
    await Order.collection.updateOne({ number: o.number }, { $set: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
    const { expireUnpaidCardOrders } = await import('../src/modules/orders/cleanup.js');
    expect(await expireUnpaidCardOrders()).toBe(1);
    expect(canceled).toEqual(['pi_test_1']);
    const late = signed({ id: 'evt_late', type: 'payment_intent.succeeded', data: { object: { id: 'pi_test_1', amount_received: 4470, currency: 'aud' } } });
    await hook(late.payload, late.header);
    expect(refunds[0]).toMatchObject({ payment_intent: 'pi_test_1' });
    expect((await Order.findOne({ number: o.number }))!.status).toBe('REFUNDED');
    expect(await EmailOutbox.countDocuments({ kind: 'order_new_staff' })).toBe(0); // kitchen never told
  });
});
