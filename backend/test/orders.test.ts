import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Customer } from '../src/modules/customers/customer.model.js';
import { MenuItem, ProductOption } from '../src/modules/menu/menu.models.js';
import { seedMenu } from '../src/modules/menu/menu.seed.js';
import { EmailOutbox } from '../src/modules/notifications/mailer.js';
import { Coupon } from '../src/modules/offers/coupon.model.js';
import { seedHours } from '../src/modules/opening-hours/hours.js';
import { Order } from '../src/modules/orders/order.models.js';
import { RestaurantSettings, seedSettings } from '../src/modules/settings/settings.js';
import { client, loggedIn } from './helpers.js';

const contact = { name: 'Alex', phone: '0412 000 111', email: 'alex@example.com' };

async function setup(ordering: Record<string, unknown> = {}) {
  await seedSettings();
  await seedHours();
  await seedMenu();
  await RestaurantSettings.updateOne({}, { $set: { 'ordering.enabled': true, email: 'cafe@example.com', ...Object.fromEntries(Object.entries(ordering).map(([k, v]) => [`ordering.${k}`, v])) } });
}

async function slot(fulfilment = 'pickup') {
  const r = await request(createApp()).get(`/api/orders/slots?fulfilment=${fulfilment}`);
  const day = r.body.days.at(-1);
  return { date: day.date, min: day.times[0].min };
}

const item = (slug: string) => MenuItem.findOne({ slug }).then((i) => String(i!._id));

describe('ordering', () => {
  beforeEach(() => setup());

  it('is refused while online ordering is off', async () => {
    await RestaurantSettings.updateOne({}, { 'ordering.enabled': false });
    const c = await client();
    const r = await c.post('/api/orders/quote', { lines: [{ itemId: await item('nachos'), qty: 1 }], fulfilment: 'pickup', slot: { date: '2030-01-01', min: 600 } });
    expect(r.status).toBe(403);
  });

  it('offers 15-minute pickup slots inside opening hours', async () => {
    const r = await request(createApp()).get('/api/orders/slots?fulfilment=pickup');
    const d = r.body.days.at(-1);
    expect(d.times.every((t: { min: number }) => t.min % 15 === 0)).toBe(true);
    expect(r.body.card).toBe(false);
    expect(r.body.days.length).toBeGreaterThan(3);
  });

  it('quotes from database prices and ignores any price sent by the browser', async () => {
    const c = await client();
    const s = await slot();
    const shake = await MenuItem.findOne({ slug: 'freshly-squeezed-juice' });
    const flavour = await ProductOption.findOne({ internalName: 'Fresh juice type' });
    const r = await c.post('/api/orders/quote', {
      lines: [
        { itemId: await item('nachos'), qty: 2 },
        { itemId: String(shake!._id), qty: 1, choiceIds: [String(flavour!.choices[0]!._id)] },
      ],
      fulfilment: 'pickup',
      slot: s,
    });
    expect(r.status).toBe(200);
    expect(r.body.subtotalCents).toBe(2100 * 2 + 750);
    expect(r.body.totalCents).toBe(4950);
    expect(r.body.gstCents).toBe(Math.round(4950 / 11));
    const tampered = await c.post('/api/orders/quote', { lines: [{ itemId: await item('nachos'), qty: 1, priceCents: 1 }], fulfilment: 'pickup', slot: s });
    expect(tampered.status).toBe(400); // unknown field rejected outright
  });

  it('places a pay-at-pickup order, emails, creates the customer, and tracks with the token only', async () => {
    const c = await client();
    const r = await c.post('/api/orders', { lines: [{ itemId: await item('house-made-hash-brown'), qty: 3 }], fulfilment: 'pickup', slot: await slot(), contact, paymentMethod: 'in_store' });
    expect(r.status).toBe(201);
    expect(r.body.number).toMatch(/^S-\d{6}$/);
    expect(r.body.totalCents).toBe(900);
    expect(r.body.paymentStatus).toBe('unpaid');
    expect(await EmailOutbox.countDocuments({ kind: 'order_confirmation' })).toBe(1);
    expect(await EmailOutbox.countDocuments({ kind: 'order_new_staff' })).toBe(1);
    const cust = await Customer.findOne({ phone: '+61412000111' });
    expect(cust!.orderCount).toBe(1);
    expect(cust!.totalSpentCents).toBe(900);

    const bad = await request(createApp()).get(`/api/orders/track/${r.body.publicId}?t=${'z'.repeat(32)}`);
    expect(bad.status).toBe(404);
    const ok = await request(createApp()).get(`/api/orders/track/${r.body.publicId}?t=${r.body.token}`);
    expect(ok.body.status).toBe('PENDING');
    expect(ok.body.items[0].qty).toBe(3);
  });

  it('rejects unavailable times, sold-out items, and card payment when Stripe is not set up', async () => {
    const c = await client();
    const base = { lines: [{ itemId: await item('nachos'), qty: 1 }], fulfilment: 'pickup', contact };
    expect((await c.post('/api/orders', { ...base, slot: { date: '2030-01-01', min: 600 } })).status).toBe(400);
    expect((await c.post('/api/orders', { ...base, slot: await slot(), paymentMethod: 'card' })).status).toBe(400);
    await MenuItem.updateOne({ slug: 'nachos' }, { isAvailable: false });
    const r = await c.post('/api/orders', { ...base, slot: await slot() });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/sold out/);
  });

  it('delivery: zones, minimum, fee and free-delivery threshold are enforced server-side', async () => {
    await RestaurantSettings.updateOne(
      {},
      { $set: { 'ordering.deliveryEnabled': true, 'ordering.deliveryFeeCents': 500, 'ordering.deliveryMinCents': 2500, 'ordering.freeDeliveryOverCents': 6000, 'ordering.deliverySuburbs': [{ name: 'Moonah', postcode: '7009' }, { name: 'Glenorchy', postcode: '7010', feeCents: 800 }] } },
    );
    const c = await client();
    const s = await slot('delivery');
    const carb = await item('nachos');
    const q = (lines: unknown[], suburb = 'Moonah') => c.post('/api/orders/quote', { lines, fulfilment: 'delivery', slot: s, address: { street: '1 Test St', suburb } });
    expect((await q([{ itemId: carb, qty: 1 }])).status).toBe(400); // $21.00 < $25 min
    expect((await q([{ itemId: carb, qty: 2 }])).body.deliveryFeeCents).toBe(500);
    expect((await q([{ itemId: carb, qty: 2 }], 'Glenorchy')).body.deliveryFeeCents).toBe(800);
    expect((await q([{ itemId: carb, qty: 3 }])).body.deliveryFeeCents).toBe(0); // $63.00 ≥ $60
    expect((await q([{ itemId: carb, qty: 2 }], 'Kingston')).status).toBe(400);
    // pay at pickup isn't allowed for delivery
    const r = await c.post('/api/orders', { lines: [{ itemId: carb, qty: 2 }], fulfilment: 'delivery', slot: s, address: { street: '1 Test St', suburb: 'Moonah' }, contact, paymentMethod: 'in_store' });
    expect(r.status).toBe(400);
  });

  it('discount codes: percent with cap, minimum spend, usage limit enforced atomically', async () => {
    await Coupon.create({ code: 'TEN', type: 'percent', value: 10, maxDiscountCents: 300, minSubtotalCents: 2000, usageLimit: 1 });
    const c = await client();
    const s = await slot();
    const carb = await item('nachos');
    expect((await c.post('/api/orders/quote', { lines: [{ itemId: await item('relish'), qty: 1 }], fulfilment: 'pickup', slot: s, couponCode: 'ten' })).status).toBe(400);
    const q = await c.post('/api/orders/quote', { lines: [{ itemId: carb, qty: 2 }], fulfilment: 'pickup', slot: s, couponCode: 'ten' });
    expect(q.body.discountCents).toBe(300); // 10% of 42.00 = 4.20, capped at 3.00
    const o = await c.post('/api/orders', { lines: [{ itemId: carb, qty: 2 }], fulfilment: 'pickup', slot: s, couponCode: 'TEN', contact });
    expect(o.status).toBe(201);
    expect(o.body.totalCents).toBe(4200 - 300);
    const again = await c.post('/api/orders', { lines: [{ itemId: carb, qty: 2 }], fulfilment: 'pickup', slot: s, couponCode: 'TEN', contact: { ...contact, phone: '0412 999 999' } });
    expect(again.status).toBe(400);
    expect((await Coupon.findOne({ code: 'TEN' }))!.usedCount).toBe(1);
  });
});

describe('order management', () => {
  beforeEach(() => setup());

  async function place() {
    const c = await client();
    const r = await c.post('/api/orders', { lines: [{ itemId: await item('nachos'), qty: 1 }], fulfilment: 'pickup', slot: await slot(), contact });
    return String((await Order.findOne({ number: r.body.number }))!._id);
  }

  it('kitchen moves orders through the flow; invalid jumps are blocked; ready emails the customer', async () => {
    const id = await place();
    const k = await loggedIn('Kitchen');
    expect((await k.get('/api/admin/orders?active=true')).body.total).toBe(1);
    expect((await k.patch(`/api/admin/orders/${id}/status`, { status: 'READY' })).status).toBe(400);
    for (const s of ['ACCEPTED', 'PREPARING', 'READY']) expect((await k.patch(`/api/admin/orders/${id}/status`, { status: s })).status).toBe(200);
    expect(await EmailOutbox.countDocuments({ kind: 'order_ready' })).toBe(1);
    expect((await k.patch(`/api/admin/orders/${id}/status`, { status: 'OUT_FOR_DELIVERY' })).status).toBe(400); // pickup order
    expect((await k.post(`/api/admin/orders/${id}/mark-paid`)).status).toBe(200);
    expect((await k.patch(`/api/admin/orders/${id}/status`, { status: 'COMPLETED' })).status).toBe(200);
    // kitchen has no refund permission
    expect((await k.post(`/api/admin/orders/${id}/refund`, {})).status).toBe(403);
  });

  it('manager refunds a paid in-store order', async () => {
    const id = await place();
    const m = await loggedIn('Manager');
    await m.post(`/api/admin/orders/${id}/mark-paid`);
    expect((await m.post(`/api/admin/orders/${id}/refund`, {})).status).toBe(400); // must be completed/cancelled first
    await m.patch(`/api/admin/orders/${id}/status`, { status: 'CANCELLED' });
    const r = await m.post(`/api/admin/orders/${id}/refund`, { reason: 'Kitchen error' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('REFUNDED');
    expect(r.body.paymentStatus).toBe('refunded');
  });
});
