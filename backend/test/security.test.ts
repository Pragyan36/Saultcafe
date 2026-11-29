import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { seedMenu } from '../src/modules/menu/menu.seed.js';
import { seedHours } from '../src/modules/opening-hours/hours.js';
import { expireUnpaidCardOrders } from '../src/modules/orders/cleanup.js';
import { Order } from '../src/modules/orders/order.models.js';
import { newId } from '../src/db/index.js';
import { Coupon } from '../src/modules/offers/coupon.model.js';
import { RestaurantSettings, seedSettings } from '../src/modules/settings/settings.js';
import { client, loggedIn, makeUser, PASSWORD } from './helpers.js';

/** Every admin endpoint (one per router) — all must refuse anonymous access. */
const ADMIN_GETS = [
  '/api/admin/dashboard', '/api/admin/staff', '/api/admin/roles', '/api/admin/audit-logs', '/api/admin/menu/items',
  '/api/admin/menu/categories', '/api/admin/menu/option-groups', '/api/admin/settings', '/api/admin/uploads', '/api/admin/hero',
  '/api/admin/content/home', '/api/admin/gallery', '/api/admin/messages', '/api/admin/hours', '/api/admin/reservations',
  '/api/admin/orders', '/api/admin/customers', '/api/admin/offers/coupons', '/api/admin/reviews', '/api/admin/notifications',
  '/api/admin/analytics/sales',
];

describe('access control', () => {
  it('every admin endpoint requires sign-in', async () => {
    const app = createApp();
    for (const url of ADMIN_GETS) {
      const r = await request(app).get(url);
      expect([url, r.status]).toEqual([url, 401]);
    }
  });

  it('kitchen staff are refused on every area outside their permissions', async () => {
    const k = await loggedIn('Kitchen');
    const allowed = new Set(['/api/admin/menu/items', '/api/admin/menu/categories', '/api/admin/menu/option-groups', '/api/admin/orders', '/api/admin/notifications']);
    for (const url of ADMIN_GETS) {
      const r = await k.get(url);
      if (allowed.has(url)) expect([url, r.status]).toEqual([url, 200]);
      else expect([url, r.status]).toEqual([url, 403]);
    }
  });

  it('rejects forged, unsigned and expired tokens', async () => {
    const u = await makeUser();
    const app = createApp();
    const none = jwt.sign({}, '', { algorithm: 'none', subject: String(u._id), issuer: 'sault-api', audience: 'sault-staff' } as never);
    const wrongKey = jwt.sign({}, 'not-the-secret-not-the-secret-not-the-secret', { subject: String(u._id), issuer: 'sault-api', audience: 'sault-staff' });
    const expired = jwt.sign({}, process.env.JWT_ACCESS_SECRET!, { subject: String(u._id), issuer: 'sault-api', audience: 'sault-staff', expiresIn: -10 });
    for (const t of [none, wrongKey, expired]) {
      expect((await request(app).get('/api/admin/dashboard').set('Cookie', `sault_at=${t}`)).status).toBe(401);
    }
  });

  it('a staff member cannot grant themselves more permissions', async () => {
    const m = await loggedIn('Manager');
    const roles = await m.get('/api/admin/roles');
    const mgr = roles.body.find((r: { name: string }) => r.name === 'Manager');
    expect((await m.patch(`/api/admin/roles/${mgr._id}`, { permissions: ['roles.write'] })).status).toBe(403);
    expect((await m.patch(`/api/admin/staff/${m.user._id}`, { roleId: roles.body.find((r: { name: string }) => r.name === 'Owner')._id })).status).toBe(403);
  });
});

describe('request hardening', () => {
  it('CSRF is required on every write, including admin ones', async () => {
    const o = await loggedIn('Owner');
    const r = await o.agent.post('/api/admin/menu/categories').send({ name: 'Sneaky' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('CSRF');
  });

  it('CORS does not allow other origins', async () => {
    const r = await request(createApp()).options('/api/auth/login').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    const ok = await request(createApp()).options('/api/auth/login').set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
  });

  it('sets security headers', async () => {
    const r = await request(createApp()).get('/api/health');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['content-security-policy']).toMatch(/default-src 'self'/);
  });

  it('strips query operators and refuses oversized bodies', async () => {
    const c = await client();
    const injected = await c.post('/api/public/contact', { name: 'x', email: 'a@b.co', message: 'hello there', $where: 'sleep(1000)' });
    expect(injected.status).toBe(400); // unknown key (sanitised to _where) rejected by strict schema
    const big = await c.post('/api/public/contact', { name: 'x', email: 'a@b.co', message: 'x'.repeat(300_000) });
    expect(big.status).toBe(413);
  });

  it('stores script-like text as plain text (React escapes it on display)', async () => {
    await seedSettings();
    const c = await client();
    const r = await c.post('/api/public/reviews', { name: '<img src=x onerror=alert(1)>', rating: 5, body: '<script>alert(1)</script> nice food' });
    expect(r.status).toBe(201);
    // never served as HTML
    expect(r.headers['content-type']).toMatch(/application\/json/);
  });

  it('rate-limits repeated sign-in attempts', async () => {
    process.env.RATE_LIMIT_IN_TESTS = '1';
    try {
      await makeUser();
      const c = await client();
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) codes.push((await c.post('/api/auth/login', { email: 'nobody@example.com', password: PASSWORD })).status);
      expect(codes).toContain(429);
    } finally {
      delete process.env.RATE_LIMIT_IN_TESTS;
    }
  });
});

describe('order housekeeping', () => {
  afterEach(() => undefined);
  it('expires unpaid card checkouts and gives back their coupon use', async () => {
    await seedSettings();
    await seedHours();
    await seedMenu();
    await RestaurantSettings.updateOne({}, { 'ordering.enabled': true });
    const coupon = await Coupon.create({ code: 'X1', type: 'fixed', value: 100, usedCount: 1 });
    const o = await Order.create({
      number: 'S-000777', publicId: 'abcdefghijklmnop', trackingTokenHash: 'h', contact: { name: 'a', phone: '+61400000000' }, fulfilment: 'pickup',
      scheduledFor: new Date(), scheduledLabel: 'x', items: [{ menuItem: coupon._id, name: 'x', unitPriceCents: 100, qty: 1, lineTotalCents: 100 }],
      subtotalCents: 100, totalCents: 0, gstCents: 0, coupon: coupon._id, paymentMethod: 'card', paymentStatus: 'awaiting_payment',
    });
    await Order.updateOne({ _id: o._id }, { $set: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
    expect(await expireUnpaidCardOrders()).toBe(1);
    const after = await Order.findById(o._id);
    expect(after!.status).toBe('CANCELLED');
    expect((await Coupon.findById(coupon._id))!.usedCount).toBe(0);
  });
});

describe('analytics', () => {
  it('reports sales from real orders only and respects permissions', async () => {
    await seedSettings();
    const mk = (n: string, total: number, extra: Record<string, unknown> = {}) =>
      Order.create({
        number: n, publicId: n.padEnd(16, 'x'), trackingTokenHash: 'h', contact: { name: 'a', phone: '+61400000000' }, fulfilment: 'pickup',
        scheduledFor: new Date(), scheduledLabel: 'x', items: [{ menuItem: newId(), name: 'Carbonara', unitPriceCents: total, qty: 1, lineTotalCents: total }],
        subtotalCents: total, totalCents: total, gstCents: Math.round(total / 11), paymentMethod: 'in_store', paymentStatus: 'paid', ...extra,
      });
    await mk('S-000001', 2235);
    await mk('S-000002', 4470);
    await mk('S-000003', 9999, { status: 'CANCELLED' });
    await mk('S-000004', 8888, { paymentMethod: 'card', paymentStatus: 'awaiting_payment' });
    const o = await loggedIn('Owner');
    const r = await o.get('/api/admin/analytics/sales');
    expect(r.status).toBe(200);
    expect(r.body.totals.orders).toBe(2);
    expect(r.body.totals.revenueCents).toBe(6705);
    expect(r.body.totals.averageOrderCents).toBe(3353);
    expect(r.body.topItems[0]).toMatchObject({ name: 'Carbonara', qty: 2 });
    expect(r.body.statuses.CANCELLED).toBe(1);
    expect((await o.get('/api/admin/analytics/sales?from=2026-12-01&to=2026-01-01')).status).toBe(400);
    const s = await loggedIn('Staff');
    expect((await s.get('/api/admin/analytics/sales')).status).toBe(403);
  });
});
