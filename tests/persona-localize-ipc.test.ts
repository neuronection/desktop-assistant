import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrismaClient } from 'generated/prisma/client';
import { bootDatabase, openDatabase } from '@main/db';
import { seedBuiltIns } from '@main/ai/personas/seed';
import { PersonaLocalizer } from '@main/ai/personas/localize';
import { PersonaService } from '@main/services/PersonaService';
import { ConversationService } from '@main/services/ConversationService';
import { createIpcRegistrar, scopeFromUrl } from '@main/ipc/register';
import { registerPersonasIpc } from '@main/ipc/personas';
import { IPC } from '@shared/ipc/registry';
import { DEFAULT_CONFIG, type AppConfig } from '@shared/config/AppConfig';
import { AiTask, LLMProviderType } from '@shared/types';
import { createPreloadApi } from '@preload/preload.generated';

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

const REQUEST = {
  sourceLocale: 'en',
  source: { name: 'My analyst', description: 'Short answers', languageNotes: 'Be brief.' },
  targetLocales: ['el'],
};

const OUTPUT = JSON.stringify({
  localizations: [
    {
      locale: 'el',
      name: 'Αναλυτής',
      description: 'Σύντομες απαντήσεις',
      languageNotes: 'Να απαντά στα ελληνικά.',
    },
  ],
});

let dir: string | null = null;

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

function baseConfig(options: { localizeEnabled?: boolean; assigned?: boolean } = {}): AppConfig {
  const provider = {
    ...DEFAULT_CONFIG.providers[0],
    id: 'p1',
    type: LLMProviderType.OPENAI,
    apiBase: 'https://api.example.test/v1',
    availableModels: [
      {
        id: 'm-localize',
        name: 'Localize',
        providerType: LLMProviderType.OPENAI,
        providerId: 'p1',
      },
    ],
  };
  return {
    ...DEFAULT_CONFIG,
    providers: [provider],
    taskAssignments: {
      ...DEFAULT_CONFIG.taskAssignments,
      [AiTask.PERSONA_LOCALIZE]: options.assigned === false ? null : 'm-localize',
    },
    personas: {
      ...DEFAULT_CONFIG.personas,
      enabled: true,
      localizeEnabled: options.localizeEnabled === true,
    },
  };
}

async function harness(options: {
  config?: AppConfig;
  chat?: (request: unknown) => Promise<string>;
  withLocalizer?: boolean;
} = {}) {
  dir = await mkdtemp(path.join(tmpdir(), 'persona-localize-ipc-'));
  const dbPath = path.join(dir, 'conversations.db');
  const client: PrismaClient = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  const config = options.config ?? baseConfig({ localizeEnabled: true });
  const service = new PersonaService(() => client);
  const conversations = new ConversationService({ getClient: () => client } as never);
  const localizer = new PersonaLocalizer({
    getConfig: () => config,
    chat: (request) =>
      options.chat
        ? options.chat(request)
        : Promise.resolve(OUTPUT),
    resolveApiKey: async () => 'sk-test',
  });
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
      configService: { getConfig: () => config },
      ...(options.withLocalizer === false ? {} : { localizer }),
    },
    registrar.register
  );
  electronMock.routes.clear();
  for (const [channel, listener] of handlers) {
    electronMock.routes.set(channel, listener);
  }
  return { client, handlers, config };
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

describe('plan 250 personas:localize IPC boundary', () => {
  it('is settings-scoped, strict-zod validated, and wired through the preload bridge', async () => {
    const h = await harness();
    const api = createPreloadApi() as Record<string, (...args: unknown[]) => Promise<unknown>>;
    expect(typeof api.localizePersonaLocale).toBe('function');

    electronMock.setEvent(launcherEvent);
    await expect(api.localizePersonaLocale(REQUEST)).rejects.toThrow(/scope_denied/);

    electronMock.setEvent(settingsEvent);
    await expect(api.localizePersonaLocale(REQUEST)).resolves.toEqual({
      ok: true,
      localizations: [
        {
          locale: 'el',
          name: 'Αναλυτής',
          description: 'Σύντομες απαντήσεις',
          languageNotes: 'Να απαντά στα ελληνικά.',
          source: 'machine',
        },
      ],
    });

    await expect(
      invoke(h.handlers, IPC['personas:localize'], settingsEvent, {
        ...REQUEST,
        extra: true,
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:localize'], settingsEvent, {
        ...REQUEST,
        targetLocales: ['el', 'de', 'fr', 'es', 'zh-Hans', 'el'],
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:localize'], settingsEvent, {
        ...REQUEST,
        source: { ...REQUEST.source, name: 'x'.repeat(41) },
      })
    ).rejects.toThrow(/ipc:invalid_args/);
    await expect(
      invoke(h.handlers, IPC['personas:localize'], settingsEvent, {
        ...REQUEST,
        targetLocales: ['el', 'el'],
      })
    ).resolves.toEqual({
      ok: false,
      error: 'localize_invalid_request',
      reason: 'duplicate_target',
    });
  });

  it('returns typed gate errors for flag off, unassigned and missing localizer', async () => {
    const off = await harness({ config: baseConfig({ localizeEnabled: false }) });
    await expect(
      invoke(off.handlers, IPC['personas:localize'], settingsEvent, REQUEST)
    ).resolves.toEqual({ ok: false, error: 'localize_disabled' });

    const unassigned = await harness({
      config: baseConfig({ localizeEnabled: true, assigned: false }),
    });
    await expect(
      invoke(unassigned.handlers, IPC['personas:localize'], settingsEvent, REQUEST)
    ).resolves.toEqual({ ok: false, error: 'localize_unassigned' });

    const noLocalizer = await harness({ withLocalizer: false });
    await expect(
      invoke(noLocalizer.handlers, IPC['personas:localize'], settingsEvent, REQUEST)
    ).resolves.toEqual({ ok: false, error: 'localize_unassigned' });
  });

  it('writes no persona/locale/version rows and never leaks provider error text', async () => {
    const h = await harness();
    const before = {
      persona: await h.client.persona.count(),
      locale: await h.client.personaLocale.count(),
      version: await h.client.personaVersion.count(),
    };
    const ok = await invoke(h.handlers, IPC['personas:localize'], settingsEvent, REQUEST);
    expect(ok).toMatchObject({ ok: true });
    const after = {
      persona: await h.client.persona.count(),
      locale: await h.client.personaLocale.count(),
      version: await h.client.personaVersion.count(),
    };
    expect(after).toEqual(before);

    const failing = await harness({
      chat: async () => {
        throw new Error('provider exploded with private metadata');
      },
    });
    const failed = await invoke(failing.handlers, IPC['personas:localize'], settingsEvent, REQUEST);
    expect(failed).toEqual({ ok: false, error: 'localize_provider_error' });
    expect(JSON.stringify(failed)).not.toContain('provider exploded');
    expect(JSON.stringify(failed)).not.toContain('private metadata');
  });

  it('declares the descriptor in the registry with a preload method', () => {
    const descriptor = IPC['personas:localize'];
    expect(descriptor.channel).toBe('personas:localize');
    expect(descriptor.scope).toEqual(['settings']);
    expect(descriptor.bridge).toEqual({ method: 'localizePersonaLocale', kind: 'invoke' });
  });
});
