import mongoose, { Schema } from 'mongoose';
import type { Request } from 'express';
import { logger } from '../../config/logger.js';

const auditSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    actorEmail: String,
    action: { type: String, required: true },
    entity: { type: String, required: true },
    entityId: String,
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    ip: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditSchema.index({ entity: 1, entityId: 1 });
auditSchema.index({ createdAt: -1 });
auditSchema.index({ actor: 1, createdAt: -1 });

export const AuditLog = mongoose.model('AuditLog', auditSchema);

const SECRET_KEYS = /pass(word)?|hash|token|secret/i;

/** Deep copy without secrets, safe to store. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const src =
      typeof (value as { toObject?: () => unknown }).toObject === 'function'
        ? (value as { toObject: () => Record<string, unknown> }).toObject()
        : (value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) {
      if (k === '__v') continue;
      out[k] = SECRET_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

export interface AuditInput {
  action: string;
  entity: string;
  entityId?: string | { toString(): string };
  before?: unknown;
  after?: unknown;
}

/** Writes an audit entry. Never throws: auditing must not break the request. */
export async function audit(req: Request | null, input: AuditInput, actorOverride?: { id: string; email: string }) {
  try {
    const actor = actorOverride ?? (req?.user ? { id: req.user.id, email: req.user.email } : undefined);
    await AuditLog.create({
      actor: actor?.id,
      actorEmail: actor?.email,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId?.toString(),
      before: redact(input.before),
      after: redact(input.after),
      ip: req?.ip,
      userAgent: req?.get('user-agent')?.slice(0, 300),
    });
  } catch (err) {
    logger.error({ err }, 'audit write failed');
  }
}
