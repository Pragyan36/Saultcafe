import { hashPassword, passwordSchema } from '../auth/password.js';
import { Permission, Role, User } from './models.js';
import { PERMISSIONS, SYSTEM_ROLES } from './permissions.js';

/** Idempotent: safe to run on every deploy. System roles keep their names and get any new permissions. */
export async function seedPermissionsAndRoles() {
  for (const [key, [group, description]] of Object.entries(PERMISSIONS)) {
    await Permission.updateOne({ key }, { $set: { group, description } }, { upsert: true });
  }
  for (const r of SYSTEM_ROLES) {
    const existing = await Role.findOne({ name: r.name });
    if (!existing) {
      await Role.create({ ...r, isSystem: true });
    } else if (r.name === 'Owner') {
      // Owner always has everything.
      existing.permissions = r.permissions;
      existing.isSystem = true;
      await existing.save();
    }
  }
}

export async function seedOwner(email?: string, password?: string, name = 'Owner') {
  if (!email || !password) return { created: false, reason: 'SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD not set' };
  const pw = passwordSchema.safeParse(password);
  if (!pw.success) throw new Error(`SEED_OWNER_PASSWORD rejected: ${pw.error.issues[0]?.message}`);
  const exists = await User.findOne({ email: email.toLowerCase() });
  if (exists) return { created: false, reason: 'owner already exists' };
  const owner = await Role.findOne({ name: 'Owner' });
  if (!owner) throw new Error('Owner role missing; run seedPermissionsAndRoles first');
  await User.create({
    email,
    name,
    passwordHash: await hashPassword(password),
    role: owner._id,
    mustChangePassword: true,
  });
  return { created: true };
}
