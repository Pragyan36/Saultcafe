import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit.js';
import { Role, User } from '../src/modules/users/models.js';
import { client, loggedIn, makeUser, PASSWORD } from './helpers.js';

const TEMP = 'Temporary-pass-1';

describe('admin access', () => {
  it('requires sign-in', async () => {
    const c = await client();
    expect((await c.get('/api/admin/dashboard')).status).toBe(401);
  });

  it('blocks admin API until a forced password change is done', async () => {
    await makeUser('Owner', 'new@example.com', { mustChangePassword: true });
    const c = await client();
    await c.post('/api/auth/login', { email: 'new@example.com', password: PASSWORD });
    const r = await c.get('/api/admin/dashboard');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    await c.post('/api/auth/password/change', { currentPassword: PASSWORD, newPassword: 'Owner-new-pass-5' });
    expect((await c.get('/api/admin/dashboard')).status).toBe(200);
  });

  it('dashboard only includes widgets the viewer may see', async () => {
    const owner = await loggedIn('Owner');
    const ow = await owner.get('/api/admin/dashboard');
    expect(Object.keys(ow.body.widgets)).toEqual(expect.arrayContaining(['staff', 'recentActivity']));
    const staff = await loggedIn('Staff');
    const sw = await staff.get('/api/admin/dashboard');
    expect(sw.status).toBe(200);
    expect(sw.body.widgets.staff).toBeUndefined();
    expect(sw.body.widgets.recentActivity).toBeUndefined();
  });

  it('kitchen role cannot see the dashboard or staff', async () => {
    const k = await loggedIn('Kitchen');
    expect((await k.get('/api/admin/dashboard')).status).toBe(403);
    expect((await k.get('/api/admin/staff')).status).toBe(403);
  });
});

describe('staff management', () => {
  it('owner creates staff who must change password; audit logged', async () => {
    const o = await loggedIn('Owner');
    const staffRole = await Role.findOne({ name: 'Staff' });
    const r = await o.post('/api/admin/staff', {
      name: 'Sam',
      email: 'sam@example.com',
      roleId: String(staffRole!._id),
      temporaryPassword: TEMP,
    });
    expect(r.status).toBe(201);
    expect(r.body.passwordHash).toBeUndefined();
    expect(r.body.mustChangePassword).toBe(true);
    expect(await AuditLog.countDocuments({ action: 'staff.create' })).toBe(1);

    const dup = await o.post('/api/admin/staff', { name: 'S2', email: 'SAM@example.com', roleId: String(staffRole!._id), temporaryPassword: TEMP });
    expect(dup.status).toBe(409);

    const list = await o.get('/api/admin/staff?q=sam');
    expect(list.body.total).toBe(1);
    expect(list.body.items[0].role.name).toBe('Staff');
  });

  it('manager cannot create an owner; staff cannot manage staff', async () => {
    const m = await loggedIn('Manager');
    const ownerRole = await Role.findOne({ name: 'Owner' });
    const r = await m.post('/api/admin/staff', { name: 'X', email: 'x@example.com', roleId: String(ownerRole!._id), temporaryPassword: TEMP });
    expect(r.status).toBe(403);
    const s = await loggedIn('Staff');
    expect((await s.get('/api/admin/staff')).status).toBe(403);
  });

  it('cannot disable yourself; can disable another manager', async () => {
    const o = await loggedIn('Owner');
    const self = await o.patch(`/api/admin/staff/${o.user._id}`, { isActive: false });
    expect(self.status).toBe(400);

    const m = await makeUser('Manager', 'mgr@example.com');
    expect((await o.patch(`/api/admin/staff/${m._id}`, { isActive: false })).status).toBe(200);
    expect((await User.findById(m._id))!.isActive).toBe(false);
  });

  it('disabling a user ends their sessions immediately', async () => {
    const o = await loggedIn('Owner');
    const s = await loggedIn('Staff');
    expect((await s.get('/api/admin/dashboard')).status).toBe(200);
    await o.patch(`/api/admin/staff/${s.user._id}`, { isActive: false });
    expect((await s.get('/api/admin/dashboard')).status).toBe(401);
    expect((await s.post('/api/auth/refresh')).status).toBe(401);
  });

  it('soft-deletes staff and frees the email', async () => {
    const o = await loggedIn('Owner');
    const s = await makeUser('Staff', 'gone@example.com');
    expect((await o.del(`/api/admin/staff/${s._id}`)).status).toBe(204);
    const doc = await User.findById(s._id);
    expect(doc!.deletedAt).toBeTruthy();
    expect(doc!.email).not.toBe('gone@example.com');
    expect((await o.get(`/api/admin/staff/${s._id}`)).status).toBe(404);
  });

  it('rejects bad ids and unknown fields', async () => {
    const o = await loggedIn('Owner');
    expect((await o.get('/api/admin/staff/not-an-id')).status).toBe(400);
    const s = await makeUser('Staff', 'f@example.com');
    expect((await o.patch(`/api/admin/staff/${s._id}`, { isActive: false, passwordHash: 'x' })).status).toBe(400);
  });
});

describe('roles', () => {
  it('creates a custom role, assigns it, enforces its permissions, then blocks deletion while in use', async () => {
    const o = await loggedIn('Owner');
    const perms = await o.get('/api/admin/roles/permissions');
    expect(perms.body.length).toBeGreaterThan(20);

    const created = await o.post('/api/admin/roles', { name: 'Auditor', permissions: ['audit.read', 'dashboard.read'] });
    expect(created.status).toBe(201);
    const bad = await o.post('/api/admin/roles', { name: 'Bad', permissions: ['everything.root'] });
    expect(bad.status).toBe(400);

    await o.post('/api/admin/staff', { name: 'Aud', email: 'aud@example.com', roleId: created.body._id, temporaryPassword: TEMP });
    const a = await client();
    await a.post('/api/auth/login', { email: 'aud@example.com', password: TEMP });
    await a.post('/api/auth/password/change', { currentPassword: TEMP, newPassword: 'Auditor-pass-77' });
    expect((await a.get('/api/admin/audit-logs')).status).toBe(200);
    expect((await a.get('/api/admin/staff')).status).toBe(403);

    // Removing audit.read takes effect on the next request.
    await o.patch(`/api/admin/roles/${created.body._id}`, { permissions: ['dashboard.read'] });
    expect((await a.get('/api/admin/audit-logs')).status).toBe(403);

    expect((await o.del(`/api/admin/roles/${created.body._id}`)).status).toBe(400);
  });

  it('owner and system roles are protected; manager cannot edit roles', async () => {
    const o = await loggedIn('Owner');
    const roles = await o.get('/api/admin/roles');
    const owner = roles.body.find((r: { name: string }) => r.name === 'Owner');
    const staff = roles.body.find((r: { name: string }) => r.name === 'Staff');
    expect((await o.patch(`/api/admin/roles/${owner._id}`, { permissions: [] })).status).toBe(400);
    expect((await o.del(`/api/admin/roles/${staff._id}`)).status).toBe(400);
    const m = await loggedIn('Manager');
    expect((await m.post('/api/admin/roles', { name: 'X', permissions: [] })).status).toBe(403);
  });
});

describe('audit logs', () => {
  it('lists and filters, newest first', async () => {
    const o = await loggedIn('Owner');
    await o.post('/api/admin/roles', { name: 'Temp', permissions: [] });
    const r = await o.get('/api/admin/audit-logs?entity=Role');
    expect(r.status).toBe(200);
    expect(r.body.items[0].action).toBe('role.create');
    expect(r.body.items[0].actorEmail).toBe('owner@example.com');
  });
});
