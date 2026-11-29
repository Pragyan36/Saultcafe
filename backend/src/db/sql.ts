/**
 * Translates document filters (`{ status: { $in: [...] }, 'contact.phone': p, $or: [...] }`) into
 * SQLite expressions over the JSON `doc` column. Paths that cross an array (e.g. `optionGroups`,
 * `items.menuItem`) use `EXISTS (… json_each …)` so "array contains" works as expected, and negative
 * operators ($ne, $nin, $not) also match documents where the field is missing.
 */
import type { InValue } from '@libsql/client';
import { CastError, isValidId, type Node, type Schema } from './schema.js';

export class Params {
  args: InValue[] = [];
  /** Inline mode renders literals (needed for partial index WHERE clauses). */
  constructor(private inline = false) {}
  add(v: unknown): string {
    const val = toSql(v);
    if (this.inline) {
      if (val === null) return 'NULL';
      if (typeof val === 'number' || typeof val === 'bigint') return String(val);
      return `'${String(val).replace(/'/g, "''")}'`;
    }
    this.args.push(val);
    return `?${this.args.length}`;
  }
}

/** JS value → SQL value comparable with json_extract() results. */
function toSql(v: unknown): InValue {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'bigint') return v;
  if (typeof v === 'object' && '_id' in (v as object)) return String((v as { _id: unknown })._id);
  throw new Error(`Unsupported query value: ${JSON.stringify(v)}`);
}

export const jsonPath = (path: string) =>
  '$' +
  path
    .split('.')
    .map((s) => (/^\d+$/.test(s) ? `[${s}]` : `."${s.replace(/"/g, '')}"`))
    .join('');

export const fieldExpr = (path: string, base = 'doc') => (path === '_id' ? 'id' : `json_extract(${base}, '${jsonPath(path)}')`);

type Pred = (expr: string) => string;

interface Ctx {
  schema: Schema;
  p: Params;
  alias: number;
}

/** Cast a query value to the field's type (ids lowercased, dates/strings for date fields). */
function castValue(node: Node | undefined, v: unknown, path: string, schema: Schema): unknown {
  if (v === null || v === undefined || v instanceof RegExp) return v;
  if (path === '_id') {
    const raw = typeof v === 'object' && '_id' in (v as object) ? (v as { _id: unknown })._id : v;
    if (schema.idType === 'objectId') {
      if (!isValidId(raw)) throw new CastError('ObjectId', v, '_id');
      return raw.toLowerCase();
    }
    return String(raw);
  }
  const n = node?.kind === 'array' ? node.of : node;
  if (n?.kind !== 'scalar') return v;
  if (n.t === 'objectId') {
    const raw = typeof v === 'object' && '_id' in (v as object) ? (v as { _id: unknown })._id : v;
    if (!isValidId(raw)) throw new CastError('ObjectId', v, path);
    return raw.toLowerCase();
  }
  if (n.t === 'date' && (typeof v === 'string' || typeof v === 'number')) {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw new CastError('date', v, path);
    return d;
  }
  if (n.t === 'number' && typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return v;
}

/**
 * Build a predicate over a path. Crossing an array becomes EXISTS over json_each, so the result
 * is true when any element matches. The returned SQL is never NULL.
 */
function onPath(ctx: Ctx, path: string, pred: Pred): string {
  if (path === '_id') return `COALESCE((${pred('id')}), 0)`;
  const segs = path.split('.');
  let node: Node | undefined = { kind: 'object', fields: ctx.schema.fields, autoId: false, opts: {} };
  const walk = (base: string, from: number): string => {
    for (let i = from; i < segs.length; i++) {
      const seg = segs[i]!;
      if (!node) break;
      if (node.kind === 'array' && /^\d+$/.test(seg)) {
        node = node.of;
        continue;
      }
      if (node.kind === 'object') node = node.fields[seg];
      else if (node.kind === 'scalar') {
        node = node.t === 'mixed' ? node : undefined;
        continue;
      }
      if (node?.kind === 'array' && !/^\d+$/.test(segs[i + 1] ?? '')) {
        const a = `j${ctx.alias++}`;
        const arrPath = jsonPath(segs.slice(from, i + 1).join('.'));
        node = node.of;
        const rest = i + 1 < segs.length ? walk(`${a}.value`, i + 1) : `COALESCE((${pred(`${a}.value`)}), 0)`;
        return `EXISTS (SELECT 1 FROM json_each(${base}, '${arrPath}') AS ${a} WHERE ${rest})`;
      }
    }
    return `COALESCE((${pred(fieldExpr(segs.slice(from).join('.'), base))}), 0)`;
  };
  return walk('doc', 0);
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);
const escapeGlob = (s: string) => s.replace(/[*?[]/g, (c) => `[${c}]`);

/** A RegExp that is only an (optionally anchored) literal, e.g. /^abc/i built from escapeRegex(). */
function regexLiteral(rx: RegExp): { start: boolean; end: boolean; lit: string } | null {
  let src = rx.source;
  const start = src.startsWith('^');
  if (start) src = src.slice(1);
  let end = false;
  if (src.endsWith('$') && !src.endsWith('\\$')) {
    end = true;
    src = src.slice(0, -1);
  }
  let lit = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '\\') {
      const n = src[++i];
      if (n === undefined || /[A-Za-z0-9]/.test(n)) return null;
      lit += n;
    } else if ('.*+?()[]{}|^$'.includes(c)) return null;
    else lit += c;
  }
  return { start, end, lit };
}

function regexPred(ctx: Ctx, rx: RegExp): Pred {
  const l = regexLiteral(rx);
  const ci = rx.flags.includes('i');
  if (l) {
    if (ci) {
      const pat = ctx.p.add(`${l.start ? '' : '%'}${escapeLike(l.lit)}${l.end ? '' : '%'}`);
      return (e) => `${e} LIKE ${pat} ESCAPE '\\'`;
    }
    const pat = ctx.p.add(`${l.start ? '' : '*'}${escapeGlob(l.lit)}${l.end ? '' : '*'}`);
    return (e) => `${e} GLOB ${pat}`;
  }
  const pat = ctx.p.add((ci ? '(?i)' : '') + rx.source);
  return (e) => `${e} REGEXP ${pat}`;
}

function eqPred(ctx: Ctx, v: unknown): Pred {
  if (v === null || v === undefined) return (e) => `${e} IS NULL`;
  if (v instanceof RegExp) return regexPred(ctx, v);
  if (Array.isArray(v) || (typeof v === 'object' && !(v instanceof Date) && !('_id' in (v as object)))) {
    throw new Error(`Equality on whole objects/arrays is not supported: ${JSON.stringify(v)}`);
  }
  const ph = ctx.p.add(v);
  return (e) => `${e} = ${ph}`;
}

function inPred(ctx: Ctx, list: unknown[]): Pred {
  const hasNull = list.some((x) => x === null || x === undefined);
  const regexes = list.filter((x): x is RegExp => x instanceof RegExp).map((rx) => regexPred(ctx, rx));
  const vals = list.filter((x) => x !== null && x !== undefined && !(x instanceof RegExp)).map((x) => ctx.p.add(x));
  return (e) => {
    const parts = [...(vals.length ? [`${e} IN (${vals.join(', ')})`] : []), ...(hasNull ? [`${e} IS NULL`] : []), ...regexes.map((r) => r(e))];
    return parts.length ? parts.join(' OR ') : '0';
  };
}

const CMP: Record<string, string> = { $gt: '>', $gte: '>=', $lt: '<', $lte: '<=' };

function condition(ctx: Ctx, path: string, cond: unknown): string {
  const node = path === '_id' ? undefined : ctx.schema.nodeAt(path);
  const cv = (v: unknown) => castValue(node, v, path, ctx.schema);
  const isOps = cond && typeof cond === 'object' && !(cond instanceof Date) && !(cond instanceof RegExp) && !Array.isArray(cond) && Object.keys(cond).some((k) => k.startsWith('$'));
  if (!isOps) return onPath(ctx, path, eqPred(ctx, cv(cond)));
  const ops = cond as Record<string, unknown>;
  const parts: string[] = [];
  for (const [op, raw] of Object.entries(ops)) {
    switch (op) {
      case '$eq':
        parts.push(onPath(ctx, path, eqPred(ctx, cv(raw))));
        break;
      case '$ne':
        parts.push(`NOT ${onPath(ctx, path, eqPred(ctx, cv(raw)))}`);
        break;
      case '$in':
        parts.push(onPath(ctx, path, inPred(ctx, (raw as unknown[]).map(cv))));
        break;
      case '$nin':
        parts.push(`NOT ${onPath(ctx, path, inPred(ctx, (raw as unknown[]).map(cv)))}`);
        break;
      case '$gt':
      case '$gte':
      case '$lt':
      case '$lte': {
        const ph = ctx.p.add(cv(raw));
        parts.push(onPath(ctx, path, (e) => `${e} ${CMP[op]} ${ph}`));
        break;
      }
      case '$regex': {
        const rx = raw instanceof RegExp ? raw : new RegExp(String(raw), String(ops.$options ?? ''));
        parts.push(onPath(ctx, path, regexPred(ctx, rx)));
        break;
      }
      case '$options':
        break;
      case '$not':
        parts.push(`NOT (${condition(ctx, path, raw)})`);
        break;
      case '$exists': {
        const t = path === '_id' ? '1' : `json_type(doc, '${jsonPath(path)}') IS NOT NULL`;
        parts.push(raw ? t : `NOT (${t})`);
        break;
      }
      default:
        throw new Error(`Unsupported query operator ${op}`);
    }
  }
  return parts.length ? parts.join(' AND ') : '1';
}

function exprOperand(ctx: Ctx, v: unknown) {
  return typeof v === 'string' && v.startsWith('$') ? fieldExpr(v.slice(1)) : ctx.p.add(v);
}
const EXPR_OPS: Record<string, string> = { $eq: '=', $ne: '!=', ...CMP };
function compileExpr(ctx: Ctx, e: Record<string, unknown>): string {
  const [op, args] = Object.entries(e)[0] ?? [];
  if (op === '$and' || op === '$or') return `(${(args as Record<string, unknown>[]).map((x) => compileExpr(ctx, x)).join(op === '$and' ? ' AND ' : ' OR ')})`;
  if (op && EXPR_OPS[op] && Array.isArray(args) && args.length === 2) {
    return `COALESCE(${exprOperand(ctx, args[0])} ${EXPR_OPS[op]} ${exprOperand(ctx, args[1])}, 0)`;
  }
  throw new Error(`Unsupported $expr: ${JSON.stringify(e)}`);
}

function compile(ctx: Ctx, filter: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(filter)) {
    if (v === undefined) continue;
    if (k === '$or' || k === '$and' || k === '$nor') {
      const subs = (v as Record<string, unknown>[]).map((f) => `(${compile(ctx, f)})`);
      if (!subs.length) throw new Error(`${k} needs at least one condition`);
      if (k === '$and') parts.push(subs.join(' AND '));
      else if (k === '$or') parts.push(`(${subs.join(' OR ')})`);
      else parts.push(`NOT (${subs.join(' OR ')})`);
    } else if (k === '$expr') parts.push(compileExpr(ctx, v as Record<string, unknown>));
    else if (k.startsWith('$')) throw new Error(`Unsupported query operator ${k}`);
    else parts.push(condition(ctx, k, v));
  }
  return parts.length ? parts.join(' AND ') : '1';
}

export function compileFilter(schema: Schema, filter: Record<string, unknown> | undefined, p: Params): string {
  return compile({ schema, p, alias: 0 }, filter ?? {});
}

export function compileSort(sort: Record<string, 1 | -1 | 'asc' | 'desc'> | undefined): string {
  const keys = Object.entries(sort ?? {});
  const parts = keys.map(([k, d]) => `${fieldExpr(k)} ${d === -1 || d === 'desc' ? 'DESC' : 'ASC'}`);
  return `ORDER BY ${[...parts, 'rowid ASC'].join(', ')}`;
}
