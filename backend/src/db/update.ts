/** Applies update operators ($set, $inc, $push …) to a plain document in memory. */

type Obj = Record<string, any>;

const OPS = new Set(['$set', '$unset', '$inc', '$push', '$addToSet', '$setOnInsert', '$pull', '$min', '$max']);

/** Plain keys in an update mean $set (e.g. `{ status: 'paid', $push: {...} }`). */
export function normaliseUpdate(update: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(update)) {
    if (k.startsWith('$')) {
      if (!OPS.has(k)) throw new Error(`Unsupported update operator ${k}`);
      out[k] = { ...(out[k] ?? {}), ...v };
    } else {
      out.$set = { ...(out.$set ?? {}), [k]: v };
    }
  }
  return out;
}

function parent(doc: Obj, path: string, create: boolean): [Obj | undefined, string] {
  const segs = path.split('.');
  let cur: any = doc;
  for (const s of segs.slice(0, -1)) {
    if (cur[s] === undefined || cur[s] === null) {
      if (!create) return [undefined, ''];
      cur[s] = {};
    }
    cur = cur[s];
  }
  return [cur, segs[segs.length - 1]!];
}

export function getPath(doc: Obj, path: string): unknown {
  return path.split('.').reduce<any>((o, k) => (o === undefined || o === null ? undefined : o[k]), doc);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

export function applyUpdate(doc: Obj, update: Obj, isInsert: boolean) {
  for (const [op, fields] of Object.entries(update)) {
    if (op === '$setOnInsert' && !isInsert) continue;
    for (const [path, value] of Object.entries(fields as Obj)) {
      switch (op) {
        case '$set':
        case '$setOnInsert': {
          if (value === undefined) break;
          const [p, k] = parent(doc, path, true);
          p![k] = clone(value);
          break;
        }
        case '$unset': {
          const [p, k] = parent(doc, path, false);
          if (p) delete p[k];
          break;
        }
        case '$inc': {
          const [p, k] = parent(doc, path, true);
          p![k] = (Number(p![k]) || 0) + Number(value);
          break;
        }
        case '$min':
        case '$max': {
          const [p, k] = parent(doc, path, true);
          const cur = p![k];
          if (cur === undefined || (op === '$min' ? value < cur : value > cur)) p![k] = clone(value);
          break;
        }
        case '$push':
        case '$addToSet': {
          const [p, k] = parent(doc, path, true);
          const arr: unknown[] = Array.isArray(p![k]) ? p![k] : (p![k] = []);
          const items = value && typeof value === 'object' && '$each' in value ? (value.$each as unknown[]) : [value];
          for (const it of items) if (op === '$push' || !arr.some((x) => same(x, it))) arr.push(clone(it));
          break;
        }
        case '$pull': {
          const [p, k] = parent(doc, path, false);
          if (p && Array.isArray(p[k])) p[k] = p[k].filter((x: unknown) => !same(x, value));
          break;
        }
      }
    }
  }
}

/** Equality fields of a filter become the starting point of an upserted document. */
export function seedFromFilter(filter: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(filter)) {
    if (k.startsWith('$')) continue;
    const val = v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) ? ('$eq' in v ? v.$eq : undefined) : v;
    if (val === undefined || val instanceof RegExp) continue;
    const [p, key] = parent(out, k, true);
    p![key] = clone(val);
  }
  return out;
}
