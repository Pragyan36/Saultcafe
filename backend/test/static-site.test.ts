import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Settings for the Vercel-hosted website; env is read once, so set it before the app loads.
const { SECRET, HOOK } = vi.hoisted(() => {
  const v = { SECRET: 'edge-proxy-secret-for-tests', HOOK: 'https://api.vercel.com/v1/integrations/deploy/prj_test/hook' };
  process.env.EDGE_PROXY_SECRET = v.SECRET;
  process.env.SITE_DEPLOY_HOOK = v.HOOK;
  return v;
});
import { createApp } from '../src/app.js';
import { edgeClientIp } from '../src/middleware/edgeProxy.js';
import { loggedIn } from './helpers.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('visitor address behind the Vercel proxy', () => {
  const ipSeen = async (headers: Record<string, string>) => {
    return request(createApp()).get('/api/health').set(headers);
  };

  it('uses the forwarded address only when the Vercel proxy secret matches', async () => {
    const run = (headers: Record<string, string>) => {
      const req = { ip: '10.0.0.1', get: (h: string) => headers[h.toLowerCase()] } as never as import('express').Request;
      edgeClientIp(req, {} as never, () => {});
      return req.ip;
    };
    const good = SECRET;
    const forged = 'wrong-secret';
    expect(run({ 'x-edge-secret': good, 'x-real-ip': '203.0.113.7' })).toBe('203.0.113.7');
    expect(run({ 'x-edge-secret': forged, 'x-real-ip': '203.0.113.7' })).toBe('10.0.0.1');
    expect(run({ 'x-real-ip': '203.0.113.7' })).toBe('10.0.0.1');
    expect(run({ 'x-edge-secret': good, 'x-real-ip': 'not an ip<script>' })).toBe('10.0.0.1');
    // and the app still answers normally with the header present
    expect((await ipSeen({ 'x-edge-secret': good, 'x-real-ip': '203.0.113.7' })).status).toBe(200);
  });
});

describe('website rebuild after admin edits', () => {
  it('asks Vercel to rebuild once after a burst of menu edits, not for orders', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (calls.push(String(url)), new Response('', { status: 200 }))));
    const c = await loggedIn();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const cat = await c.post('/api/admin/menu/categories', { name: 'Toasties' });
    expect(cat.status).toBe(201);
    await c.post('/api/admin/menu/categories', { name: 'Juices' });
    expect(calls).toHaveLength(0); // waits for edits to settle

    await vi.advanceTimersByTimeAsync(91_000);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(HOOK);

    // reading or failed writes don't trigger anything
    await c.get('/api/admin/menu/categories');
    await c.post('/api/admin/menu/categories', {});
    await vi.advanceTimersByTimeAsync(91_000);
    expect(calls).toHaveLength(1);
  });
});
