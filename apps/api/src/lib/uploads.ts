/**
 * Upload pipeline. The browser's MIME type and file name are never trusted:
 *  1. sniff magic bytes (file-type) and check them against a per-kind allowlist;
 *  2. check the extension matches the sniffed family;
 *  3. images are decoded and re-encoded by sharp (strips EXIF/GPS and polyglot payloads)
 *     into WebP/AVIF variants plus a tiny blur placeholder;
 *  4. storage keys are random and generated here.
 */
import { randomBytes } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import sharp, { type Metadata, type Sharp } from 'sharp';
import type { ImageVariantRow } from '../db/schema/core.ts';
import { sha256 } from './crypto.ts';
import { AppError } from './errors.ts';

const IMAGE_MIMES = new Map([
  ['image/jpeg', ['jpg', 'jpeg']],
  ['image/png', ['png']],
  ['image/webp', ['webp']],
  ['image/avif', ['avif']],
  ['image/gif', ['gif']],
]);
const DOCUMENT_MIMES = new Map([['application/pdf', ['pdf']]]);

export const VARIANT_WIDTHS = [480, 960, 1600] as const;
const MAX_MAIN_WIDTH = 2400;
const MAX_INPUT_PIXELS = 50_000_000;

export type ProcessedUpload = {
  kind: 'image' | 'document';
  mime: string;
  size: number;
  sha256: string;
  width: number | null;
  height: number | null;
  placeholder: string | null;
  /** Main object to store under `key`. */
  main: { key: string; body: Buffer; contentType: string };
  variants: (ImageVariantRow & { body: Buffer })[];
};

export function safeOriginalName(name: string | undefined): string | null {
  if (!name) return null;
  const base = name.split(/[\\/]/).pop() ?? '';
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control chars is the point
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[^\p{L}\p{N}._ -]/gu, '_');
  return cleaned.slice(0, 200) || null;
}

const extOf = (name: string | null) => name?.split('.').pop()?.toLowerCase() ?? '';

export async function processUpload(
  buf: Buffer,
  originalName: string | null,
  limits: { imageBytes: number; documentBytes: number },
  allow: readonly ('image' | 'document')[] = ['image', 'document'],
): Promise<ProcessedUpload> {
  const sniffed = await fileTypeFromBuffer(buf);
  const mime = sniffed?.mime ?? '';
  const imageExts = allow.includes('image') ? IMAGE_MIMES.get(mime) : undefined;
  const docExts = allow.includes('document') ? DOCUMENT_MIMES.get(mime) : undefined;
  const allowedExts = imageExts ?? docExts;
  if (!allowedExts) throw new AppError(415, 'unsupported_media_type');
  if (originalName && !allowedExts.includes(extOf(originalName))) {
    throw new AppError(415, 'unsupported_media_type', {
      detail: `L'extension ne correspond pas au contenu du fichier (${mime}).`,
    });
  }
  const hash = sha256(buf);
  const rand = randomBytes(12).toString('hex');
  const now = new Date();
  const datePath = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  if (docExts) {
    if (buf.length > limits.documentBytes) throw new AppError(413, 'payload_too_large');
    return {
      kind: 'document',
      mime,
      size: buf.length,
      sha256: hash,
      width: null,
      height: null,
      placeholder: null,
      main: { key: `doc/${datePath}/${rand}.${docExts[0]}`, body: buf, contentType: mime },
      variants: [],
    };
  }

  if (buf.length > limits.imageBytes) throw new AppError(413, 'payload_too_large');
  let base: Sharp;
  let meta: Metadata;
  try {
    base = sharp(buf, { limitInputPixels: MAX_INPUT_PIXELS, animated: false, failOn: 'error' }).rotate();
    meta = await base.metadata();
  } catch {
    throw new AppError(415, 'unsupported_media_type', { detail: 'Image illisible ou corrompue.' });
  }
  // .rotate() applies EXIF orientation; swap dimensions for 90° rotations.
  const rotated = (meta.orientation ?? 1) >= 5;
  const srcW = (rotated ? meta.height : meta.width) ?? 0;
  const srcH = (rotated ? meta.width : meta.height) ?? 0;
  if (!srcW || !srcH) throw new AppError(415, 'unsupported_media_type');

  const prefix = `img/${datePath}/${rand}`;
  const encode = async (width: number, format: 'webp' | 'avif') => {
    const pipeline = base.clone().resize({ width, withoutEnlargement: true });
    const { data, info } = await (format === 'webp'
      ? pipeline.webp({ quality: 82 })
      : pipeline.avif({ quality: 55 })
    ).toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  };

  const mainW = Math.min(srcW, MAX_MAIN_WIDTH);
  const main = await encode(mainW, 'webp');
  const variants: ProcessedUpload['variants'] = [];
  const widths = [...new Set([...VARIANT_WIDTHS.filter((w) => w < srcW), mainW])];
  for (const w of widths) {
    for (const format of ['webp', 'avif'] as const) {
      const out = w === mainW && format === 'webp' ? main : await encode(w, format);
      variants.push({
        format,
        width: out.width,
        height: out.height,
        key: `${prefix}/${out.width}.${format}`,
        body: out.data,
      });
    }
  }
  const tiny = await base.clone().resize({ width: 16 }).webp({ quality: 40 }).toBuffer();

  return {
    kind: 'image',
    mime: 'image/webp',
    size: main.data.length,
    sha256: hash,
    width: main.width,
    height: main.height,
    placeholder: `data:image/webp;base64,${tiny.toString('base64')}`,
    main: { key: `${prefix}/${main.width}.webp`, body: main.data, contentType: 'image/webp' },
    variants,
  };
}
