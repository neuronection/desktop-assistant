import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrismaClient } from 'generated/prisma/client';
import { bootDatabase, openDatabase } from '@main/db';
import { seedBuiltIns, normalizePersonaName } from '@main/ai/personas/seed';
import { PersonaService } from '@main/services/PersonaService';
import { ConversationService } from '@main/services/ConversationService';
import { createIpcRegistrar, scopeFromUrl } from '@main/ipc/register';
import { registerPersonasIpc } from '@main/ipc/personas';
import { IPC } from '@shared/ipc/registry';
import type { AppConfig } from '@shared/config/AppConfig';
import { createPreloadApi } from '@preload/preload.generated';
import { makeJpeg, makePng, makeWebp, toDataUrl } from './helpers/image-fixtures';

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
const NOW = new Date('2026-12-11T10:00:00.000Z');

type Listener = (event: unknown, ...args: unknown[]) => unknown;

function fakeIpc(): {
  ipc: {
    handle: (channel: string, listener: Listener) => void;
    on: (channel: string, listener: Listener) => void;
    removeHandler: (channel: string) => void;
    removeAllListeners: (channel: string) => void;
  };
  handlers: Map<string, Listener>;
} {
  const handlers = new Map<string, Listener>();
  return {
    ipc: {
      handle: (channel, listener) => handlers.set(channel, listener),
      on: (channel, listener) => handlers.set(channel, listener),
      removeHandler: (channel) => handlers.delete(channel),
      removeAllListeners: (channel) => handlers.delete(channel),
    },
    handlers,
  };
}

const settingsEvent = { sender: { getURL: () => 'http://localhost:3300/settings.html' } };
const launcherEvent = { sender: { getURL: () => 'http://localhost:3300/' } };
const desktopEvent = { sender: { getURL: () => 'http://localhost:3300/?mode=desktop' } };

let dir: string | null = null;
afterEach(async () => {
  vi.restoreAllMocks();
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

interface Harness {
  client: PrismaClient;
  service: PersonaService;
  conversations: ConversationService;
  handlers: Map<string, Listener>;
  config: { language: string; personas: { enabled: boolean; defaultPersonaId: string | null } };
  deletedPayloads: Array<{ personaId: string }>;
}

async function harness(enabled = true): Promise<Harness> {
  dir = await mkdtemp(path.join(tmpdir(), 'persona-ipc-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  const config = {
    language: 'en',
    personas: { enabled, defaultPersonaId: null as string | null },
  };
  const service = new PersonaService(() => client);
  const conversations = new ConversationService({ getClient: () => client } as never);
  const deletedPayloads: Array<{ personaId: string }> = [];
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
      broadcastPersonaDeleted: (payload) => deletedPayloads.push(payload),
    },
    registrar.register
  );
  electronMock.routes.clear();
  for (const [channel, listener] of handlers) {
    electronMock.routes.set(channel, listener);
  }
  return { client, service, conversations, handlers, config, deletedPayloads };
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

async function createConversation(client: PrismaClient, prompt?: string): Promise<string> {
  const row = await client.conversation.create({
    data: {
      title: 'Chat',
      metadata: prompt === undefined ? {} : { systemPrompt: prompt },
      createdAt: NOW,
      updatedAt: NOW,
    },
    select: { id: true },
  });
  return row.id;
}

describe('plan 87d persona IPC (T3)', () => {
  it('creates, reads and lists through the real registry boundary', async () => {
    const h = await harness();
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'My analyst',
      description: 'Short answers',
      promptTemplate: 'You are an analyst. Use {{today}}.',
    })) as { ok: true; persona: { id: string; name: string; promptTemplate: string } };
    expect(created.ok).toBe(true);
    expect(created.persona.name).toBe('My analyst');
    expect(created.persona.promptTemplate).toContain('{{today}}');

    const detail = (await invoke(h.handlers, IPC['personas:get'], settingsEvent, created.persona.id)) as {
      ok: true;
      persona: { id: string };
    };
    expect(detail.ok).toBe(true);
    const list = (await invoke(h.handlers, IPC['personas:list'], settingsEvent)) as Array<{ id: string }>;
    expect(list.map((row) => row.id)).toContain(created.persona.id);
  });

  it('rejects bad payloads at the zod boundary and unknown ids with typed results', async () => {
    const h = await harness();
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, { name: '', promptTemplate: 'x' })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, { name: 'x', promptTemplate: 'x', extra: true })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:get'], settingsEvent, 'foreign-persona-id')
    ).resolves.toEqual({ ok: false, error: 'not_found' });
    await expect(
      invoke(h.handlers, IPC['personas:delete'], settingsEvent, 'foreign-persona-id')
    ).resolves.toEqual({ ok: false, error: 'not_found' });
  });

  it('keeps built-in and imported rows read-only', async () => {
    const h = await harness();
    const builtIn = await h.client.persona.findFirstOrThrow({ where: { seedKey: 'desktop-general' } });
    await expect(
      invoke(h.handlers, IPC['personas:update'], settingsEvent, builtIn.id, { name: 'Renamed' })
    ).resolves.toEqual({ ok: false, error: 'read_only' });
    await expect(
      invoke(h.handlers, IPC['personas:delete'], settingsEvent, builtIn.id)
    ).resolves.toEqual({ ok: false, error: 'read_only' });
  });

  it('refuses duplicate names and copyable=false duplication with typed results', async () => {
    const h = await harness();
    await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Twin',
      promptTemplate: 'one',
    });
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, { name: 'twin', promptTemplate: 'two' })
    ).resolves.toEqual({ ok: false, error: 'duplicate_name' });

    const row = await h.client.persona.create({
      data: {
        key: 'user-locked',
        scope: 'user',
        ownerId: 'local',
        name: 'Locked',
        nameNormalized: normalizePersonaName('Locked'),
        status: 'published',
        copyable: false,
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    await expect(
      invoke(h.handlers, IPC['personas:duplicate'], settingsEvent, row.id, {})
    ).resolves.toEqual({ ok: false, error: 'copyable_false' });
  });

  it('sets a user default and resolves the T2 service through the same boundary', async () => {
    const h = await harness();
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Default me',
      promptTemplate: 'Be terse.',
    })) as { ok: true; persona: { id: string } };
    await expect(
      invoke(h.handlers, IPC['personas:set-default'], settingsEvent, { personaId: created.persona.id })
    ).resolves.toEqual({ ok: true, defaultPersonaId: created.persona.id });

    const conversationId = await createConversation(h.client);
    const snapshot = await h.service.resolveForTurn({
      conversation: {
        id: conversationId,
        title: 'Chat',
        personaId: null,
        personaLocale: null,
        freeTextPrompt: null,
      },
      config: h.config,
      now: NOW,
    });
    expect(snapshot?.personaName).toBe('Default me');
    expect(snapshot?.overlay).toBe('Be terse.');
  });

  it('persists a switch as a conversation write and blocks unknown/archived targets', async () => {
    const h = await harness();
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Pinned',
      promptTemplate: 'Pinned prompt.',
    })) as { ok: true; persona: { id: string } };
    const conversationId = await createConversation(h.client);
    const switched = (await invoke(
      h.handlers,
      IPC['personas:set-conversation'],
      launcherEvent,
      conversationId,
      { personaId: created.persona.id, locale: 'el' }
    )) as { ok: true; pin: { personaId: string; locale: string } };
    expect(switched).toEqual({
      ok: true,
      pin: { conversationId, personaId: created.persona.id, locale: 'el' },
    });
    const row = await h.conversations.getConversationById(conversationId);
    expect(row?.personaId).toBe(created.persona.id);
    expect(row?.personaLocale).toBe('el');

    await expect(
      invoke(h.handlers, IPC['personas:set-conversation'], launcherEvent, conversationId, {
        personaId: 'missing',
      })
    ).resolves.toEqual({ ok: false, error: 'persona_unavailable' });

    await h.client.persona.update({
      where: { id: created.persona.id },
      data: { status: 'archived' },
    });
    await expect(
      invoke(h.handlers, IPC['personas:set-conversation'], launcherEvent, conversationId, {
        personaId: created.persona.id,
      })
    ).resolves.toEqual({ ok: false, error: 'persona_unavailable' });
  });

  it('is inert when the flag is off: no reads, no writes, bootstrap reports disabled', async () => {
    const h = await harness(false);
    const findMany = vi.spyOn(h.client.persona, 'findMany');
    await expect(invoke(h.handlers, IPC['personas:list'], settingsEvent)).resolves.toEqual([]);
    await expect(invoke(h.handlers, IPC['personas:get'], settingsEvent, 'anything')).resolves.toEqual({
      ok: false,
      error: 'disabled',
    });
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, { name: 'Nope', promptTemplate: 'x' })
    ).resolves.toEqual({ ok: false, error: 'disabled' });
    const bootstrap = (await invoke(h.handlers, IPC['personas:bootstrap'], launcherEvent)) as {
      enabled: boolean;
      personas: unknown[];
    };
    expect(bootstrap.enabled).toBe(false);
    expect(bootstrap.personas).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('never logs prompt text on create', async () => {
    const h = await harness();
    const secret = 'TOP-SECRET-LEGACY-INSTRUCTIONS';
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Private',
      promptTemplate: secret,
    });
    for (const spy of [info, warn, error]) {
      for (const call of spy.mock.calls) {
        expect(JSON.stringify(call)).not.toContain(secret);
      }
    }
    expect(await h.client.aiCall.count()).toBe(0);
  });

  it('allows set-default and duplicate from launcher, desktop and settings surfaces', async () => {
    const h = await harness();
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Surface persona',
      promptTemplate: 'Play nice.',
    })) as { ok: true; persona: { id: string } };
    const surfaces: Array<[string, unknown]> = [
      ['settings', settingsEvent],
      ['launcher', launcherEvent],
      ['desktop', desktopEvent],
    ];
    for (const [surface, event] of surfaces) {
      await expect(
        invoke(h.handlers, IPC['personas:set-default'], event, { personaId: created.persona.id })
      ).resolves.toEqual({ ok: true, defaultPersonaId: created.persona.id });
      const copy = (await invoke(h.handlers, IPC['personas:duplicate'], event, created.persona.id, {
        name: `Copy ${surface}`,
      })) as { ok: boolean };
      expect(copy.ok).toBe(true);
    }
  });

  it('exercises every persona bridge method through preload, registrar and handler', async () => {
    const h = await harness();
    const api = createPreloadApi() as Record<string, (...args: unknown[]) => Promise<unknown>>;
    electronMock.setEvent(settingsEvent);
    const created = (await api.createPersona({
      name: 'Bridge persona',
      promptTemplate: 'Bridge prompt.',
    })) as { ok: true; persona: { id: string } };
    expect(created.ok).toBe(true);
    const id = created.persona.id;

    await expect(api.getPersona(id)).resolves.toMatchObject({ ok: true });
    await expect(api.listPersonas()).resolves.toHaveLength(4);
    await expect(api.updatePersona(id, { description: 'Updated' })).resolves.toMatchObject({ ok: true });
    await expect(api.duplicatePersona(id, { name: 'Bridge copy' })).resolves.toMatchObject({ ok: true });
    await expect(api.setPersonaDefault({ personaId: id })).resolves.toEqual({
      ok: true,
      defaultPersonaId: id,
    });

    const conversationId = await createConversation(h.client);
    electronMock.setEvent(launcherEvent);
    await expect(
      api.setConversationPersonaId(conversationId, { personaId: id, locale: null })
    ).resolves.toMatchObject({ ok: true });
    await expect(api.getPersonaBootstrap(conversationId)).resolves.toMatchObject({ enabled: true });
    electronMock.setEvent(settingsEvent);
    await expect(api.deletePersona(id)).resolves.toEqual({ ok: true });

    electronMock.setEvent(launcherEvent);
    await expect(
      api.setConversationPersonaId(
        conversationId,
        id as unknown as { personaId: string; locale?: string | null }
      )
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      api.setPersonaDefault(id as unknown as { personaId: string })
    ).rejects.toThrow(/ipc:invalid_args/);
  });

  it('rejects a non-settings window for settings-only channels', async () => {
    const h = await harness();
    const { ipc, handlers } = fakeIpc();
    const registrar = createIpcRegistrar({ ipc, scopeOf: () => 'launcher' });
    registerPersonasIpc(
      {
        personaService: h.service,
        conversationService: h.conversations,
        configService: { getConfig: () => h.config as unknown as AppConfig },
      },
      registrar.register
    );
    await expect(invoke(handlers, IPC['personas:list'], launcherEvent)).rejects.toThrow(/scope_denied/);
  });

  it('validates and persists locale metadata through the registry boundary', async () => {
    const h = await harness();
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Localized IPC',
      promptTemplate: 'Reply briefly.',
      locales: [{ locale: 'el', name: 'Ελληνικό', languageNotes: 'Σημειώσεις' }],
    })) as {
      ok: true;
      persona: { id: string; locales: Array<{ locale: string; contentHash: string }> };
    };
    expect(created.ok).toBe(true);
    expect(created.persona.locales).toEqual([
      expect.objectContaining({ locale: 'el', revision: 1 }),
    ]);
    expect(created.persona.locales[0].contentHash).toMatch(/^[a-f0-9]{64}$/);

    const detail = (await invoke(
      h.handlers,
      IPC['personas:get'],
      settingsEvent,
      created.persona.id
    )) as { ok: true; persona: { locales: Array<{ locale: string }> } };
    expect(detail.ok).toBe(true);
    expect(detail.persona.locales).toHaveLength(1);

    await expect(
      invoke(h.handlers, IPC['personas:update'], settingsEvent, created.persona.id, {
        locales: [{ locale: 'ja', name: 'Japanese' }],
      })
    ).resolves.toEqual({ ok: false, error: 'invalid_locale', key: 'ja' });
    await expect(
      invoke(h.handlers, IPC['personas:update'], settingsEvent, created.persona.id, {
        locales: [
          { locale: 'de', name: 'Deutsch' },
          { locale: 'DE', name: 'Deutsch 2' },
        ],
      })
    ).resolves.toEqual({ ok: false, error: 'duplicate_locale', key: 'de' });
    await expect(
      invoke(h.handlers, IPC['personas:update'], settingsEvent, created.persona.id, {
        locales: [{ locale: 'fr', name: 'Français', promptTemplate: 'Interdit' }],
      })
    ).resolves.toEqual({ ok: false, error: 'prompt_unsupported' });
    await expect(
      invoke(h.handlers, IPC['personas:update'], settingsEvent, created.persona.id, {
        locales: [{ locale: 'fr', name: 'Français', prompt: 'Ancien alias' }],
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Too long',
        promptTemplate: 'x',
        locales: [{ locale: 'el', name: 'x'.repeat(41) }],
      })
    ).rejects.toThrow(/ipc:invalid_args/);
  });

describe('PersonaService branch edges', () => {
  it('handles missing, built-in and unavailable targets', async () => {
    const h = await harness();
    expect(await h.service.get('missing')).toMatchObject({ ok: false, error: 'not_found' });
    const builtin = (await h.service.list()).find((p) => p.scope === 'built-in');
    expect(builtin).toBeDefined();
    expect(await h.service.update(builtin!.id, { name: 'x' })).toMatchObject({ ok: false, error: 'read_only' });
    expect(await h.service.remove(builtin!.id)).toMatchObject({ ok: false, error: 'read_only' });
    expect(await h.service.duplicate('missing')).toMatchObject({ ok: false, error: 'not_found' });
    expect(await h.service.setDefault('missing')).toMatchObject({ ok: false, error: 'persona_unavailable' });
  });

  it('creates, defaults, updates and removes a user persona', async () => {
    const h = await harness();
    const created = await h.service.create({ name: 'Mine', promptTemplate: 'Hi' });
    expect(created.ok).toBe(true);
    const id = (created as { persona: { id: string } }).persona.id;
    expect((await h.service.setDefault(id)).ok).toBe(true);
    expect((await h.service.update(id, { name: 'Mine 2' })).ok).toBe(true);
    expect((await h.service.remove(id)).ok).toBe(true);
    expect(await h.service.get(id)).toMatchObject({ ok: false });
  });

  it('can make a built-in persona the default and reports it as the effective default', async () => {
    const h = await harness();
    const builtIn = await h.client.persona.findUniqueOrThrow({ where: { seedKey: 'desktop-research' } });
    await expect(h.service.setDefault(builtIn.id)).resolves.toEqual({
      ok: true,
      defaultPersonaId: builtIn.id,
    });
    const rows = await h.service.list();
    expect(rows.filter((row) => row.isDefault).map((row) => row.id)).toEqual([builtIn.id]);
    const snapshot = await h.service.resolveForTurn({
      conversation: {
        id: 'conv-default',
        title: 'Chat',
        personaId: null,
        personaLocale: null,
        freeTextPrompt: null,
      },
      config: h.config as unknown as AppConfig,
      now: NOW,
    });
    expect(snapshot?.personaId).toBe(builtIn.id);
  });

  it('bootstraps an enabled runtime with a pinned conversation', async () => {
    const h = await harness();
    const conversationId = await createConversation(h.client);
    const boot = await h.service.bootstrap(conversationId, h.config, []);
    expect(boot.enabled).toBe(true);
    expect(boot.personas.length).toBeGreaterThan(0);
  });
});
});

describe('persona media and tags IPC boundary', () => {
  const pngDataUrl = toDataUrl('png', makePng());
  const jpegDataUrl = toDataUrl('jpeg', makeJpeg());
  const webpDataUrl = toDataUrl('webp', makeWebp());

  it('accepts valid avatar and tags, and clears them through update', async () => {
    const h = await harness();
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Media IPC',
      promptTemplate: 'With media.',
      avatar: { dataUrl: pngDataUrl },
      tags: [{ label: 'Work', icon: 'W', imageUrl: jpegDataUrl }, { label: 'Local' }],
    })) as {
      ok: true;
      persona: {
        id: string;
        avatar: { dataUrl: string } | null;
        tags: Array<{ label: string; icon?: string; imageUrl?: string }>;
      };
    };
    expect(created.ok).toBe(true);
    expect(created.persona.avatar?.dataUrl).toBe(pngDataUrl);
    expect(created.persona.tags).toEqual([
      { label: 'Work', icon: 'W', imageUrl: jpegDataUrl },
      { label: 'Local' },
    ]);

    const updated = (await invoke(
      h.handlers,
      IPC['personas:update'],
      settingsEvent,
      created.persona.id,
      { avatar: { dataUrl: webpDataUrl }, tags: [] }
    )) as {
      ok: true;
      persona: { avatar: { dataUrl: string } | null; tags: unknown[] };
    };
    expect(updated.ok).toBe(true);
    expect(updated.persona.avatar?.dataUrl).toBe(webpDataUrl);
    expect(updated.persona.tags).toEqual([]);

    const cleared = (await invoke(
      h.handlers,
      IPC['personas:update'],
      settingsEvent,
      created.persona.id,
      { avatar: null }
    )) as { ok: true; persona: { avatar: null } };
    expect(cleared.ok).toBe(true);
    expect(cleared.persona.avatar).toBeNull();
  });

  it('surfaces service validation failures as typed results, not throws', async () => {
    const h = await harness();
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Bad magic IPC',
        promptTemplate: 'x',
        avatar: { dataUrl: toDataUrl('png', makeJpeg()) },
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_magic' });
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Remote URL IPC',
        promptTemplate: 'x',
        avatar: { dataUrl: 'https://example.com/avatar.png' },
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'avatar_remote_url' });
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Dup tags IPC',
        promptTemplate: 'x',
        tags: [{ label: 'Work' }, { label: 'work' }],
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_input', reason: 'duplicate_tag' });
  });

  it('rejects oversize and overflow at the zod boundary', async () => {
    const h = await harness();
    const base = { name: 'Overflow IPC', promptTemplate: 'x' };
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        ...base,
        avatar: { dataUrl: `data:image/png;base64,${'A'.repeat(200000)}` },
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        ...base,
        avatar: { dataUrl: pngDataUrl, extra: true },
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        ...base,
        tags: Array.from({ length: 9 }, (_, index) => ({ label: `Tag ${index}` })),
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        ...base,
        tags: [{ label: 'x'.repeat(33) }],
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        ...base,
        tags: [{ label: 'Tag', icon: 'x'.repeat(17) }],
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        ...base,
        tags: [{ label: 'Tag', imageUrl: `data:image/png;base64,${'A'.repeat(80000)}` }],
      })
    ).rejects.toThrow(/ipc:invalid_args/);
  });

  it('accepts defaultLocale on create/update through the IPC schema and rejects unknown locales', async () => {
    const h = await harness();
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Locale source IPC',
      promptTemplate: 'x',
      defaultLocale: 'de',
      locales: [{ locale: 'en', name: 'Source translation' }],
    })) as { ok: true; persona: { id: string; defaultLocale: string } };
    expect(created.ok).toBe(true);
    expect(created.persona.defaultLocale).toBe('de');
    const updated = (await invoke(
      h.handlers,
      IPC['personas:update'],
      settingsEvent,
      created.persona.id,
      { defaultLocale: 'fr' }
    )) as { ok: true; persona: { defaultLocale: string } };
    expect(updated.ok).toBe(true);
    expect(updated.persona.defaultLocale).toBe('fr');
    await expect(
      invoke(h.handlers, IPC['personas:create'], settingsEvent, {
        name: 'Bad locale source',
        promptTemplate: 'x',
        defaultLocale: 'xx',
      })
    ).resolves.toMatchObject({ ok: false, error: 'invalid_locale', key: 'xx' });
  });

  it('server-controls locale provenance, rejects forged review fields, and audits the review action', async () => {
    const h = await harness();
    for (const forged of [
      { reviewedBy: 'local' },
      { reviewedAt: '2026-12-15T00:00:00.000Z' },
      { sourceHash: 'a'.repeat(64) },
      { source: 'authored' },
    ]) {
      await expect(
        invoke(h.handlers, IPC['personas:create'], settingsEvent, {
          name: 'Forged locale',
          promptTemplate: 'x',
          locales: [{ locale: 'el', name: 'Ελληνικά', ...forged }],
        })
      ).rejects.toThrow(/ipc:invalid_args/);
    }

    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Provenance IPC',
      promptTemplate: 'x',
      locales: [{ locale: 'el', name: 'Ελληνικά', source: 'machine' }],
    })) as {
      ok: true;
      persona: {
        id: string;
        locales: Array<{
          locale: string;
          source: string;
          sourceHash: string | null;
          reviewedBy: string | null;
          reviewedAt: string | null;
          needsReview: boolean;
          contentHash: string;
        }>;
      };
    };
    expect(created.ok).toBe(true);
    const greek = created.persona.locales[0];
    expect(greek).toMatchObject({
      locale: 'el',
      source: 'machine',
      reviewedBy: null,
      reviewedAt: null,
      needsReview: true,
    });
    expect(greek.sourceHash).toMatch(/^[a-f0-9]{64}$/);

    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const reviewed = (await invoke(
        h.handlers,
        IPC['personas:review-locale'],
        settingsEvent,
        created.persona.id,
        { locale: 'el', contentHash: greek.contentHash }
      )) as { ok: true; persona: { locales: Array<{ reviewedBy: string; needsReview: boolean }> } };
      expect(reviewed.ok).toBe(true);
      expect(reviewed.persona.locales[0]).toMatchObject({
        reviewedBy: 'local',
        needsReview: false,
      });
      expect(log.mock.calls.map((call) => String(call[1] ?? '')).join('\n')).toContain(
        '"type":"review"'
      );
    } finally {
      log.mockRestore();
    }

    await expect(
      invoke(h.handlers, IPC['personas:review-locale'], launcherEvent, created.persona.id, {
        locale: 'el',
        contentHash: greek.contentHash,
      })
    ).rejects.toThrow(/scope_denied/);
  });

  it('broadcasts persona deletion to every window after a successful tombstone', async () => {
    const h = await harness();
    const created = (await invoke(h.handlers, IPC['personas:create'], settingsEvent, {
      name: 'Delete broadcast',
      promptTemplate: 'x',
    })) as { ok: true; persona: { id: string } };
    await expect(
      invoke(h.handlers, IPC['personas:delete'], settingsEvent, 'missing')
    ).resolves.toEqual({ ok: false, error: 'not_found' });
    expect(h.deletedPayloads).toEqual([]);
    await expect(
      invoke(h.handlers, IPC['personas:delete'], settingsEvent, created.persona.id)
    ).resolves.toEqual({ ok: true });
    expect(h.deletedPayloads).toEqual([{ personaId: created.persona.id }]);

    const api = createPreloadApi() as Record<string, unknown>;
    expect(typeof api.onPersonaDeleted).toBe('function');
    expect(typeof api.reviewPersonaLocale).toBe('function');
  });
});
