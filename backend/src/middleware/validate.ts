import type { z } from 'zod';
import { badRequest } from '../utils/http.js';

/** Parse untrusted input with a zod schema or throw a 400 with field errors. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const fields: Record<string, string> = {};
    for (const issue of r.error.issues) {
      const key = issue.path.join('.') || '_';
      fields[key] ??= issue.message;
    }
    throw badRequest('Please check the highlighted fields.', { fields });
  }
  return r.data;
}

/** For PATCH: parse, then keep only the keys the client actually sent (zod defaults must not overwrite stored values). */
export function parsePatch<S extends z.ZodType>(schema: S, input: unknown): Partial<z.output<S>> {
  const parsed = parse(schema, input) as Record<string, unknown>;
  const sent = input && typeof input === 'object' ? Object.keys(input) : [];
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => sent.includes(k))) as Partial<z.output<S>>;
}
