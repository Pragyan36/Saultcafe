import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { ContactMessage } from '../src/modules/content/contact.js';
import { seedContent, WebsiteContent } from '../src/modules/content/content.js';
import { HeroMedia, seedHero } from '../src/modules/hero/hero.js';
import { seedMenu } from '../src/modules/menu/menu.seed.js';
import { seedSettings } from '../src/modules/settings/settings.js';
import { FileAsset } from '../src/modules/uploads/fileAsset.model.js';
import { UPLOAD_DIR } from '../src/modules/uploads/storage.js';
import { loggedIn } from './helpers.js';

const created: string[] = [];
afterAll(async () => {
  for (const f of created) await fs.rm(path.join(UPLOAD_DIR, f), { force: true });
});

async function png() {
  return sharp({ create: { width: 40, height: 30, channels: 3, background: '#D00020' } }).png().toBuffer();
}

async function upload(c: Awaited<ReturnType<typeof loggedIn>>, buf: Buffer, name: string) {
  const r = await c.agent.post('/api/admin/uploads').set('X-CSRF-Token', c.csrf).attach('file', buf, name);
  if (r.status === 201) created.push(r.body.publicId);
  return r;
}

describe('uploads', () => {
  it('re-encodes images to webp, rejects disguised files, serves with safe headers', async () => {
    const o = await loggedIn('Owner');
    const ok = await upload(o, await png(), 'photo.png');
    expect(ok.status).toBe(201);
    expect(ok.body.mime).toBe('image/webp');
    expect(ok.body.url).toMatch(/^\/uploads\/[a-f0-9]{32}\.webp$/);
    const served = await request(createApp()).get(ok.body.url);
    expect(served.status).toBe(200);
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(served.headers['content-security-policy']).toContain('sandbox');

    const fake = await upload(o, Buffer.from('<script>alert(1)</script>'), 'evil.jpg');
    expect(fake.status).toBe(400);
    const svg = await upload(o, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg');
    expect(svg.status).toBe(400);
    expect([403, 404]).toContain((await request(createApp()).get('/uploads/..%2fpackage.json')).status);
    expect((await request(createApp()).get('/uploads/missing.webp')).status).toBe(404);
  });

  it('staff without media.write cannot upload; assets in use cannot be deleted', async () => {
    const s = await loggedIn('Staff');
    expect((await upload(s, await png(), 'a.png')).status).toBe(403);

    const o = await loggedIn('Owner', 'owner2@example.com');
    const up = await upload(o, await png(), 'g.png');
    const g = await o.post('/api/admin/gallery', { asset: up.body._id, caption: 'Front counter' });
    expect(g.status).toBe(201);
    expect((await o.del(`/api/admin/uploads/${up.body._id}`)).status).toBe(400);
    await o.del(`/api/admin/gallery/${g.body._id}`);
    expect((await o.del(`/api/admin/uploads/${up.body._id}`)).status).toBe(204);
  });
});

describe('hero', () => {
  it('serves the original video by default and protects it', async () => {
    await seedHero();
    const pub = await request(createApp()).get('/api/public/hero');
    expect(pub.body).toEqual({ type: 'video', url: '/media/hero.mp4', posterUrl: '/media/hero-poster.jpg' });

    const o = await loggedIn('Owner');
    const list = await o.get('/api/admin/hero');
    const original = list.body.find((h: { isOriginal: boolean }) => h.isOriginal);
    expect((await o.del(`/api/admin/hero/${original.id}`)).status).toBe(400);
    const asset = await FileAsset.findOne({ url: '/media/hero.mp4' });
    expect((await o.del(`/api/admin/uploads/${asset!._id}`)).status).toBe(400);

    // switch to a new image hero and back
    const up = await upload(o, await png(), 'hero.png');
    const h = await o.post('/api/admin/hero', { asset: up.body._id, label: 'Summer' });
    expect((await o.post(`/api/admin/hero/${h.body._id}/activate`)).status).toBe(204);
    expect((await request(createApp()).get('/api/public/hero')).body.type).toBe('image');
    expect(await HeroMedia.countDocuments({ isActive: true })).toBe(1);
    await o.post(`/api/admin/hero/${original.id}/activate`);
    expect((await request(createApp()).get('/api/public/hero')).body.url).toBe('/media/hero.mp4');
  });
});

describe('website content', () => {
  it('seeds original copy, resolves price tag from the live menu price', async () => {
    await seedMenu();
    await seedContent();
    const r = await request(createApp()).get('/api/public/content/home');
    expect(r.body.hero.headlineAccent).toBe('proper good coffee');
    expect(JSON.stringify(r.body)).not.toMatch(/legend|award-winning|toby/i);
    expect(r.body.priceTag.priceCents).toBe(300);
    expect(r.body.quality.image.url).toBe('/media/quality.jpg');
    expect((await request(createApp()).get('/api/public/content/privacy')).status).toBe(404);
  });

  it('validates content and rejects HTML-free schema violations', async () => {
    await seedMenu();
    await seedContent();
    const o = await loggedIn('Owner');
    const cur = (await o.get('/api/admin/content/home')).body.data;
    cur.hero.headline = 'New headline';
    expect((await o.put('/api/admin/content/home', cur)).status).toBe(200);
    expect(((await WebsiteContent.findOne({ key: 'home' }))!.data as any).hero.headline).toBe('New headline');
    expect((await o.put('/api/admin/content/home', { ...cur, extra: 1 })).status).toBe(400);
    expect((await o.put('/api/admin/content/nope', cur)).status).toBe(400);
    expect((await o.put('/api/admin/content/privacy', { title: 'Privacy policy', body: 'We collect your name and phone to fill orders.' })).status).toBe(200);
    await seedSettings();
    expect((await request(createApp()).get('/api/public/settings')).body.hasPrivacy).toBe(true);
  });
});

describe('contact form', () => {
  it('stores messages, blocks the honeypot', async () => {
    await seedSettings();
    const c = (await import('./helpers.js')).client;
    const cl = await c();
    expect((await cl.post('/api/public/contact', { name: 'A', email: 'a@b.co', message: 'Hello there' })).status).toBe(201);
    expect((await cl.post('/api/public/contact', { name: 'Bot', email: 'b@b.co', message: 'Buy now!!', website: 'spam.example' })).status).toBe(400);
    expect(await ContactMessage.countDocuments()).toBe(1);
  });
});
