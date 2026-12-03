# Brief T07 — Image normalisation (issue #10)

**Outcome:** for each example photo, a content-sniffed, EXIF-rotated, metadata-free JPEG ≤ 1 MB with the longer side ≤ 1568 px and both sides ≥ 256 px; the original bytes are kept.

**Read first:** `docs/ADR/002-decision-pipeline-jev.md` §3.1, §5 (`processImage`), §8 (Image processing row); `docs/PRD.md` AC-05…07, AC-15, §12 photo limits; `assets/example-images/README.md` (never describe photo content in tests). sharp docs: https://sharp.pixelplumbing.com/api-resize, /api-output, /api-operation (rotate). Frozen T03 contracts: `PHOTO_ERROR_CODES`, `MAX_PHOTO_BYTES` from `src/lib/schemas`.

Paths relative to `app/`.

## Editable files
`src/server/images/**`, `tests/unit/images/**`.

## Contract (binding)
`src/server/images/core.ts` (no `server-only`) re-exported by `src/server/images/index.ts` (`import 'server-only'`):
```ts
export class ImageError extends Error { code: 'PHOTO_TOO_LARGE'|'PHOTO_UNSUPPORTED_FORMAT'|'PHOTO_BAD_ASPECT'; messagePl: string; httpStatus: 413|415|422 }
export type ProcessedImage = { detectedFormat: 'jpeg'|'png'|'webp'; originalExt: 'jpg'|'png'|'webp';
  original: Buffer; originalBytes: number; modelJpeg: Buffer; modelBytes: number; width: number; height: number };
export async function processImage(bytes: Buffer): Promise<ProcessedImage>;
export async function storePhoto(uploadsDir: string, caseId: string, photoId: string, img: ProcessedImage):
  Promise<{ originalPath: string; modelPath: string }>; // relative to uploadsDir: `<caseId>/<photoId>-original.<ext>`, `<caseId>/<photoId>-model.jpg`
export function decodeDataUrl(url: string): { mediaType: string; bytes: Buffer } | null; // for chat image parts
```
Algorithm (ADR-002 §3.1): size > 10 MB → `PHOTO_TOO_LARGE` (413, 'Plik przekracza limit 10 MB') before decoding; sniff with `sharp(bytes).metadata()` — format must be jpeg/png/webp, otherwise or on decode failure `PHOTO_UNSUPPORTED_FORMAT` (415, 'Dozwolone formaty: JPEG, PNG, WebP'); model image: `.rotate()` (EXIF), sRGB, no metadata (do not call `withMetadata`), `resize({ width:1568, height:1568, fit:'inside', withoutEnlargement:true })`; if the shorter side < 256 upscale so shorter = 256 unless that pushes the longer side > 1568 → `PHOTO_BAD_ASPECT` (422, 'Zdjęcie ma nietypowe proporcje'); JPEG quality 82, if > 1 MB (1,048,576 B) retry quality 60, then scale ×0.85 repeatedly until ≤ 1 MB (keep ≥ 256 shorter side; if impossible → BAD_ASPECT). Width/height are of the model JPEG.

## TDD steps (real files only — `../assets/example-images/*`: laptop-1.png, laptop-2.webp, phone-1.jpg, phone-2.jpeg, phone-3.jpeg; never generate photo-like images)
1. Failing tests: for each of the 5 files: model JPEG starts with FF D8, ≤ 1 MB, longer side ≤ 1568, shorter ≥ 256, `sharp(model).metadata()` has no `exif`, `icc` optional, no `xmp`/`iptc`; dimensions orientation-correct (if the source has EXIF orientation 5–8, model width/height are swapped relative to raw metadata); `laptop-1.png` detected as `jpeg` (content, not extension), `laptop-2.webp` detected `webp` and converted; original buffer identical to input. 11 MB buffer (e.g. `Buffer.alloc(11*1024*1024)`) → `PHOTO_TOO_LARGE`; text bytes (`Buffer.from('hello world')`) → `PHOTO_UNSUPPORTED_FORMAT`; a 3000×10 synthetic solid-colour PNG created with `sharp({create:…})` → `PHOTO_BAD_ASPECT` (a synthetic solid rectangle is allowed for this geometric edge case only); `storePhoto` writes both files into a temp dir; `decodeDataUrl` parses `data:image/png;base64,…` and rejects garbage.
2. Red (report output), 3. implement, 4. `npm run test:unit -- tests/unit/images` green, typecheck, lint. Write the 5 model JPEGs to `%TEMP%\t07-out\` in a test helper run (not committed) and report their paths, sizes and dimensions so the orchestrator can open 2 of them.

## Rules
Never read/print `.env*` or keys. Do not commit, stage, or touch `package.json` (sharp is installed by T01; if missing, stop and report). Report disagreements instead of deciding. **Concurrent workers:** T04 (`src/server/rules`), T05 (`src/server/kb`, `src/server/policies`, `config/known-issues.json`, `docs/policies`), T06 (`src/server/db`, `scripts`, `db/`, `tests/unit/db`, `tests/support`).

**Report back:** files, Red excerpt, Green counts, the 5 output paths with bytes and WxH, typecheck/lint.
