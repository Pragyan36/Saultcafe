import mongoose, { Schema } from 'mongoose';
import { badRequest } from '../../utils/http.js';

const couponSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 30 },
    description: { type: String, default: '', maxlength: 200 },
    type: { type: String, enum: ['percent', 'fixed'], required: true },
    /** percent: 1–100; fixed: cents */
    value: { type: Number, required: true, min: 1 },
    minSubtotalCents: { type: Number, default: 0, min: 0 },
    maxDiscountCents: { type: Number, default: 0, min: 0 }, // 0 = no cap
    startsAt: Date,
    endsAt: Date,
    usageLimit: { type: Number, default: 0, min: 0 }, // 0 = unlimited
    usedCount: { type: Number, default: 0 },
    perCustomerLimit: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
export const Coupon = mongoose.model('Coupon', couponSchema);
export type CouponDoc = InstanceType<typeof Coupon>;

/** Validates a code for a subtotal and returns the discount in cents (never more than the subtotal). */
export async function evaluateCoupon(code: string, subtotalCents: number, phone?: string, countUses?: (couponId: unknown, phone: string) => Promise<number>) {
  const c = await Coupon.findOne({ code: code.trim().toUpperCase() });
  const now = new Date();
  if (!c || !c.isActive || (c.startsAt && c.startsAt > now) || (c.endsAt && c.endsAt < now)) throw badRequest('That discount code is not valid.', { fields: { couponCode: 'Not a valid code.' } });
  if (c.usageLimit && c.usedCount >= c.usageLimit) throw badRequest('That discount code has been fully used.', { fields: { couponCode: 'Fully used.' } });
  if (subtotalCents < c.minSubtotalCents) {
    throw badRequest(`Spend $${(c.minSubtotalCents / 100).toFixed(2)} to use this code.`, { fields: { couponCode: 'Minimum spend not reached.' } });
  }
  if (c.perCustomerLimit && phone && countUses && (await countUses(c._id, phone)) >= c.perCustomerLimit) {
    throw badRequest("You've already used this code.", { fields: { couponCode: 'Already used.' } });
  }
  let discount = c.type === 'percent' ? Math.round((subtotalCents * Math.min(c.value, 100)) / 100) : c.value;
  if (c.maxDiscountCents) discount = Math.min(discount, c.maxDiscountCents);
  return { coupon: c, discountCents: Math.min(discount, subtotalCents) };
}

/** Atomically reserve one use; fails if another order took the last use. */
export async function redeemCoupon(id: unknown) {
  const r = await Coupon.findOneAndUpdate(
    { _id: id, isActive: true, $or: [{ usageLimit: 0 }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }] },
    { $inc: { usedCount: 1 } },
    { new: true },
  );
  if (!r) throw badRequest('That discount code has just been fully used.');
}
export const releaseCoupon = (id: unknown) => Coupon.updateOne({ _id: id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
