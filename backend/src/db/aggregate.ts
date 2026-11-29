/**
 * Small aggregation engine for reports. The leading $match runs in SQL; the remaining stages
 * ($unwind, $group, $project, $sort, $limit, $skip) run in memory, which is plenty for a café's data.
 */
import { getPath } from './update.js';

type Obj = Record<string, any>;

function localParts(d: Date, tz = 'UTC') {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { Y: +parts.year!, m: +parts.month!, d: +parts.day!, H: +parts.hour!, M: +parts.minute!, S: +parts.second! };
}

function isoWeek(y: number, m: number, d: number) {
  const date = new Date(Date.UTC(y, m - 1, d));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const year = date.getUTCFullYear();
  const week = Math.ceil(((date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return { G: year, V: week };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function dateToString(format: string, date: Date, tz?: string) {
  const p = localParts(date, tz);
  const w = isoWeek(p.Y, p.m, p.d);
  const map: Record<string, string> = { Y: pad(p.Y, 4), m: pad(p.m), d: pad(p.d), H: pad(p.H), M: pad(p.M), S: pad(p.S), G: pad(w.G, 4), V: pad(w.V), '%': '%' };
  return format.replace(/%([YmdHMSGV%])/g, (_, k: string) => map[k]!);
}

function evalExpr(e: unknown, doc: Obj): unknown {
  if (typeof e === 'string' && e.startsWith('$')) return getPath(doc, e.slice(1));
  if (e && typeof e === 'object' && !Array.isArray(e) && !(e instanceof Date)) {
    const [op, arg] = Object.entries(e as Obj)[0] ?? [];
    switch (op) {
      case '$dateToString': {
        const d = evalExpr(arg.date, doc);
        return d instanceof Date ? dateToString(arg.format ?? '%Y-%m-%dT%H:%M:%S', d, arg.timezone) : null;
      }
      case '$hour': {
        const d = evalExpr(arg.date ?? arg, doc);
        return d instanceof Date ? localParts(d, arg.timezone).H : null;
      }
      case '$size': {
        const v = evalExpr(arg, doc);
        return Array.isArray(v) ? v.length : 0;
      }
      default:
        if (op?.startsWith('$')) throw new Error(`Unsupported aggregation expression ${op}`);
        return Object.fromEntries(Object.entries(e as Obj).map(([k, v]) => [k, evalExpr(v, doc)]));
    }
  }
  return e;
}

const key = (v: unknown) => JSON.stringify(v ?? null);

function compare(a: unknown, b: unknown): number {
  const rank = (v: unknown) => (v === null || v === undefined ? 0 : typeof v === 'number' ? 1 : typeof v === 'string' ? 2 : v instanceof Date ? 4 : 3);
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
}

function group(docs: Obj[], spec: Obj): Obj[] {
  const { _id: idExpr, ...acc } = spec;
  const groups = new Map<string, { _id: unknown; docs: Obj[] }>();
  for (const d of docs) {
    const id = evalExpr(idExpr, d) ?? null;
    const k = key(id);
    if (!groups.has(k)) groups.set(k, { _id: id, docs: [] });
    groups.get(k)!.docs.push(d);
  }
  return [...groups.values()].map((g) => {
    const out: Obj = { _id: g._id };
    for (const [field, a] of Object.entries(acc)) {
      const [op, expr] = Object.entries(a as Obj)[0]!;
      const vals = g.docs.map((d) => evalExpr(expr, d));
      const nums = vals.filter((v): v is number => typeof v === 'number');
      switch (op) {
        case '$sum':
          out[field] = nums.reduce((n, v) => n + v, 0);
          break;
        case '$avg':
          out[field] = nums.length ? nums.reduce((n, v) => n + v, 0) / nums.length : null;
          break;
        case '$min':
          out[field] = vals.filter((v) => v !== undefined && v !== null).sort(compare)[0] ?? null;
          break;
        case '$max':
          out[field] = vals.filter((v) => v !== undefined && v !== null).sort(compare).at(-1) ?? null;
          break;
        case '$first':
          out[field] = vals[0] ?? null;
          break;
        case '$last':
          out[field] = vals.at(-1) ?? null;
          break;
        case '$push':
          out[field] = vals.filter((v) => v !== undefined);
          break;
        case '$addToSet': {
          const seen = new Map<string, unknown>();
          for (const v of vals) if (v !== undefined) seen.set(key(v), v);
          out[field] = [...seen.values()];
          break;
        }
        default:
          throw new Error(`Unsupported accumulator ${op}`);
      }
    }
    return out;
  });
}

export function runPipeline(docs: Obj[], stages: Obj[]): Obj[] {
  let rows = docs;
  for (const stage of stages) {
    const [op, arg] = Object.entries(stage)[0]!;
    switch (op) {
      case '$unwind': {
        const path = (typeof arg === 'string' ? arg : arg.path).slice(1) as string;
        rows = rows.flatMap((d) => {
          const arr = getPath(d, path);
          if (!Array.isArray(arr)) return [];
          return arr.map((v) => {
            const c: Obj = { ...d };
            const segs = path.split('.');
            let cur = c;
            segs.slice(0, -1).forEach((s) => (cur = cur[s] = { ...cur[s] }));
            cur[segs.at(-1)!] = v;
            return c;
          });
        });
        break;
      }
      case '$group':
        rows = group(rows, arg);
        break;
      case '$project':
        rows = rows.map((d) => {
          const out: Obj = arg._id === 0 ? {} : { _id: d._id };
          for (const [k, v] of Object.entries(arg as Obj)) {
            if (k === '_id') continue;
            if (v === 1 || v === true) out[k] = getPath(d, k);
            else if (v !== 0 && v !== false) out[k] = evalExpr(v, d);
          }
          return out;
        });
        break;
      case '$sort': {
        const keys = Object.entries(arg as Record<string, number>);
        rows = [...rows].sort((a, b) => {
          for (const [k, dir] of keys) {
            const c = compare(getPath(a, k), getPath(b, k));
            if (c) return dir < 0 ? -c : c;
          }
          return 0;
        });
        break;
      }
      case '$limit':
        rows = rows.slice(0, arg);
        break;
      case '$skip':
        rows = rows.slice(arg);
        break;
      default:
        throw new Error(`Unsupported aggregation stage ${op}`);
    }
  }
  return rows;
}
