import { model, Schema, type InferSchemaType, type HydratedDocument, Types } from '../../db/index.js';
import { ALL_PERMISSIONS } from './permissions.js';

/* ---------- Permission ---------- */
const permissionSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, enum: ALL_PERMISSIONS },
    group: { type: String, required: true },
    description: { type: String, required: true },
  },
  { timestamps: true },
);
export const Permission = model('Permission', permissionSchema);

/* ---------- Role ---------- */
const roleSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 60 },
    description: { type: String, default: '', maxlength: 300 },
    permissions: { type: [{ type: String, enum: ALL_PERMISSIONS }], default: [] },
    isSystem: { type: Boolean, default: false },
    /** Bumped on every change so cached permission sets in tokens can be invalidated. */
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
export type RoleDoc = HydratedDocument<InferSchemaType<typeof roleSchema>>;
export const Role = model('Role', roleSchema);

/* ---------- User (staff) ---------- */
const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: Schema.Types.ObjectId, ref: 'Role', required: true },
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: false },
    lastLoginAt: Date,
    failedLogins: { type: Number, default: 0 },
    lockedUntil: Date,
    passwordChangedAt: Date,
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },
    deletedAt: Date,
  },
  { timestamps: true },
);
userSchema.set('toJSON', {
  transform: (_doc, ret: Record<string, unknown>) => {
    delete ret.passwordHash;
    delete ret.resetTokenHash;
    delete ret.resetTokenExpires;
    delete ret.__v;
    return ret;
  },
});
export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;
export const User = model('User', userSchema);

/* ---------- RefreshToken ---------- */
const refreshTokenSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    family: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    replacedBy: String,
    remember: { type: Boolean, default: false },
    ip: String,
    userAgent: String,
  },
  { timestamps: true },
);
// Expired tokens are removed by the database sweeper (TTL index).
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RefreshToken = model('RefreshToken', refreshTokenSchema);

export type ObjectId = Types.ObjectId;
