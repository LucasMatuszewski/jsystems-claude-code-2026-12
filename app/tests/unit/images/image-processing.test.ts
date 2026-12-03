import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ImageError,
  decodeDataUrl,
  processImage,
  storePhoto,
  type ProcessedImage,
} from '../../../src/server/images/core';

const EXAMPLES = path.resolve(__dirname, '../../../../assets/example-images');
const MB = 1024 * 1024;

// Real photos only (assets/example-images README). Detected format is by content, not extension.
const PHOTOS = [
  { file: 'laptop-1.png', detected: 'jpeg' },
  { file: 'laptop-2.webp', detected: 'webp' },
  { file: 'phone-1.jpg', detected: 'jpeg' },
  { file: 'phone-2.jpeg', detected: 'jpeg' },
  { file: 'phone-3.jpeg', detected: 'jpeg' },
] as const;

const results = new Map<string, { input: Buffer; out: ProcessedImage }>();

beforeAll(async () => {
  for (const p of PHOTOS) {
    const input = await readFile(path.join(EXAMPLES, p.file));
    results.set(p.file, { input, out: await processImage(input) });
  }
});

describe('processImage on the example photos', () => {
  for (const p of PHOTOS) {
    describe(p.file, () => {
      it(`detects ${p.detected} from content and keeps the original bytes unchanged`, () => {
        const { input, out } = results.get(p.file)!;
        expect(out.detectedFormat).toBe(p.detected);
        expect(out.original.equals(input)).toBe(true);
        expect(out.originalBytes).toBe(input.length);
      });

      it('produces a JPEG model image within 1 MB', () => {
        const { out } = results.get(p.file)!;
        expect(out.modelJpeg[0]).toBe(0xff);
        expect(out.modelJpeg[1]).toBe(0xd8);
        expect(out.modelBytes).toBe(out.modelJpeg.length);
        expect(out.modelBytes).toBeLessThanOrEqual(MB);
      });

      it('keeps the longer side <= 1568 and the shorter side >= 256', () => {
        const { out } = results.get(p.file)!;
        expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(1568);
        expect(Math.min(out.width, out.height)).toBeGreaterThanOrEqual(256);
      });

      it('reports width/height that match the model JPEG', async () => {
        const { out } = results.get(p.file)!;
        const meta = await sharp(out.modelJpeg).metadata();
        expect(meta.format).toBe('jpeg');
        expect(meta.width).toBe(out.width);
        expect(meta.height).toBe(out.height);
      });

      it('strips metadata (no EXIF, XMP, IPTC) from the model JPEG', async () => {
        const { out } = results.get(p.file)!;
        const meta = await sharp(out.modelJpeg).metadata();
        expect(meta.exif).toBeUndefined();
        expect(meta.xmp).toBeUndefined();
        expect(meta.iptc).toBeUndefined();
      });

      it('applies EXIF orientation: model aspect matches the rotated source', async () => {
        const { input, out } = results.get(p.file)!;
        const raw = await sharp(input).metadata();
        const swapped = (raw.orientation ?? 1) >= 5;
        const srcW = swapped ? raw.height! : raw.width!;
        const srcH = swapped ? raw.width! : raw.height!;
        expect(Math.abs(out.width / out.height - srcW / srcH)).toBeLessThan(0.01);
      });
    });
  }

  it('converts laptop-2.webp (WebP) to JPEG for the model', () => {
    const { out } = results.get('laptop-2.webp')!;
    expect(out.originalExt).toBe('webp');
    expect(out.modelJpeg[0]).toBe(0xff);
  });

  it('keeps the original extension for the stored original', () => {
    expect(results.get('laptop-1.png')!.out.originalExt).toBe('jpg');
    expect(results.get('laptop-2.webp')!.out.originalExt).toBe('webp');
  });
});

describe('processImage rejections', () => {
  it('rejects a buffer above 10 MB with PHOTO_TOO_LARGE (413) before decoding', async () => {
    const err = await processImage(Buffer.alloc(11 * MB)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ImageError);
    const e = err as ImageError;
    expect(e.code).toBe('PHOTO_TOO_LARGE');
    expect(e.httpStatus).toBe(413);
    expect(e.messagePl).toBe('Plik przekracza limit 10 MB');
  });

  it('rejects non-image bytes with PHOTO_UNSUPPORTED_FORMAT (415)', async () => {
    const err = (await processImage(Buffer.from('hello world')).catch((e: unknown) => e)) as ImageError;
    expect(err).toBeInstanceOf(ImageError);
    expect(err.code).toBe('PHOTO_UNSUPPORTED_FORMAT');
    expect(err.httpStatus).toBe(415);
    expect(err.messagePl).toBe('Dozwolone formaty: JPEG, PNG, WebP');
  });

  it('rejects a 3000x10 synthetic rectangle with PHOTO_BAD_ASPECT (422)', async () => {
    // Synthetic solid rectangle: allowed only for this geometric edge case (brief T07).
    const bytes = await sharp({
      create: { width: 3000, height: 10, channels: 3, background: { r: 200, g: 40, b: 40 } },
    })
      .png()
      .toBuffer();
    const err = (await processImage(bytes).catch((e: unknown) => e)) as ImageError;
    expect(err).toBeInstanceOf(ImageError);
    expect(err.code).toBe('PHOTO_BAD_ASPECT');
    expect(err.httpStatus).toBe(422);
    expect(err.messagePl).toBe('Zdjęcie ma nietypowe proporcje');
  });
});

describe('storePhoto', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 't07-store-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes original and model files under <caseId>/ and returns relative paths', async () => {
    const { out } = results.get('phone-2.jpeg')!;
    const paths = await storePhoto(dir, 'case-1', 'photo-1', out);
    expect(paths).toEqual({
      originalPath: 'case-1/photo-1-original.jpg',
      modelPath: 'case-1/photo-1-model.jpg',
    });
    const orig = await readFile(path.join(dir, paths.originalPath));
    const model = await readFile(path.join(dir, paths.modelPath));
    expect(orig.equals(out.original)).toBe(true);
    expect(model.equals(out.modelJpeg)).toBe(true);
    expect((await stat(path.join(dir, paths.modelPath))).size).toBeLessThanOrEqual(MB);
  });

  it('rejects ids that could escape the uploads directory', async () => {
    const { out } = results.get('phone-2.jpeg')!;
    await expect(storePhoto(dir, '../evil', 'photo-1', out)).rejects.toThrow();
    await expect(storePhoto(dir, 'case-1', '..\\x', out)).rejects.toThrow();
  });
});

describe('decodeDataUrl', () => {
  it('parses a base64 PNG data URL', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const parsed = decodeDataUrl(`data:image/png;base64,${png.toString('base64')}`);
    expect(parsed).not.toBeNull();
    expect(parsed!.mediaType).toBe('image/png');
    expect(parsed!.bytes.equals(png)).toBe(true);
  });

  it('rejects garbage and non-image data URLs', () => {
    expect(decodeDataUrl('not a url')).toBeNull();
    expect(decodeDataUrl('data:image/png;base64,')).toBeNull();
    expect(decodeDataUrl('data:text/plain;base64,aGVsbG8=')).toBeNull();
    expect(decodeDataUrl('https://example.com/a.png')).toBeNull();
  });
});
