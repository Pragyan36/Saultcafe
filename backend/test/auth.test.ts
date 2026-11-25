import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit/audit.js';
import { sha256 } from '../src/modules/auth/tokens.js';
import { EmailOutbox } from '../src/modules/notifications/mailer.js';
import { RefreshToken, User } from '../src/modules/users/models.js';
import { client, cookieValue, loggedIn, makeUser, PASSWORD } from './helpers.js';

describe('health', () => {
  it('reports db up and integration flags', async () => {
    const r = await request(createApp()).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.body.db).toBe('up');
    expect(r.body.integrations).toEqual({ smtp: false, cloudinary: false, stripe: false });
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });
});

describe('csrf', () => {
  it('rejects POST without token', async () => {
    const r = await request(createApp()).post('/api/auth/login').send({ email: 'a@b.co', password: 'x' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('CSRF');
  });
  it('rejects a foreign Origin', async () => {
    const c = await client();
    const r = await c.agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', c.csrf)
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@b.co', password: 'x' });
    expect(r.status).toBe(403);
  });
});

describe('login', () => {
  it('signs in, sets httpOnly cookies, returns permissions', async () => {
    await makeUser('Owner', 'owner@example.com');
    const c = await client();
    const r = await c.post('/api/auth/login', { email: 'OWNER@example.com', password: PASSWORD });
    expect(r.status).toBe(200);
    expect(r.body.user.email).toBe('owner@example.com');
    expect(r.body.user.permissions).toContain('roles.write');
    expect(JSON.stringify(r.body)).not.toContain('passwordHash');
    const cookies = ([] as string[]).concat(r.headers['set-cookie'] ?? []);
    expect(cookies.find((c) => c.startsWith('sault_at='))).toMatch(/HttpOnly/);
    expect(cookies.find((c) => c.startsWith('sault_rt='))).toMatch(/Path=\/api\/auth.*HttpOnly.*SameSite=Strict/);
    const me = await c.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(await AuditLog.countDocuments({ action: 'auth.login' })).toBe(1);
  });

  it('gives the same error for unknown email and wrong password', async () => {
    await makeUser();
    const c = await client();
    const a = await c.post('/api/auth/login', { email: 'nobody@example.com', password: PASSWORD });
    const b = await c.post('/api/auth/login', { email: 'owner@example.com', password: 'wrong-password-1' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('locks the account after 5 failures', async () => {
    await makeUser();
    const c = await client();
    for (let i = 0; i < 5; i++) await c.post('/api/auth/login', { email: 'owner@example.com', password: 'nope-nope-1' });
    const r = await c.post('/api/auth/login', { email: 'owner@example.com', password: PASSWORD });
    expect(r.status).toBe(401);
    expect(r.body.error.message).toMatch(/Too many failed attempts/);
  });

  it('rejects NoSQL operator injection', async () => {
    await makeUser();
    const c = await client();
    const r = await c.post('/api/auth/login', { email: { $gt: '' }, password: { $gt: '' } });
    expect(r.status).toBe(400);
  });

  it('blocks disabled users', async () => {
    await makeUser('Staff', 'staff@example.com', { isActive: false });
    const c = await client();
    const r = await c.post('/api/auth/login', { email: 'staff@example.com', password: PASSWORD });
    expect(r.status).toBe(401);
  });
});

describe('refresh rotation', () => {
  it('rotates, and reuse of an old token kills the session family', async () => {
    const s = await loggedIn();
    const first = await s.post('/api/auth/refresh');
    expect(first.status).toBe(200);
    const rotated = cookieValue(first.headers['set-cookie'], 'sault_rt');
    expect(rotated).toBeTruthy();

    // First token is now revoked; the new one is live.
    const docs = await RefreshToken.find().sort({ createdAt: 1 });
    expect(docs).toHaveLength(2);
    expect(docs[0]!.revokedAt).toBeTruthy();

    // Use the current token from a second client, then replay it: the replay must kill the family.
    const app = createApp();
    const replay = () =>
      request(app)
        .post('/api/auth/refresh')
        .set('X-CSRF-Token', 'x'.repeat(43))
        .set('Cookie', `sault_rt=${rotated}; sault_csrf=${'x'.repeat(43)}`);
    const r1 = await replay();
    expect(r1.status).toBe(200);
    const r2 = await replay();
    expect(r2.status).toBe(401);
    const live = await RefreshToken.countDocuments({ revokedAt: null });
    expect(live).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'auth.refresh_reuse' })).toBe(1);
  });

  it('logout revokes the refresh token', async () => {
    const s = await loggedIn();
    expect((await s.post('/api/auth/logout')).status).toBe(204);
    expect((await s.post('/api/auth/refresh')).status).toBe(401);
    expect((await s.get('/api/auth/me')).status).toBe(401);
  });
});

describe('password reset', () => {
  it('does not reveal whether an email exists, and resets with a valid token', async () => {
    await makeUser();
    const c = await client();
    expect((await c.post('/api/auth/password/forgot', { email: 'nobody@example.com' })).status).toBe(204);
    expect((await c.post('/api/auth/password/forgot', { email: 'owner@example.com' })).status).toBe(204);

    const mail = await EmailOutbox.findOne({ kind: 'password_reset' });
    expect(mail?.status).toBe('not_configured');
    const token = /token=([\w-]+)/.exec(mail!.text)![1]!;
    const u = await User.findOne({ email: 'owner@example.com' }).select('+resetTokenHash');
    expect(u!.resetTokenHash).toBe(sha256(token));

    const weak = await c.post('/api/auth/password/reset', { token, password: 'short' });
    expect(weak.status).toBe(400);
    const ok = await c.post('/api/auth/password/reset', { token, password: 'Brand-new-pass-7' });
    expect(ok.status).toBe(204);
    const again = await c.post('/api/auth/password/reset', { token, password: 'Another-pass-88' });
    expect(again.status).toBe(400);
    const login = await c.post('/api/auth/login', { email: 'owner@example.com', password: 'Brand-new-pass-7' });
    expect(login.status).toBe(200);
  });

  it('change password invalidates other sessions', async () => {
    const s = await loggedIn();
    const other = await client();
    await other.post('/api/auth/login', { email: s.user.email, password: PASSWORD });
    const r = await s.post('/api/auth/password/change', { currentPassword: PASSWORD, newPassword: 'Fresh-password-9' });
    expect(r.status).toBe(200);
    expect((await other.post('/api/auth/refresh')).status).toBe(401);
    expect((await s.get('/api/auth/me')).status).toBe(200);
  });
});
