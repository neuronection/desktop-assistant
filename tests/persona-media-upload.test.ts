import { describe, expect, it } from 'vitest';
import {
  MAX_AVATAR_DECODED_BYTES,
  MAX_AVATAR_DIMENSION,
  MAX_AVATAR_THUMB_DIMENSION,
  MAX_PERSONA_MEDIA_UPLOAD_BYTES,
  MAX_TAG_IMAGE_DECODED_BYTES,
  MAX_TAG_IMAGE_DIMENSION,
  MAX_TAG_IMAGE_THUMB_DIMENSION,
  decodePersonaImageUploadDataUrl,
  normalizePersonaImageUpload,
} from '@main/services/personaMedia';
import { makeJpeg, makeNoisyPng, makePng, makeWebp, pngChunk, toDataUrl, webpChunk } from './helpers/image-fixtures';

describe('plan 253 persona media upload validation/re-encode', () => {
  it('downscales avatar and tag uploads to their dimension caps and builds bounded thumbnails', () => {
    const avatar = normalizePersonaImageUpload(
      { bytes: makePng({ width: 600, height: 400 }), mime: 'png' },
      'avatar'
    );
    expect(avatar.ok).toBe(true);
    if (avatar.ok) {
      expect(avatar.image.width).toBe(MAX_AVATAR_DIMENSION);
      expect(avatar.image.height).toBeLessThanOrEqual(MAX_AVATAR_DIMENSION);
      expect(avatar.image.height).toBeGreaterThan(0);
      expect(avatar.image.bytes.length).toBeLessThanOrEqual(MAX_AVATAR_DECODED_BYTES);
      expect(avatar.image.thumbWidth).toBeLessThanOrEqual(MAX_AVATAR_THUMB_DIMENSION);
      expect(avatar.image.thumbHeight).toBeLessThanOrEqual(MAX_AVATAR_THUMB_DIMENSION);
      expect(avatar.image.thumbBytes.length).toBeLessThanOrEqual(32 * 1024);
      expect(avatar.image.mime).toBe('png');
    }

    const tag = normalizePersonaImageUpload(
      { bytes: makePng({ width: 300, height: 200 }), mime: 'png' },
      'tag'
    );
    expect(tag.ok).toBe(true);
    if (tag.ok) {
      expect(tag.image.width).toBe(MAX_TAG_IMAGE_DIMENSION);
      expect(tag.image.height).toBeLessThanOrEqual(MAX_TAG_IMAGE_DIMENSION);
      expect(tag.image.bytes.length).toBeLessThanOrEqual(MAX_TAG_IMAGE_DECODED_BYTES);
      expect(tag.image.thumbWidth).toBeLessThanOrEqual(MAX_TAG_IMAGE_THUMB_DIMENSION);
      expect(tag.image.thumbHeight).toBeLessThanOrEqual(MAX_TAG_IMAGE_THUMB_DIMENSION);
      expect(tag.image.thumbBytes.length).toBeLessThanOrEqual(16 * 1024);
    }
  });

  it('re-encodes canonical bytes and strips EXIF/GPS metadata from PNG, JPEG and WebP uploads', () => {
    const secret = 'GPS-SECRET-LOCATION';
    const png = makePng({
      extraChunks: [
        pngChunk('tEXt', Buffer.from(`Comment\0${secret}`)),
        pngChunk('eXIf', Buffer.from(`Exif\0\0${secret}`)),
      ],
    });
    const pngResult = normalizePersonaImageUpload({ bytes: png, mime: 'png' }, 'avatar');
    expect(pngResult.ok).toBe(true);
    if (pngResult.ok) {
      expect(pngResult.image.bytes.toString('latin1')).not.toContain(secret);
      expect(pngResult.image.bytes.toString('latin1')).not.toContain('eXIf');
      expect(pngResult.image.bytes.toString('latin1')).not.toContain('tEXt');
    }

    const jpeg = makeJpeg({
      appSegments: [
        { marker: 0xe1, data: Buffer.from(`Exif\0\0${secret}`, 'latin1') },
        { marker: 0xfe, data: Buffer.from(`comment ${secret}`, 'latin1') },
      ],
    });
    const jpegResult = normalizePersonaImageUpload({ bytes: jpeg, mime: 'jpeg' }, 'avatar');
    expect(jpegResult.ok).toBe(true);
    if (jpegResult.ok) {
      expect(jpegResult.image.bytes.toString('latin1')).not.toContain('Exif');
      expect(jpegResult.image.bytes.toString('latin1')).not.toContain(secret);
      expect(jpegResult.image.mime).toBe('jpeg');
    }

    const webp = makeWebp({
      metadataChunks: [
        webpChunk('EXIF', Buffer.from(`Exif\0\0${secret}`)),
        webpChunk('XMP ', Buffer.from(`<x:xmpmeta>${secret}</x:xmpmeta>`)),
      ],
    });
    const webpResult = normalizePersonaImageUpload({ bytes: webp, mime: 'webp' }, 'avatar');
    expect(webpResult.ok).toBe(true);
    if (webpResult.ok) {
      expect(webpResult.image.bytes.toString('latin1')).not.toContain('EXIF');
      expect(webpResult.image.bytes.toString('latin1')).not.toContain(secret);
      expect(webpResult.image.mime).toBe('webp');
    }
  });

  it('enforces the 5 MiB raw upload cap before re-encode', () => {
    const huge = `data:image/png;base64,${'A'.repeat(7_000_000)}`;
    expect(decodePersonaImageUploadDataUrl(huge, 'avatar')).toMatchObject({
      ok: false,
      error: 'invalid_input',
      reason: 'avatar_too_large',
    });
    expect(
      normalizePersonaImageUpload(
        { bytes: Buffer.alloc(MAX_PERSONA_MEDIA_UPLOAD_BYTES + 1) },
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_too_large' });
  });

  it('rejects SVG/GIF/animation/decompression bombs/mismatched magic/remote URLs', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(normalizePersonaImageUpload({ bytes: svg }, 'avatar')).toMatchObject({
      ok: false,
      reason: 'avatar_unsupported_format',
    });
    const gif = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');
    expect(normalizePersonaImageUpload({ bytes: gif }, 'avatar')).toMatchObject({
      ok: false,
      reason: 'avatar_unsupported_format',
    });
    const apng = makePng({
      extraChunks: [pngChunk('acTL', Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]))],
    });
    expect(normalizePersonaImageUpload({ bytes: apng, mime: 'png' }, 'avatar')).toMatchObject({
      ok: false,
      reason: 'avatar_animated',
    });
    expect(
      normalizePersonaImageUpload({ bytes: makeWebp({ animationFlag: true }), mime: 'webp' }, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_animated' });
    const bomb = makePng({
      width: 4,
      height: 4,
      idatOverride: Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01]),
    });
    expect(normalizePersonaImageUpload({ bytes: bomb, mime: 'png' }, 'avatar')).toMatchObject({
      ok: false,
      reason: 'avatar_corrupt',
    });
    expect(
      normalizePersonaImageUpload({ bytes: makeJpeg(), mime: 'png' }, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_magic' });
    expect(
      normalizePersonaImageUpload({ bytes: makePng({ width: 5000, height: 1 }), mime: 'png' }, 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_dimensions' });
    expect(
      decodePersonaImageUploadDataUrl('https://example.com/a.png', 'avatar')
    ).toMatchObject({ ok: false, reason: 'avatar_remote_url' });
    expect(
      decodePersonaImageUploadDataUrl(
        'data:image/svg+xml;base64,' + svg.toString('base64'),
        'avatar'
      )
    ).toMatchObject({ ok: false, reason: 'avatar_invalid' });
    expect(
      decodePersonaImageUploadDataUrl(toDataUrl('png', makePng()), 'tag')
    ).toMatchObject({ ok: true });
  });

  it('shrinks noisy PNG uploads until the canonical decoded cap is met', () => {
    const noisy = makeNoisyPng(190, 180);
    expect(noisy.length).toBeGreaterThan(MAX_AVATAR_DECODED_BYTES);
    const result = normalizePersonaImageUpload({ bytes: noisy, mime: 'png' }, 'avatar');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.image.bytes.length).toBeLessThanOrEqual(MAX_AVATAR_DECODED_BYTES);
      expect(result.image.width).toBeLessThanOrEqual(MAX_AVATAR_DIMENSION);
      expect(result.image.height).toBeLessThanOrEqual(MAX_AVATAR_DIMENSION);
    }
  });
});
