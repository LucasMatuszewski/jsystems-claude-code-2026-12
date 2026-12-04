// Pure image normalisation (no server-only import so unit tests can load it).
// Contract: docs/.agent-briefs/decision-copilot-T07.md, ADR-002 §3.1.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { Metadata } from 'sharp';

export type PhotoErrorCode = 'PHOTO_TOO_LARGE' | 'PHOTO_UNSUPPORTED_FORMAT' | 'PHOTO_BAD_ASPECT';

export class ImageError extends Error {
  code: PhotoErrorCode;
  messagePl: string;
  httpStatus: 413 | 415 | 422;
  constructor(code: PhotoErrorCode, messagePl: string, httpStatus: 413 | 415 | 422) {
    super(messagePl);
    this.name = 'ImageError';
    this.code = code;
    this.messagePl = messagePl;
    this.httpStatus = httpStatus;
  }
}

export type ProcessedImage = {
  detectedFormat: 'jpeg' | 'png' | 'webp';
  originalExt: 'jpg' | 'png' | 'webp';
  original: Buffer;
  originalBytes: number;
  modelJpeg: Buffer;
  modelBytes: number;
  width: number;
  height: number;
};

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MODEL_MAX_BYTES = 1024 * 1024;
const MODEL_MAX_SIDE = 1568;
const MODEL_MIN_SIDE = 256;
const ID_RE = /^[A-Za-z0-9_-]+$/;

type Dims = { w: number; h: number };

const tooLarge = () => new ImageError('PHOTO_TOO_LARGE', 'Plik przekracza limit 10 MB', 413);
const unsupported = () => new ImageError('PHOTO_UNSUPPORTED_FORMAT', 'Dozwolone formaty: JPEG, PNG, WebP', 415);
const badAspect = () => new ImageError('PHOTO_BAD_ASPECT', 'Zdjęcie ma nietypowe proporcje', 422);

/** Downscale to fit the 1568 px box (no enlargement), then upscale if the shorter side < 256. */
function planDims(srcW: number, srcH: number): Dims | null {
  const s1 = Math.min(1, MODEL_MAX_SIDE / Math.max(srcW, srcH));
  let w = Math.max(1, Math.round(srcW * s1));
  let h = Math.max(1, Math.round(srcH * s1));
  if (Math.min(w, h) < MODEL_MIN_SIDE) {
    const s2 = MODEL_MIN_SIDE / Math.min(w, h);
    w = Math.round(w * s2);
    h = Math.round(h * s2);
  }
  if (Math.max(w, h) > MODEL_MAX_SIDE || Math.min(w, h) < MODEL_MIN_SIDE) return null;
  return { w, h };
}

/** Size fallback: scale by 0.85 but keep the shorter side at or above 256 px. */
function scaleDown(d: Dims): Dims | null {
  const w = Math.round(d.w * 0.85);
  const h = Math.round(d.h * 0.85);
  if (Math.min(w, h) < MODEL_MIN_SIDE) return null;
  return { w, h };
}

async function encodeModel(bytes: Buffer, d: Dims, quality: number): Promise<Buffer> {
  return sharp(bytes)
    .rotate()
    .flatten({ background: '#ffffff' })
    .toColorspace('srgb')
    .resize({ width: d.w, height: d.h, fit: 'fill' })
    .jpeg({ quality })
    .toBuffer();
}

export async function processImage(bytes: Buffer): Promise<ProcessedImage> {
  if (bytes.length > MAX_UPLOAD_BYTES) throw tooLarge();

  let meta: Metadata;
  try {
    meta = await sharp(bytes).metadata();
  } catch {
    throw unsupported();
  }
  const format = meta.format;
  if (format !== 'jpeg' && format !== 'png' && format !== 'webp') throw unsupported();

  // EXIF orientation 5-8 means the stored pixels are rotated 90 degrees.
  const swapped = (meta.orientation ?? 1) >= 5;
  const srcW = swapped ? meta.height : meta.width;
  const srcH = swapped ? meta.width : meta.height;
  if (!srcW || !srcH) throw unsupported();

  let dims = planDims(srcW, srcH);
  if (!dims) throw badAspect();

  let jpeg: Buffer;
  try {
    jpeg = await encodeModel(bytes, dims, 82);
    if (jpeg.length > MODEL_MAX_BYTES) jpeg = await encodeModel(bytes, dims, 60);
    while (jpeg.length > MODEL_MAX_BYTES) {
      const next = scaleDown(dims);
      if (!next) throw badAspect();
      dims = next;
      jpeg = await encodeModel(bytes, dims, 60);
    }
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw unsupported();
  }

  const out = await sharp(jpeg).metadata();
  return {
    detectedFormat: format,
    originalExt: format === 'jpeg' ? 'jpg' : format,
    original: bytes,
    originalBytes: bytes.length,
    modelJpeg: jpeg,
    modelBytes: jpeg.length,
    width: out.width ?? dims.w,
    height: out.height ?? dims.h,
  };
}

export async function storePhoto(
  uploadsDir: string,
  caseId: string,
  photoId: string,
  img: ProcessedImage,
): Promise<{ originalPath: string; modelPath: string }> {
  if (!ID_RE.test(caseId) || !ID_RE.test(photoId)) {
    throw new Error('Nieprawidłowy identyfikator zdjęcia');
  }
  const originalPath = `${caseId}/${photoId}-original.${img.originalExt}`;
  const modelPath = `${caseId}/${photoId}-model.jpg`;
  await mkdir(path.join(uploadsDir, caseId), { recursive: true });
  await writeFile(path.join(uploadsDir, originalPath), img.original);
  await writeFile(path.join(uploadsDir, modelPath), img.modelJpeg);
  return { originalPath, modelPath };
}

export function decodeDataUrl(url: string): { mediaType: string; bytes: Buffer } | null {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(url);
  if (!m) return null;
  const mediaType = (m[1] ?? '').toLowerCase();
  const bytes = Buffer.from(m[2] ?? '', 'base64');
  if (!mediaType || bytes.length === 0) return null;
  return { mediaType, bytes };
}
