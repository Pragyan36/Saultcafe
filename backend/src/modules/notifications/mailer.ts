import mongoose, { Schema } from 'mongoose';
import nodemailer, { type Transporter } from 'nodemailer';
import { env, features } from '../../config/env.js';
import { logger } from '../../config/logger.js';

/**
 * Every email is recorded in EmailOutbox. If SMTP is configured it is also sent;
 * otherwise it stays `not_configured` so the owner can see what would have gone out.
 */
const outboxSchema = new Schema(
  {
    to: { type: String, required: true },
    subject: { type: String, required: true },
    text: { type: String, required: true },
    html: String,
    kind: String,
    status: { type: String, enum: ['queued', 'sent', 'failed', 'not_configured'], default: 'queued' },
    error: String,
    sentAt: Date,
  },
  { timestamps: true },
);
outboxSchema.index({ createdAt: -1 });
export const EmailOutbox = mongoose.model('EmailOutbox', outboxSchema);

let transporter: Transporter | null = null;
function getTransport(): Transporter | null {
  if (!features.smtp) return null;
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return transporter;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  kind?: string;
}

export async function sendMail(mail: Mail): Promise<void> {
  const record = await EmailOutbox.create({ ...mail });
  const t = getTransport();
  if (!t) {
    record.status = 'not_configured';
    await record.save();
    logger.info({ to: mail.to, subject: mail.subject }, 'email not sent: SMTP not configured (saved to outbox)');
    return;
  }
  try {
    await t.sendMail({ from: env.MAIL_FROM, ...mail });
    record.status = 'sent';
    record.sentAt = new Date();
  } catch (err) {
    record.status = 'failed';
    record.error = err instanceof Error ? err.message : String(err);
    logger.error({ err, to: mail.to }, 'email send failed');
  }
  await record.save();
}
