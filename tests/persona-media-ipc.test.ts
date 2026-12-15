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
import { ConversationService } from '@main/services/ConversationService';
import { createIpcRegistrar, scopeFromUrl } from '@main/ipc/register';
import { registerPersonasIpc } from '@main/ipc/personas';
import { IPC, IPC_REGISTRY } from '@shared/ipc/registry';
import type { AppConfig } from '@shared/config/AppConfig';
import { createPreloadApi } from '@preload/preload.generated';
import { personaMediaUrl } from '@shared/personas';
import { makePng, toDataUrl } from './helpers/image-fixtures';

const electronMock = vi.hoisted(() => ({
  routes: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  event: null as unknown,
  setEvent(next: unknown): void {
    electronMock.event = next;
  },
}));

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', getAppPath: () => process.cwd() },
  ipcMain: { handle: () => undefined, on: () => undefined, removeHandler: () => undefined, removeAllListeners: () => undefined },
  ipcRenderer: {
    invoke: (channel: string, ...args: unknown[]) => {
      const handler = electronMock.routes.get(channel);
      if (!handler) {
        throw new Error(`no handler for ${channel}`);
      }
      return handler(electronMock.event, ...args);
    },
    send: () => undefined,
    on: () => undefined,
    removeListener: () => undefined,
  },
  contextBridge: { exposeInMainWorld: () => undefined },
}));

const SCHEMA_SQL = await readFile(path.resolve(__dirname, '../src/main/resources/schema.sql'), 'utf8');
const NOW = new Date('2026-12-15T10:00:00.000Z');
type Listener = (event: unknown, ...args: unknown[]) => unknown;

function fakeIpc() {
  const handlers = new Map<string, Listener>();
  return {
    ipc: {
      handle: (channel: string, listener: Listener) => handlers.set(channel, listener),
      on: (channel: string, listener: Listener) => handlers.set(channel, listener),
      removeHandler: (channel: string) => handlers.delete(channel),
      removeAllListeners: (channel: string) => handlers.delete(channel),
    },
    handlers,
  };
}

const settingsEvent = { sender: { getURL: () => 'http://localhost:3300/settings.html' } };
const launcherEvent = { sender: { getURL: () => 'http://localhost:3300/' } };
const pngUrl = (width = 4, height = 4) => toDataUrl('png', makePng({ width, height }));

let dir: string | null = null;
afterEach(async () => {
  vi.restoreAllMocks();
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

async function harness(options: { mediaUploadEnabled?: boolean } = {}) {
  dir = await mkdtemp(path.join(tmpdir(), 'persona-media-ipc-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  const config = {
    language: 'en',
    personas: {
      enabled: true,
      defaultPersonaId: null as string | null,
      mediaUploadEnabled: options.mediaUploadEnabled !== false,
    },
  };
  const mediaRoot = path.join(dir, 'persona-media');
  const mediaService = new PersonaMediaService(() => client, {
    rootDir: mediaRoot,
    now: () => NOW,
    isUploadEnabled: () => config.personas.mediaUploadEnabled,
  });
  const service = new PersonaService(() => client, { media: mediaService, now: () => NOW });
  const conversations = new ConversationService({ getClient: () => client } as never);
  const { ipc, handlers } = fakeIpc();
  const registrar = createIpcRegistrar({
    ipc,
    scopeOf: (event) =>
      scopeFromUrl(
        (event as { sender?: { getURL?: () => string } })?.sender?.getURL?.() ?? ''
      ),
  });
  registerPersonasIpc(
    {
      personaService: service,
      conversationService: conversations,
      configService: { getConfig: () => config as unknown as AppConfig },
      mediaService,
    },
    registrar.register
  );
  electronMock.routes.clear();
  for (const [channel, listener] of handlers) {
    electronMock.routes.set(channel, listener);
  }
  return { dir, client, service, mediaService, mediaRoot, handlers, config };
}

function invoke(
  handlers: Map<string, Listener>,
  descriptor: { channel: string },
  event: unknown,
  ...args: unknown[]
): unknown {
  const handler = handlers.get(descriptor.channel);
  expect(handler, descriptor.channel).toBeTruthy();
  return handler!(event, ...args);
}

describe('plan 253 persona media IPC boundary', () => {
  it('declares settings-scoped channels with a preload bridge method each', () => {
    for (const channel of [
      'personaMedia:upload',
      'personaMedia:read',
      'personaMedia:delete',
      'personaMedia:export-bundle',
      'personaMedia:import-bundle',
      'personas:export-portable-media',
    ]) {
      const descriptor = IPC_REGISTRY.find((entry) => entry.channel === channel);
      expect(descriptor, channel).toBeDefined();
      expect(descriptor!.scope).toEqual(['settings']);
      expect(descriptor!.bridge?.method).toBeTruthy();
    }
    const api = createPreloadApi() as Record<string, unknown>;
    expect(typeof api.uploadPersonaMedia).toBe('function');
    expect(typeof api.readPersonaMedia).toBe('function');
    expect(typeof api.deletePersonaMedia).toBe('function');
    expect(typeof api.exportPersonaMediaBundle).toBe('function');
    expect(typeof api.importPersonaMediaBundle).toBe('function');
    expect(typeof api.exportPersonaPortableMedia).toBe('function');
  });

  it('uploads, reads, references and deletes through the registry boundary', async () => {
    const h = await harness();
    const uploaded = (await invoke(h.handlers, IPC['personaMedia:upload'], settingsEvent, {
      kind: 'avatar',
      dataUrl: pngUrl(8, 8),
    })) as {
      ok: true;
      asset: {
        assetId: string;
        sha256: string;
        kind: string;
        width: number;
        height: number;
        bytes: number;
        contentType: string;
        url: string;
        thumbUrl: string;
      };
    };
    expect(uploaded.ok).toBe(true);
    expect(uploaded.asset.kind).toBe('avatar');
    expect(uploaded.asset.url).toBe(personaMediaUrl(uploaded.asset.assetId));
    expect(existsSync(path.join(h.mediaRoot, 'blobs', uploaded.asset.sha256))).toBe(true);

    const read = (await invoke(h.handlers, IPC['personaMedia:read'], settingsEvent, {
      assetId: uploaded.asset.assetId,
    })) as { ok: true; dataUrl: string };
    expect(read.ok).toBe(true);
    expect(read.dataUrl).toMatch(/^data:image\/png;base64,/);

    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'IPC asset persona',
      promptTemplate: 'Asset IPC.',
      avatar: { assetId: uploaded.asset.assetId },
    })) as {
      ok: true;
      persona: { id: string; avatar: { assetId: string; url?: string; mediaUrl?: string; thumbUrl?: string } };
    };
    expect(created.ok).toBe(true);
    expect(created.persona.avatar).toMatchObject({
      assetId: uploaded.asset.assetId,
      mediaUrl: personaMediaUrl(uploaded.asset.assetId),
      thumbUrl: personaMediaUrl(uploaded.asset.assetId, true),
    });

    await expect(
      invoke(h.handlers, IPC['personaMedia:delete'], settingsEvent, {
        assetId: uploaded.asset.assetId,
      })
    ).resolves.toEqual({ ok: false, error: 'invalid_input', reason: 'asset_referenced' });

    await expect(
      invoke(h.handlers, IPC['personas:update'], settingsEvent, created.persona.id, {
        avatar: null,
      })
    ).resolves.toMatchObject({ ok: true });
    expect(await h.mediaService.getAsset(uploaded.asset.assetId, 'avatar')).toBeNull();
    expect(existsSync(path.join(h.mediaRoot, 'blobs', uploaded.asset.sha256))).toBe(false);
  });

  it('exports/restores media bundles and portable persona media through IPC', async () => {
    const h = await harness();
    const uploaded = (await invoke(h.handlers, IPC['personaMedia:upload'], settingsEvent, {
      kind: 'avatar',
      dataUrl: pngUrl(8, 8),
      thumbDataUrl: toDataUrl('png', makePng({ width: 8, height: 8 })),
    })) as { ok: true; asset: { assetId: string } };
    expect(uploaded.ok).toBe(true);
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Backup persona',
      promptTemplate: 'Backup.',
      avatar: { assetId: uploaded.asset.assetId },
    })) as { ok: true; persona: { id: string } };
    expect(created.ok).toBe(true);

    const bundle = (await invoke(
      h.handlers,
      IPC['personaMedia:export-bundle'],
      settingsEvent
    )) as { version: number; assets: Array<{ sha256: string; kind: string }> };
    expect(bundle.version).toBe(1);
    expect(bundle.assets).toHaveLength(1);
    expect(bundle.assets[0]).toMatchObject({ sha256: uploaded.asset.assetId, kind: 'avatar' });

    await expect(
      invoke(h.handlers, IPC['personaMedia:import-bundle'], settingsEvent, bundle)
    ).resolves.toEqual({ ok: true, imported: 1 });

    const portable = (await invoke(
      h.handlers,
      IPC['personas:export-portable-media'],
      settingsEvent,
      created.persona.id
    )) as { ok: true; media: { avatar: { data_url: string } } };
    expect(portable.ok).toBe(true);
    expect(portable.media.avatar.data_url).toMatch(/^data:image\/png;base64,/);
  });

  it('rejects forged fields, remote URLs, oversize payloads and malformed asset refs at zod', async () => {
    const h = await harness();
    await expect(
      invoke(h.handlers, IPC['personaMedia:upload'], settingsEvent, {
        kind: 'avatar',
        dataUrl: pngUrl(),
        extra: true,
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personaMedia:upload'], settingsEvent, {
        kind: 'avatar',
        dataUrl: 'https://example.com/avatar.png',
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personaMedia:upload'], settingsEvent, {
        kind: 'avatar',
        dataUrl: `data:image/png;base64,${'A'.repeat(7_000_000)}`,
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personaMedia:upload'], settingsEvent, {
        kind: 'video',
        dataUrl: pngUrl(),
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personaMedia:read'], settingsEvent, {
        assetId: '../etc/passwd',
      })
    ).rejects.toThrow(/ipc:invalid_args/);

    const validId = 'a'.repeat(64);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Forged mediaUrl',
        promptTemplate: 'x',
        avatar: { assetId: validId, mediaUrl: 'persona-media://asset/x' },
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Forged remote url',
        promptTemplate: 'x',
        avatar: { assetId: validId, url: 'https://example.com/a.png' },
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Url without asset',
        promptTemplate: 'x',
        avatar: { url: `/api/v1/personas/media/${validId}` },
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Upper asset id',
        promptTemplate: 'x',
        avatar: { assetId: 'A'.repeat(64) },
      })
    ).rejects.toThrow(/ipc:invalid_args/);
  });

  it('denies media channels to non-settings windows', async () => {
    const h = await harness();
    await expect(
      invoke(h.handlers, IPC['personaMedia:upload'], launcherEvent, {
        kind: 'avatar',
        dataUrl: pngUrl(),
      })
    ).rejects.toThrow(/scope_denied/);
    await expect(
      invoke(h.handlers, IPC['personaMedia:read'], launcherEvent, {
        assetId: 'a'.repeat(64),
      })
    ).rejects.toThrow(/scope_denied/);
    await expect(
      invoke(h.handlers, IPC['personaMedia:delete'], launcherEvent, {
        assetId: 'a'.repeat(64),
      })
    ).rejects.toThrow(/scope_denied/);
  });

  it('honors the rollback flag: uploads return typed disabled, existing refs remain readable', async () => {
    const enabled = await harness();
    const uploaded = (await invoke(enabled.handlers, IPC['personaMedia:upload'], settingsEvent, {
      kind: 'avatar',
      dataUrl: pngUrl(),
    })) as { ok: true; asset: { assetId: string } };
    expect(uploaded.ok).toBe(true);
    const bundle = await enabled.mediaService.exportBundle();
    await rm(dir!, { recursive: true, force: true });
    dir = null;

    const disabled = await harness({ mediaUploadEnabled: false });
    await expect(disabled.mediaService.importBundle(bundle)).resolves.toMatchObject({ ok: true });
    await expect(
      invoke(disabled.handlers, IPC['personaMedia:upload'], settingsEvent, {
        kind: 'avatar',
        dataUrl: pngUrl(),
      })
    ).resolves.toEqual({ ok: false, error: 'disabled', reason: 'media_upload_disabled' });
    const read = (await invoke(disabled.handlers, IPC['personaMedia:read'], settingsEvent, {
      assetId: uploaded.asset.assetId,
    })) as { ok: true; dataUrl: string };
    expect(read.ok).toBe(true);
    const created = (await invoke(disabled.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Existing ref after rollback',
      promptTemplate: 'x',
      avatar: { assetId: uploaded.asset.assetId },
    })) as { ok: boolean };
    expect(created.ok).toBe(true);
  });

  it('routes the upload bridge through preload to the handler', async () => {
    const h = await harness();
    const api = createPreloadApi() as Record<string, (...args: unknown[]) => Promise<unknown>>;
    electronMock.setEvent(settingsEvent);
    const result = (await api.uploadPersonaMedia({
      kind: 'tag',
      dataUrl: pngUrl(3, 3),
    })) as { ok: true; asset: { assetId: string } };
    expect(result.ok).toBe(true);
    expect(result.asset.assetId).toMatch(/^[a-f0-9]{64}$/);
    await expect(
      api.readPersonaMedia({ assetId: result.asset.assetId })
    ).resolves.toMatchObject({ ok: true });
  });
});
