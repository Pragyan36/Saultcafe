import { Router } from 'express';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse, parsePatch } from '../../middleware/validate.js';
import { ah, notFound } from '../../utils/http.js';
import { escapeRegex, idParams } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { audit } from '../audit/audit.js';
import { Order } from '../orders/order.models.js';
import { Reservation } from '../reservations/reservations.js';
import { Customer } from './customer.model.js';

export const customersAdminRouter = Router();

customersAdminRouter.get(
  '/',
  permit('customers.read'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ q: z.string().trim().max(80).optional(), sort: z.enum(['recent', 'spend', 'orders', 'name']).default('recent') }), req.query);
    const filter: Record<string, unknown> = {};
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { phone: new RegExp(escapeRegex(q.q.replace(/[\s()-]/g, '').replace(/^0/, ''))) }];
    }
    const sort = { recent: { lastOrderAt: -1, updatedAt: -1 }, spend: { totalSpentCents: -1 }, orders: { orderCount: -1 }, name: { name: 1 } }[q.sort] as Record<string, 1 | -1>;
    const [items, total] = await Promise.all([Customer.find(filter).sort(sort).skip(skip(q)).limit(q.limit).lean(), Customer.countDocuments(filter)]);
    res.json(paged(items, total, q));
  }),
);

customersAdminRouter.get(
  '/:id',
  permit('customers.read'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const c = await Customer.findById(id).lean();
    if (!c) throw notFound();
    const [orders, reservations] = await Promise.all([
      Order.find({ customer: c._id }).sort({ createdAt: -1 }).limit(50).select('number totalCents status createdAt fulfilment').lean(),
      Reservation.find({ 'contact.phone': c.phone }).sort({ date: -1 }).limit(50).select('code date startMin partySize status').lean(),
    ]);
    res.json({ ...c, orders, reservations });
  }),
);

customersAdminRouter.patch(
  '/:id',
  permit('customers.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const b = parsePatch(
      z.object({ notes: z.string().trim().max(1000), tags: z.array(z.string().trim().min(1).max(30)).max(10), marketingOptIn: z.boolean() }).partial().strict(),
      req.body,
    );
    const c = await Customer.findById(id);
    if (!c) throw notFound();
    const before = c.toObject();
    c.set(b);
    await c.save();
    await audit(req, { action: 'customer.update', entity: 'Customer', entityId: c._id, before, after: c });
    res.json(c);
  }),
);
