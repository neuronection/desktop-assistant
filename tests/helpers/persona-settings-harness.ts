import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import type { ToolAppView } from '@shared/apps';
import { DEFAULT_CONFIG, mergeWithDefaults, type AppConfig } from '@shared/config/AppConfig';
import { personaMediaUrl } from '@shared/personas';
import type {
  PersonaDetailView,
  PersonaLocalizeRequest,
  PersonaLocalizeResult,
  PersonaMediaUploadInput,
  PersonaMediaUploadResult,
  PersonaOperationResult,
  PersonaToolCatalogEntry,
  PersonaView,
} from '@shared/types';
import type { ToolCatalogEntry } from '@shared/turns';
import { GENERAL, IMPORTED, MINE, RESEARCH, makePersona } from './persona-harness';

export { GENERAL, IMPORTED, MINE, RESEARCH };

const NOW = new Date('2026-12-11T10:00:00.000Z');

export const FOCUS = makePersona({
  id: 'persona-focus',
  key: 'desktop-focus',
  name: 'Focus',
  description: 'Terse, no side-quests',
  icon: 'focus',
  accent: 'success',
  isDefault: false,
});

export const PERSONA_ROWS: PersonaView[] = [GENERAL, RESEARCH, FOCUS, MINE, IMPORTED];

export function detailFor(persona: PersonaView, overrides: Partial<PersonaDetailView> = {}): PersonaDetailView {
  return {
    ...persona,
    promptTemplate:
      persona.scope === 'built-in'
        ? 'You are a general desktop assistant. Be concise.'
        : 'Answer briefly and cite what you used.',
    defaultLocale: 'en',
    languageNotes: '',
    versions: [
      {
        id: `${persona.id}-v1`,
        version: 1,
        promptTemplate: 'You are a general desktop assistant. Be concise.',
        variablesSchema: {},
        defaultLocale: 'en',
        templateEngine: 'restricted',
        responseLanguage: persona.responseLanguage,
        languageNotes: '',
        contentHash: 'hash-v1',
        publishedAt: NOW.toISOString(),
        createdAt: NOW.toISOString(),
      },
    ],
    locales: [],
    toolRules: [],
    skillDefaults: [],
    ...overrides,
  };
}

export const TOOL_CATALOG: PersonaToolCatalogEntry[] = [
  {
    key: 'read_file',
    category: 'files',
    risk: 'read-only',
    personaSelectable: true,
    alwaysOn: false,
    defaultEnabled: true,
    entitled: true,
  },
  {
    key: 'run_shell',
    category: 'system',
    risk: 'destructive',
    personaSelectable: true,
    alwaysOn: false,
    defaultEnabled: true,
    entitled: true,
  },
  {
    key: 'screen_capture',
    category: 'desktop',
    risk: 'read-only',
    personaSelectable: true,
    alwaysOn: false,
    defaultEnabled: true,
    entitled: false,
  },
  {
    key: 'memory_search',
    category: 'memory',
    risk: 'read-only',
    personaSelectable: false,
    alwaysOn: false,
    defaultEnabled: true,
    entitled: true,
  },
];

function toolRow(
  name: string,
  description: string,
  risk: ToolCatalogEntry['risk'],
  category: ToolCatalogEntry['category']
): ToolCatalogEntry {
  return {
    name,
    description,
    risk,
    category,
    editableArgs: false,
    enabled: true,
    granted: true,
    source: 'native',
    parameters: [],
    verification: { mode: 'standard' },
    verificationCustom: false,
  };
}

export const TOOL_ROWS: ToolCatalogEntry[] = [
  toolRow('read_file', 'Read a text file.', 'read-only', 'files'),
  toolRow('run_shell', 'Run a shell command.', 'destructive', 'system'),
  toolRow('screen_capture', 'Capture the screen.', 'read-only', 'desktop'),
  toolRow('memory_search', 'Search memories.', 'read-only', 'memory'),
];

function appView(id: string, name: string, skill: string): ToolAppView {
  return {
    app: {
      id,
      name,
      description: `${name} skill`,
      enabled: true,
      sources: [],
      toolState: {},
      exposure: 'relevance',
      skill,
    },
    status: null,
    envKeys: [],
    headerKeys: [],
    knownTools: [],
    resourceCount: 0,
    promptCount: 0,
  };
}

export const APP_VIEWS: ToolAppView[] = [
  appView('app-notes', 'Notes', 'Summarize notes before answering.'),
  appView('app-mail', 'Mail', 'Check the inbox when asked about email.'),
  appView('app-single', 'Solo', 'Only one skill.'),
];

export interface SettingsApiOptions {
  personas?: PersonaView[];
  details?: Record<string, PersonaDetailView>;
  listError?: Error | null;
  createResult?: PersonaOperationResult<PersonaDetailView>;
  updateResult?: PersonaOperationResult<PersonaDetailView>;
  duplicateResult?: PersonaOperationResult<PersonaDetailView>;
  uploadPersonaMedia?: (input: PersonaMediaUploadInput) => Promise<PersonaMediaUploadResult>;
  config?: Partial<AppConfig>;
  localizePersonaLocale?: (request: PersonaLocalizeRequest) => Promise<PersonaLocalizeResult>;
}

export interface SettingsApi {
  api: typeof window.electronAPI;
  details: Record<string, PersonaDetailView>;
  options: Required<Pick<SettingsApiOptions, 'personas'>> & SettingsApiOptions;
}

export function makeDetailMap(personas: PersonaView[] = PERSONA_ROWS): Record<string, PersonaDetailView> {
  return Object.fromEntries(personas.map((persona) => [persona.id, detailFor(persona)]));
}

function localeViews(
  input: Parameters<typeof window.electronAPI.createPersona>[0]['locales'] = []
): PersonaDetailView['locales'] {
  return (input ?? []).map((row, index) => ({
    id: `locale-${row.locale}-${index}`,
    locale: row.locale,
    revision: 1,
    name: row.name ?? '',
    description: row.description ?? '',
    languageNotes: row.languageNotes ?? '',
    status: 'published',
    source: row.source === 'machine' ? 'machine' : 'authored',
    sourceHash: `hash-${row.locale}`,
    reviewedBy: null,
    reviewedAt: null,
    needsReview: row.source === 'machine',
    contentHash: `hash-${row.locale}`,
  }));
}

export function installSettingsApi(options: SettingsApiOptions = {}): SettingsApi {
  const personas = options.personas ?? PERSONA_ROWS;
  const details = options.details ?? makeDetailMap(personas);
  const created: PersonaDetailView[] = [];
  let currentRows = personas;

  const listPersonas = vi.fn(async () => {
    if (options.listError) {
      throw options.listError;
    }
    return currentRows;
  });
  const getPersona = vi.fn(async (id: string): Promise<PersonaOperationResult<PersonaDetailView>> => {
    const found = details[id] ?? created.find((row) => row.id === id);
    return found ? { ok: true, persona: found } : { ok: false, error: 'not_found' };
  });
  const createPersona = vi.fn(async (input: Parameters<typeof window.electronAPI.createPersona>[0]) => {
    if (options.createResult) {
      return options.createResult;
    }
    const persona = makePersona({
      id: 'persona-created',
      key: 'user-created',
      scope: 'user',
      name: input.name,
      description: input.description ?? '',
      icon: input.icon ?? 'sparkles',
      accent: input.accent ?? 'neutral',
      avatar: input.avatar ?? null,
      tags: input.tags ?? [],
      isDefault: false,
      responseLanguage: input.responseLanguage ?? 'auto',
    });
    const detail = detailFor(persona, {
      promptTemplate: input.promptTemplate,
      languageNotes: input.languageNotes ?? '',
      defaultLocale: input.defaultLocale ?? 'en',
      locales: localeViews(input.locales),
      toolRules: input.toolRules ?? [],
      skillDefaults: input.skillDefaults ?? [],
    });
    created.push(detail);
    details[persona.id] = detail;
    currentRows = [...currentRows, persona];
    return { ok: true as const, persona: detail };
  });
  const updatePersona = vi.fn(async (id: string, input: Parameters<typeof window.electronAPI.updatePersona>[1]) => {
    if (options.updateResult) {
      return options.updateResult;
    }
    const base = details[id];
    if (!base) {
      return { ok: false as const, error: 'not_found' as const };
    }
    const next: PersonaDetailView = {
      ...base,
      name: input.name ?? base.name,
      description: input.description ?? base.description,
      icon: input.icon ?? base.icon,
      accent: input.accent ?? base.accent,
      avatar: input.avatar === undefined ? base.avatar : input.avatar,
      tags: input.tags ?? base.tags,
      promptTemplate: input.promptTemplate ?? base.promptTemplate,
      responseLanguage: input.responseLanguage ?? base.responseLanguage,
      languageNotes: input.languageNotes ?? base.languageNotes,
      defaultLocale: input.defaultLocale ?? base.defaultLocale,
      locales: input.locales === undefined ? base.locales : localeViews(input.locales),
      toolRules: input.toolRules ?? base.toolRules,
      skillDefaults: input.skillDefaults ?? base.skillDefaults,
    };
    details[id] = next;
    return { ok: true as const, persona: next };
  });
  const deletePersona = vi.fn(async () => ({ ok: true as const }));
  const duplicatePersona = vi.fn(async (id: string) => {
    if (options.duplicateResult) {
      return options.duplicateResult;
    }
    const source = details[id];
    if (!source) {
      return { ok: false as const, error: 'not_found' as const };
    }
    const copy = makePersona({
      id: 'persona-copy',
      key: 'user-copy',
      scope: 'user',
      name: `${source.name} copy`,
      description: source.description,
      icon: source.icon,
      accent: source.accent,
      isDefault: false,
    });
    const detail = detailFor(copy, {
      promptTemplate: source.promptTemplate,
      defaultLocale: source.defaultLocale,
      locales: source.locales,
      tags: source.tags,
      avatar: source.avatar,
      toolRules: source.toolRules,
      skillDefaults: source.skillDefaults,
    });
    details[copy.id] = detail;
    currentRows = [...currentRows, copy];
    return { ok: true as const, persona: detail };
  });
  const setPersonaDefault = vi.fn(async (input: { personaId: string }) => ({
    ok: true,
    defaultPersonaId: input.personaId,
  }));
  const reviewPersonaLocale = vi.fn(
    async (id: string, input: { locale: string; contentHash: string }) => {
      const base = details[id];
      if (!base) {
        return { ok: false as const, error: 'not_found' as const };
      }
      const next: PersonaDetailView = {
        ...base,
        locales: base.locales.map((row) =>
          row.locale === input.locale && row.contentHash === input.contentHash
            ? {
                ...row,
                reviewedBy: 'local',
                reviewedAt: NOW.toISOString(),
                needsReview: false,
              }
            : row
        ),
      };
      details[id] = next;
      return { ok: true as const, persona: next };
    }
  );

  const localizePersonaLocale = vi.fn(
    async (request: PersonaLocalizeRequest): Promise<PersonaLocalizeResult> => {
      if (options.localizePersonaLocale) {
        return options.localizePersonaLocale(request);
      }
      return { ok: false, error: 'localize_disabled' };
    }
  );
  const loadConfig = vi.fn(async (): Promise<AppConfig> => {
    const base = options.config
      ? mergeWithDefaults(options.config)
      : mergeWithDefaults({ ...DEFAULT_CONFIG });
    return base;
  });

  const uploadPersonaMedia = vi.fn(
    async (input: PersonaMediaUploadInput): Promise<PersonaMediaUploadResult> => {
      if (options.uploadPersonaMedia) {
        return options.uploadPersonaMedia(input);
      }
      const sha256 = createHash('sha256').update(input.dataUrl).digest('hex');
      return {
        ok: true,
        asset: {
          assetId: sha256,
          sha256,
          kind: input.kind,
          width: input.kind === 'avatar' ? 512 : 128,
          height: input.kind === 'avatar' ? 512 : 128,
          bytes: 128,
          contentType: 'image/webp',
          thumbWidth: input.kind === 'avatar' ? 128 : 64,
          thumbHeight: input.kind === 'avatar' ? 128 : 64,
          thumbBytes: 64,
          thumbContentType: 'image/webp',
          url: personaMediaUrl(sha256),
          thumbUrl: personaMediaUrl(sha256, true),
          createdAt: NOW.toISOString(),
        },
      };
    }
  );
  const readPersonaMedia = vi.fn(async (input: { assetId: string }) => ({
    ok: true as const,
    asset: {
      assetId: input.assetId,
      sha256: input.assetId,
      kind: 'avatar' as const,
      width: 128,
      height: 128,
      bytes: 128,
      contentType: 'image/png',
      thumbWidth: 128,
      thumbHeight: 128,
      thumbBytes: 64,
      thumbContentType: 'image/png',
      url: personaMediaUrl(input.assetId),
      thumbUrl: personaMediaUrl(input.assetId, true),
    },
    dataUrl: 'data:image/png;base64,AAAA',
  }));
  const deletePersonaMedia = vi.fn(async () => ({ ok: true as const, removed: 1 }));
  const exportPersonaMediaBundle = vi.fn(async () => ({ version: 1 as const, assets: [] }));
  const importPersonaMediaBundle = vi.fn(async () => ({ ok: true as const, imported: 0 }));
  const exportPersonaPortableMedia = vi.fn(async (id: string) => {
    const base = details[id];
    if (!base) {
      return { ok: false as const, error: 'not_found' as const };
    }
    return {
      ok: true as const,
      media: {
        avatar: base.avatar?.assetId
          ? { data_url: 'data:image/png;base64,AVATAR' }
          : base.avatar?.dataUrl
            ? { data_url: base.avatar.dataUrl }
            : null,
        tags: base.tags.map((tag) => ({
          label: tag.label,
          ...(tag.icon ? { icon: tag.icon } : {}),
          ...(tag.assetId
            ? { image_url: 'data:image/png;base64,TAG' }
            : tag.imageUrl
              ? { image_url: tag.imageUrl }
              : {}),
        })),
      },
    };
  });

  const api = {
    listPersonas,
    uploadPersonaMedia,
    readPersonaMedia,
    deletePersonaMedia,
    exportPersonaMediaBundle,
    importPersonaMediaBundle,
    exportPersonaPortableMedia,
    getPersonaBootstrap: vi.fn(async () => ({
      enabled: true,
      personas: currentRows,
      defaultPersonaId: GENERAL.id,
      pinned: { personaId: null, locale: null },
      toolCatalog: TOOL_CATALOG,
      unavailableTools: TOOL_CATALOG.filter((entry) => !entry.entitled).map((entry) => ({
        key: entry.key,
        reason: 'not_entitled',
      })),
    })),
    getToolCatalog: vi.fn(async () => TOOL_ROWS),
    getToolApps: vi.fn(async () => ({ apps: APP_VIEWS, deferredSupported: false, nativeToolCount: 0 })),
    getPersona,
    createPersona,
    updatePersona,
    deletePersona,
    duplicatePersona,
    setPersonaDefault,
    reviewPersonaLocale,
    localizePersonaLocale,
    loadConfig,
    onPersonaDeleted: vi.fn(() => () => {}),
    onSettingsOpen: vi.fn(async () => {}),
  } as unknown as typeof window.electronAPI;

  window.electronAPI = api;

  return {
    api,
    details,
    options: { ...options, personas },
  };
}
