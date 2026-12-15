import { describe, it, expect } from 'vitest';
import { inflateSync } from 'node:zlib';
import {
  MAX_AVATAR_DECODED_BYTES,
  MAX_TAG_IMAGE_DECODED_BYTES,
  normalizePersonaImageDataUrl,
} from '@main/services/personaMedia';
import {
  makeJpeg,
  makeNoisyPng,
  makePng,
  makeWebp,
  pngChunk,
  toDataUrl,
  webpChunk,
} from './helpers/image-fixtures';

describe('plan 248 persona media validation hardening', () => {
  it('accepts valid png/jpeg/webp and returns a canonical data URL', () => {
    for (const [mime, bytes] of [
      ['png', makePng()],
      ['jpeg', makeJpeg()],
      ['webp', makeWebp()],
      ['webp', makeWebp({ lossless: false })],
      ['webp', makeWebp({ lossless: false, alpha: true })],
    ] as const) {
      const result = normalizePersonaImageDataUrl(
        toDataUrl(mime, bytes),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      );
      expect(result.ok, mime).toBe(true);
      if (result.ok) {
        expect(result.image.mime).toBe(mime);
        expect(result.image.dataUrl).toMatch(new RegExp(`^data:image/${mime};base64,`));
        expect(result.image.bytes).toBeLessThanOrEqual(MAX_AVATAR_DECODED_BYTES);
        // Canonical output is idempotent.
        const again = normalizePersonaImageDataUrl(
          result.image.dataUrl,
          MAX_AVATAR_DECODED_BYTES,
          'avatar'
        );
        expect(again.ok).toBe(true);
        if (again.ok) expect(again.image.dataUrl).toBe(result.image.dataUrl);
      }
    }
  });

  it('rejects remote URLs, SVG, unsupported types and invalid data URLs', () => {
    const base = { prefix: 'avatar' as const, max: MAX_AVATAR_DECODED_BYTES };
    expect(normalizePersonaImageDataUrl('https://example.com/a.png', base.max, base.prefix)).toMatchObject({
      ok: false,
      error: 'invalid_input',
      reason: 'avatar_remote_url',
    });
    expect(normalizePersonaImageDataUrl('//example.com/a.png', base.max, base.prefix)).toMatchObject({
      ok: false,
      reason: 'avatar_remote_url',
    });
    expect(
      normalizePersonaImageDataUrl(
        'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'),
        base.max,
        base.prefix
      )
    ).toMatchObject({ ok: false, reason: 'avatar_invalid' });
    expect(
      normalizePersonaImageDataUrl('data:image/gif;base64,R0lGODlhAQABAAAAACw=', base.max, base.prefix)
    ).toMatchObject({ ok: false, reason: 'avatar_invalid' });
    expect(
      normalizePersonaImageDataUrl('data:image/png;base64,not base64!!', base.max, base.prefix)
    ).toMatchObject({ ok: false, reason: 'avatar_invalid' });
    expect(
      normalizePersonaImageDataUrl('data:image/png;base64,AAAA', base.max, base.prefix)
    ).toMatchObject({ ok: false, reason: 'avatar_magic' });
  });

  it('rejects oversized base64 before decoding, oversized decoded payloads and wrong magic', () => {
    const hugePayload = 'A'.repeat(10_000_000);
    expect(
      normalizePersonaImageDataUrl(
        `data:image/png;base64,${hugePayload}`,
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_too_large' });

    const tooBigAvatar = makeNoisyPng(190, 180);
    expect(tooBigAvatar.length).toBeGreaterThan(MAX_AVATAR_DECODED_BYTES);
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('png', tooBigAvatar),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_too_large' });

    const tooBigTag = makeNoisyPng(105, 105);
    expect(tooBigTag.length).toBeGreaterThan(MAX_TAG_IMAGE_DECODED_BYTES);
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('png', tooBigTag),
        MAX_TAG_IMAGE_DECODED_BYTES,
        'tag_image'
      )
    ).toMatchObject({ ok: false, reason: 'tag_image_too_large' });

    const png = makePng();
    const jpeg = makeJpeg();
    const webp = makeWebp();
    expect(
      normalizePersonaImageDataUrl(toDataUrl('png', jpeg), MAX_AVATAR_DECODED_BYTES, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_magic' });
    expect(
      normalizePersonaImageDataUrl(toDataUrl('jpeg', png), MAX_AVATAR_DECODED_BYTES, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_magic' });
    expect(
      normalizePersonaImageDataUrl(toDataUrl('webp', png), MAX_AVATAR_DECODED_BYTES, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_magic' });
    expect(
      normalizePersonaImageDataUrl(toDataUrl('jpeg', webp), MAX_AVATAR_DECODED_BYTES, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_magic' });
  });

  it('rejects corrupt, truncated and CRC-damaged payloads', () => {
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('png', makePng({ truncate: true })),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_corrupt' });
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('png', makePng({ corruptCrc: true })),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_corrupt' });
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('jpeg', makeJpeg({ truncate: true })),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_corrupt' });
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('webp', makeWebp({ truncate: true })),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_corrupt' });
    // A PNG whose IDAT expands beyond its declared scanline budget.
    const bomb = makePng({
      width: 4,
      height: 4,
      idatOverride: Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01]),
    });
    expect(
      normalizePersonaImageDataUrl(toDataUrl('png', bomb), MAX_AVATAR_DECODED_BYTES, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_corrupt' });
  });

  it('rejects dimension and pixel bombs across formats', () => {
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('png', makePng({ width: 5000, height: 1 })),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_dimensions' });
    // 4096 x 1025 exceeds the pixel cap (4 MiB pixels) while each dimension
    // is within the 4096 px dimension cap.
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('jpeg', makeJpeg({ width: 4096, height: 1025 })),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_dimensions' });
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('jpeg', makeJpeg({ width: 5000, height: 1 })),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_dimensions' });
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('webp', makeWebp({ width: 5000, height: 1 })),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_dimensions' });
  });

  it('rejects animated APNG and animated WebP', () => {
    const apng = makePng({
      extraChunks: [pngChunk('acTL', Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]))],
    });
    expect(
      normalizePersonaImageDataUrl(toDataUrl('png', apng), MAX_AVATAR_DECODED_BYTES, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_animated' });
    const animatedWebp = makeWebp({ animationFlag: true });
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('webp', animatedWebp),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_animated' });
  });

  it('strips EXIF/GPS and other metadata from PNG, JPEG and WebP', () => {
    const secret = 'GPS-SECRET-LOCATION';
    const png = makePng({
      extraChunks: [
        pngChunk('tEXt', Buffer.from(`Comment\0${secret}`)),
        pngChunk('eXIf', Buffer.from(`Exif\0\0${secret}`)),
      ],
    });
    const pngResult = normalizePersonaImageDataUrl(
      toDataUrl('png', png),
      MAX_AVATAR_DECODED_BYTES,
      'avatar'
    );
    expect(pngResult.ok).toBe(true);
    if (pngResult.ok) {
      const bytes = Buffer.from(pngResult.image.dataUrl.split(',')[1], 'base64');
      expect(bytes.toString('latin1')).not.toContain(secret);
      expect(bytes.toString('latin1')).not.toContain('eXIf');
      expect(bytes.toString('latin1')).not.toContain('tEXt');
    }

    const jpeg = makeJpeg({
      appSegments: [
        { marker: 0xe1, data: Buffer.from(`Exif\0\0${secret}`, 'latin1') },
        { marker: 0xed, data: Buffer.from(`Photoshop ${secret}`, 'latin1') },
        { marker: 0xfe, data: Buffer.from(`comment ${secret}`, 'latin1') },
      ],
    });
    const jpegResult = normalizePersonaImageDataUrl(
      toDataUrl('jpeg', jpeg),
      MAX_AVATAR_DECODED_BYTES,
      'avatar'
    );
    expect(jpegResult.ok).toBe(true);
    if (jpegResult.ok) {
      const bytes = Buffer.from(jpegResult.image.dataUrl.split(',')[1], 'base64');
      expect(bytes.toString('latin1')).not.toContain('Exif');
      expect(bytes.toString('latin1')).not.toContain(secret);
      expect(bytes[0]).toBe(0xff);
      expect(bytes[1]).toBe(0xd8);
      expect(bytes.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    }

    const webp = makeWebp({
      metadataChunks: [
        webpChunk('EXIF', Buffer.from(`Exif\0\0${secret}`)),
        webpChunk('XMP ', Buffer.from(`<x:xmpmeta>${secret}</x:xmpmeta>`)),
      ],
    });
    const webpResult = normalizePersonaImageDataUrl(
      toDataUrl('webp', webp),
      MAX_AVATAR_DECODED_BYTES,
      'avatar'
    );
    expect(webpResult.ok).toBe(true);
    if (webpResult.ok) {
      const bytes = Buffer.from(webpResult.image.dataUrl.split(',')[1], 'base64');
      expect(bytes.toString('latin1')).not.toContain('EXIF');
      expect(bytes.toString('latin1')).not.toContain('XMP ');
      expect(bytes.toString('latin1')).not.toContain(secret);
    }
  });

  it('honors PNG tRNS transparency for 8-bit and 16-bit samples after canonical re-encode', () => {
    const canonicalPixels = (result: ReturnType<typeof normalizePersonaImageDataUrl>): number[] => {
      expect(result.ok).toBe(true);
      if (!result.ok) {
        return [];
      }
      const bytes = Buffer.from(result.image.dataUrl.split(',')[1], 'base64');
      expect(bytes.readUInt32BE(16)).toBe(2); // width
      expect(bytes.readUInt8(25)).toBe(6); // RGBA output (tRNS => alpha)
      let offset = 8;
      const idat: Buffer[] = [];
      while (offset < bytes.length) {
        const length = bytes.readUInt32BE(offset);
        const type = bytes.subarray(offset + 4, offset + 8).toString('ascii');
        if (type === 'IDAT') {
          idat.push(bytes.subarray(offset + 8, offset + 8 + length));
        }
        offset += 12 + length;
      }
      const raw = inflateSync(Buffer.concat(idat));
      // first row filter byte, then two RGBA pixels
      return [raw[4], raw[8]];
    };

    // 8-bit grayscale: tRNS stores the sample value as a 16-bit integer
    // (0x0080 = 128), not a left-shifted value.
    const gray8 = makePng({
      width: 2,
      height: 1,
      colorType: 0,
      bitDepth: 8,
      pixel: (x) => [x === 0 ? 0 : 128],
      trns: Buffer.from([0x00, 0x80]),
    });
    expect(
      canonicalPixels(
        normalizePersonaImageDataUrl(toDataUrl('png', gray8), MAX_AVATAR_DECODED_BYTES, 'avatar')
      )
    ).toEqual([255, 0]);

    // 16-bit grayscale: the tRNS sample is compared directly at 16-bit precision.
    const gray16 = makePng({
      width: 2,
      height: 1,
      colorType: 0,
      bitDepth: 16,
      pixel: (x) => [x === 0 ? 0x1234 : 0xabcd],
      trns: Buffer.from([0x12, 0x34]),
    });
    expect(
      canonicalPixels(
        normalizePersonaImageDataUrl(toDataUrl('png', gray16), MAX_AVATAR_DECODED_BYTES, 'avatar')
      )
    ).toEqual([0, 255]);
  });

  it('rejects a payload whose canonical re-encode exceeds the decoded cap', () => {
    // Palette PNG with random indices: small on the wire, but its canonical
    // RGBA re-encode no longer fits in the avatar cap.
    const palette = makePng({ width: 256, height: 256, colorType: 3, randomSeed: 3 });
    expect(palette.length).toBeLessThanOrEqual(MAX_AVATAR_DECODED_BYTES);
    expect(
      normalizePersonaImageDataUrl(
        toDataUrl('png', palette),
        MAX_AVATAR_DECODED_BYTES,
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_too_large' });
  });
});
