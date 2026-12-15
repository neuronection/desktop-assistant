import { deflateSync } from 'node:zlib';

/**
 * Deterministic synthetic image fixtures for persona media validation tests.
 * They are structurally valid enough for the main-process PNG/JPEG/WebP
 * canonicalizers (no native decoder dependency).
 */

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

export function pngChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 0);
  return Buffer.concat([header, data, crc]);
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function makePng(options: {
  width?: number;
  height?: number;
  colorType?: 0 | 2 | 3 | 6;
  bitDepth?: 1 | 8 | 16;
  trns?: Buffer;
  pixel?: (x: number, y: number) => number[];
  randomSeed?: number;
  extraChunks?: Buffer[];
  interlace?: number;
  truncate?: boolean;
  idatOverride?: Buffer;
  corruptCrc?: boolean;
} = {}): Buffer {
  const width = options.width ?? 2;
  const height = options.height ?? 2;
  const colorType = options.colorType ?? 2;
  const bitDepth = options.bitDepth ?? 8;
  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 6 ? 4 : 1;
  const bytesPerRow = Math.ceil((width * channels * bitDepth) / 8);
  let state = (options.randomSeed ?? 1) >>> 0 || 1;
  const nextByte = (): number => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state & 0xff;
  };
  let palette: Buffer | null = null;

  const raw = Buffer.alloc(height * (1 + bytesPerRow));
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    raw[offset] = 0;
    offset += 1;
    for (let x = 0; x < width; x += 1) {
      let pixel: number[];
      if (options.pixel) {
        pixel = options.pixel(x, y);
      } else if (options.randomSeed !== undefined) {
        pixel = colorType === 3 ? [nextByte()] : Array.from({ length: channels }, () => nextByte());
      } else {
        pixel =
          colorType === 3
            ? [0]
            : colorType === 6
              ? [255, 0, 0, 255]
              : colorType === 2
                ? [255, 0, 0]
                : [200];
      }
      if (colorType === 3 && !palette) {
        palette = Buffer.alloc(256 * 3);
        for (let index = 0; index < 256; index += 1) {
          palette[index * 3] = index;
          palette[index * 3 + 1] = (index * 7) & 0xff;
          palette[index * 3 + 2] = (index * 13) & 0xff;
        }
      }
      if (colorType === 3 && bitDepth === 8) {
        raw[offset] = pixel[0] & 0xff;
        offset += 1;
      } else if (bitDepth === 8) {
        for (let c = 0; c < channels; c += 1) {
          raw[offset] = pixel[c] ?? 0;
          offset += 1;
        }
      } else if (bitDepth === 16) {
        for (let c = 0; c < channels; c += 1) {
          raw.writeUInt16BE(pixel[c] ?? 0, offset);
          offset += 2;
        }
      } else {
        // 1-bit grayscale fixture (0 or 255)
        const bit = (pixel[0] ?? 0) >= 128 ? 1 : 0;
        const bitPos = x;
        if (bit === 1) {
          raw[offset + Math.floor(bitPos / 8)] |= 1 << (7 - (bitPos % 8));
        }
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = options.interlace ?? 0;

  const idat = options.idatOverride ?? deflateSync(raw, { level: 9 });
  const chunks: Buffer[] = [pngChunk('IHDR', ihdr)];
  if (palette) chunks.push(pngChunk('PLTE', palette));
  if (options.trns) chunks.push(pngChunk('tRNS', options.trns));
  if (options.extraChunks) chunks.push(...options.extraChunks);
  chunks.push(pngChunk('IDAT', idat));
  chunks.push(pngChunk('IEND', Buffer.alloc(0)));
  let out = Buffer.concat([PNG_SIG, ...chunks]);
  if (options.corruptCrc) {
    // Flip a byte inside the IDAT payload while leaving the CRC stale.
    const mutable = Buffer.from(out);
    mutable[mutable.length - 20] ^= 0xff;
    out = mutable;
  }
  if (options.truncate) {
    out = out.subarray(0, Math.max(8, out.length - 10));
  }
  return out;
}

export function makeNoisyPng(width: number, height: number, seed = 7): Buffer {
  return makePng({ width, height, colorType: 2, bitDepth: 8, randomSeed: seed });
}

export function makeJpeg(options: {
  width?: number;
  height?: number;
  appSegments?: Array<{ marker: number; data: Buffer }>;
  truncate?: boolean;
  scan?: Buffer;
  sofMarker?: number;
} = {}): Buffer {
  const width = options.width ?? 2;
  const height = options.height ?? 2;
  const segment = (marker: number, data: Buffer): Buffer => {
    const header = Buffer.alloc(4);
    header[0] = 0xff;
    header[1] = marker;
    header.writeUInt16BE(data.length + 2, 2);
    return Buffer.concat([header, data]);
  };
  const sofPayload = Buffer.alloc(6 + 3 * 3);
  sofPayload[0] = 8;
  sofPayload.writeUInt16BE(height, 1);
  sofPayload.writeUInt16BE(width, 3);
  sofPayload[5] = 3;
  sofPayload.set([1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1], 6);
  const dqt = Buffer.alloc(65);
  dqt[0] = 0;
  for (let i = 1; i < 65; i += 1) dqt[i] = i;
  const sosPayload = Buffer.from([3, 1, 0, 2, 0, 3, 0, 0, 63, 0]);
  const scan = options.scan ?? Buffer.from([0x11, 0x22, 0xff, 0x00, 0x33, 0xff, 0xd0, 0x44]);
  const pieces: Buffer[] = [Buffer.from([0xff, 0xd8])];
  for (const app of options.appSegments ?? []) {
    pieces.push(segment(app.marker, app.data));
  }
  pieces.push(segment(0xdb, dqt));
  pieces.push(segment(options.sofMarker ?? 0xc0, sofPayload));
  pieces.push(segment(0xda, sosPayload), scan, Buffer.from([0xff, 0xd9]));
  const out = Buffer.concat(pieces);
  return options.truncate ? out.subarray(0, out.length - 4) : out;
}

export function webpChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(type, 0, 4, 'ascii');
  header.writeUInt32LE(data.length, 4);
  return Buffer.concat([header, data, data.length % 2 === 1 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

export function makeWebp(options: {
  width?: number;
  height?: number;
  lossless?: boolean;
  alpha?: boolean;
  animationFlag?: boolean;
  extraChunks?: Buffer[];
  metadataChunks?: Buffer[];
  truncate?: boolean;
} = {}): Buffer {
  const width = options.width ?? 2;
  const height = options.height ?? 2;
  const lossless = options.lossless ?? true;
  const chunks: Buffer[] = [];
  const needsVp8x = Boolean(options.alpha || options.animationFlag || options.metadataChunks?.length);
  if (needsVp8x) {
    const vp8x = Buffer.alloc(10);
    vp8x[0] = (options.alpha ? 0x10 : 0) | (options.animationFlag ? 0x02 : 0);
    vp8x.writeUIntLE(width - 1, 4, 3);
    vp8x.writeUIntLE(height - 1, 7, 3);
    chunks.push(webpChunk('VP8X', vp8x));
  }
  if (lossless) {
    const payload = Buffer.alloc(8);
    payload[0] = 0x2f;
    const bits = (width - 1) | ((height - 1) << 14) | (options.alpha ? 1 << 28 : 0);
    payload.writeUInt32LE(bits >>> 0, 1);
    chunks.push(webpChunk('VP8L', payload));
  } else {
    if (options.alpha) {
      chunks.push(webpChunk('ALPH', Buffer.from([0, 1, 2, 3])));
    }
    const payload = Buffer.alloc(16);
    const tag = 0x10; // keyframe, version 0, show 1
    payload[0] = tag;
    payload[1] = 0;
    payload[2] = 0;
    payload[3] = 0x9d;
    payload[4] = 0x01;
    payload[5] = 0x2a;
    payload.writeUInt16LE(width, 6);
    payload.writeUInt16LE(height, 8);
    chunks.push(webpChunk('VP8 ', payload));
  }
  if (options.metadataChunks) chunks.push(...options.metadataChunks);
  if (options.extraChunks) chunks.push(...options.extraChunks);
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'ascii');
  let out = Buffer.concat([header, body]);
  if (options.truncate) out = out.subarray(0, out.length - 3);
  return out;
}

export function toDataUrl(mime: 'png' | 'jpeg' | 'webp', bytes: Buffer): string {
  return `data:image/${mime};base64,${bytes.toString('base64')}`;
}
