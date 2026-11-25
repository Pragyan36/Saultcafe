import mongoose, { Schema } from 'mongoose';

export const ORDER_STATUS = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED', 'REFUNDED'] as const;
export type OrderStatus = (typeof ORDER_STATUS)[number];
export const PAYMENT_STATUS = ['unpaid', 'awaiting_payment', 'paid', 'failed', 'refunded'] as const;

const lineSchema = new Schema(
  {
    menuItem: { type: Schema.Types.ObjectId, ref: 'MenuItem', required: true },
    name: { type: String, required: true },
    unitPriceCents: { type: Number, required: true },
    variation: { id: String, name: String, priceCents: Number },
    options: [{ group: String, name: String, priceCents: Number, choiceId: String, _id: false }],
    qty: { type: Number, required: true, min: 1 },
    lineTotalCents: { type: Number, required: true },
    note: String,
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    number: { type: String, required: true, unique: true },
    publicId: { type: String, required: true, unique: true },
    trackingTokenHash: { type: String, required: true, select: false },
    customer: { type: Schema.Types.ObjectId, ref: 'Customer' },
    contact: {
      name: { type: String, required: true, maxlength: 100 },
      phone: { type: String, required: true, maxlength: 20 },
      email: { type: String, default: '', maxlength: 254 },
    },
    fulfilment: { type: String, enum: ['pickup', 'delivery'], required: true },
    address: { street: String, suburb: String, postcode: String },
    scheduledFor: { type: Date, required: true },
    scheduledLabel: { type: String, required: true },
    asap: { type: Boolean, default: false },
    items: { type: [lineSchema], validate: (v: unknown[]) => v.length > 0 },
    subtotalCents: { type: Number, required: true },
    discountCents: { type: Number, default: 0 },
    deliveryFeeCents: { type: Number, default: 0 },
    totalCents: { type: Number, required: true },
    gstCents: { type: Number, required: true },
    coupon: { type: Schema.Types.ObjectId, ref: 'Coupon' },
    couponCode: String,
    notes: { type: String, default: '', maxlength: 500 },
    status: { type: String, enum: ORDER_STATUS, default: 'PENDING' },
    statusHistory: [{ status: String, at: Date, by: String, note: String, _id: false }],
    paymentMethod: { type: String, enum: ['in_store', 'card'], required: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUS, required: true },
    payment: { type: Schema.Types.ObjectId, ref: 'Payment' },
  },
  { timestamps: true },
);
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ scheduledFor: 1 });
orderSchema.index({ 'contact.phone': 1, coupon: 1 });
export const Order = mongoose.model('Order', orderSchema);
export type OrderDoc = InstanceType<typeof Order>;

const paymentSchema = new Schema(
  {
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    provider: { type: String, enum: ['stripe', 'in_store'], required: true },
    providerRef: { type: String },
    amountCents: { type: Number, required: true },
    refundedCents: { type: Number, default: 0 },
    currency: { type: String, default: 'AUD' },
    status: { type: String, enum: ['pending', 'paid', 'failed', 'refunded', 'partially_refunded'], default: 'pending' },
    /** Processed webhook event ids — makes webhook handling idempotent. */
    events: [{ id: String, type: { type: String }, at: Date, _id: false }],
  },
  { timestamps: true },
);
paymentSchema.index({ providerRef: 1 }, { unique: true, sparse: true });
export const Payment = mongoose.model('Payment', paymentSchema);
