import { Router } from 'express';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { ah } from '../../utils/http.js';
import { escapeRegex, objectId } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { AuditLog } from './audit.js';

export const auditRouter = Router();

auditRouter.get(
  '/',
  permit('audit.read'),
  ah(async (req, res) => {
    const q = parse(
      pageQuery.extend({
        entity: z.string().trim().max(60).optional(),
        action: z.string().trim().max(60).optional(),
        actor: objectId.optional(),
        entityId: z.string().trim().max(60).optional(),
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
      }),
      req.query,
    );
    const filter: Record<string, unknown> = {};
    if (q.entity) filter.entity = q.entity;
    if (q.action) filter.action = new RegExp(`^${escapeRegex(q.action)}`);
    if (q.actor) filter.actor = q.actor;
    if (q.entityId) filter.entityId = q.entityId;
    if (q.from || q.to) filter.createdAt = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
    const [items, total] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip(q)).limit(q.limit).lean(),
      AuditLog.countDocuments(filter),
    ]);
    res.json(paged(items, total, q));
  }),
);
