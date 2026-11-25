import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as ioc, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Customer } from '../src/modules/customers/customer.model.js';
import { MenuItem } from '../src/modules/menu/menu.models.js';
import { seedMenu } from '../src/modules/menu/menu.seed.js';
import { attachRealtime, Notification } from '../src/modules/notifications/notifications.js';
import { Coupon } from '../src/modules/offers/coupon.model.js';
import { seedHours } from '../src/modules/opening-hours/hours.js';
import { Order } from '../src/modules/orders/order.models.js';
import { Review } from '../src/modules/reviews/reviews.js';
import { RestaurantSettings, seedSettings } from '../src/modules/settings/settings.js';
import { client, loggedIn, PASSWORD } from './helpers.js';

async function setup() {
  await seedSettings();
  await seedHours();
  await seedMenu();
  await RestaurantSettings.updateOne({}, { 'ordering.enabled': true });
}

async function placeOrder(phone = '0412 000 111') {
  const slots = await request(createApp()).get('/api/orders/slots');
  const day = slots.body.days.at(-1);
  const c = await client();
  const item = await MenuItem.findOne({ slug: 'carbonara' });
  const r = await c.post('/api/orders', {
    lines: [{ itemId: String(item!._id), qty: 1 }],
    fulfilment: 'pickup',
    slot: { date: day.date, min: day.times[0].min },
    contact: { name: 'Pat', phone, email: '' },
  });
  return r.body as { publicId: string; token: string; number: string };
}

describe('reviews', () => {
  beforeEach(setup);

  it('new reviews wait for approval; honeypot blocked; staff notified', async () => {
    const c = await client();
    expect((await c.post('/api/public/reviews', { name: 'Jo', rating: 5, body: 'Best hash browns in Hobart!' })).status).toBe(201);
    expect((await c.post('/api/public/reviews', { name: 'Bot', rating: 5, body: 'Great great great', website: 'x' })).status).toBe(400);
    expect((await c.post('/api/public/reviews', { name: 'Jo', rating: 9, body: 'Out of range rating' })).status).toBe(400);
    expect((await request(createApp()).get('/api/public/reviews')).body.total).toBe(0);
    expect(await Notification.countDocuments({ type: 'review.new' })).toBe(1);

    const s = await loggedIn('Staff');
    const list = await s.get('/api/admin/reviews?status=pending');
    expect((await s.patch(`/api/admin/reviews/${list.body.items[0]._id}`, { status: 'approved' })).status).toBe(403); // staff has reviews.read only
    const m = await loggedIn('Manager');
    await m.patch(`/api/admin/reviews/${list.body.items[0]._id}`, { status: 'approved', reply: 'Thanks Jo!' });
    const pub = await request(createApp()).get('/api/public/reviews');
    expect(pub.body.total).toBe(1);
    expect(pub.body.average).toBe(5);
    expect(pub.body.items[0].reply).toBe('Thanks Jo!');
    expect(pub.body.items[0].ip).toBeUndefined();
  });

  it('verified reviews need a completed order and only one per order', async () => {
    const o = await placeOrder();
    const c = await client();
    const body = { name: 'Pat', rating: 4, body: 'Lovely carbonara, quick pickup.', order: { publicId: o.publicId, token: o.token } };
    expect((await c.post('/api/public/reviews', body)).status).toBe(400); // not completed yet
    await Order.updateOne({ publicId: o.publicId }, { status: 'COMPLETED' });
    expect((await c.post('/api/public/reviews', body)).status).toBe(201);
    expect((await Review.findOne())!.verified).toBe(true);
    expect((await c.post('/api/public/reviews', body)).status).toBe(400);
    expect((await c.post('/api/public/reviews', { ...body, order: { publicId: o.publicId, token: 'x'.repeat(30) } })).status).toBe(400);
  });
});

describe('offers', () => {
  beforeEach(setup);

  it('coupon validation and promotions window with internal links only', async () => {
    const o = await loggedIn('Owner');
    expect((await o.post('/api/admin/offers/coupons', { code: 'ok', type: 'percent', value: 150 })).status).toBe(400);
    const c = await o.post('/api/admin/offers/coupons', { code: 'winter-10', type: 'percent', value: 10 });
    expect(c.status).toBe(201);
    expect(c.body.code).toBe('WINTER-10');
    expect((await o.post('/api/admin/offers/promotions', { title: 'X', ctaLink: 'https://evil.example' })).status).toBe(400);
    const past = await o.post('/api/admin/offers/promotions', { title: 'Old', isPublished: true, endsAt: '2020-01-01' });
    const live = await o.post('/api/admin/offers/promotions', { title: 'Winter warmers', body: '10% off', coupon: c.body._id, ctaLabel: 'Order now', ctaLink: '/menu', isPublished: true });
    expect(past.status).toBe(201);
    expect(live.status).toBe(201);
    const pub = await request(createApp()).get('/api/public/promotions');
    expect(pub.body.map((p: { title: string }) => p.title)).toEqual(['Winter warmers']);
    expect(pub.body[0].code).toBe('WINTER-10');
    // used coupons can't be deleted
    await Coupon.updateOne({ code: 'WINTER-10' }, { usedCount: 1 });
    await Order.create({
      number: 'S-999999', publicId: 'x'.repeat(16), trackingTokenHash: 'h', contact: { name: 'a', phone: '+61400000000' }, fulfilment: 'pickup',
      scheduledFor: new Date(), scheduledLabel: 'x', items: [{ menuItem: (await MenuItem.findOne())!._id, name: 'x', unitPriceCents: 1, qty: 1, lineTotalCents: 1 }],
      subtotalCents: 1, totalCents: 1, gstCents: 0, coupon: c.body._id, paymentMethod: 'in_store', paymentStatus: 'unpaid',
    });
    expect((await o.del(`/api/admin/offers/coupons/${c.body._id}`)).status).toBe(400);
  });
});

describe('customers', () => {
  beforeEach(setup);

  it('orders build a customer record staff can view; kitchen cannot', async () => {
    await placeOrder('0412 000 111');
    await placeOrder('+61 412 000 111');
    const cust = await Customer.findOne({ phone: '+61412000111' });
    expect(cust!.orderCount).toBe(2);
    const s = await loggedIn('Staff');
    const list = await s.get('/api/admin/customers?q=0412000');
    expect(list.body.total).toBe(1);
    const one = await s.get(`/api/admin/customers/${cust!._id}`);
    expect(one.body.orders).toHaveLength(2);
    expect((await s.patch(`/api/admin/customers/${cust!._id}`, { notes: 'Regular' })).status).toBe(403); // staff: customers.read only
    const m = await loggedIn('Manager');
    expect((await m.patch(`/api/admin/customers/${cust!._id}`, { notes: 'Regular', tags: ['VIP'] })).status).toBe(200);
    const k = await loggedIn('Kitchen');
    expect((await k.get('/api/admin/customers')).status).toBe(403);
  });
});

describe('notifications + realtime', () => {
  let server: http.Server;
  let url: string;
  const sockets: Socket[] = [];
  beforeEach(async () => {
    await setup();
    server = http.createServer(createApp());
    attachRealtime(server);
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    sockets.forEach((s) => s.close());
    await new Promise((r) => server.close(r));
  });

  const connect = (cookie?: string) =>
    new Promise<Socket>((resolve, reject) => {
      const s = ioc(url, { transports: ['websocket'], extraHeaders: cookie ? { cookie } : {}, reconnection: false });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });

  it('staff with orders.read get live new-order notifications; anonymous sockets do not', async () => {
    const k = await loggedIn('Kitchen');
    const login = await k.agent.post('/api/auth/login').set('X-CSRF-Token', k.csrf).send({ email: 'kitchen@example.com', password: PASSWORD });
    const cookie = ([] as string[]).concat(login.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
    const staff = await connect(cookie);
    const anon = await connect();
    let anonGot = false;
    anon.on('notification', () => (anonGot = true));
    const got = new Promise<{ title: string }>((r) => staff.on('notification', r));
    await new Promise((r) => setTimeout(r, 100));
    await placeOrder();
    const n = await got;
    expect(n.title).toMatch(/^New order S-\d{6}/);
    expect(anonGot).toBe(false);

    const list = await k.get('/api/admin/notifications');
    expect(list.body.unread).toBe(1);
    await k.post('/api/admin/notifications/read-all');
    expect((await k.get('/api/admin/notifications')).body.unread).toBe(0);
  });

  it('a customer can follow their own order only with its token', async () => {
    const o = await placeOrder();
    const cust = await connect();
    expect(await new Promise((r) => cust.emit('track', { publicId: o.publicId, token: 'y'.repeat(30) }, r))).toBe(false);
    expect(await new Promise((r) => cust.emit('track', { publicId: o.publicId, token: o.token }, r))).toBe(true);
    const status = new Promise<{ status: string }>((r) => cust.on('order:status', r));
    const m = await loggedIn('Manager');
    const id = String((await Order.findOne({ publicId: o.publicId }))!._id);
    await m.patch(`/api/admin/orders/${id}/status`, { status: 'ACCEPTED' });
    expect((await status).status).toBe('ACCEPTED');
  });
});
