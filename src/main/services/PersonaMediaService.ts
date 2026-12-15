import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { nativeImage } from 'electron';
import type { PrismaClient, PersonaMediaAsset } from 'generated/prisma/client';
import {
  PERSONA_MEDIA_ASSET_ID_RE,
  personaMediaUrl,
} from '@shared/personas';
import type {
  PersonaErrorCode,
  PersonaMediaAssetView,
  PersonaMediaBundle,
  PersonaMediaBundleAsset,
  PersonaMediaBundleImportResult,
  PersonaMediaDeleteResult,
  PersonaMediaKind,
  PersonaMediaReadResult,
  PersonaMediaUploadInput,
  PersonaMediaUploadResult,
} from '@shared/types';
import { getAppDataPath } from '@main/utils/config';
import {
  MAX_AVATAR_DECODED_BYTES,
  MAX_AVATAR_DIMENSION,
  MAX_AVATAR_THUMB_BYTES,
  MAX_AVATAR_THUMB_DIMENSION,
  MAX_TAG_IMAGE_DECODED_BYTES,
  MAX_TAG_IMAGE_DIMENSION,
  MAX_TAG_IMAGE_THUMB_BYTES,
  MAX_TAG_IMAGE_THUMB_DIMENSION,
  decodePersonaImageUploadDataUrl,
  inspectPersonaImageBytes,
  type PersonaImageMime,
  type PersonaThumbnailGenerator,
  type PersonaThumbnailInput,
  type PersonaThumbnailOutput,
} from './personaMedia';

const IMAGE_MIME: Record<PersonaImageMime, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
const MIME_BY_IMAGE: Record<string, PersonaImageMime> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/webp': 'webp',
};

/** Bounded per-window/session upload guards (plan 253 QA). */
export const PERSONA_MEDIA_UPLOAD_RATE_LIMIT = 30;
export const PERSONA_MEDIA_UPLOAD_WINDOW_MS = 60_000;
export const PERSONA_MEDIA_UPLOAD_MAX_IN_FLIGHT = 4;
export const PERSONA_MEDIA_AGGREGATE_MAX_ASSETS = 500;
export const PERSONA_MEDIA_AGGREGATE_MAX_BYTES = 64 * 1024 * 1024;
const MAX_BUNDLE_ASSETS = 1000;

export interface PersonaMediaUploadLimits {
  maxUploadsPerWindow?: number;
  windowMs?: number;
  maxInFlight?: number;
  maxAggregateAssets?: number;
  maxAggregateBytes?: number;
}

export interface PersonaMediaServiceOptions {
  rootDir?: string | (() => string);
  now?: () => Date;
  isUploadEnabled?: () => boolean;
  limits?: PersonaMediaUploadLimits;
  /** Injectable JPEG/WebP thumbnailer for pure-Node tests; defaults to Electron nativeImage. */
  generateThumbnail?: PersonaThumbnailGenerator;
}

/** Electron nativeImage thumbnailer used when the renderer did not supply one. */
export function nativeImageThumbnail(input: PersonaThumbnailInput): PersonaThumbnailOutput | null {
  const imageApi = (nativeImage ?? undefined) as typeof nativeImage | undefined;
  if (!imageApi || typeof imageApi.createFromBuffer !== 'function') {
    return null;
  }
  const image = imageApi.createFromBuffer(input.bytes);
  if (!image || image.isEmpty()) {
    return null;
  }
  const size = image.getSize();
  const scale = Math.min(1, input.maxDimension / Math.max(size.width, size.height));
  const targetWidth = Math.max(1, Math.min(input.maxDimension, Math.round(size.width * scale)));
  const targetHeight = Math.max(1, Math.min(input.maxDimension, Math.round(size.height * scale)));
  const resized =
    size.width > input.maxDimension || size.height > input.maxDimension
      ? image.resize({ width: targetWidth, height: targetHeight, quality: 'best' })
      : image;
  const png = resized.toPNG();
  if (png.length > 0 && png.length <= input.maxBytes) {
    return { bytes: png, mime: 'png' };
  }
  for (const quality of [90, 80, 70, 60, 50, 40, 30, 20, 10]) {
    const jpeg = resized.toJPEG(quality);
    if (jpeg.length > 0 && jpeg.length <= input.maxBytes) {
      return { bytes: jpeg, mime: 'jpeg' };
    }
  }
  return null;
}

function kindPrefix(kind: PersonaMediaKind): 'avatar' | 'tag_image' {
  return kind === 'avatar' ? 'avatar' : 'tag_image';
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

function assetView(row: PersonaMediaAsset): PersonaMediaAssetView {
  return {
    assetId: row.sha256,
    sha256: row.sha256,
    kind: row.kind as PersonaMediaKind,
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    contentType: row.contentType,
    thumbWidth: row.thumbWidth,
    thumbHeight: row.thumbHeight,
    thumbBytes: row.thumbBytes,
    thumbContentType: row.thumbContentType,
    url: personaMediaUrl(row.sha256),
    thumbUrl: personaMediaUrl(row.sha256, true),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Plan 253: local content-addressed persona media store.
 *
 * Canonical bytes live under `<userData>/persona-media/blobs/<sha256>` and
 * thumbnails under `thumbs/<sha256>-<kind>`; `PersonaMediaAsset` carries the
 * per-(sha256, kind) metadata used for kind validation, caps, cleanup and
 * backup/restore. No remote fetch or caller-supplied path is ever used.
 */
export class PersonaMediaService {
  private readonly getClient: () => PrismaClient;
  private readonly rootDirOption?: string | (() => string);
  private readonly now: () => Date;
  private readonly uploadEnabled: () => boolean;
  private readonly thumbnailer: PersonaThumbnailGenerator;
  private readonly limits: Required<PersonaMediaUploadLimits>;
  private uploadTimestamps: number[] = [];
  private uploadsInFlight = 0;

  constructor(getClient: () => PrismaClient, options: PersonaMediaServiceOptions = {}) {
    this.getClient = getClient;
    this.rootDirOption = options.rootDir;
    this.now = options.now ?? (() => new Date());
    this.uploadEnabled = options.isUploadEnabled ?? (() => true);
    this.thumbnailer = options.generateThumbnail ?? nativeImageThumbnail;
    this.limits = {
      maxUploadsPerWindow: options.limits?.maxUploadsPerWindow ?? PERSONA_MEDIA_UPLOAD_RATE_LIMIT,
      windowMs: options.limits?.windowMs ?? PERSONA_MEDIA_UPLOAD_WINDOW_MS,
      maxInFlight: options.limits?.maxInFlight ?? PERSONA_MEDIA_UPLOAD_MAX_IN_FLIGHT,
      maxAggregateAssets:
        options.limits?.maxAggregateAssets ?? PERSONA_MEDIA_AGGREGATE_MAX_ASSETS,
      maxAggregateBytes: options.limits?.maxAggregateBytes ?? PERSONA_MEDIA_AGGREGATE_MAX_BYTES,
    };
  }

  private rootDir(): string {
    if (typeof this.rootDirOption === 'function') {
      return this.rootDirOption();
    }
    return this.rootDirOption ?? join(getAppDataPath(), 'persona-media');
  }

  private blobPath(sha256: string): string {
    return join(this.rootDir(), 'blobs', sha256);
  }

  private thumbPath(sha256: string, kind: PersonaMediaKind): string {
    return join(this.rootDir(), 'thumbs', `${sha256}-${kind}`);
  }

  private async writeOnce(path: string, data: Buffer): Promise<void> {
    try {
      const existing = await stat(path);
      if (existing.isFile()) {
        return;
      }
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
    }
    await mkdir(dirname(path), { recursive: true });
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, data);
      await rename(temp, path);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  private async readFileOrNull(path: string): Promise<Buffer | null> {
    try {
      return await readFile(path);
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }

  async upload(
    kind: PersonaMediaKind,
    input: PersonaMediaUploadInput | { dataUrl: unknown; thumbDataUrl?: unknown }
  ): Promise<PersonaMediaUploadResult> {
    if (!this.uploadEnabled()) {
      return { ok: false, error: 'disabled', reason: 'media_upload_disabled' };
    }
    if (kind !== 'avatar' && kind !== 'tag') {
      return { ok: false, error: 'invalid_input', reason: 'media_kind' };
    }
    if (this.uploadsInFlight >= this.limits.maxInFlight) {
      return { ok: false, error: 'rate_limited', reason: 'upload_in_flight' };
    }
    const nowMs = this.now().getTime();
    this.uploadTimestamps = this.uploadTimestamps.filter(
      (timestamp) => nowMs - timestamp < this.limits.windowMs
    );
    if (this.uploadTimestamps.length >= this.limits.maxUploadsPerWindow) {
      return { ok: false, error: 'rate_limited', reason: 'upload_rate_limited' };
    }
    this.uploadTimestamps.push(nowMs);
    this.uploadsInFlight += 1;
    try {
      const decoded = decodePersonaImageUploadDataUrl(input.dataUrl, kind, {
        thumbDataUrl: input.thumbDataUrl,
        generateThumbnail: this.thumbnailer,
      });
      if (!decoded.ok) {
        return decoded;
      }
      const image = decoded.image;
      const sha256 = createHash('sha256').update(image.bytes).digest('hex');
      const client = this.getClient();
      const existing = await client.personaMediaAsset.findUnique({
        where: { sha256_kind: { sha256, kind } },
      });
      const rows = await client.personaMediaAsset.findMany({
        select: { sha256: true, kind: true, bytes: true, thumbBytes: true },
      });
      const sameRow = rows.find((row) => row.sha256 === sha256 && row.kind === kind);
      const nextAssetCount = rows.length + (sameRow ? 0 : 1);
      if (nextAssetCount > this.limits.maxAggregateAssets) {
        return { ok: false, error: 'quota_exceeded', reason: 'media_quota_assets' };
      }
      const existingBytes = rows.reduce((sum, row) => sum + row.bytes + row.thumbBytes, 0);
      const nextBytes =
        existingBytes -
        (sameRow ? sameRow.bytes + sameRow.thumbBytes : 0) +
        image.bytes.length +
        image.thumbBytes.length;
      if (nextBytes > this.limits.maxAggregateBytes) {
        return { ok: false, error: 'quota_exceeded', reason: 'media_quota_bytes' };
      }
      await this.writeOnce(this.blobPath(sha256), image.bytes);
      await this.writeOnce(this.thumbPath(sha256, kind), image.thumbBytes);

      const data = {
        sha256,
        kind,
        contentType: IMAGE_MIME[image.mime],
        width: image.width,
        height: image.height,
        bytes: image.bytes.length,
        thumbWidth: image.thumbWidth,
        thumbHeight: image.thumbHeight,
        thumbBytes: image.thumbBytes.length,
        thumbContentType: IMAGE_MIME[image.thumbMime],
      };
      const row = existing
        ? await client.personaMediaAsset.update({
            where: { id: existing.id },
            data,
          })
        : await client.personaMediaAsset.create({
            data: { ...data, createdAt: this.now() },
          });
      return { ok: true, asset: assetView(row) };
    } finally {
      this.uploadsInFlight -= 1;
    }
  }

  async getAsset(
    assetId: string,
    kind?: PersonaMediaKind
  ): Promise<PersonaMediaAssetView | null> {
    if (!PERSONA_MEDIA_ASSET_ID_RE.test(assetId)) {
      return null;
    }
    const client = this.getClient();
    const row = kind
      ? await client.personaMediaAsset.findUnique({
          where: { sha256_kind: { sha256: assetId, kind } },
        })
      : await client.personaMediaAsset.findFirst({
          where: { sha256: assetId },
          orderBy: { createdAt: 'asc' },
        });
    return row ? assetView(row) : null;
  }

  async requireAsset(
    assetId: unknown,
    kind: PersonaMediaKind
  ): Promise<
    | { ok: true; asset: PersonaMediaAssetView }
    | { ok: false; error: PersonaErrorCode; reason: string }
  > {
    const prefix = kindPrefix(kind);
    if (typeof assetId !== 'string' || !PERSONA_MEDIA_ASSET_ID_RE.test(assetId)) {
      return { ok: false, error: 'invalid_input', reason: `${prefix}_asset_invalid` };
    }
    const client = this.getClient();
    const exact = await client.personaMediaAsset.findUnique({
      where: { sha256_kind: { sha256: assetId, kind } },
    });
    if (exact) {
      return { ok: true, asset: assetView(exact) };
    }
    const anyKind = await client.personaMediaAsset.findFirst({ where: { sha256: assetId } });
    return {
      ok: false,
      error: 'invalid_input',
      reason: anyKind ? `${prefix}_asset_mismatch` : `${prefix}_asset_unknown`,
    };
  }

  async assetBytes(assetId: string, kind: PersonaMediaKind): Promise<number> {
    if (!PERSONA_MEDIA_ASSET_ID_RE.test(assetId)) {
      return 0;
    }
    const client = this.getClient();
    const row = await client.personaMediaAsset.findUnique({
      where: { sha256_kind: { sha256: assetId, kind } },
    });
    return row?.bytes ?? 0;
  }

  async read(
    assetId: string,
    variant: 'original' | 'thumb' = 'original',
    kind?: PersonaMediaKind
  ): Promise<{ data: Buffer; mime: string } | null> {
    if (!PERSONA_MEDIA_ASSET_ID_RE.test(assetId)) {
      return null;
    }
    const client = this.getClient();
    let row: PersonaMediaAsset | null = null;
    if (kind) {
      row = await client.personaMediaAsset.findUnique({
        where: { sha256_kind: { sha256: assetId, kind } },
      });
    } else if (variant === 'thumb') {
      // Same canonical bytes can be uploaded as both avatar and tag. The
      // protocol URL has no kind, so resolve thumbnails deterministically to
      // the conservative tag thumbnail (≤64px / ≤16 KiB, valid for the avatar
      // ≤128px / ≤32 KiB contract too) whenever both kinds exist.
      row =
        (await client.personaMediaAsset.findUnique({
          where: { sha256_kind: { sha256: assetId, kind: 'tag' } },
        })) ??
        (await client.personaMediaAsset.findUnique({
          where: { sha256_kind: { sha256: assetId, kind: 'avatar' } },
        })) ??
        (await client.personaMediaAsset.findFirst({
          where: { sha256: assetId },
          orderBy: [{ createdAt: 'asc' }, { kind: 'asc' }],
        }));
    } else {
      row = await client.personaMediaAsset.findFirst({
        where: { sha256: assetId },
        orderBy: [{ createdAt: 'asc' }, { kind: 'asc' }],
      });
    }
    if (!row) {
      return null;
    }
    const rowKind = row.kind as PersonaMediaKind;
    const path =
      variant === 'thumb' ? this.thumbPath(assetId, rowKind) : this.blobPath(assetId);
    const data = await this.readFileOrNull(path);
    if (!data) {
      return null;
    }
    return {
      data,
      mime: variant === 'thumb' ? row.thumbContentType : row.contentType,
    };
  }

  async readDataUrl(input: { assetId: unknown }): Promise<PersonaMediaReadResult> {
    if (typeof input.assetId !== 'string' || !PERSONA_MEDIA_ASSET_ID_RE.test(input.assetId)) {
      return { ok: false, error: 'invalid_input', reason: 'asset_invalid' };
    }
    const asset = await this.getAsset(input.assetId);
    if (!asset) {
      return { ok: false, error: 'not_found' };
    }
    const blob = await this.readFileOrNull(this.blobPath(asset.assetId));
    if (!blob) {
      return { ok: false, error: 'not_found', reason: 'asset_missing' };
    }
    return {
      ok: true,
      asset,
      dataUrl: `data:${asset.contentType};base64,${blob.toString('base64')}`,
    };
  }

  async deleteUnreferenced(input: {
    assetId: string;
    kind?: PersonaMediaKind;
  }): Promise<PersonaMediaDeleteResult> {
    if (!PERSONA_MEDIA_ASSET_ID_RE.test(input.assetId)) {
      return { ok: false, error: 'invalid_input', reason: 'asset_invalid' };
    }
    const client = this.getClient();
    const rows = await client.personaMediaAsset.findMany({
      where: {
        sha256: input.assetId,
        ...(input.kind ? { kind: input.kind } : {}),
      },
    });
    if (!rows.length) {
      return { ok: false, error: 'not_found' };
    }
    const referenced = await this.referencedPairs();
    for (const row of rows) {
      if (referenced.has(`${row.sha256}:${row.kind}`)) {
        return { ok: false, error: 'invalid_input', reason: 'asset_referenced' };
      }
    }
    for (const row of rows) {
      await this.deleteRowFiles(row);
    }
    return { ok: true, removed: rows.length };
  }

  private async listFiles(dir: string): Promise<string[]> {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  }

  /** Remove blob/thumb files with no surviving metadata row (crash/garbage sweep). */
  private async sweepOrphanFiles(): Promise<void> {
    const client = this.getClient();
    const rows = await client.personaMediaAsset.findMany({
      select: { sha256: true, kind: true },
    });
    const shas = new Set(rows.map((row) => row.sha256));
    const thumbs = new Set(rows.map((row) => `${row.sha256}-${row.kind}`));
    const root = this.rootDir();
    for (const name of await this.listFiles(join(root, 'blobs'))) {
      if (!shas.has(name)) {
        await rm(join(root, 'blobs', name), { force: true }).catch(() => undefined);
      }
    }
    for (const name of await this.listFiles(join(root, 'thumbs'))) {
      if (!thumbs.has(name)) {
        await rm(join(root, 'thumbs', name), { force: true }).catch(() => undefined);
      }
    }
  }

  async reclaimUnreferenced(): Promise<{ removed: number; shas: string[] }> {
    const client = this.getClient();
    const referenced = await this.referencedPairs();
    const rows = await client.personaMediaAsset.findMany();
    let removed = 0;
    const shas = new Set<string>();
    for (const row of rows) {
      if (referenced.has(`${row.sha256}:${row.kind}`)) {
        continue;
      }
      await this.deleteRowFiles(row);
      shas.add(row.sha256);
      removed += 1;
    }
    await this.sweepOrphanFiles();
    return { removed, shas: [...shas] };
  }

  /** Non-deleted, non-archived personas own their media references. */
  private async referencedPairs(): Promise<Set<string>> {
    const client = this.getClient();
    const rows = await client.persona.findMany({
      where: { deletedAt: null, status: { not: 'archived' } },
      select: { avatar: true, tags: true },
    });
    const referenced = new Set<string>();
    for (const row of rows) {
      if (row.avatar && typeof row.avatar === 'object' && !Array.isArray(row.avatar)) {
        const assetId = (row.avatar as { assetId?: unknown }).assetId;
        if (typeof assetId === 'string' && PERSONA_MEDIA_ASSET_ID_RE.test(assetId)) {
          referenced.add(`${assetId}:avatar`);
        }
      }
      if (Array.isArray(row.tags)) {
        for (const tag of row.tags) {
          if (tag && typeof tag === 'object' && !Array.isArray(tag)) {
            const assetId = (tag as { assetId?: unknown }).assetId;
            if (typeof assetId === 'string' && PERSONA_MEDIA_ASSET_ID_RE.test(assetId)) {
              referenced.add(`${assetId}:tag`);
            }
          }
        }
      }
    }
    return referenced;
  }

  private async deleteRowFiles(row: PersonaMediaAsset): Promise<void> {
    const client = this.getClient();
    const kind = row.kind as PersonaMediaKind;
    await client.personaMediaAsset.delete({ where: { id: row.id } });
    await rm(this.thumbPath(row.sha256, kind), { force: true }).catch(() => undefined);
    const remaining = await client.personaMediaAsset.count({ where: { sha256: row.sha256 } });
    if (remaining === 0) {
      await rm(this.blobPath(row.sha256), { force: true }).catch(() => undefined);
    }
  }

  async exportBundle(): Promise<PersonaMediaBundle> {
    const client = this.getClient();
    const rows = await client.personaMediaAsset.findMany({ orderBy: { createdAt: 'asc' } });
    const assets: PersonaMediaBundleAsset[] = [];
    for (const row of rows) {
      const kind = row.kind as PersonaMediaKind;
      const data = await this.readFileOrNull(this.blobPath(row.sha256));
      const thumb = await this.readFileOrNull(this.thumbPath(row.sha256, kind));
      if (!data || !thumb) {
        continue;
      }
      assets.push({
        sha256: row.sha256,
        kind,
        contentType: row.contentType,
        width: row.width,
        height: row.height,
        bytes: row.bytes,
        thumbWidth: row.thumbWidth,
        thumbHeight: row.thumbHeight,
        thumbBytes: row.thumbBytes,
        thumbContentType: row.thumbContentType,
        dataBase64: data.toString('base64'),
        thumbBase64: thumb.toString('base64'),
      });
    }
    return { version: 1, assets };
  }

  async importBundle(bundle: unknown): Promise<PersonaMediaBundleImportResult> {
    if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
      return { ok: false, error: 'invalid_input', reason: 'bundle_invalid' };
    }
    const record = bundle as { version?: unknown; assets?: unknown };
    if (
      record.version !== 1 ||
      !Array.isArray(record.assets) ||
      record.assets.length > MAX_BUNDLE_ASSETS
    ) {
      return { ok: false, error: 'invalid_input', reason: 'bundle_invalid' };
    }
    const client = this.getClient();
    let imported = 0;
    const seen = new Set<string>();
    for (const raw of record.assets) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      const asset = raw as Record<string, unknown>;
      const sha256 = asset.sha256;
      const kind = asset.kind;
      if (
        typeof sha256 !== 'string' ||
        !PERSONA_MEDIA_ASSET_ID_RE.test(sha256) ||
        (kind !== 'avatar' && kind !== 'tag')
      ) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      const pairKey = `${sha256}:${kind}`;
      if (seen.has(pairKey)) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      seen.add(pairKey);
      const contentType = asset.contentType;
      const thumbContentType = asset.thumbContentType;
      if (
        typeof contentType !== 'string' ||
        !MIME_BY_IMAGE[contentType] ||
        typeof thumbContentType !== 'string' ||
        !MIME_BY_IMAGE[thumbContentType]
      ) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      const numeric = [
        'width',
        'height',
        'bytes',
        'thumbWidth',
        'thumbHeight',
        'thumbBytes',
      ] as const;
      if (
        numeric.some(
          (key) =>
            typeof asset[key] !== 'number' ||
            !Number.isInteger(asset[key]) ||
            asset[key] <= 0
        )
      ) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      if (typeof asset.dataBase64 !== 'string' || typeof asset.thumbBase64 !== 'string') {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      const data = Buffer.from(asset.dataBase64, 'base64');
      const thumb = Buffer.from(asset.thumbBase64, 'base64');
      if (
        data.toString('base64') !== asset.dataBase64 ||
        thumb.toString('base64') !== asset.thumbBase64
      ) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      const kindLimits =
        kind === 'avatar'
          ? {
              prefix: 'avatar' as const,
              maxBytes: MAX_AVATAR_DECODED_BYTES,
              maxDimension: MAX_AVATAR_DIMENSION,
              maxThumbBytes: MAX_AVATAR_THUMB_BYTES,
              maxThumbDimension: MAX_AVATAR_THUMB_DIMENSION,
            }
          : {
              prefix: 'tag_image' as const,
              maxBytes: MAX_TAG_IMAGE_DECODED_BYTES,
              maxDimension: MAX_TAG_IMAGE_DIMENSION,
              maxThumbBytes: MAX_TAG_IMAGE_THUMB_BYTES,
              maxThumbDimension: MAX_TAG_IMAGE_THUMB_DIMENSION,
            };
      const width = asset.width as number;
      const height = asset.height as number;
      const thumbWidth = asset.thumbWidth as number;
      const thumbHeight = asset.thumbHeight as number;
      if (
        data.length !== asset.bytes ||
        data.length > kindLimits.maxBytes ||
        width > kindLimits.maxDimension ||
        height > kindLimits.maxDimension ||
        thumb.length !== asset.thumbBytes ||
        thumb.length > kindLimits.maxThumbBytes ||
        thumbWidth > kindLimits.maxThumbDimension ||
        thumbHeight > kindLimits.maxThumbDimension ||
        createHash('sha256').update(data).digest('hex') !== sha256
      ) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      const inspectedData = inspectPersonaImageBytes(data, kindLimits.prefix);
      if (
        !inspectedData.ok ||
        inspectedData.mime !== MIME_BY_IMAGE[contentType] ||
        !inspectedData.bytes.equals(data) ||
        inspectedData.width !== width ||
        inspectedData.height !== height
      ) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      const inspectedThumb = inspectPersonaImageBytes(thumb, kindLimits.prefix);
      if (
        !inspectedThumb.ok ||
        inspectedThumb.mime !== MIME_BY_IMAGE[thumbContentType] ||
        !inspectedThumb.bytes.equals(thumb) ||
        inspectedThumb.width !== thumbWidth ||
        inspectedThumb.height !== thumbHeight ||
        inspectedThumb.width > kindLimits.maxThumbDimension ||
        inspectedThumb.height > kindLimits.maxThumbDimension
      ) {
        return { ok: false, error: 'invalid_input', reason: 'bundle_asset' };
      }
      await this.writeOnce(this.blobPath(sha256), data);
      await this.writeOnce(this.thumbPath(sha256, kind), thumb);
      const existing = await client.personaMediaAsset.findUnique({
        where: { sha256_kind: { sha256, kind } },
      });
      const metadata = {
        sha256,
        kind,
        contentType,
        width,
        height,
        bytes: asset.bytes as number,
        thumbWidth,
        thumbHeight,
        thumbBytes: asset.thumbBytes as number,
        thumbContentType,
      };
      if (existing) {
        await client.personaMediaAsset.update({ where: { id: existing.id }, data: metadata });
      } else {
        await client.personaMediaAsset.create({
          data: { ...metadata, createdAt: this.now() },
        });
      }
      imported += 1;
    }
    return { ok: true, imported };
  }
}
