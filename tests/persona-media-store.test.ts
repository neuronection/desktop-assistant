import { describe, it, expect, afterEach, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrismaClient } from 'generated/prisma/client';
import { bootDatabase, openDatabase } from '@main/db';
import { seedBuiltIns } from '@main/ai/personas/seed';
import { PersonaService } from '@main/services/PersonaService';
import {
  PersonaMediaService,
  type PersonaMediaUploadLimits,
} from '@main/services/PersonaMediaService';
import { personaMediaToContract, personaMediaUrl } from '@shared/personas';
import { normalizePersonaImageUpload } from '@main/services/personaMedia';
import { makePng, toDataUrl } from './helpers/image-fixtures';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', getAppPath: () => process.cwd() },
}));

const SCHEMA_SQL = await readFile(path.resolve(__dirname, '../src/main/resources/schema.sql'), 'utf8');
const NOW = new Date('2026-12-15T10:00:00.000Z');

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()!();
  }
});

async function openHarness(
  options: {
    uploadEnabled?: boolean;
    limits?: PersonaMediaUploadLimits;
    now?: () => Date;
  } = {}
) {
  const dir = await mkdtemp(path.join(tmpdir(), 'persona-media-store-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  const mediaRoot = path.join(dir, 'persona-media');
  const media = new PersonaMediaService(() => client, {
    rootDir: mediaRoot,
    now: options.now ?? (() => NOW),
    isUploadEnabled: () => options.uploadEnabled !== false,
    limits: options.limits,
  });
  const service = new PersonaService(() => client, { media, now: () => NOW });
  cleanups.push(async () => {
    await client.$disconnect();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, client, media, service, mediaRoot };
}

const pngUrl = (width = 4, height = 4) => toDataUrl('png', makePng({ width, height }));

describe('plan 253 local persona media store', () => {
  it('stores content-addressed canonical blobs + thumbnails and dedupes uploads', async () => {
    const { media, mediaRoot } = await openHarness();
    const first = await media.upload('avatar', { dataUrl: pngUrl() });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.asset.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(first.asset.assetId).toBe(first.asset.sha256);
    expect(first.asset.kind).toBe('avatar');
    expect(first.asset.contentType).toBe('image/png');
    expect(first.asset.url).toBe(personaMediaUrl(first.asset.assetId));
    expect(first.asset.thumbUrl).toBe(personaMediaUrl(first.asset.assetId, true));
    expect(first.asset.width).toBeLessThanOrEqual(512);
    expect(first.asset.height).toBeLessThanOrEqual(512);
    expect(first.asset.thumbWidth).toBeLessThanOrEqual(128);

    const blobPath = path.join(mediaRoot, 'blobs', first.asset.sha256);
    const thumbPath = path.join(mediaRoot, 'thumbs', `${first.asset.sha256}-avatar`);
    expect(existsSync(blobPath)).toBe(true);
    expect(existsSync(thumbPath)).toBe(true);

    const second = await media.upload('avatar', { dataUrl: pngUrl() });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.asset.assetId).toBe(first.asset.assetId);
    }
    const raw = await media.read(first.asset.assetId, 'original');
    expect(raw).toMatchObject({ mime: 'image/png' });
    const thumb = await media.read(first.asset.assetId, 'thumb');
    expect(thumb).toMatchObject({ mime: 'image/png' });
  });

  it('supports persona create/update/duplicate with asset refs and keeps data_url rows working', async () => {
    const { client, media, service, mediaRoot } = await openHarness();
    const avatarUpload = await media.upload('avatar', { dataUrl: pngUrl(8, 8) });
    const tagUpload = await media.upload('tag', { dataUrl: pngUrl(4, 4) });
    expect(avatarUpload.ok && tagUpload.ok).toBe(true);
    if (!avatarUpload.ok || !tagUpload.ok) return;

    const created = await service.create({
      name: 'Asset persona',
      promptTemplate: 'Asset prompt.',
      avatar: { assetId: avatarUpload.asset.assetId },
      tags: [{ label: 'Work', assetId: tagUpload.asset.assetId }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const nextAvatarUpload = await media.upload('avatar', { dataUrl: pngUrl(10, 10) });
    expect(nextAvatarUpload.ok).toBe(true);
    if (!nextAvatarUpload.ok) return;
    expect(created.persona.avatar).toMatchObject({
      assetId: avatarUpload.asset.assetId,
      mediaUrl: personaMediaUrl(avatarUpload.asset.assetId),
      thumbUrl: personaMediaUrl(avatarUpload.asset.assetId, true),
    });
    expect(created.persona.avatar?.dataUrl).toBeUndefined();
    expect(created.persona.tags[0]).toMatchObject({
      label: 'Work',
      assetId: tagUpload.asset.assetId,
      mediaUrl: personaMediaUrl(tagUpload.asset.assetId),
    });
    expect(personaMediaToContract({ avatar: created.persona.avatar, tags: created.persona.tags })).toEqual({
      avatar: { asset_id: avatarUpload.asset.assetId },
      tags: [{ label: 'Work', asset_id: tagUpload.asset.assetId }],
    });

    const updated = await service.update(created.persona.id, {
      avatar: { assetId: nextAvatarUpload.asset.assetId },
    });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.persona.avatar?.assetId).toBe(nextAvatarUpload.asset.assetId);
      expect(updated.persona.tags[0].assetId).toBe(tagUpload.asset.assetId);
    }
    expect(await media.getAsset(avatarUpload.asset.assetId, 'avatar')).toBeNull();
    expect(existsSync(path.join(mediaRoot, 'blobs', avatarUpload.asset.assetId))).toBe(false);
    expect(await media.getAsset(nextAvatarUpload.asset.assetId, 'avatar')).not.toBeNull();

    const duplicated = await service.duplicate(created.persona.id);
    expect(duplicated.ok).toBe(true);
    if (!duplicated.ok) return;
    expect(duplicated.persona.avatar?.assetId).toBe(nextAvatarUpload.asset.assetId);
    expect(duplicated.persona.tags[0].assetId).toBe(tagUpload.asset.assetId);
    expect(await media.getAsset(nextAvatarUpload.asset.assetId, 'avatar')).not.toBeNull();

    // Deleting one duplicate keeps shared blobs while the other still references them.
    expect(await service.remove(created.persona.id)).toEqual({ ok: true });
    expect(await media.getAsset(nextAvatarUpload.asset.assetId, 'avatar')).not.toBeNull();
    expect(existsSync(path.join(mediaRoot, 'blobs', nextAvatarUpload.asset.assetId))).toBe(true);
    expect(await service.remove(duplicated.persona.id)).toEqual({ ok: true });
    expect(await media.getAsset(nextAvatarUpload.asset.assetId, 'avatar')).toBeNull();
    expect(existsSync(path.join(mediaRoot, 'blobs', nextAvatarUpload.asset.assetId))).toBe(false);

    // Legacy data_url rows still work alongside the asset store.
    const legacy = await service.create({
      name: 'Legacy media',
      promptTemplate: 'Legacy.',
      avatar: { dataUrl: pngUrl() },
    });
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(legacy.persona.avatar?.dataUrl).toMatch(/^data:image\/png;base64,/);
      expect(legacy.persona.avatar?.assetId).toBeUndefined();
      const renamed = await service.update(legacy.persona.id, { description: 'Still here' });
      expect(renamed.ok).toBe(true);
      if (renamed.ok) expect(renamed.persona.avatar?.dataUrl).toBe(legacy.persona.avatar?.dataUrl);
    }
    expect(await client.persona.count()).toBeGreaterThan(0);
  });

  it('rejects unknown or kind-mismatched asset refs with typed invalid_input', async () => {
    const { media, service } = await openHarness();
    const avatarUpload = await media.upload('avatar', { dataUrl: pngUrl() });
    expect(avatarUpload.ok).toBe(true);
    if (!avatarUpload.ok) return;

    const unknown = 'b'.repeat(64);
    await expect(
      service.create({
        name: 'Unknown asset',
        promptTemplate: 'x',
        avatar: { assetId: unknown },
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_asset_unknown' });

    await expect(
      service.create({
        name: 'Mismatch asset',
        promptTemplate: 'x',
        tags: [{ label: 'Tag', assetId: avatarUpload.asset.assetId }],
      })
    ).resolves.toMatchObject({
      ok: false,
      error: 'invalid_input',
      reason: 'tag_image_asset_mismatch',
    });

    await expect(
      service.create({
        name: 'Bad url without asset',
        promptTemplate: 'x',
        avatar: { url: `/api/v1/personas/media/${avatarUpload.asset.assetId}` } as never,
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input' });
  });

  it('reclaims unreferenced assets on replace/archive/delete and via explicit unreferenced delete', async () => {
    const { client, media, service, mediaRoot } = await openHarness();
    const uploaded = await media.upload('avatar', { dataUrl: pngUrl(6, 6) });
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;

    // Archive (DB status) reclaim treats archived rows as unreferenced.
    const created = await service.create({
      name: 'Archived asset',
      promptTemplate: 'x',
      avatar: { assetId: uploaded.asset.assetId },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    await client.persona.update({
      where: { id: created.persona.id },
      data: { status: 'archived' },
    });
    await media.reclaimUnreferenced();
    expect(await media.getAsset(uploaded.asset.assetId, 'avatar')).toBeNull();
    expect(existsSync(path.join(mediaRoot, 'blobs', uploaded.asset.assetId))).toBe(false);

    const unused = await media.upload('avatar', { dataUrl: pngUrl(7, 7) });
    expect(unused.ok).toBe(true);
    if (!unused.ok) return;
    const deleteUnused = await media.deleteUnreferenced({ assetId: unused.asset.assetId });
    expect(deleteUnused).toEqual({ ok: true, removed: 1 });
    expect(await media.getAsset(unused.asset.assetId, 'avatar')).toBeNull();

    const referenced = await media.upload('avatar', { dataUrl: pngUrl(9, 9) });
    expect(referenced.ok).toBe(true);
    if (!referenced.ok) return;
    const keep = await service.create({
      name: 'Kept asset',
      promptTemplate: 'x',
      avatar: { assetId: referenced.asset.assetId },
    });
    expect(keep.ok).toBe(true);
    await expect(
      media.deleteUnreferenced({ assetId: referenced.asset.assetId })
    ).resolves.toEqual({ ok: false, error: 'invalid_input', reason: 'asset_referenced' });
  });

  it('exports portable data URLs and round-trips the asset bundle for backup/restore', async () => {
    const first = await openHarness();
    const avatar = await first.media.upload('avatar', { dataUrl: pngUrl(12, 12) });
    const tag = await first.media.upload('tag', { dataUrl: pngUrl(5, 5) });
    expect(avatar.ok && tag.ok).toBe(true);
    if (!avatar.ok || !tag.ok) return;
    const created = await first.service.create({
      name: 'Portable asset',
      promptTemplate: 'Portable.',
      avatar: { assetId: avatar.asset.assetId },
      tags: [{ label: 'Tag', assetId: tag.asset.assetId }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const avatarData = await first.media.readDataUrl({ assetId: avatar.asset.assetId });
    const tagData = await first.media.readDataUrl({ assetId: tag.asset.assetId });
    expect(avatarData.ok && tagData.ok).toBe(true);
    if (!avatarData.ok || !tagData.ok) return;

    const exported = await first.service.exportPortableMedia(created.persona.id);
    expect(exported).toEqual({
      ok: true,
      media: {
        avatar: { data_url: avatarData.dataUrl },
        tags: [{ label: 'Tag', image_url: tagData.dataUrl }],
      },
    });

    const bundle = await first.media.exportBundle();
    expect(bundle.version).toBe(1);
    expect(bundle.assets.map((asset) => asset.sha256).sort()).toEqual(
      [avatar.asset.assetId, tag.asset.assetId].sort()
    );

    const secondDir = await mkdtemp(path.join(tmpdir(), 'persona-media-restore-'));
    const secondDb = path.join(secondDir, 'conversations.db');
    const secondClient = await openDatabase(secondDb);
    await bootDatabase(secondClient, SCHEMA_SQL, secondDb);
    await seedBuiltIns(secondClient);
    cleanups.push(async () => {
      await secondClient.$disconnect();
      await rm(secondDir, { recursive: true, force: true });
    });
    const restoredMedia = new PersonaMediaService(() => secondClient, {
      rootDir: path.join(secondDir, 'persona-media'),
    });
    await expect(restoredMedia.importBundle(bundle)).resolves.toEqual({
      ok: true,
      imported: 2,
    });
    const restoredAvatar = await restoredMedia.readDataUrl({ assetId: avatar.asset.assetId });
    expect(restoredAvatar).toMatchObject({ ok: true, dataUrl: avatarData.dataUrl });
  });

  it('supports the rollback flag: uploads disabled, existing asset refs still readable', async () => {
    const enabled = await openHarness();
    const uploaded = await enabled.media.upload('avatar', { dataUrl: pngUrl() });
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;

    const disabled = await openHarness({ uploadEnabled: false });
    const imported = await disabled.media.importBundle(await enabled.media.exportBundle());
    expect(imported.ok).toBe(true);
    await expect(
      disabled.media.upload('avatar', { dataUrl: pngUrl() })
    ).resolves.toEqual({
      ok: false,
      error: 'disabled',
      reason: 'media_upload_disabled',
    });
    const read = await disabled.media.readDataUrl({ assetId: uploaded.asset.assetId });
    expect(read).toMatchObject({ ok: true, asset: { assetId: uploaded.asset.assetId } });
    const created = await disabled.service.create({
      name: 'Existing asset',
      promptTemplate: 'x',
      avatar: { assetId: uploaded.asset.assetId },
    });
    expect(created.ok).toBe(true);
  });

  it('resolves same-bytes avatar and tag thumbnails by kind', async () => {
    const { media } = await openHarness();
    const source = pngUrl(100, 100);
    const avatar = await media.upload('avatar', { dataUrl: source });
    const tag = await media.upload('tag', { dataUrl: source });
    expect(avatar.ok && tag.ok).toBe(true);
    if (!avatar.ok || !tag.ok) return;
    expect(avatar.asset.assetId).toBe(tag.asset.assetId);
    expect(avatar.asset.thumbWidth).toBe(100);
    expect(tag.asset.thumbWidth).toBe(64);
    const avatarThumb = await media.read(avatar.asset.assetId, 'thumb', 'avatar');
    const tagThumb = await media.read(tag.asset.assetId, 'thumb', 'tag');
    const protocolThumb = await media.read(avatar.asset.assetId, 'thumb');
    expect(avatarThumb).not.toBeNull();
    expect(tagThumb).not.toBeNull();
    expect(protocolThumb).not.toBeNull();
    expect(avatarThumb!.data.readUInt32BE(16)).toBe(100);
    expect(tagThumb!.data.readUInt32BE(16)).toBe(64);
    // The kind-less protocol URL deterministically resolves the conservative
    // tag thumbnail (≤64px) when both kinds share bytes.
    expect(protocolThumb!.data.equals(tagThumb!.data)).toBe(true);
    expect(avatarThumb!.data.equals(tagThumb!.data)).toBe(false);
  });

  it('reclaims abandoned uploads on create and sweeps orphan files on reclaim/boot', async () => {
    const { media, service, mediaRoot } = await openHarness();
    const abandoned = await media.upload('avatar', { dataUrl: pngUrl(6, 6) });
    expect(abandoned.ok).toBe(true);
    if (!abandoned.ok) return;
    const created = await service.create({ name: 'Clean create', promptTemplate: 'x' });
    expect(created.ok).toBe(true);
    expect(await media.getAsset(abandoned.asset.assetId, 'avatar')).toBeNull();
    expect(existsSync(path.join(mediaRoot, 'blobs', abandoned.asset.assetId))).toBe(false);

    await mkdir(path.join(mediaRoot, 'blobs'), { recursive: true });
    await mkdir(path.join(mediaRoot, 'thumbs'), { recursive: true });
    const orphanBlob = 'f'.repeat(64);
    const orphanThumb = 'f'.repeat(64) + '-avatar';
    await writeFile(path.join(mediaRoot, 'blobs', orphanBlob), Buffer.from('orphan'));
    await writeFile(path.join(mediaRoot, 'thumbs', orphanThumb), Buffer.from('orphan'));
    await media.reclaimUnreferenced();
    expect(existsSync(path.join(mediaRoot, 'blobs', orphanBlob))).toBe(false);
    expect(existsSync(path.join(mediaRoot, 'thumbs', orphanThumb))).toBe(false);
  });

  it('enforces upload rate, in-flight and aggregate quota guards', async () => {
    const limited = await openHarness({
      limits: { maxUploadsPerWindow: 2, windowMs: 60_000, maxInFlight: 4 },
    });
    let clock = NOW.getTime();

    expect((await limited.media.upload('avatar', { dataUrl: pngUrl(4, 4) })).ok).toBe(true);
    expect((await limited.media.upload('avatar', { dataUrl: pngUrl(5, 5) })).ok).toBe(true);
    expect(await limited.media.upload('avatar', { dataUrl: pngUrl(6, 6) })).toEqual({
      ok: false,
      error: 'rate_limited',
      reason: 'upload_rate_limited',
    });
    // Outside the window the counter resets.
    const afterWindow = await openHarness({
      limits: { maxUploadsPerWindow: 1, windowMs: 1000, maxInFlight: 4 },
      now: () => new Date(clock),
    });
    expect((await afterWindow.media.upload('avatar', { dataUrl: pngUrl(4, 4) })).ok).toBe(true);
    clock += 1500;
    expect((await afterWindow.media.upload('avatar', { dataUrl: pngUrl(5, 5) })).ok).toBe(true);

    const concurrent = await openHarness({ limits: { maxInFlight: 1, maxUploadsPerWindow: 10 } });
    const first = concurrent.media.upload('avatar', { dataUrl: pngUrl(4, 4) });
    const second = await concurrent.media.upload('avatar', { dataUrl: pngUrl(5, 5) });
    expect(second).toEqual({ ok: false, error: 'rate_limited', reason: 'upload_in_flight' });
    expect((await first).ok).toBe(true);

    const assetQuota = await openHarness({ limits: { maxAggregateAssets: 1 } });
    const firstAsset = await assetQuota.media.upload('avatar', { dataUrl: pngUrl(4, 4) });
    expect(firstAsset.ok).toBe(true);
    // A deduped upload of the same bytes does not consume another asset slot.
    expect((await assetQuota.media.upload('avatar', { dataUrl: pngUrl(4, 4) })).ok).toBe(true);
    expect(await assetQuota.media.upload('avatar', { dataUrl: pngUrl(5, 5) })).toEqual({
      ok: false,
      error: 'quota_exceeded',
      reason: 'media_quota_assets',
    });

    const normalized = normalizePersonaImageUpload({ bytes: makePng({ width: 4, height: 4 }), mime: 'png' }, 'avatar');
    expect(normalized.ok).toBe(true);
    if (!normalized.ok) return;
    const oneAssetBytes = normalized.image.bytes.length + normalized.image.thumbBytes.length;
    const byteQuota = await openHarness({
      limits: { maxAggregateBytes: oneAssetBytes + 10, maxAggregateAssets: 10 },
    });
    expect((await byteQuota.media.upload('avatar', { dataUrl: pngUrl(4, 4) })).ok).toBe(true);
    expect(await byteQuota.media.upload('avatar', { dataUrl: pngUrl(5, 5) })).toEqual({
      ok: false,
      error: 'quota_exceeded',
      reason: 'media_quota_bytes',
    });
  });

  it('rejects tampered backup bundles (thumbnail cap/magic/metadata)', async () => {
    const { media } = await openHarness();
    const tag = await media.upload('tag', { dataUrl: pngUrl(100, 100) });
    expect(tag.ok).toBe(true);
    if (!tag.ok) return;
    const valid = await media.exportBundle();
    expect(valid.assets).toHaveLength(1);

    const restoreTarget = await openHarness();
    const clone = (): typeof valid => JSON.parse(JSON.stringify(valid)) as typeof valid;

    const oversizedThumb = clone();
    const thumb = makePng({ width: 80, height: 80 });
    oversizedThumb.assets[0].thumbBase64 = thumb.toString('base64');
    oversizedThumb.assets[0].thumbBytes = thumb.length;
    oversizedThumb.assets[0].thumbWidth = 80;
    oversizedThumb.assets[0].thumbHeight = 80;
    expect(await restoreTarget.media.importBundle(oversizedThumb)).toMatchObject({
      ok: false,
      reason: 'bundle_asset',
    });

    const wrongMagic = clone();
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    wrongMagic.assets[0].thumbBase64 = jpegBytes.toString('base64');
    wrongMagic.assets[0].thumbBytes = jpegBytes.length;
    expect(await restoreTarget.media.importBundle(wrongMagic)).toMatchObject({
      ok: false,
      reason: 'bundle_asset',
    });

    const wrongDims = clone();
    wrongDims.assets[0].width += 1;
    expect(await restoreTarget.media.importBundle(wrongDims)).toMatchObject({
      ok: false,
      reason: 'bundle_asset',
    });

    expect(await restoreTarget.media.importBundle(clone())).toEqual({
      ok: true,
      imported: 1,
    });
  });
});
