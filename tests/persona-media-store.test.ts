import { describe, it, expect, afterEach, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrismaClient } from 'generated/prisma/client';
import { bootDatabase, openDatabase } from '@main/db';
import { seedBuiltIns } from '@main/ai/personas/seed';
import { PersonaService } from '@main/services/PersonaService';
import { PersonaMediaService } from '@main/services/PersonaMediaService';
import { personaMediaToContract, personaMediaUrl } from '@shared/personas';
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

async function openHarness(options: { uploadEnabled?: boolean } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'persona-media-store-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  const mediaRoot = path.join(dir, 'persona-media');
  const media = new PersonaMediaService(() => client, {
    rootDir: mediaRoot,
    now: () => NOW,
    isUploadEnabled: () => options.uploadEnabled !== false,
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
    const nextAvatarUpload = await media.upload('avatar', { dataUrl: pngUrl(10, 10) });
    expect(avatarUpload.ok && tagUpload.ok && nextAvatarUpload.ok).toBe(true);
    if (!avatarUpload.ok || !tagUpload.ok || !nextAvatarUpload.ok) return;

    const created = await service.create({
      name: 'Asset persona',
      promptTemplate: 'Asset prompt.',
      avatar: { assetId: avatarUpload.asset.assetId },
      tags: [{ label: 'Work', assetId: tagUpload.asset.assetId }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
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
});
