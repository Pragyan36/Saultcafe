import request from 'supertest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { Role, User } from '../src/modules/users/models.js';
import { seedPermissionsAndRoles } from '../src/modules/users/seed.js';

export const PASSWORD = 'Correct-Horse-42';

export async function makeUser(roleName = 'Owner', email = 'owner@example.com', extra: Record<string, unknown> = {}) {
  await seedPermissionsAndRoles();
  const role = await Role.findOne({ name: roleName });
  return User.create({ email, name: roleName, passwordHash: await hashPassword(PASSWORD), role: role!._id, ...extra });
}

/** A cookie-keeping client that sends the CSRF header automatically. */
export async function client() {
  const app = createApp();
  const agent = request.agent(app);
  const r = await agent.get('/api/auth/csrf');
  const csrf: string = r.body.csrfToken;
  const send = (method: 'post' | 'put' | 'patch' | 'delete', url: string, body?: unknown) =>
    agent[method](url).set('X-CSRF-Token', csrf).send(body as object);
  return {
    agent,
    csrf,
    get: (url: string) => agent.get(url),
    post: (url: string, body?: unknown) => send('post', url, body),
    put: (url: string, body?: unknown) => send('put', url, body),
    patch: (url: string, body?: unknown) => send('patch', url, body),
    del: (url: string) => send('delete', url),
  };
}

export async function loggedIn(roleName = 'Owner', email?: string) {
  const user = await makeUser(roleName, email ?? `${roleName.toLowerCase()}@example.com`);
  const c = await client();
  const r = await c.post('/api/auth/login', { email: user.email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`login failed: ${r.status} ${JSON.stringify(r.body)}`);
  return { ...c, user };
}

export const cookieValue = (setCookie: string[] | string | undefined, name: string) => {
  const arr = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const c = arr.find((s) => s.startsWith(`${name}=`));
  return c?.split(';')[0]?.slice(name.length + 1);
};
