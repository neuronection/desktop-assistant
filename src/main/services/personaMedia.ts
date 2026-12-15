import { deflateSync, inflateSync } from 'node:zlib';

/**
 * Plan 248 §2 / plan 244 §A: bounded persona media validation.
 *
 * No native image dependency: PNG is decoded, unfiltered and re-encoded as a
 * canonical 8-bit RGB/RGBA PNG through Node's zlib; JPEG and WebP are parsed
 * structurally, dimension/pixel checked, stripped of metadata chunks/segments
 * (APPn/COM/EXIF/XMP/ICCP) and re-serialized in canonical container form.
 * Animation/APNG/WebP animation, SVG, remote URLs and mismatched magic bytes
 * are rejected before any pixel work. Every inflation is capped by the
 * expected scanline byte count so a small compressed payload cannot expand
 * unboundedly.
 */

export const MAX_IMAGE_DIMENSION = 4096;
export const MAX_IMAGE_PIXELS = 4_194_304;
export const MAX_AVATAR_DECODED_BYTES = 96 * 1024;
export const MAX_TAG_IMAGE_DECODED_BYTES = 32 * 1024;
export const MAX_PERSONA_MEDIA_DECODED_BYTES = 350 * 1024;
export const MAX_PERSONA_MEDIA_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_AVATAR_DIMENSION = 512;
export const MAX_TAG_IMAGE_DIMENSION = 128;
export const MAX_AVATAR_THUMB_DIMENSION = 128;
export const MAX_TAG_IMAGE_THUMB_DIMENSION = 64;
export const MAX_AVATAR_THUMB_BYTES = 32 * 1024;
export const MAX_TAG_IMAGE_THUMB_BYTES = 16 * 1024;
const MAX_PNG_RAW_BYTES = 32 * 1024 * 1024;

export type PersonaImageMime = 'png' | 'jpeg' | 'webp';
export type PersonaImageKind = 'avatar' | 'tag';

export interface NormalizedPersonaImage {
  dataUrl: string;
  mime: PersonaImageMime;
  bytes: number;
}

export type PersonaImageResult =
  | { ok: true; image: NormalizedPersonaImage }
  | { ok: false; error: 'invalid_input'; reason: string };

export interface NormalizedPersonaUpload {
  bytes: Buffer;
  mime: PersonaImageMime;
  width: number;
  height: number;
  thumbBytes: Buffer;
  thumbMime: PersonaImageMime;
  thumbWidth: number;
  thumbHeight: number;
}

export type PersonaUploadResult =
  | { ok: true; image: NormalizedPersonaUpload }
  | { ok: false; error: 'invalid_input'; reason: string };

export interface PersonaThumbnailInput {
  bytes: Buffer;
  mime: PersonaImageMime;
  width: number;
  height: number;
  maxDimension: number;
  maxBytes: number;
}

export interface PersonaThumbnailOutput {
  bytes: Buffer;
  mime?: PersonaImageMime;
}

/**
 * Thumbnail generator seam for JPEG/WebP uploads (pure Node has no decoder).
 * The Electron main process injects a `nativeImage` backed implementation;
 * tests inject a deterministic stub or pass a renderer-encoded thumbnail.
 */
export type PersonaThumbnailGenerator = (
  input: PersonaThumbnailInput
) => PersonaThumbnailOutput | null;

export interface PersonaUploadNormalizeOptions {
  thumbDataUrl?: unknown;
  generateThumbnail?: PersonaThumbnailGenerator;
}

const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const REMOTE_URL_RE = /^(?:https?:)?\/\//i;

function fail(prefix: string, suffix: string): PersonaImageResult {
  return { ok: false, error: 'invalid_input', reason: `${prefix}_${suffix}` };
}

function detectMagic(bytes: Buffer): PersonaImageMime | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/** Maximum base64 payload length for a decoded byte cap (pre-decode gate). */
export function maxBase64Length(maxDecodedBytes: number): number {
  return Math.ceil(maxDecodedBytes / 3) * 4;
}

// -----------------------------------------------------------------------------
// PNG
// -----------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 4, 'ascii');
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 0);
  return Buffer.concat([header, data, crcBuffer]);
}

class ImageError extends Error {
  constructor(readonly suffix: string) {
    super(suffix);
  }
}

function checkDimensions(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new ImageError('corrupt');
  }
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    throw new ImageError('dimensions');
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    throw new ImageError('dimensions');
  }
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterPngRow(
  filter: number,
  raw: Buffer,
  previous: Buffer,
  bytesPerPixel: number
): Buffer {
  const row = Buffer.alloc(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    const x = raw[index];
    const a = index >= bytesPerPixel ? row[index - bytesPerPixel] : 0;
    const b = previous[index] ?? 0;
    const c = index >= bytesPerPixel ? (previous[index - bytesPerPixel] ?? 0) : 0;
    let value: number;
    switch (filter) {
      case 0:
        value = x;
        break;
      case 1:
        value = x + a;
        break;
      case 2:
        value = x + b;
        break;
      case 3:
        value = x + ((a + b) >> 1);
        break;
      case 4:
        value = x + paeth(a, b, c);
        break;
      default:
        throw new ImageError('corrupt');
    }
    row[index] = value & 0xff;
  }
  return row;
}

function pngSample(row: Buffer, sampleIndex: number, bitDepth: number): number {
  if (bitDepth === 8) {
    return row[sampleIndex] ?? 0;
  }
  if (bitDepth === 16) {
    return row.readUInt16BE(sampleIndex * 2);
  }
  const bitPosition = sampleIndex * bitDepth;
  const byte = row[bitPosition >> 3] ?? 0;
  const shift = 8 - bitDepth - (bitPosition & 7);
  return (byte >> shift) & ((1 << bitDepth) - 1);
}

function scaleTo8(value: number, bitDepth: number): number {
  if (bitDepth === 8) return value;
  if (bitDepth === 16) return Math.round((value * 255) / 65535);
  return Math.round((value * 255) / ((1 << bitDepth) - 1));
}

interface DecodedRgbaImage {
  width: number;
  height: number;
  hasAlpha: boolean;
  rgba: Buffer;
}

function decodePng(bytes: Buffer): DecodedRgbaImage {
  if (detectMagic(bytes) !== 'png') {
    throw new ImageError('corrupt');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let sawHeader = false;
  let sawEnd = false;
  let palette: Buffer | null = null;
  let transparency: Buffer | null = null;
  const idatParts: Buffer[] = [];

  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) {
      throw new ImageError('corrupt');
    }
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.length - offset - 12) {
      throw new ImageError('corrupt');
    }
    const type = bytes.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const data = bytes.subarray(dataStart, dataEnd);
    const storedCrc = bytes.readUInt32BE(dataEnd);
    const computedCrc = crc32(bytes.subarray(offset + 4, dataEnd));
    if (storedCrc !== computedCrc) {
      throw new ImageError('corrupt');
    }
    offset = dataEnd + 4;

    if (type === 'IHDR') {
      if (sawHeader || length !== 13) throw new ImageError('corrupt');
      sawHeader = true;
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      const compression = data[10];
      const filterMethod = data[11];
      const interlace = data[12];
      checkDimensions(width, height);
      const allowedDepths: Record<number, number[]> = {
        0: [1, 2, 4, 8, 16],
        2: [8, 16],
        3: [1, 2, 4, 8],
        4: [8, 16],
        6: [8, 16],
      };
      if (!allowedDepths[colorType]?.includes(bitDepth)) {
        throw new ImageError('unsupported_format');
      }
      if (compression !== 0 || filterMethod !== 0 || interlace !== 0) {
        throw new ImageError('unsupported_format');
      }
      continue;
    }
    if (!sawHeader) {
      throw new ImageError('corrupt');
    }
    if (type === 'acTL') {
      throw new ImageError('animated');
    }
    if (type === 'IEND') {
      if (length !== 0) throw new ImageError('corrupt');
      sawEnd = true;
      if (offset !== bytes.length) throw new ImageError('corrupt');
      break;
    }
    if (type === 'PLTE') {
      if (length === 0 || length % 3 !== 0 || length > 768) throw new ImageError('corrupt');
      palette = data;
      continue;
    }
    if (type === 'tRNS') {
      transparency = data;
      continue;
    }
    if (type === 'IDAT') {
      idatParts.push(data);
      continue;
    }
    // Unknown critical chunk (uppercase first letter) is not safe to ignore;
    // all ancillary chunks (metadata, EXIF, timestamps, profiles) are stripped.
    if ((type.charCodeAt(0) & 0x20) === 0) {
      throw new ImageError('corrupt');
    }
  }

  if (!sawHeader || !sawEnd || idatParts.length === 0) {
    throw new ImageError('corrupt');
  }
  if (colorType === 3 && !palette) {
    throw new ImageError('corrupt');
  }

  const channels =
    colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 4;
  const bitsPerPixel = channels * bitDepth;
  const bytesPerRow = Math.ceil((width * bitsPerPixel) / 8);
  const expectedRaw = height * (1 + bytesPerRow);
  if (expectedRaw > MAX_PNG_RAW_BYTES) {
    throw new ImageError('dimensions');
  }

  let inflated: Buffer;
  try {
    inflated = inflateSync(Buffer.concat(idatParts), { maxOutputLength: expectedRaw });
  } catch {
    throw new ImageError('corrupt');
  }
  if (inflated.length !== expectedRaw) {
    throw new ImageError('corrupt');
  }

  const bytesPerPixel = Math.max(1, Math.ceil(bitsPerPixel / 8));
  const hasAlpha = colorType === 4 || colorType === 6 || Boolean(transparency) || colorType === 3;
  const rgba = Buffer.alloc(width * height * 4);
  let previous: Buffer = Buffer.alloc(bytesPerRow);
  let inputOffset = 0;
  let outputOffset = 0;

  for (let y = 0; y < height; y += 1) {
    const filter = inflated[inputOffset];
    const rowData = inflated.subarray(inputOffset + 1, inputOffset + 1 + bytesPerRow);
    inputOffset += 1 + bytesPerRow;
    const row = unfilterPngRow(filter, rowData, previous, bytesPerPixel);
    previous = row;

    for (let x = 0; x < width; x += 1) {
      let r: number;
      let g: number;
      let b: number;
      let a = 255;
      if (colorType === 0) {
        const raw = pngSample(row, x, bitDepth);
        const gray = scaleTo8(raw, bitDepth);
        r = gray;
        g = gray;
        b = gray;
        if (
          transparency &&
          transparency.length >= 2 &&
          raw === transparency.readUInt16BE(0)
        ) {
          a = 0;
        }
      } else if (colorType === 2) {
        const rx = pngSample(row, x * 3, bitDepth);
        const gx = pngSample(row, x * 3 + 1, bitDepth);
        const bx = pngSample(row, x * 3 + 2, bitDepth);
        r = scaleTo8(rx, bitDepth);
        g = scaleTo8(gx, bitDepth);
        b = scaleTo8(bx, bitDepth);
        if (
          transparency &&
          transparency.length >= 6 &&
          rx === transparency.readUInt16BE(0) &&
          gx === transparency.readUInt16BE(2) &&
          bx === transparency.readUInt16BE(4)
        ) {
          a = 0;
        }
      } else if (colorType === 3) {
        const index = pngSample(row, x, bitDepth);
        if (!palette || index * 3 + 2 >= palette.length) {
          throw new ImageError('corrupt');
        }
        r = palette[index * 3];
        g = palette[index * 3 + 1];
        b = palette[index * 3 + 2];
        if (transparency && index < transparency.length) {
          a = transparency[index];
        }
      } else if (colorType === 4) {
        const gray = scaleTo8(pngSample(row, x * 2, bitDepth), bitDepth);
        r = gray;
        g = gray;
        b = gray;
        a = scaleTo8(pngSample(row, x * 2 + 1, bitDepth), bitDepth);
      } else {
        r = scaleTo8(pngSample(row, x * 4, bitDepth), bitDepth);
        g = scaleTo8(pngSample(row, x * 4 + 1, bitDepth), bitDepth);
        b = scaleTo8(pngSample(row, x * 4 + 2, bitDepth), bitDepth);
        a = scaleTo8(pngSample(row, x * 4 + 3, bitDepth), bitDepth);
      }
      rgba[outputOffset] = r;
      rgba[outputOffset + 1] = g;
      rgba[outputOffset + 2] = b;
      rgba[outputOffset + 3] = a;
      outputOffset += 4;
    }
  }

  return { width, height, hasAlpha, rgba };
}

function encodePng(image: DecodedRgbaImage): Buffer {
  const { width, height, hasAlpha, rgba } = image;
  const channels = hasAlpha ? 4 : 3;
  const raw = Buffer.alloc(height * (1 + width * channels));
  let outputOffset = 0;
  for (let y = 0; y < height; y += 1) {
    raw[outputOffset] = 0;
    outputOffset += 1;
    for (let x = 0; x < width; x += 1) {
      const source = (y * width + x) * 4;
      raw[outputOffset] = rgba[source];
      raw[outputOffset + 1] = rgba[source + 1];
      raw[outputOffset + 2] = rgba[source + 2];
      if (hasAlpha) {
        raw[outputOffset + 3] = rgba[source + 3];
        outputOffset += 4;
      } else {
        outputOffset += 3;
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = hasAlpha ? 6 : 2;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function canonicalizePng(bytes: Buffer): Buffer {
  return encodePng(decodePng(bytes));
}

// -----------------------------------------------------------------------------
// JPEG
// -----------------------------------------------------------------------------

function canonicalizeJpeg(bytes: Buffer): Buffer {
  if (detectMagic(bytes) !== 'jpeg') {
    throw new ImageError('corrupt');
  }
  const output: Buffer[] = [Buffer.from([0xff, 0xd8])];
  let position = 2;
  let sawFrame = false;
  let sawScan = false;
  let sawEnd = false;

  const emit = (marker: number, payload: Buffer): void => {
    const header = Buffer.alloc(4);
    header[0] = 0xff;
    header[1] = marker;
    header.writeUInt16BE(payload.length + 2, 2);
    output.push(header, payload);
  };

  while (position < bytes.length) {
    const markerStart = position;
    if (bytes[position] !== 0xff) {
      throw new ImageError('corrupt');
    }
    while (position < bytes.length && bytes[position] === 0xff) {
      position += 1;
    }
    if (position >= bytes.length) {
      throw new ImageError('corrupt');
    }
    const marker = bytes[position];
    position += 1;

    if (marker === 0xd9) {
      output.push(Buffer.from([0xff, 0xd9]));
      sawEnd = true;
      if (position !== bytes.length) {
        throw new ImageError('corrupt');
      }
      break;
    }
    if (marker === 0x00 || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      throw new ImageError('corrupt');
    }
    if (position + 2 > bytes.length) {
      throw new ImageError('corrupt');
    }
    const segmentLength = bytes.readUInt16BE(position);
    if (segmentLength < 2 || position + segmentLength > bytes.length) {
      throw new ImageError('corrupt');
    }
    const payload = bytes.subarray(position + 2, position + segmentLength);
    const segmentEnd = position + segmentLength;
    const markerStartOffset = markerStart;
    position = segmentEnd;

    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      // APPn (EXIF/GPS/XMP/ICC/JFIF) and COM are metadata: stripped.
      continue;
    }

    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (marker !== 0xc0 && marker !== 0xc1 && marker !== 0xc2) {
        throw new ImageError('unsupported_format');
      }
      if (sawFrame || payload.length < 6) {
        throw new ImageError('corrupt');
      }
      sawFrame = true;
      const precision = payload[0];
      const height = payload.readUInt16BE(1);
      const width = payload.readUInt16BE(3);
      const components = payload[5];
      if (precision !== 8 || components < 1 || components > 4 || payload.length < 6 + components * 3) {
        throw new ImageError('corrupt');
      }
      checkDimensions(width, height);
      emit(marker, payload);
      continue;
    }

    if (marker === 0xda) {
      if (!sawFrame || payload.length < 1) {
        throw new ImageError('corrupt');
      }
      // Keep the SOS header (with its length) and the entropy-coded scan up to
      // the next marker.
      emit(marker, payload);
      const scanStart = position;
      while (position < bytes.length) {
        if (bytes[position] !== 0xff) {
          position += 1;
          continue;
        }
        let next = position + 1;
        while (next < bytes.length && bytes[next] === 0xff) {
          next += 1;
        }
        if (next >= bytes.length) {
          throw new ImageError('corrupt');
        }
        const candidate = bytes[next];
        if (candidate === 0x00 || (candidate >= 0xd0 && candidate <= 0xd7)) {
          position = next + 1;
          continue;
        }
        break;
      }
      if (position >= bytes.length) {
        throw new ImageError('corrupt');
      }
      output.push(bytes.subarray(scanStart, position));
      sawScan = true;
      continue;
    }

    if (marker === 0xdb || marker === 0xc4 || marker === 0xdd) {
      emit(marker, bytes.subarray(position - segmentLength + 2, segmentEnd));
      continue;
    }

    // Any other marker is outside the canonical subset we accept.
    void markerStartOffset;
    throw new ImageError('unsupported_format');
  }

  if (!sawFrame || !sawScan || !sawEnd) {
    throw new ImageError('corrupt');
  }
  return Buffer.concat(output);
}

// -----------------------------------------------------------------------------
// WebP
// -----------------------------------------------------------------------------

function webpChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(type, 0, 4, 'ascii');
  header.writeUInt32LE(data.length, 4);
  const pad = data.length % 2 === 1 ? Buffer.alloc(1) : Buffer.alloc(0);
  return Buffer.concat([header, data, pad]);
}

function canonicalizeWebp(bytes: Buffer): Buffer {
  if (detectMagic(bytes) !== 'webp' || bytes.length < 12) {
    throw new ImageError('corrupt');
  }
  if (bytes.readUInt32LE(4) + 8 !== bytes.length) {
    throw new ImageError('corrupt');
  }

  let position = 12;
  let sawVp8x = false;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let image: { type: 'VP8' | 'VP8L'; data: Buffer } | null = null;
  let alpha: Buffer | null = null;

  while (position < bytes.length) {
    if (position + 8 > bytes.length) {
      throw new ImageError('corrupt');
    }
    const type = bytes.subarray(position, position + 4).toString('ascii');
    const size = bytes.readUInt32LE(position + 4);
    const dataStart = position + 8;
    const dataEnd = dataStart + size;
    const paddedEnd = dataEnd + (size % 2);
    if (dataEnd > bytes.length || paddedEnd > bytes.length) {
      throw new ImageError('corrupt');
    }
    const data = bytes.subarray(dataStart, dataEnd);
    position = paddedEnd;

    if (type === 'ANIM' || type === 'ANMF') {
      throw new ImageError('animated');
    }
    if (type === 'EXIF' || type === 'XMP ' || type === 'ICCP') {
      continue;
    }
    if (type === 'VP8X') {
      if (sawVp8x || size !== 10) throw new ImageError('corrupt');
      sawVp8x = true;
      const flags = data[0];
      if ((flags & 0x02) !== 0) {
        throw new ImageError('animated');
      }
      canvasWidth = 1 + data.readUIntLE(4, 3);
      canvasHeight = 1 + data.readUIntLE(7, 3);
      checkDimensions(canvasWidth, canvasHeight);
      continue;
    }
    if (type === 'ALPH') {
      if (alpha) throw new ImageError('corrupt');
      alpha = data;
      continue;
    }
    if (type === 'VP8 ' || type === 'VP8L') {
      if (image) throw new ImageError('corrupt');
      if (type === 'VP8 ') {
        if (size < 10) throw new ImageError('corrupt');
        const tag = data.readUIntLE(0, 3);
        if ((tag & 1) !== 0) throw new ImageError('animated');
        if (data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) {
          throw new ImageError('corrupt');
        }
        const width = data.readUInt16LE(6) & 0x3fff;
        const height = data.readUInt16LE(8) & 0x3fff;
        checkDimensions(width, height);
        image = { type: 'VP8', data };
      } else {
        if (size < 5 || data[0] !== 0x2f) throw new ImageError('corrupt');
        const bits = data.readUInt32LE(1);
        if (bits >>> 29 !== 0) throw new ImageError('corrupt');
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >>> 14) & 0x3fff) + 1;
        checkDimensions(width, height);
        image = { type: 'VP8L', data };
      }
      continue;
    }
    throw new ImageError('unsupported_format');
  }

  if (!image) {
    throw new ImageError('corrupt');
  }
  if (alpha && image.type !== 'VP8') {
    throw new ImageError('corrupt');
  }
  const imageWidth =
    image.type === 'VP8'
      ? image.data.readUInt16LE(6) & 0x3fff
      : (image.data.readUInt32LE(1) & 0x3fff) + 1;
  const imageHeight =
    image.type === 'VP8'
      ? image.data.readUInt16LE(8) & 0x3fff
      : ((image.data.readUInt32LE(1) >>> 14) & 0x3fff) + 1;
  if (sawVp8x && (imageWidth !== canvasWidth || imageHeight !== canvasHeight)) {
    throw new ImageError('corrupt');
  }

  const chunks: Buffer[] = [];
  if (alpha) {
    const vp8x = Buffer.alloc(10);
    vp8x[0] = 0x10; // alpha flag only; no EXIF/XMP/ICC/animation
    vp8x.writeUIntLE(imageWidth - 1, 4, 3);
    vp8x.writeUIntLE(imageHeight - 1, 7, 3);
    chunks.push(webpChunk('VP8X', vp8x), webpChunk('ALPH', alpha));
  }
  chunks.push(webpChunk(image.type === 'VP8' ? 'VP8 ' : 'VP8L', image.data));

  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

// -----------------------------------------------------------------------------
// Upload downscale + thumbnails (plan 253)
// -----------------------------------------------------------------------------

function jpegDimensions(bytes: Buffer): { width: number; height: number } {
  if (detectMagic(bytes) !== 'jpeg') {
    throw new ImageError('corrupt');
  }
  let position = 2;
  while (position < bytes.length) {
    if (bytes[position] !== 0xff) throw new ImageError('corrupt');
    while (position < bytes.length && bytes[position] === 0xff) position += 1;
    if (position >= bytes.length) break;
    const marker = bytes[position];
    position += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x00 || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      throw new ImageError('corrupt');
    }
    if (position + 2 > bytes.length) throw new ImageError('corrupt');
    const length = bytes.readUInt16BE(position);
    if (length < 2 || position + length > bytes.length) throw new ImageError('corrupt');
    const payload = bytes.subarray(position + 2, position + length);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (payload.length < 5) throw new ImageError('corrupt');
      const height = payload.readUInt16BE(1);
      const width = payload.readUInt16BE(3);
      checkDimensions(width, height);
      return { width, height };
    }
    position += length;
  }
  throw new ImageError('corrupt');
}

function webpDimensions(bytes: Buffer): { width: number; height: number } {
  if (detectMagic(bytes) !== 'webp' || bytes.length < 12) {
    throw new ImageError('corrupt');
  }
  let position = 12;
  while (position + 8 <= bytes.length) {
    const type = bytes.subarray(position, position + 4).toString('ascii');
    const size = bytes.readUInt32LE(position + 4);
    const dataStart = position + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > bytes.length) throw new ImageError('corrupt');
    const data = bytes.subarray(dataStart, dataEnd);
    if (type === 'VP8X' && size >= 10) {
      const width = 1 + data.readUIntLE(4, 3);
      const height = 1 + data.readUIntLE(7, 3);
      checkDimensions(width, height);
      return { width, height };
    }
    if (type === 'VP8 ' && size >= 10) {
      const width = data.readUInt16LE(6) & 0x3fff;
      const height = data.readUInt16LE(8) & 0x3fff;
      checkDimensions(width, height);
      return { width, height };
    }
    if (type === 'VP8L' && size >= 5) {
      const bits = data.readUInt32LE(1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >>> 14) & 0x3fff) + 1;
      checkDimensions(width, height);
      return { width, height };
    }
    position = dataEnd + (size % 2);
  }
  throw new ImageError('corrupt');
}

function imageDimensions(mime: PersonaImageMime, bytes: Buffer): { width: number; height: number } {
  if (mime === 'png') {
    if (detectMagic(bytes) !== 'png' || bytes.length < 24) throw new ImageError('corrupt');
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    checkDimensions(width, height);
    return { width, height };
  }
  if (mime === 'jpeg') return jpegDimensions(bytes);
  return webpDimensions(bytes);
}

export function scaleRgbaToFit(image: DecodedRgbaImage, maxDimension: number): DecodedRgbaImage {
  const { width, height, hasAlpha, rgba } = image;
  if (width <= maxDimension && height <= maxDimension) {
    return image;
  }
  const ratio = Math.min(maxDimension / width, maxDimension / height);
  const outWidth = Math.max(1, Math.min(maxDimension, Math.round(width * ratio)));
  const outHeight = Math.max(1, Math.min(maxDimension, Math.round(height * ratio)));
  const out = Buffer.alloc(outWidth * outHeight * 4);
  for (let y = 0; y < outHeight; y += 1) {
    const sy0 = Math.floor((y * height) / outHeight);
    const sy1 = Math.max(sy0 + 1, Math.ceil(((y + 1) * height) / outHeight));
    for (let x = 0; x < outWidth; x += 1) {
      const sx0 = Math.floor((x * width) / outWidth);
      const sx1 = Math.max(sx0 + 1, Math.ceil(((x + 1) * width) / outWidth));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1 && sy < height; sy += 1) {
        for (let sx = sx0; sx < sx1 && sx < width; sx += 1) {
          const offset = (sy * width + sx) * 4;
          r += rgba[offset];
          g += rgba[offset + 1];
          b += rgba[offset + 2];
          a += rgba[offset + 3];
          count += 1;
        }
      }
      const target = (y * outWidth + x) * 4;
      out[target] = Math.round(r / count);
      out[target + 1] = Math.round(g / count);
      out[target + 2] = Math.round(b / count);
      out[target + 3] = Math.round(a / count);
    }
  }
  return { width: outWidth, height: outHeight, hasAlpha, rgba: out };
}

function uploadLimits(kind: PersonaImageKind): {
  prefix: string;
  maxDimension: number;
  maxBytes: number;
  thumbDimension: number;
  maxThumbBytes: number;
} {
  return kind === 'avatar'
    ? {
        prefix: 'avatar',
        maxDimension: MAX_AVATAR_DIMENSION,
        maxBytes: MAX_AVATAR_DECODED_BYTES,
        thumbDimension: MAX_AVATAR_THUMB_DIMENSION,
        maxThumbBytes: MAX_AVATAR_THUMB_BYTES,
      }
    : {
        prefix: 'tag_image',
        maxDimension: MAX_TAG_IMAGE_DIMENSION,
        maxBytes: MAX_TAG_IMAGE_DECODED_BYTES,
        thumbDimension: MAX_TAG_IMAGE_THUMB_DIMENSION,
        maxThumbBytes: MAX_TAG_IMAGE_THUMB_BYTES,
      };
}

function uploadFail(prefix: string, suffix: string): PersonaUploadResult {
  return { ok: false, error: 'invalid_input', reason: `${prefix}_${suffix}` };
}

interface NormalizedThumbnail {
  bytes: Buffer;
  mime: PersonaImageMime;
  width: number;
  height: number;
}

type ThumbnailResult =
  | { ok: true; thumb: NormalizedThumbnail }
  | { ok: false; reason: string };

function normalizeThumbnailBytes(
  bytes: Buffer,
  declaredMime: PersonaImageMime | undefined,
  limits: { prefix: string; thumbDimension: number; maxThumbBytes: number }
): ThumbnailResult {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_invalid` };
  }
  if (bytes.length > limits.maxThumbBytes) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_too_large` };
  }
  const detected = detectMagic(bytes);
  if (!detected || (declaredMime && detected !== declaredMime)) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_magic` };
  }
  try {
    const canonical = canonicalize(detected, bytes);
    if (canonical.length > limits.maxThumbBytes) {
      return { ok: false, reason: `${limits.prefix}_thumbnail_too_large` };
    }
    const dimensions = imageDimensions(detected, canonical);
    if (
      dimensions.width > limits.thumbDimension ||
      dimensions.height > limits.thumbDimension
    ) {
      return { ok: false, reason: `${limits.prefix}_thumbnail_dimensions` };
    }
    return {
      ok: true,
      thumb: {
        bytes: canonical,
        mime: detected,
        width: dimensions.width,
        height: dimensions.height,
      },
    };
  } catch (error) {
    if (error instanceof ImageError) {
      return { ok: false, reason: `${limits.prefix}_thumbnail_${error.suffix}` };
    }
    return { ok: false, reason: `${limits.prefix}_thumbnail_corrupt` };
  }
}

function decodeThumbnailDataUrl(
  value: unknown,
  limits: { prefix: string; thumbDimension: number; maxThumbBytes: number }
): ThumbnailResult {
  if (typeof value !== 'string') {
    return { ok: false, reason: `${limits.prefix}_thumbnail_invalid` };
  }
  if (REMOTE_URL_RE.test(value.trim())) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_magic` };
  }
  const match = IMAGE_DATA_URL_RE.exec(value);
  if (!match) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_invalid` };
  }
  const mime = match[1] as PersonaImageMime;
  const payload = match[2];
  if (payload.length > maxBase64Length(limits.maxThumbBytes)) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_too_large` };
  }
  if (payload.length % 4 !== 0) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_invalid` };
  }
  const bytes = Buffer.from(payload, 'base64');
  if (bytes.toString('base64') !== payload) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_invalid` };
  }
  if (bytes.length > limits.maxThumbBytes) {
    return { ok: false, reason: `${limits.prefix}_thumbnail_too_large` };
  }
  return normalizeThumbnailBytes(bytes, mime, limits);
}

export function normalizePersonaImageUpload(
  input: { bytes: Buffer; mime?: PersonaImageMime },
  kind: PersonaImageKind,
  options: PersonaUploadNormalizeOptions = {}
): PersonaUploadResult {
  const limits = uploadLimits(kind);
  const bytes = input.bytes;
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    return uploadFail(limits.prefix, 'invalid');
  }
  if (bytes.length > MAX_PERSONA_MEDIA_UPLOAD_BYTES) {
    return uploadFail(limits.prefix, 'too_large');
  }
  const detected = detectMagic(bytes);
  if (!detected) {
    const head = bytes.subarray(0, 64).toString('latin1').trimStart().toLowerCase();
    if (head.startsWith('<svg') || head.startsWith('<?xml')) {
      return uploadFail(limits.prefix, 'unsupported_format');
    }
    if (head.startsWith('gif87a') || head.startsWith('gif89a')) {
      return uploadFail(limits.prefix, 'unsupported_format');
    }
    return uploadFail(limits.prefix, 'magic');
  }
  if (input.mime && input.mime !== detected) {
    return uploadFail(limits.prefix, 'magic');
  }

  const suppliedThumb =
    options.thumbDataUrl !== undefined
      ? decodeThumbnailDataUrl(options.thumbDataUrl, limits)
      : null;
  if (suppliedThumb && !suppliedThumb.ok) {
    return { ok: false, error: 'invalid_input', reason: suppliedThumb.reason };
  }

  let canonical: Buffer;
  let width: number;
  let height: number;
  let thumbBytes: Buffer;
  let thumbMime: PersonaImageMime = detected;
  let thumbWidth: number;
  let thumbHeight: number;

  try {
    if (detected === 'png') {
      const decoded = decodePng(bytes);
      let scaled = scaleRgbaToFit(decoded, limits.maxDimension);
      canonical = encodePng(scaled);
      let shrink = limits.maxDimension;
      while (canonical.length > limits.maxBytes && Math.max(scaled.width, scaled.height) > 16) {
        shrink = Math.max(16, Math.floor(shrink * 0.75));
        scaled = scaleRgbaToFit(decoded, shrink);
        canonical = encodePng(scaled);
      }
      if (canonical.length > limits.maxBytes) {
        return uploadFail(limits.prefix, 'too_large');
      }
      width = scaled.width;
      height = scaled.height;

      if (suppliedThumb && suppliedThumb.ok) {
        thumbBytes = suppliedThumb.thumb.bytes;
        thumbMime = suppliedThumb.thumb.mime;
        thumbWidth = suppliedThumb.thumb.width;
        thumbHeight = suppliedThumb.thumb.height;
      } else {
        let thumbScaled = scaleRgbaToFit(scaled, limits.thumbDimension);
        thumbBytes = encodePng(thumbScaled);
        let thumbShrink = limits.thumbDimension;
        while (
          thumbBytes.length > limits.maxThumbBytes &&
          Math.max(thumbScaled.width, thumbScaled.height) > 8
        ) {
          thumbShrink = Math.max(8, Math.floor(thumbShrink * 0.75));
          thumbScaled = scaleRgbaToFit(scaled, thumbShrink);
          thumbBytes = encodePng(thumbScaled);
        }
        if (thumbBytes.length > limits.maxThumbBytes) {
          return uploadFail(limits.prefix, 'too_large');
        }
        thumbMime = 'png';
        thumbWidth = thumbScaled.width;
        thumbHeight = thumbScaled.height;
      }
    } else {
      canonical = canonicalize(detected, bytes);
      const dimensions = imageDimensions(detected, canonical);
      width = dimensions.width;
      height = dimensions.height;
      if (width > limits.maxDimension || height > limits.maxDimension) {
        return uploadFail(limits.prefix, 'dimensions');
      }
      if (canonical.length > limits.maxBytes) {
        return uploadFail(limits.prefix, 'too_large');
      }
      if (suppliedThumb && suppliedThumb.ok) {
        thumbBytes = suppliedThumb.thumb.bytes;
        thumbMime = suppliedThumb.thumb.mime;
        thumbWidth = suppliedThumb.thumb.width;
        thumbHeight = suppliedThumb.thumb.height;
      } else if (
        width <= limits.thumbDimension &&
        height <= limits.thumbDimension &&
        canonical.length <= limits.maxThumbBytes
      ) {
        thumbBytes = canonical;
        thumbWidth = width;
        thumbHeight = height;
      } else if (options.generateThumbnail) {
        const generated = options.generateThumbnail({
          bytes: canonical,
          mime: detected,
          width,
          height,
          maxDimension: limits.thumbDimension,
          maxBytes: limits.maxThumbBytes,
        });
        if (!generated) {
          return uploadFail(limits.prefix, 'thumbnail_failed');
        }
        const normalized = normalizeThumbnailBytes(
          generated.bytes,
          generated.mime,
          limits
        );
        if (!normalized.ok) {
          return { ok: false, error: 'invalid_input', reason: normalized.reason };
        }
        thumbBytes = normalized.thumb.bytes;
        thumbMime = normalized.thumb.mime;
        thumbWidth = normalized.thumb.width;
        thumbHeight = normalized.thumb.height;
      } else {
        return uploadFail(limits.prefix, 'thumbnail_required');
      }
    }
  } catch (error) {
    if (error instanceof ImageError) {
      return uploadFail(limits.prefix, error.suffix);
    }
    return uploadFail(limits.prefix, 'corrupt');
  }

  return {
    ok: true,
    image: {
      bytes: canonical,
      mime: detected,
      width,
      height,
      thumbBytes,
      thumbMime,
      thumbWidth,
      thumbHeight,
    },
  };
}

export function decodePersonaImageUploadDataUrl(
  value: unknown,
  kind: PersonaImageKind,
  options: PersonaUploadNormalizeOptions = {}
): { ok: true; image: NormalizedPersonaUpload } | { ok: false; error: 'invalid_input'; reason: string } {
  const limits = uploadLimits(kind);
  if (typeof value !== 'string') {
    return uploadFail(limits.prefix, 'invalid');
  }
  if (REMOTE_URL_RE.test(value.trim())) {
    return uploadFail(limits.prefix, 'remote_url');
  }
  const match = IMAGE_DATA_URL_RE.exec(value);
  if (!match) {
    return uploadFail(limits.prefix, 'invalid');
  }
  const mime = match[1] as PersonaImageMime;
  const payload = match[2];
  if (payload.length > maxBase64Length(MAX_PERSONA_MEDIA_UPLOAD_BYTES)) {
    return uploadFail(limits.prefix, 'too_large');
  }
  if (payload.length % 4 !== 0) {
    return uploadFail(limits.prefix, 'invalid');
  }
  const bytes = Buffer.from(payload, 'base64');
  if (bytes.toString('base64') !== payload) {
    return uploadFail(limits.prefix, 'invalid');
  }
  if (bytes.length > MAX_PERSONA_MEDIA_UPLOAD_BYTES) {
    return uploadFail(limits.prefix, 'too_large');
  }
  return normalizePersonaImageUpload({ bytes, mime }, kind, options);
}

// -----------------------------------------------------------------------------
// Entry point
// -----------------------------------------------------------------------------

function canonicalize(mime: PersonaImageMime, bytes: Buffer): Buffer {
  if (mime === 'png') return canonicalizePng(bytes);
  if (mime === 'jpeg') return canonicalizeJpeg(bytes);
  return canonicalizeWebp(bytes);
}

export type PersonaCanonicalImageInspection =
  | {
      ok: true;
      mime: PersonaImageMime;
      bytes: Buffer;
      width: number;
      height: number;
    }
  | { ok: false; error: 'invalid_input'; reason: string };

/**
 * Validate arbitrary image bytes through the same structural parser and
 * canonical re-encoder used for uploads/data URLs. Used by backup import so a
 * tampered bundle cannot smuggle metadata, animations or unsupported containers.
 */
export function inspectPersonaImageBytes(
  bytes: Buffer,
  prefix: 'avatar' | 'tag_image' = 'avatar'
): PersonaCanonicalImageInspection {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    return { ok: false, error: 'invalid_input', reason: `${prefix}_invalid` };
  }
  const detected = detectMagic(bytes);
  if (!detected) {
    return { ok: false, error: 'invalid_input', reason: `${prefix}_magic` };
  }
  try {
    const canonical = canonicalize(detected, bytes);
    const dimensions = imageDimensions(detected, canonical);
    return {
      ok: true,
      mime: detected,
      bytes: canonical,
      width: dimensions.width,
      height: dimensions.height,
    };
  } catch (error) {
    if (error instanceof ImageError) {
      return { ok: false, error: 'invalid_input', reason: `${prefix}_${error.suffix}` };
    }
    return { ok: false, error: 'invalid_input', reason: `${prefix}_corrupt` };
  }
}

export function normalizePersonaImageDataUrl(
  value: unknown,
  maxDecodedBytes: number,
  prefix: 'avatar' | 'tag_image'
): PersonaImageResult {
  if (typeof value !== 'string') {
    return fail(prefix, 'invalid');
  }
  if (REMOTE_URL_RE.test(value.trim())) {
    return fail(prefix, 'remote_url');
  }
  const match = IMAGE_DATA_URL_RE.exec(value);
  if (!match) {
    return fail(prefix, 'invalid');
  }
  const mime = match[1] as PersonaImageMime;
  const payload = match[2];
  if (payload.length > maxBase64Length(maxDecodedBytes)) {
    return fail(prefix, 'too_large');
  }
  if (payload.length % 4 !== 0) {
    return fail(prefix, 'invalid');
  }
  const bytes = Buffer.from(payload, 'base64');
  if (bytes.toString('base64') !== payload) {
    return fail(prefix, 'invalid');
  }
  if (bytes.length > maxDecodedBytes) {
    return fail(prefix, 'too_large');
  }
  const detected = detectMagic(bytes);
  if (!detected || detected !== mime) {
    return fail(prefix, 'magic');
  }

  let canonical: Buffer;
  try {
    canonical = canonicalize(mime, bytes);
  } catch (error) {
    if (error instanceof ImageError) {
      return fail(prefix, error.suffix);
    }
    return fail(prefix, 'corrupt');
  }
  if (canonical.length > maxDecodedBytes) {
    return fail(prefix, 'too_large');
  }
  return {
    ok: true,
    image: {
      dataUrl: `data:image/${mime};base64,${canonical.toString('base64')}`,
      mime,
      bytes: canonical.length,
    },
  };
}
