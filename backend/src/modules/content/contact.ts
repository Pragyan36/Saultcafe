import { Router } from 'express';
import mongoose, { Schema } from 'mongoose';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { publicWriteLimiter } from '../../middleware/rateLimit.js';
import { parse } from '../../middleware/validate.js';
import { ah, notFound } from '../../utils/http.js';
import { idParams } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { sendMail } from '../notifications/mailer.js';
import { getSettings } from '../settings/settings.js';
import { notify } from '../notifications/notifications.js';

const msgSchema = new Schema(
  {
    name: { type: String, required: true, maxlength: 100 },
    email: { type: String, required: true, maxlength: 254 },
    phone: { type: String, default: '', maxlength: 30 },
    message: { type: String, required: true, maxlength: 3000 },
    status: { type: String, enum: ['new', 'read', 'archived'], default: 'new' },
    ip: String,
  },
  { timestamps: true },
);
msgSchema.index({ status: 1, createdAt: -1 });
export const ContactMessage = mongoose.model('ContactMessage', msgSchema);

export const contactPublicRouter = Router();
contactPublicRouter.post(
  '/',
  publicWriteLimiter,
  ah(async (req, res) => {
    const body = parse(
      z
        .object({
          name: z.string().trim().min(1, 'Enter your name.').max(100),
          email: z.string().trim().email('Enter a valid email.').max(254),
          phone: z.string().trim().max(30).default(''),
          message: z.string().trim().min(5, 'Add a short message.').max(3000),
          website: z.string().max(0).optional(), // honeypot: real people leave it empty
        })
        .strict(),
      req.body,
    );
    const { website: _hp, ...data } = body;
    await ContactMessage.create({ ...data, ip: req.ip });
    const s = await getSettings();
    await notify({ type: 'contact.new', title: `Message from ${data.name}`, body: data.message.slice(0, 140), link: '/admin/messages', audience: 'customers.read' });
    if (s.email && s.notifications?.emailStaffOnContact !== false) {
      await sendMail({
        to: s.email,
        kind: 'contact',
        subject: `Website message from ${data.name}`,
        text: `${data.name} <${data.email}>${data.phone ? ` · ${data.phone}` : ''}\n\n${data.message}`,
      });
    }
    res.status(201).json({ ok: true });
  }),
);

export const contactAdminRouter = Router();
contactAdminRouter.get(
  '/',
  permit('customers.read'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ status: z.enum(['new', 'read', 'archived']).optional() }), req.query);
    const filter = q.status ? { status: q.status } : { status: { $ne: 'archived' } };
    const [items, total] = await Promise.all([
      ContactMessage.find(filter).sort({ createdAt: -1 }).skip(skip(q)).limit(q.limit).lean(),
      ContactMessage.countDocuments(filter),
    ]);
    res.json(paged(items, total, q));
  }),
);
contactAdminRouter.patch(
  '/:id',
  permit('customers.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { status } = parse(z.object({ status: z.enum(['new', 'read', 'archived']) }).strict(), req.body);
    const m = await ContactMessage.findByIdAndUpdate(id, { status }, { new: true });
    if (!m) throw notFound();
    res.json(m);
  }),
);
