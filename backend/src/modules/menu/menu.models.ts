import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

const cents = { type: Number, required: true, min: 0, max: 10_000_00, validate: Number.isInteger };

/* ---------- MenuCategory ---------- */
const categorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 90 },
    description: { type: String, default: '', maxlength: 500 },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    image: { type: Schema.Types.ObjectId, ref: 'FileAsset' },
    deletedAt: Date,
  },
  { timestamps: true },
);
categorySchema.index({ isActive: 1, sortOrder: 1 });
export const MenuCategory = mongoose.model('MenuCategory', categorySchema);

/* ---------- ProductOption (a reusable option group such as "Sauce") ---------- */
const choiceSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  priceCents: { ...cents, default: 0 },
  isAvailable: { type: Boolean, default: true },
});
const optionSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    /** Admin-only label to tell apart groups with the same public name. */
    internalName: { type: String, trim: true, maxlength: 80, default: '' },
    minSelect: { type: Number, default: 0, min: 0, max: 20 },
    maxSelect: { type: Number, default: 1, min: 1, max: 20 },
    choices: { type: [choiceSchema], validate: (v: unknown[]) => v.length > 0 && v.length <= 40 },
    deletedAt: Date,
  },
  { timestamps: true },
);
optionSchema.pre('validate', function () {
  if (this.minSelect > this.maxSelect) this.invalidate('minSelect', 'Minimum cannot be more than maximum.');
});
export const ProductOption = mongoose.model('ProductOption', optionSchema);

/* ---------- ProductVariation (embedded; e.g. Regular / Large) ---------- */
const variationSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  /** Absolute price for this variation; replaces the item's base price. */
  priceCents: cents,
  isDefault: { type: Boolean, default: false },
  isAvailable: { type: Boolean, default: true },
});

/* ---------- MenuItem ---------- */
export const DIETARY = ['vegetarian', 'vegan', 'gluten-free', 'dairy-free'] as const;
const itemSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 110 },
    description: { type: String, default: '', maxlength: 600 },
    category: { type: Schema.Types.ObjectId, ref: 'MenuCategory', required: true },
    priceCents: cents,
    image: { type: Schema.Types.ObjectId, ref: 'FileAsset' },
    badges: { type: [{ type: String, trim: true, maxlength: 30 }], default: [] },
    dietary: { type: [{ type: String, enum: DIETARY }], default: [] },
    isAvailable: { type: Boolean, default: true },
    /** Shown in the homepage "Popular" section. */
    isFeatured: { type: Boolean, default: false },
    /** Position within "Popular" (lower first). */
    featuredSort: { type: Number, default: 0 },
    /** Shown in the homepage "Big plates" specials section. */
    isSpecial: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
    variations: { type: [variationSchema], default: [] },
    optionGroups: [{ type: Schema.Types.ObjectId, ref: 'ProductOption' }],
    deletedAt: Date,
  },
  { timestamps: true },
);
itemSchema.index({ category: 1, sortOrder: 1 });
itemSchema.index({ isFeatured: 1 });
itemSchema.index({ name: 'text', description: 'text' });
itemSchema.pre('validate', function () {
  const defaults = this.variations.filter((v) => v.isDefault).length;
  if (this.variations.length && defaults !== 1) this.invalidate('variations', 'Pick exactly one default variation.');
});
export type MenuItemT = InferSchemaType<typeof itemSchema>;
export type MenuItemDoc = HydratedDocument<MenuItemT>;
export const MenuItem = mongoose.model('MenuItem', itemSchema);
