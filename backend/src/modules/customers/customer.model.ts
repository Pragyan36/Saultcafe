import mongoose, { Schema } from 'mongoose';

/** A guest who ordered or booked. Identified by phone (normalised). No password: customers don't log in. */
const customerSchema = new Schema(
  {
    name: { type: String, required: true, maxlength: 100 },
    phone: { type: String, required: true, unique: true, maxlength: 20 },
    email: { type: String, default: '', maxlength: 254 },
    marketingOptIn: { type: Boolean, default: false },
    orderCount: { type: Number, default: 0 },
    totalSpentCents: { type: Number, default: 0 },
    reservationCount: { type: Number, default: 0 },
    lastOrderAt: Date,
    lastVisitAt: Date,
    notes: { type: String, default: '', maxlength: 1000 },
    tags: { type: [String], default: [] },
  },
  { timestamps: true },
);
customerSchema.index({ email: 1 }, { sparse: true });
customerSchema.index({ name: 'text', email: 'text', phone: 'text' });
customerSchema.index({ lastOrderAt: -1 });
export const Customer = mongoose.model('Customer', customerSchema);

/** Find or create by phone, refreshing name/email to the latest given. */
export async function upsertCustomer(c: { name: string; phone: string; email?: string }) {
  return Customer.findOneAndUpdate(
    { phone: c.phone },
    { $set: { name: c.name, ...(c.email ? { email: c.email } : {}) }, $setOnInsert: { phone: c.phone } },
    { upsert: true, new: true },
  );
}

/** Atomic counters for human-readable numbers (S-000123). */
const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } });
export const Counter = mongoose.model('Counter', counterSchema);
export async function nextSeq(name: string) {
  const c = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return c!.seq;
}
