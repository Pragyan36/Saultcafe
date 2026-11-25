import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { RestaurantSettings, seedSettings } from '../src/modules/settings/settings.js';
import { loggedIn } from './helpers.js';

describe('settings', () => {
  it('public endpoint exposes only the public subset from original-UI seed', async () => {
    await seedSettings();
    const r = await request(createApp()).get('/api/public/settings');
    expect(r.status).toBe(200);
    expect(r.body.phone).toBe('(03) 6273 8833');
    expect(r.body.address.line1).toBe('110 Main Road');
    expect(r.body.ordering.deliveryEnabled).toBe(false);
    expect(r.body.legal).toBeUndefined();
    expect(r.body.reservations.capacityPerSlot).toBeUndefined();
  });

  it('owner updates settings; bad links rejected; staff cannot write', async () => {
    await seedSettings();
    const o = await loggedIn('Owner');
    const cur = (await o.get('/api/admin/settings')).body;
    const { _id, key, createdAt, updatedAt, __v, ...body } = cur;
    body.socials.instagram = 'javascript:alert(1)';
    expect((await o.put('/api/admin/settings', body)).status).toBe(400);
    body.socials.instagram = 'https://instagram.com/example';
    const ok = await o.put('/api/admin/settings', body);
    expect(ok.body.error).toBeUndefined();
    expect(ok.status).toBe(200);
    expect((await RestaurantSettings.findOne())!.socials!.instagram).toBe('https://instagram.com/example');
    const s = await loggedIn('Staff');
    expect((await s.put('/api/admin/settings', body)).status).toBe(403);
  });
});
