import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { seedMenu } from '../modules/menu/menu.seed.js';
import { seedSettings } from '../modules/settings/settings.js';
import { seedContent } from '../modules/content/content.js';
import { seedHero } from '../modules/hero/hero.js';
import { seedHours } from '../modules/opening-hours/hours.js';
import { seedOwner, seedPermissionsAndRoles } from '../modules/users/seed.js';

/** Idempotent seed of everything the app needs. Each phase adds its own step here. */
export async function seedAll() {
  await seedPermissionsAndRoles();
  const owner = await seedOwner(env.SEED_OWNER_EMAIL, env.SEED_OWNER_PASSWORD, env.SEED_OWNER_NAME);
  logger.info(owner, 'seed: owner account');
  await seedSettings();
  await seedHours();
  await seedMenu();
  await seedHero();
  await seedContent();
}
