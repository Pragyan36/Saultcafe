import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { EmailOutbox } from '../src/modules/notifications/mailer.js';
import { openStatus, seedHours, SpecialOpeningHours } from '../src/modules/opening-hours/hours.js';
import { Reservation } from '../src/modules/reservations/reservations.js';
import { RestaurantSettings, seedSettings } from '../src/modules/settings/settings.js';
import { addDays, dayOfWeek, localNow, toUtc } from '../src/utils/time.js';
import { client, loggedIn } from './helpers.js';

const TZ = 'Australia/Hobart';

/** Next local date (after today) that falls on weekday `d`. */
function next(d: number) {
  let date = addDays(localNow(TZ).date, 1);
  while (dayOfWeek(date) !== d) date = addDays(date, 1);
  return date;
}

describe('time helpers', () => {
  it('converts Hobart local time to UTC across DST', () => {
    expect(toUtc('2026-01-15', 8 * 60, TZ).toISOString()).toBe('2026-01-14T21:00:00.000Z'); // AEDT +11
    expect(toUtc('2026-07-15', 8 * 60, TZ).toISOString()).toBe('2026-07-14T22:00:00.000Z'); // AEST +10
  });
});

describe('opening hours', () => {
  beforeEach(async () => {
    await seedSettings();
    await seedHours();
  });

  it('seeds the original hours and reports open/closed in Hobart time', async () => {
    const r = await request(createApp()).get('/api/public/hours');
    expect(r.body.weekly[1]).toMatchObject({ day: 1, closed: true });
    expect(r.body.weekly[2].periods).toEqual([{ openMin: 420, closeMin: 960 }]);
    // Tuesday 10:00 Hobart = open; Monday 10:00 = closed, next open Tuesday 7am
    const tue = next(2);
    expect((await openStatus(toUtc(tue, 600, TZ))).open).toBe(true);
    const mon = next(1);
    const st = await openStatus(toUtc(mon, 600, TZ));
    expect(st.open).toBe(false);
    expect(st.nextOpen).toMatchObject({ inDays: 1, openMin: 420 });
  });

  it('special (holiday) hours override the weekly pattern', async () => {
    const tue = next(2);
    await SpecialOpeningHours.create({ date: tue, label: 'Public holiday', closed: true });
    expect((await openStatus(toUtc(tue, 600, TZ))).open).toBe(false);
  });

  it('admin validates periods', async () => {
    const o = await loggedIn('Owner');
    const week = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, closed: day === 1, periods: day === 1 ? [] : [{ openMin: 420, closeMin: 900 }] }));
    expect((await o.put('/api/admin/hours/weekly', week)).status).toBe(200);
    week[2]!.periods = [{ openMin: 900, closeMin: 420 }];
    expect((await o.put('/api/admin/hours/weekly', week)).status).toBe(400);
    expect((await o.post('/api/admin/hours/special', { date: next(3), label: 'Christmas', closed: true })).status).toBe(201);
    expect((await o.post('/api/admin/hours/special', { date: 'nope', closed: true })).status).toBe(400);
  });
});

describe('reservations', () => {
  beforeEach(async () => {
    await seedSettings();
    await seedHours();
    await RestaurantSettings.updateOne(
      {},
      { 'reservations.enabled': true, 'reservations.capacityPerSlot': 10, 'reservations.slotMin': 30, 'reservations.durationMin': 90, 'reservations.maxPartySize': 8, 'reservations.leadMin': 60, 'email': 'cafe@example.com' },
    );
  });

  const book = async (c: Awaited<ReturnType<typeof client>>, over: Record<string, unknown> = {}) =>
    c.post('/api/reservations', { name: 'Sam', phone: '0412 345 678', email: 'sam@example.com', date: next(3), startMin: 600, partySize: 4, ...over });

  it('is off until the owner enables it', async () => {
    await RestaurantSettings.updateOne({}, { 'reservations.enabled': false });
    const c = await client();
    expect((await book(c)).status).toBe(404);
  });

  it('lists slots inside opening hours only, never past closing minus duration', async () => {
    const r = await request(createApp()).get(`/api/reservations/availability?date=${next(3)}&party=2`);
    const mins = r.body.slots.map((s: { min: number }) => s.min);
    expect(mins[0]).toBe(420);
    expect(Math.max(...mins)).toBe(960 - 90);
    const mon = await request(createApp()).get(`/api/reservations/availability?date=${next(1)}&party=2`);
    expect(mon.body.slots).toEqual([]);
  });

  it('books, emails, prevents duplicates and enforces capacity', async () => {
    const c = await client();
    const r = await book(c);
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('PENDING');
    expect(r.body.token).toBeTruthy();
    expect(await EmailOutbox.countDocuments({ kind: 'reservation_received' })).toBe(1);
    expect(await EmailOutbox.countDocuments({ kind: 'reservation_new_staff' })).toBe(1);
    expect((await Reservation.findOne())!.contact!.phone).toBe('+61412345678');

    const dup = await book(c, { phone: '+61 412 345 678', startMin: 660 });
    expect(dup.status).toBe(409);

    // 4 booked; another 6 fits, then nothing more overlapping
    expect((await book(c, { phone: '0400 000 001', partySize: 6 })).status).toBe(201);
    expect((await book(c, { phone: '0400 000 002', partySize: 1, startMin: 630 })).status).toBe(409);
    // after the 90-minute window ends there is room again
    expect((await book(c, { phone: '0400 000 003', partySize: 2, startMin: 690 })).status).toBe(201);
  });

  it('rejects closed days, too-large groups and the honeypot', async () => {
    const c = await client();
    expect((await book(c, { date: next(1) })).status).toBe(409);
    expect((await book(c, { partySize: 12 })).status).toBe(400);
    expect((await book(c, { website: 'x' })).status).toBe(400);
    expect((await book(c, { phone: '12' })).status).toBe(400);
  });

  it('customer can view and cancel with the token only', async () => {
    const c = await client();
    const r = await book(c);
    const code = r.body.code;
    expect((await request(createApp()).get(`/api/reservations/${code}?t=${'x'.repeat(32)}`)).status).toBe(404);
    expect((await request(createApp()).get(`/api/reservations/${code}?t=${r.body.token}`)).body.status).toBe('PENDING');
    const cancel = await c.post(`/api/reservations/${code}/cancel`, { t: r.body.token });
    expect(cancel.body.status).toBe('CANCELLED');
    // cancelled booking frees the slot and the phone can book again
    expect((await book(c)).status).toBe(201);
  });

  it('staff approve, reject, modify; invalid transitions blocked; kitchen cannot', async () => {
    const c = await client();
    const r = await book(c);
    const s = await loggedIn('Staff');
    const id = String((await Reservation.findOne({ code: r.body.code }))!._id);
    expect((await s.patch(`/api/admin/reservations/${id}/status`, { status: 'SEATED' })).status).toBe(400);
    expect((await s.patch(`/api/admin/reservations/${id}/status`, { status: 'CONFIRMED' })).status).toBe(200);
    expect(await EmailOutbox.countDocuments({ kind: 'reservation_confirmed' })).toBe(1);
    const moved = await s.patch(`/api/admin/reservations/${id}`, { startMin: 720, partySize: 5 });
    expect(moved.status).toBe(200);
    expect(moved.body.endMin).toBe(810);
    expect((await s.patch(`/api/admin/reservations/${id}`, { startMin: 900 })).status).toBe(409); // 900+90 > 960
    const list = await s.get(`/api/admin/reservations?date=${next(3)}`);
    expect(list.body.total).toBe(1);
    const k = await loggedIn('Kitchen');
    expect((await k.get('/api/admin/reservations')).status).toBe(403);
  });
});
