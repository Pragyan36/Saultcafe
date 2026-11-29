export { model, Document, Query, connect, disconnect, isConnected, ping, syncAll, clearAll, sweepExpired, startSweeper, type Model, type Lean } from './model.js';
export { Schema, newId, isValidId, CastError, ValidationError, DuplicateKeyError } from './schema.js';
export type { Types } from './schema.js';

/** Kept for model files that describe their document type; documents are loosely typed. */
export type InferSchemaType<_S> = any;
export type HydratedDocument<_T> = any;
