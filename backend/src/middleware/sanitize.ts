import type { RequestHandler } from 'express';

/**
 * Query-operator injection guard: request keys that start with `$` or contain `.` would be read as
 * database operators or paths, so those characters are replaced with `_` in body, query and params.
 * (All input is also validated with zod before it reaches a query.)
 */
function clean(value: unknown, depth = 0): unknown {
  if (depth > 20 || !value || typeof value !== 'object' || Buffer.isBuffer(value)) return value;
  if (Array.isArray(value)) {
    value.forEach((v, i) => (value[i] = clean(v, depth + 1)));
    return value;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    const v = clean(obj[key], depth + 1);
    const safe = key.replace(/^\$|\./g, '_');
    if (safe !== key) {
      delete obj[key];
      obj[safe] = v;
    } else obj[key] = v;
  }
  return obj;
}

export const sanitizeKeys: RequestHandler = (req, _res, next) => {
  clean(req.body);
  clean(req.query);
  clean(req.params);
  next();
};
