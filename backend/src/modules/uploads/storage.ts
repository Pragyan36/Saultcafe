import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { env, features } from '../../config/env.js';
import { badRequest } from '../../utils/http.js';

export const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');

export const LIMITS = { image: 8 * 1024 * 1024, video: 60 * 1024 * 1024 };
const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const VIDEO_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

if (features.cloudinary) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export interface Stored {
  provider: 'local' | 'cloudinary';
  url: string;
  publicId: string;
  kind: 'image' | 'video';
  mime: string;
  bytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
}

/**
 * Validates by magic bytes (never trusts the browser's MIME type or file name), re-encodes images
 * with sharp (strips EXIF/GPS and any embedded payloads), then stores on Cloudinary or local disk.
 */
export async function storeUpload(buf: Buffer): Promise<Stored> {
  const ft = await fileTypeFromBuffer(buf);
  if (!ft) throw badRequest('That file type is not allowed. Use JPG, PNG, WebP, MP4 or WebM.');
  const isImage = IMAGE_MIME.has(ft.mime);
  const isVideo = VIDEO_MIME.has(ft.mime);
  if (!isImage && !isVideo) throw badRequest('That file type is not allowed. Use JPG, PNG, WebP, MP4 or WebM.');
  if (isImage && buf.length > LIMITS.image) throw badRequest('Images must be 8 MB or smaller.');
  if (isVideo && buf.length > LIMITS.video) throw badRequest('Videos must be 60 MB or smaller.');

  let data = buf;
  let mime = ft.mime;
  let ext = ft.ext;
  let width: number | undefined;
  let height: number | undefined;
  if (isImage) {
    const img = sharp(buf, { limitInputPixels: 50_000_000 }).rotate();
    const out = await img.resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    data = out.data;
    width = out.info.width;
    height = out.info.height;
    mime = 'image/webp';
    ext = 'webp';
  }

  const id = crypto.randomBytes(16).toString('hex');
  if (features.cloudinary) {
    const res = await new Promise<{ secure_url: string; public_id: string; width?: number; height?: number; duration?: number; bytes: number }>((resolve, reject) => {
      cloudinary.uploader
        .upload_stream({ folder: 'sault', public_id: id, resource_type: isVideo ? 'video' : 'image', overwrite: false }, (err, r) =>
          err || !r ? reject(err ?? new Error('upload failed')) : resolve(r as never),
        )
        .end(data);
    });
    return {
      provider: 'cloudinary',
      url: res.secure_url,
      publicId: res.public_id,
      kind: isVideo ? 'video' : 'image',
      mime,
      bytes: res.bytes,
      width: res.width ?? width,
      height: res.height ?? height,
      durationSec: res.duration,
    };
  }
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const name = `${id}.${ext}`;
  await fs.writeFile(path.join(UPLOAD_DIR, name), data, { flag: 'wx' });
  return { provider: 'local', url: `/uploads/${name}`, publicId: name, kind: isVideo ? 'video' : 'image', mime, bytes: data.length, width, height };
}

export async function removeStored(a: { provider: string; publicId?: string | null; kind: string }) {
  if (!a.publicId) return;
  if (a.provider === 'cloudinary' && features.cloudinary) {
    await cloudinary.uploader.destroy(a.publicId, { resource_type: a.kind === 'video' ? 'video' : 'image' });
  } else if (a.provider === 'local' && /^[a-f0-9]{32}\.[a-z0-9]{2,5}$/.test(a.publicId)) {
    await fs.rm(path.join(UPLOAD_DIR, a.publicId), { force: true });
  }
}
