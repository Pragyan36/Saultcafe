import { z } from 'zod';

/** Normalises Australian-style numbers to +61…; other international numbers must start with +. */
export function normalizePhone(raw: string): string | null {
  const s = raw.replace(/[\s().-]/g, '');
  if (/^\+\d{8,15}$/.test(s)) return s;
  if (/^0\d{9}$/.test(s)) return '+61' + s.slice(1);
  if (/^61\d{9}$/.test(s)) return '+' + s;
  return null;
}

export const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) {
      ctx.addIssue({ code: 'custom', message: 'Enter a phone number like 0412 345 678.' });
      return z.NEVER;
    }
    return n;
  });
