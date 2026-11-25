import mongoose, { Schema, type InferSchemaType } from 'mongoose';

/** Any stored image or video. Local disk or Cloudinary. `isProtected` assets (original hero, logo) can't be deleted. */
const fileAssetSchema = new Schema(
  {
    provider: { type: String, enum: ['local', 'cloudinary', 'static'], required: true },
    url: { type: String, required: true },
    publicId: String,
    kind: { type: String, enum: ['image', 'video'], required: true },
    mime: { type: String, required: true },
    bytes: Number,
    width: Number,
    height: Number,
    durationSec: Number,
    alt: { type: String, default: '', maxlength: 300 },
    originalName: { type: String, maxlength: 200 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    isProtected: { type: Boolean, default: false },
    deletedAt: Date,
  },
  { timestamps: true },
);
fileAssetSchema.index({ kind: 1, createdAt: -1 });

export type FileAssetT = InferSchemaType<typeof fileAssetSchema>;
export const FileAsset = mongoose.model('FileAsset', fileAssetSchema);
