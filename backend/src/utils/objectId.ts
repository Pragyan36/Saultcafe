import { isValidId } from '../db/index.js';
import { z } from 'zod';

export const objectId = z.string().refine(isValidId, 'Invalid id').transform((v) => v.toLowerCase());
export const idParams = z.object({ id: objectId });

/** Escape user text for use inside a RegExp search. */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
