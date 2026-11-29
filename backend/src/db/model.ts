/**
 * Document models on Turso (libSQL / SQLite).
 *
 * Each model is one table: `id TEXT PRIMARY KEY, v INTEGER, doc TEXT (JSON)`. Unique and lookup
 * indexes are expression indexes on json_extract(doc, …). Writes use optimistic concurrency on `v`
 * (read → apply → `UPDATE … WHERE id = ? AND v = ?`, retried on conflict), so conditional updates such
 * as "redeem a coupon only while uses remain" stay atomic without long-lived transactions, which
 * suits Turso's HTTP protocol.
 */
import { createClient, type Client, type InStatement, type Row } from '@libsql/client';
import { runPipeline } from './aggregate.js';
import { cast, CastError, DuplicateKeyError, newId, Schema, validate, ValidationError, type CastCtx, type Node } from './schema.js';
import { compileFilter, compileSort, fieldExpr, Params } from './sql.js';
import { applyUpdate, getPath, normaliseUpdate, seedFromFilter } from './update.js';

type Obj = Record<string, any>;
type Filter = Record<string, any>;
type SortSpec = Record<string, 1 | -1 | 'asc' | 'desc'>;

/* ================= connection ================= */
let client: Client | null = null;
const registry = new Map<string, ModelImpl>();
let sweeper: NodeJS.Timeout | null = null;

export function connect(url: string, authToken?: string) {
  client = createClient({ url, authToken });
  for (const m of registry.values()) m.ready = null;
  return client;
}

export async function disconnect() {
  if (sweeper) clearInterval(sweeper);
  sweeper = null;
  client?.close();
  client = null;
}

export const isConnected = () => !!client;

function db(): Client {
  if (!client) throw new Error('Database is not connected');
  return client;
}

/** Create every registered table/index now (they are also created lazily on first use). */
export async function syncAll() {
  await Promise.all([...registry.values()].map((m) => m.ensure()));
}

/** Delete every row in every table (tests). */
export async function clearAll() {
  await Promise.all([...registry.values()].map(async (m) => (await m.ensure(), db().execute(`DELETE FROM "${m.table}"`))));
}

/** Remove documents past their TTL index (e.g. expired refresh tokens). */
export async function sweepExpired() {
  for (const m of registry.values()) {
    for (const ttl of m.ttls) {
      await m.ensure();
      await db().execute({ sql: `DELETE FROM "${m.table}" WHERE ${fieldExpr(ttl.path)} < ?1`, args: [new Date(Date.now() - ttl.seconds * 1000).toISOString()] });
    }
  }
}

export function startSweeper(everyMs = 10 * 60_000) {
  sweeper = setInterval(() => void sweepExpired().catch(() => {}), everyMs);
  sweeper.unref();
}

export async function ping() {
  await db().execute('SELECT 1');
}

/* ================= helpers ================= */
const tableName = (name: string) => {
  const l = name.toLowerCase();
  return l.endsWith('s') ? l : `${l}s`;
};

function mapError(err: unknown, m: ModelImpl): never {
  const msg = err instanceof Error ? err.message : String(err);
  if (/UNIQUE constraint failed/i.test(msg)) {
    const idx = /index '([^']+)'/.exec(msg)?.[1];
    const fields = idx ? m.indexFields.get(idx) : undefined;
    throw new DuplicateKeyError(Object.fromEntries((fields ?? ['_id']).map((f) => [f, 1])) as Record<string, 1>);
  }
  throw err;
}

function parseSelect(sel: string | Record<string, 0 | 1> | undefined) {
  const include = new Set<string>();
  const exclude = new Set<string>();
  const force = new Set<string>();
  if (typeof sel === 'string') {
    for (const t of sel.split(/\s+/).filter(Boolean)) {
      if (t.startsWith('+')) force.add(t.slice(1));
      else if (t.startsWith('-')) exclude.add(t.slice(1));
      else include.add(t);
    }
  } else if (sel) {
    for (const [k, v] of Object.entries(sel)) (v ? include : exclude).add(k);
  }
  return { include, exclude, force };
}

function project(doc: Obj, schema: Schema, sel: ReturnType<typeof parseSelect>): Obj {
  const hidden = schema.hiddenFields.filter((f) => !sel.force.has(f) && !sel.include.has(f));
  let out: Obj;
  if (sel.include.size) {
    out = { _id: doc._id };
    for (const k of [...sel.include, ...sel.force]) {
      const top = k.split('.')[0]!;
      if (top in doc) out[top] = doc[top];
    }
  } else {
    out = { ...doc };
    for (const h of hidden) delete out[h];
  }
  for (const e of sel.exclude) delete out[e];
  return out;
}

const snapshot = (o: Obj) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)]));

/* ================= documents ================= */
const META = Symbol('meta');
interface Meta {
  model: ModelImpl;
  isNew: boolean;
  v: number;
  snap: Record<string, string>;
  errors: CastCtx['errors'];
}

export class Document {
  declare [META]: Meta;
  declare _id: string;
  [key: string]: any;

  constructor(model: ModelImpl, data: Obj, isNew: boolean, v = 0) {
    Object.defineProperty(this, META, { value: { model, isNew, v, snap: {}, errors: {} }, enumerable: false, writable: true });
    if (isNew) {
      const ctx: CastCtx = { errors: {}, defaults: true };
      const c = model.castDoc(data, ctx);
      this[META].errors = ctx.errors;
      Object.assign(this, c);
      if (!this._id) this._id = model.schema.idType === 'string' ? String(data._id ?? newId()) : newId();
    } else {
      Object.assign(this, data);
      this[META].snap = snapshot(this.toObject());
    }
  }

  get id(): string {
    return String(this._id);
  }
  get isNew() {
    return this[META].isNew;
  }

  get(path: string) {
    return getPath(this, path);
  }

  set(path: string | Obj, value?: unknown) {
    if (typeof path !== 'string') {
      for (const [k, v] of Object.entries(path)) this.set(k, v);
      return this;
    }
    const segs = path.split('.');
    let cur: Obj = this;
    for (const s of segs.slice(0, -1)) cur = cur[s] ??= {};
    const last = segs.at(-1)!;
    if (value === undefined) delete cur[last];
    else cur[last] = value;
    return this;
  }

  invalidate(path: string, message: string) {
    this[META].errors[path] = { message, path };
  }

  toObject(): Obj {
    const out: Obj = {};
    for (const [k, v] of Object.entries(this)) if (v !== undefined) out[k] = structuredClone(v);
    return out;
  }

  toJSON(): Obj {
    const ret = this.toObject();
    const t = this[META].model.schema.settings.toJSON?.transform;
    if (t) t(this, ret);
    return ret;
  }

  async validate() {
    const m = this[META].model;
    const loaded = !this[META].isNew;
    const ctx: CastCtx = { errors: { ...this[META].errors }, defaults: true };
    const { _id, ...rest } = this.toObject();
    const c = m.castDoc(rest, ctx);
    // A loaded document may be a projection: never add or validate fields that were not read.
    const known = new Set([...Object.keys(rest), ...Object.keys(this[META].snap)]);
    if (loaded) for (const k of Object.keys(c)) if (!known.has(k)) delete c[k];
    for (const k of Object.keys(this)) if (k !== '_id' && !(k in c)) delete this[k];
    Object.assign(this, c);
    this[META].errors = ctx.errors;
    for (const h of m.schema.hooks.validate) await h.call(this);
    const errors = { ...this[META].errors };
    validate(m.root, this.toObject(), '', errors);
    this[META].errors = {};
    if (loaded) for (const k of Object.keys(errors)) if (!known.has(k.split('.')[0]!)) delete errors[k];
    if (Object.keys(errors).length) throw new ValidationError(m.modelName, errors);
  }

  async save(): Promise<this> {
    const meta = this[META];
    const m = meta.model;
    await this.validate();
    for (const h of m.schema.hooks.save) await h.call(this);
    const now = new Date();
    if (meta.isNew) {
      if (m.schema.timestamps.createdAt && !this.createdAt) this.createdAt = now;
      if (m.schema.timestamps.updatedAt && !this.updatedAt) this.updatedAt = now;
      await m.insertRaw(this.toObject());
      meta.isNew = false;
      meta.v = 1;
    } else {
      const cur = this.toObject();
      const $set: Obj = {};
      const $unset: Obj = {};
      for (const [k, v] of Object.entries(cur)) if (k !== '_id' && meta.snap[k] !== JSON.stringify(v)) $set[k] = v;
      for (const k of Object.keys(meta.snap)) if (!(k in cur)) $unset[k] = 1;
      if (!Object.keys($set).length && !Object.keys($unset).length) return this;
      if (m.schema.timestamps.updatedAt) this.updatedAt = $set.updatedAt = now;
      const r = await m.writeOne({ _id: this._id }, { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) }, { timestamps: false });
      if (!r) throw new Error(`No document found for ${m.modelName} ${this._id} (it may have been deleted)`);
      meta.v = r.v;
    }
    meta.snap = snapshot(this.toObject());
    return this;
  }

  async deleteOne() {
    await this[META].model.deleteOne({ _id: this._id });
    return this;
  }
}

/* ================= queries ================= */
type Op = 'find' | 'findOne' | 'findOneAndUpdate' | 'findOneAndDelete';

/** Plain document returned by .lean(). */
export type Lean = Record<string, any>;

export class Query<R = any, L = any> implements PromiseLike<R> {
  private _sort?: SortSpec;
  private _skip?: number;
  private _limit?: number;
  private _select?: string | Record<string, 0 | 1>;
  private _lean = false;
  private _populate: { path: string; select?: string }[] = [];

  constructor(
    private m: ModelImpl,
    private op: Op,
    private filter: Filter,
    private update?: Obj,
    private opts: { new?: boolean; upsert?: boolean; runValidators?: boolean } = {},
  ) {}

  sort(s: SortSpec | string) {
    this._sort = typeof s === 'string' ? Object.fromEntries(s.split(/\s+/).filter(Boolean).map((k) => (k.startsWith('-') ? [k.slice(1), -1] : [k, 1]))) : s;
    return this;
  }
  skip(n: number) {
    this._skip = n;
    return this;
  }
  limit(n: number) {
    this._limit = n;
    return this;
  }
  select(s: string | Record<string, 0 | 1>) {
    this._select = s;
    return this;
  }
  populate(path: string, select?: string) {
    for (const p of path.split(/\s+/).filter(Boolean)) this._populate.push({ path: p, select });
    return this;
  }
  lean(): Query<L, L> {
    this._lean = true;
    return this as unknown as Query<L, L>;
  }

  async exec(): Promise<R> {
    const m = this.m;
    let rows: { id: string; v: number; doc: Obj }[];
    if (this.op === 'findOneAndUpdate') {
      const r = await m.writeOne(this.filter, this.update!, this.opts);
      const doc = !r ? null : this.opts.new ? r.doc : r.before;
      rows = doc ? [{ id: String(doc._id), v: r!.v, doc }] : [];
    } else if (this.op === 'findOneAndDelete') {
      const found = await m.select(this.filter, { sort: this._sort, limit: 1 });
      rows = [];
      for (const f of found) {
        const del = await db().execute({ sql: `DELETE FROM "${m.table}" WHERE id = ?1`, args: [f.id] });
        if (del.rowsAffected) rows.push(f);
      }
    } else {
      rows = await m.select(this.filter, { sort: this._sort, skip: this._skip, limit: this.op === 'findOne' ? 1 : this._limit });
    }
    const sel = parseSelect(this._select);
    let out: Obj[] = rows.map((r) => project(r.doc, m.schema, sel));
    for (const p of this._populate) out = await m.populate(out, p.path, p.select);
    const docs = this._lean ? out : out.map((o, i) => new Document(m, o, false, rows[i]!.v));
    return (this.op === 'find' ? docs : (docs[0] ?? null)) as R;
  }

  then<A = R, B = never>(onOk?: ((v: R) => A | PromiseLike<A>) | null, onErr?: ((e: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return this.exec().then(onOk, onErr);
  }
  catch<B = never>(onErr?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.exec().catch(onErr);
  }
}

/* ================= model ================= */
interface WriteResult {
  v: number;
  doc: Obj;
  before: Obj | null;
  upserted: boolean;
}

export class ModelImpl {
  table: string;
  root: Node;
  ready: Promise<void> | null = null;
  indexFields = new Map<string, string[]>();
  ttls: { path: string; seconds: number }[] = [];

  constructor(
    public modelName: string,
    public schema: Schema,
  ) {
    this.table = tableName(modelName);
    this.root = { kind: 'object', fields: schema.fields, autoId: false, opts: {} };
  }

  castDoc(data: Obj, ctx: CastCtx): Obj {
    const { _id, ...rest } = data;
    const c = cast(this.root, rest, '', ctx) as Obj;
    return _id !== undefined ? { _id: this.schema.idType === 'string' ? String(_id) : String(_id).toLowerCase(), ...c } : c;
  }

  /** Stored row → plain document with Dates restored and defaults filled. */
  hydrate(row: Row): { id: string; v: number; doc: Obj } {
    const id = String(row.id);
    const raw = JSON.parse(String(row.doc)) as Obj;
    const doc = { _id: id, ...(cast(this.root, raw, '', { errors: {}, defaults: true }) as Obj) };
    return { id, v: Number(row.v), doc };
  }

  ensure(): Promise<void> {
    this.ready ??= (async () => {
      this.ttls = [];
      const stmts: string[] = [`CREATE TABLE IF NOT EXISTS "${this.table}" (id TEXT PRIMARY KEY, v INTEGER NOT NULL DEFAULT 1, doc TEXT NOT NULL)`];
      for (const ix of this.schema.allIndexes()) {
        if (ix.opts.expireAfterSeconds !== undefined) {
          this.ttls.push({ path: Object.keys(ix.fields)[0]!, seconds: ix.opts.expireAfterSeconds });
          continue;
        }
        const keys = Object.entries(ix.fields);
        if (keys.some(([k, d]) => d === 'text' || this.schema.nodeAt(k)?.kind === 'array')) continue;
        const name = `${this.table}__${ix.opts.name ?? keys.map(([k]) => k.replace(/\W/g, '_')).join('__')}${ix.opts.unique ? '__u' : ''}`;
        this.indexFields.set(name, keys.map(([k]) => k));
        const cols = keys.map(([k, d]) => `${fieldExpr(k)}${d === -1 ? ' DESC' : ''}`).join(', ');
        const where: string[] = [];
        if (ix.opts.sparse) where.push(...keys.map(([k]) => `${fieldExpr(k)} IS NOT NULL`));
        if (ix.opts.partialFilterExpression) where.push(compileFilter(this.schema, ix.opts.partialFilterExpression, new Params(true)));
        stmts.push(`CREATE ${ix.opts.unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS "${name}" ON "${this.table}" (${cols})${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`);
      }
      await db().batch(stmts, 'write');
    })().catch((e) => {
      this.ready = null;
      throw e;
    });
    return this.ready;
  }

  async exec(stmt: InStatement) {
    await this.ensure();
    try {
      return await db().execute(stmt);
    } catch (e) {
      mapError(e, this);
    }
  }

  async select(filter: Filter, o: { sort?: SortSpec; skip?: number; limit?: number } = {}) {
    const p = new Params();
    const where = compileFilter(this.schema, filter, p);
    const lim = o.limit !== undefined || o.skip ? ` LIMIT ${o.limit ?? -1}${o.skip ? ` OFFSET ${Math.max(0, Math.floor(o.skip))}` : ''}` : '';
    const r = await this.exec({ sql: `SELECT id, v, doc FROM "${this.table}" WHERE ${where} ${compileSort(o.sort)}${lim}`, args: p.args });
    return r.rows.map((row) => this.hydrate(row));
  }

  async count(filter: Filter) {
    const p = new Params();
    const r = await this.exec({ sql: `SELECT count(*) AS n FROM "${this.table}" WHERE ${compileFilter(this.schema, filter, p)}`, args: p.args });
    return Number(r.rows[0]!.n);
  }

  async insertRaw(doc: Obj) {
    const { _id, ...rest } = doc;
    await this.exec({ sql: `INSERT INTO "${this.table}" (id, v, doc) VALUES (?1, 1, ?2)`, args: [String(_id), JSON.stringify(rest)] });
  }

  /** Persist a modified document only if nobody changed it since it was read. */
  private async writeIfUnchanged(id: string, v: number, doc: Obj) {
    const { _id, ...rest } = doc;
    const r = await this.exec({ sql: `UPDATE "${this.table}" SET doc = ?1, v = v + 1 WHERE id = ?2 AND v = ?3`, args: [JSON.stringify(rest), id, v] });
    return r.rowsAffected > 0;
  }

  private finishUpdate(doc: Obj, upd: Obj, isInsert: boolean, o: { runValidators?: boolean; timestamps?: boolean }) {
    applyUpdate(doc, upd, isInsert);
    const now = new Date();
    if (o.timestamps !== false) {
      if (isInsert && this.schema.timestamps.createdAt && !doc.createdAt) doc.createdAt = now;
      if (this.schema.timestamps.updatedAt) doc.updatedAt = now;
    }
    const ctx: CastCtx = { errors: {}, defaults: true };
    const out = this.castDoc(doc, ctx);
    if (isInsert && !out._id) out._id = newId();
    const errors = { ...ctx.errors };
    if (o.runValidators) validate(this.root, out, '', errors);
    if (Object.keys(errors).length) throw new ValidationError(this.modelName, errors);
    return out;
  }

  /** Update the first match (optionally upsert). Retries if a concurrent write won the race. */
  async writeOne(filter: Filter, update: Obj, o: { upsert?: boolean; runValidators?: boolean; timestamps?: boolean; sort?: SortSpec } = {}): Promise<WriteResult | null> {
    const upd = normaliseUpdate(update);
    for (let attempt = 0; attempt < 50; attempt++) {
      const [row] = await this.select(filter, { sort: o.sort, limit: 1 });
      if (row) {
        const before = structuredClone(row.doc);
        const next = this.finishUpdate(structuredClone(row.doc), upd, false, o);
        next._id = row.id;
        if (await this.writeIfUnchanged(row.id, row.v, next)) return { v: row.v + 1, doc: next, before, upserted: false };
        continue;
      }
      if (!o.upsert) return null;
      const seed = seedFromFilter(filter);
      const doc = this.finishUpdate(seed, upd, true, o);
      try {
        await this.insertRaw(doc);
        return { v: 1, doc, before: null, upserted: true };
      } catch (e) {
        if (e instanceof DuplicateKeyError && attempt < 49) continue; // someone else inserted it first
        throw e;
      }
    }
    throw new Error(`${this.modelName}: too many concurrent updates`);
  }

  async writeMany(filter: Filter, update: Obj, o: { upsert?: boolean } = {}) {
    const upd = normaliseUpdate(update);
    const rows = await this.select(filter);
    let modified = 0;
    for (let row of rows) {
      for (let attempt = 0; attempt < 50; attempt++) {
        const next = this.finishUpdate(structuredClone(row.doc), upd, false, {});
        next._id = row.id;
        if (await this.writeIfUnchanged(row.id, row.v, next)) {
          modified++;
          break;
        }
        const [again] = await this.select({ $and: [filter, { _id: row.id }] }, { limit: 1 });
        if (!again) break;
        row = again;
      }
    }
    if (!rows.length && o.upsert) {
      await this.writeOne(filter, update, { upsert: true });
      return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
    }
    return { acknowledged: true, matchedCount: rows.length, modifiedCount: modified, upsertedCount: 0 };
  }

  async populate(docs: Obj[], path: string, select?: string): Promise<Obj[]> {
    const node = this.schema.nodeAt(path);
    const leaf = node?.kind === 'array' ? node.of : node;
    const ref = leaf?.kind === 'scalar' ? leaf.opts.ref : undefined;
    const target = ref ? registry.get(ref) : undefined;
    if (!target) throw new Error(`Cannot populate ${this.modelName}.${path}`);
    const ids = new Set<string>();
    for (const d of docs) {
      const v = d[path];
      for (const x of Array.isArray(v) ? v : [v]) if (typeof x === 'string') ids.add(x);
    }
    const found = ids.size ? await target.select({ _id: { $in: [...ids] } }) : [];
    const sel = parseSelect(select);
    const byId = new Map(found.map((f) => [f.id, project(f.doc, target.schema, sel)]));
    return docs.map((d) => {
      const v = d[path];
      if (v === undefined) return d;
      return { ...d, [path]: Array.isArray(v) ? v.map((x) => byId.get(x)).filter(Boolean) : (byId.get(v) ?? null) };
    });
  }

  async deleteOne(filter: Filter) {
    const [row] = await this.select(filter, { limit: 1 });
    if (!row) return { acknowledged: true, deletedCount: 0 };
    const r = await this.exec({ sql: `DELETE FROM "${this.table}" WHERE id = ?1`, args: [row.id] });
    return { acknowledged: true, deletedCount: r.rowsAffected };
  }

  async deleteMany(filter: Filter) {
    const p = new Params();
    const r = await this.exec({ sql: `DELETE FROM "${this.table}" WHERE ${compileFilter(this.schema, filter, p)}`, args: p.args });
    return { acknowledged: true, deletedCount: r.rowsAffected };
  }

  async aggregate(pipeline: Obj[]) {
    const [first, ...rest] = pipeline;
    const hasMatch = first && '$match' in first;
    const rows = await this.select(hasMatch ? first.$match : {});
    return runPipeline(
      rows.map((r) => r.doc),
      hasMatch ? rest : pipeline,
    );
  }
}

/* ================= public model API ================= */
export interface Model {
  new (doc?: Obj): any;
  modelName: string;
  schema: Schema;
  find(filter?: Filter, select?: string): Query<any[], Lean[]>;
  findOne(filter?: Filter, select?: string): Query<any, Lean | null>;
  findById(id: unknown, select?: string): Query<any, Lean | null>;
  findOneAndUpdate(filter: Filter, update: Obj, opts?: { new?: boolean; upsert?: boolean; runValidators?: boolean }): Query<any, Lean | null>;
  findByIdAndUpdate(id: unknown, update: Obj, opts?: { new?: boolean; upsert?: boolean; runValidators?: boolean }): Query<any, Lean | null>;
  findOneAndDelete(filter: Filter): Query<any, Lean | null>;
  findByIdAndDelete(id: unknown): Query<any, Lean | null>;
  create(doc: Obj): Promise<any>;
  create(docs: Obj[]): Promise<any[]>;
  insertMany(docs: Obj[]): Promise<any[]>;
  updateOne(filter: Filter, update: Obj, opts?: { upsert?: boolean; runValidators?: boolean }): Promise<{ acknowledged: boolean; matchedCount: number; modifiedCount: number; upsertedCount: number; upsertedId?: string }>;
  updateMany(filter: Filter, update: Obj, opts?: { upsert?: boolean }): Promise<{ acknowledged: boolean; matchedCount: number; modifiedCount: number; upsertedCount: number }>;
  deleteOne(filter: Filter): Promise<{ acknowledged: boolean; deletedCount: number }>;
  deleteMany(filter?: Filter): Promise<{ acknowledged: boolean; deletedCount: number }>;
  countDocuments(filter?: Filter): Promise<number>;
  exists(filter: Filter): Promise<{ _id: string } | null>;
  aggregate<R = Lean>(pipeline: Obj[]): Promise<R[]>;
  bulkWrite(ops: Obj[]): Promise<{ ok: 1 }>;
  ensureTable(): Promise<void>;
}

const byId = (m: ModelImpl, id: unknown): Filter | null => {
  if (id === null || id === undefined) return null;
  const raw = typeof id === 'object' && id && '_id' in id ? (id as { _id: unknown })._id : id;
  if (m.schema.idType === 'objectId' && (typeof raw !== 'string' || !/^[a-f\d]{24}$/i.test(raw))) throw new CastError('ObjectId', id, '_id');
  return { _id: raw };
};
const NONE = { _id: { $in: [] } };

export function model(name: string, schema: Schema): Model {
  const m = new ModelImpl(name, schema);
  registry.set(name, m);

  const create = async (data: Obj) => new Doc(data).save();

  class Doc extends Document {
    static modelName = name;
    static schema = schema;
    constructor(data: Obj = {}) {
      super(m, data, true);
    }
    static find(filter: Filter = {}, select?: string) {
      const q = new Query<any[]>(m, 'find', filter);
      return select ? q.select(select) : q;
    }
    static findOne(filter: Filter = {}, select?: string) {
      const q = new Query<any>(m, 'findOne', filter);
      return select ? q.select(select) : q;
    }
    static findById(id: unknown, select?: string) {
      return Doc.findOne(byId(m, id) ?? NONE, select);
    }
    static findOneAndUpdate(filter: Filter, update: Obj, opts: { new?: boolean; upsert?: boolean; runValidators?: boolean } = {}) {
      return new Query<any>(m, 'findOneAndUpdate', filter, update, opts);
    }
    static findByIdAndUpdate(id: unknown, update: Obj, opts: { new?: boolean; upsert?: boolean; runValidators?: boolean } = {}) {
      return Doc.findOneAndUpdate(byId(m, id) ?? NONE, update, opts);
    }
    static findOneAndDelete(filter: Filter) {
      return new Query<any>(m, 'findOneAndDelete', filter);
    }
    static findByIdAndDelete(id: unknown) {
      return Doc.findOneAndDelete(byId(m, id) ?? NONE);
    }
    static async create(data: Obj | Obj[]) {
      if (Array.isArray(data)) {
        const out = [];
        for (const d of data) out.push(await create(d));
        return out;
      }
      return create(data);
    }
    static insertMany(docs: Obj[]) {
      return Doc.create(docs);
    }
    static async updateOne(filter: Filter, update: Obj, opts: { upsert?: boolean; runValidators?: boolean } = {}) {
      const r = await m.writeOne(filter, update, opts);
      return {
        acknowledged: true,
        matchedCount: r && !r.upserted ? 1 : 0,
        modifiedCount: r && !r.upserted ? 1 : 0,
        upsertedCount: r?.upserted ? 1 : 0,
        ...(r?.upserted ? { upsertedId: String(r.doc._id) } : {}),
      };
    }
    static updateMany(filter: Filter, update: Obj, opts: { upsert?: boolean } = {}) {
      return m.writeMany(filter, update, opts);
    }
    static deleteOne(filter: Filter) {
      return m.deleteOne(filter);
    }
    static deleteMany(filter: Filter = {}) {
      return m.deleteMany(filter);
    }
    static countDocuments(filter: Filter = {}) {
      return m.count(filter);
    }
    static async exists(filter: Filter) {
      const [row] = await m.select(filter, { limit: 1 });
      return row ? { _id: row.id } : null;
    }
    static aggregate(pipeline: Obj[]) {
      return m.aggregate(pipeline);
    }
    static async bulkWrite(ops: Obj[]) {
      for (const op of ops) {
        if (op.updateOne) await Doc.updateOne(op.updateOne.filter, op.updateOne.update, { upsert: op.updateOne.upsert });
        else if (op.updateMany) await Doc.updateMany(op.updateMany.filter, op.updateMany.update, { upsert: op.updateMany.upsert });
        else if (op.insertOne) await Doc.create(op.insertOne.document);
        else if (op.deleteOne) await m.deleteOne(op.deleteOne.filter);
        else if (op.deleteMany) await m.deleteMany(op.deleteMany.filter);
        else throw new Error(`Unsupported bulkWrite op: ${Object.keys(op).join(',')}`);
      }
      return { ok: 1 as const };
    }
    static ensureTable() {
      return m.ensure();
    }
  }
  Object.defineProperty(Doc, 'name', { value: name });
  return Doc as unknown as Model;
}
