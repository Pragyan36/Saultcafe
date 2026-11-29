/**
 * Schema definitions for the document store (Turso / libSQL).
 *
 * The definition syntax mirrors the one the models were first written with (field specs with
 * `type`, `required`, `default`, `enum`, nested objects, arrays of sub-documents …) so model files
 * stay readable. Each model is stored in its own SQLite table as a JSON document; this file turns a
 * definition into a typed tree used for casting, validation, defaults and query translation.
 */
import crypto from 'node:crypto';

/* ---------- ids ---------- */
let counter = crypto.randomInt(0, 0xffffff);
const machine = crypto.randomBytes(5).toString('hex');
/** 24-hex id (time-ordered like a MongoDB ObjectId so existing URLs and validators keep working). */
export function newId(): string {
  const t = Math.floor(Date.now() / 1000).toString(16).padStart(8, '0');
  counter = (counter + 1) % 0xffffff;
  return t + machine + counter.toString(16).padStart(6, '0');
}
export const isValidId = (v: unknown): v is string => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v);

/* ---------- marker types ---------- */
export class ObjectIdType {}
export class MixedType {}

export namespace Types {
  /** Ids are 24-character hex strings. */
  export type ObjectId = string;
}

/* ---------- errors ---------- */
export class CastError extends Error {
  override name = 'CastError';
  constructor(
    public kind: string,
    public value: unknown,
    public path: string,
  ) {
    super(`Cast to ${kind} failed for value "${typeof value === 'object' ? JSON.stringify(value) : String(value)}" (type ${typeof value}) at path "${path}"`);
  }
}

export class ValidationError extends Error {
  override name = 'ValidationError';
  constructor(
    modelName: string,
    public errors: Record<string, { message: string; path: string }>,
  ) {
    super(`${modelName} validation failed: ${Object.entries(errors).map(([k, v]) => `${k}: ${v.message}`).join(', ')}`);
  }
}

/** Thrown on a unique-index clash. `code` and `keyPattern` match what the error handler expects. */
export class DuplicateKeyError extends Error {
  override name = 'DuplicateKeyError';
  code = 11000;
  constructor(public keyPattern: Record<string, 1>) {
    super(`Duplicate key: ${Object.keys(keyPattern).join(', ')}`);
  }
}

/* ---------- tree ---------- */
export type ScalarKind = 'string' | 'number' | 'boolean' | 'date' | 'objectId' | 'mixed';

export interface FieldOpts {
  required?: boolean | [boolean, string];
  default?: unknown;
  enum?: readonly unknown[];
  min?: number;
  max?: number;
  minlength?: number;
  maxlength?: number;
  match?: RegExp;
  validate?: ((v: any) => boolean) | { validator: (v: any) => boolean; message?: string };
  trim?: boolean;
  lowercase?: boolean;
  uppercase?: boolean;
  select?: boolean;
  unique?: boolean;
  sparse?: boolean;
  index?: boolean;
  ref?: string;
}

export type Node =
  | { kind: 'scalar'; t: ScalarKind; opts: FieldOpts }
  | { kind: 'object'; fields: Record<string, Node>; autoId: boolean; opts: FieldOpts }
  | { kind: 'array'; of: Node; opts: FieldOpts };

type IndexSpec = { fields: Record<string, 1 | -1 | 'text'>; opts: { unique?: boolean; sparse?: boolean; name?: string; expireAfterSeconds?: number; partialFilterExpression?: Record<string, unknown> } };

export interface SchemaOptions {
  timestamps?: boolean | { createdAt?: boolean; updatedAt?: boolean };
  _id?: boolean;
}

type Hook = (this: any) => void | Promise<void>;

const isPojo = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

function scalarOf(t: unknown): ScalarKind | null {
  if (t === String) return 'string';
  if (t === Number) return 'number';
  if (t === Boolean) return 'boolean';
  if (t === Date) return 'date';
  if (t === ObjectIdType) return 'objectId';
  if (t === MixedType || t === Object) return 'mixed';
  return null;
}

const isTypeValue = (t: unknown) => typeof t === 'function' || Array.isArray(t) || t instanceof Schema;

function parse(def: unknown, opts: FieldOpts = {}): Node {
  if (def instanceof Schema) return { kind: 'object', fields: def.fields, autoId: def.options._id !== false, opts };
  if (Array.isArray(def)) {
    const inner = def.length ? def[0] : MixedType;
    // An array of plain objects is an array of sub-documents, which get their own _id.
    if (isPojo(inner) && !('type' in inner && isTypeValue(inner.type))) {
      const { _id, ...rest } = inner as Record<string, unknown>;
      return { kind: 'array', of: { kind: 'object', fields: parseFields(rest), autoId: _id !== false, opts: {} }, opts };
    }
    return { kind: 'array', of: parse(inner), opts };
  }
  const s = scalarOf(def);
  if (s) return { kind: 'scalar', t: s, opts };
  if (isPojo(def)) {
    if ('type' in def && isTypeValue(def.type)) {
      const { type, ...rest } = def;
      return parse(type, { ...opts, ...(rest as FieldOpts) });
    }
    const { _id, ...rest } = def;
    return { kind: 'object', fields: parseFields(rest), autoId: false, opts };
  }
  throw new Error(`Unsupported schema definition: ${String(def)}`);
}

function parseFields(def: Record<string, unknown>): Record<string, Node> {
  return Object.fromEntries(Object.entries(def).map(([k, v]) => [k, parse(v)]));
}

export class Schema {
  static Types = { ObjectId: ObjectIdType, Mixed: MixedType };
  fields: Record<string, Node>;
  /** `string` when the schema declares its own `_id: String` (e.g. named counters). */
  idType: 'objectId' | 'string' = 'objectId';
  indexes: IndexSpec[] = [];
  hooks: { validate: Hook[]; save: Hook[] } = { validate: [], save: [] };
  settings: { toJSON?: { transform?: (doc: unknown, ret: Record<string, unknown>) => unknown } } = {};

  constructor(
    def: Record<string, unknown>,
    public options: SchemaOptions = {},
  ) {
    const { _id, ...rest } = def;
    if (_id === String) this.idType = 'string';
    this.fields = parseFields(rest);
    const ts = options.timestamps;
    if (ts) {
      if (ts === true || ts.createdAt !== false) this.fields.createdAt = { kind: 'scalar', t: 'date', opts: {} };
      if (ts === true || ts.updatedAt !== false) this.fields.updatedAt = { kind: 'scalar', t: 'date', opts: {} };
    }
  }

  get timestamps() {
    const ts = this.options.timestamps;
    return { createdAt: !!ts && (ts === true || ts.createdAt !== false), updatedAt: !!ts && (ts === true || ts.updatedAt !== false) };
  }

  index(fields: IndexSpec['fields'], opts: IndexSpec['opts'] = {}) {
    this.indexes.push({ fields, opts });
    return this;
  }

  pre(event: 'validate' | 'save', fn: Hook) {
    this.hooks[event].push(fn);
    return this;
  }

  set(key: 'toJSON', value: Schema['settings']['toJSON']) {
    this.settings[key] = value;
    return this;
  }

  /** The node at a dotted path, or undefined (unknown / inside a Mixed value). */
  nodeAt(path: string): Node | undefined {
    let node: Node | undefined = { kind: 'object', fields: this.fields, autoId: false, opts: {} };
    for (const seg of path.split('.')) {
      if (!node) return undefined;
      if (node.kind === 'array') {
        if (/^\d+$/.test(seg)) {
          node = node.of;
          continue;
        }
        node = node.of;
      }
      if (node.kind === 'object') node = node.fields[seg];
      else if (node.kind === 'scalar') return node.t === 'mixed' ? node : undefined;
    }
    return node;
  }

  /** Top-level fields hidden unless selected with `+field`. */
  get hiddenFields() {
    return Object.entries(this.fields)
      .filter(([, n]) => n.opts.select === false)
      .map(([k]) => k);
  }

  /** All index definitions: field-level unique/index flags plus schema.index(). */
  allIndexes(): IndexSpec[] {
    const out: IndexSpec[] = [];
    const walk = (fields: Record<string, Node>, prefix: string) => {
      for (const [k, n] of Object.entries(fields)) {
        const p = prefix + k;
        if (n.kind === 'object') walk(n.fields, p + '.');
        else if (n.kind === 'scalar' && (n.opts.unique || n.opts.index)) out.push({ fields: { [p]: 1 }, opts: { unique: !!n.opts.unique, sparse: n.opts.sparse } });
      }
    };
    walk(this.fields, '');
    return [...out, ...this.indexes];
  }
}

/* ---------- casting ---------- */
export interface CastCtx {
  errors: Record<string, { message: string; path: string }>;
  defaults: boolean;
}

const castErr = (ctx: CastCtx, path: string, e: CastError) => (ctx.errors[path] = { message: e.message, path });

function castScalar(t: ScalarKind, v: unknown, opts: FieldOpts, path: string): unknown {
  if (v === null || v === undefined) return v;
  switch (t) {
    case 'string': {
      if (typeof v === 'object' && !(v instanceof String)) {
        if (isValidId((v as { _id?: unknown })._id)) v = (v as { _id: string })._id;
        else throw new CastError('string', v, path);
      }
      let s = String(v);
      if (opts.trim) s = s.trim();
      if (opts.lowercase) s = s.toLowerCase();
      if (opts.uppercase) s = s.toUpperCase();
      return s;
    }
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'boolean' ? Number(v) : NaN;
      if (!Number.isFinite(n)) throw new CastError('Number', v, path);
      return n;
    }
    case 'boolean':
      if (typeof v === 'boolean') return v;
      if (v === 'true' || v === 1 || v === '1') return true;
      if (v === 'false' || v === 0 || v === '0') return false;
      throw new CastError('Boolean', v, path);
    case 'date': {
      const d = v instanceof Date ? new Date(v.getTime()) : typeof v === 'string' || typeof v === 'number' ? new Date(v) : null;
      if (!d || Number.isNaN(d.getTime())) throw new CastError('date', v, path);
      return d;
    }
    case 'objectId': {
      const raw = typeof v === 'object' && v && '_id' in v ? (v as { _id: unknown })._id : v;
      if (!isValidId(raw)) throw new CastError('ObjectId', v, path);
      return raw.toLowerCase();
    }
    case 'mixed':
      return v;
  }
}

function defaultOf(opts: FieldOpts) {
  const d = opts.default;
  if (typeof d === 'function') return (d as () => unknown)();
  return d && typeof d === 'object' ? structuredClone(d) : d;
}

/** Cast `value` to `node`: types, setters (trim/lowercase), defaults and sub-document ids. Unknown keys are dropped. */
export function cast(node: Node, value: unknown, path: string, ctx: CastCtx): unknown {
  if (value === undefined && ctx.defaults && node.opts.default !== undefined) value = defaultOf(node.opts);
  if (node.kind === 'scalar') {
    try {
      return castScalar(node.t, value, node.opts, path);
    } catch (e) {
      castErr(ctx, path, e as CastError);
      return value;
    }
  }
  if (node.kind === 'array') {
    if (value === undefined || value === null) return [];
    const arr = Array.isArray(value) ? value : [value];
    return arr.map((v, i) => cast(node.of, v, `${path}.${i}`, ctx));
  }
  // object
  if (value === null) return null;
  if (value !== undefined && (typeof value !== 'object' || Array.isArray(value) || value instanceof Date)) {
    castErr(ctx, path, new CastError('Embedded', value, path));
    return value;
  }
  const src = (value ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (node.autoId) {
    try {
      out._id = src._id === undefined || src._id === null ? newId() : castScalar('objectId', src._id, {}, `${path}._id`);
    } catch (e) {
      castErr(ctx, `${path}._id`, e as CastError);
    }
  }
  for (const [k, child] of Object.entries(node.fields)) {
    const v = cast(child, src[k], path ? `${path}.${k}` : k, ctx);
    if (v !== undefined) out[k] = v;
  }
  // A nested path that was not given and has no defaults stays absent.
  if (value === undefined && !node.autoId && Object.keys(out).length === 0) return undefined;
  return out;
}

/* ---------- validation ---------- */
const fmt = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));

export function validate(node: Node, value: unknown, path: string, errors: CastCtx['errors']) {
  if (errors[path]) return;
  const o = node.opts;
  const fail = (message: string) => (errors[path] = { message, path });
  const req = Array.isArray(o.required) ? o.required[0] : o.required;
  if (req && (value === undefined || value === null || (node.kind === 'scalar' && node.t === 'string' && value === ''))) {
    return fail(Array.isArray(o.required) ? o.required[1] : `Path \`${path}\` is required.`);
  }
  if (value === undefined || value === null) return;
  if (node.kind === 'scalar') {
    if (o.enum && !o.enum.includes(value)) return fail(`\`${fmt(value)}\` is not a valid enum value for path \`${path}\`.`);
    const num = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : null;
    if (num !== null && o.min !== undefined && num < o.min) return fail(`Path \`${path}\` (${fmt(value)}) is less than minimum allowed value (${o.min}).`);
    if (num !== null && o.max !== undefined && num > o.max) return fail(`Path \`${path}\` (${fmt(value)}) is more than maximum allowed value (${o.max}).`);
    if (typeof value === 'string') {
      if (o.maxlength !== undefined && value.length > o.maxlength)
        return fail(`Path \`${path}\` (\`${value.slice(0, 40)}\`, length ${value.length}) is longer than the maximum allowed length (${o.maxlength}).`);
      if (o.minlength !== undefined && value.length < o.minlength) return fail(`Path \`${path}\` is shorter than the minimum allowed length (${o.minlength}).`);
      if (o.match && !o.match.test(value)) return fail(`Path \`${path}\` is invalid (${value}).`);
    }
  }
  if (o.validate) {
    const fn = typeof o.validate === 'function' ? o.validate : o.validate.validator;
    const msg = typeof o.validate === 'function' ? undefined : o.validate.message;
    if (!fn(value)) return fail(msg ?? `Validator failed for path \`${path}\` with value \`${Array.isArray(value) ? `[${value.length} items]` : fmt(value)}\``);
  }
  if (node.kind === 'array' && Array.isArray(value)) value.forEach((v, i) => validate(node.of, v, `${path}.${i}`, errors));
  if (node.kind === 'object' && typeof value === 'object') {
    for (const [k, child] of Object.entries(node.fields)) validate(child, (value as Record<string, unknown>)[k], path ? `${path}.${k}` : k, errors);
  }
}
