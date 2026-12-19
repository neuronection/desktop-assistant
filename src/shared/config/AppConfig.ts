import { z } from 'zod';
import { AiTask, ConversationSettings, BehaviorSettings, HotkeyAction, HotkeySettings, LLMProvider, LLMProviderType, Preferences, UpdateSettings, VoiceSettings, WindowSettings, TaskAssignmentMap, TaskFallbackMap } from '../types';
import { defaultHotkeyLabel, localizeHotkeys } from '../shortcuts';
import { CONFIG_SCHEMA_VERSION, stripUnknownKeys } from './configVersion';
import type { UsageSettings } from '@shared/usage';
import type { EgressSettings } from '@shared/egress';
import type { ClipboardSettings } from '@shared/clipboard';
import { DEFAULT_SETUP_WIZARD_STATE, SETUP_WIZARD_VERSION } from '@shared/onboarding';
import type { OnboardingSettings } from '@shared/onboarding';
import type { ToolAppsSettings } from '../apps';
import type { InstalledMiniApp, MiniAppsSettings, MiniAppSourceRecord, SourceInstallRecord } from '../app-pack';
import type { ToolClassDefaults, ToolVerificationSettings } from '../turns';
import type { SearchProviderConfig } from '../search';
import type { TranslationMode, TranslationSettings } from '../translation';
import { TRANSLATION_MODES } from '../translation';
import type { DecisionSettings } from '../ai/decisions';
import {
  SPEECH_HUD_CORNERS,
  SPEECH_HUD_POSTURES,
  type SpeechHudCorner,
  type SpeechHudPosture,
} from '../speech';
import {
  HUD_SIZE_OPTIONS,
  HUD_SIZE_TOKENS,
  SPEECH_HUD_EDGE_SIDES,
  SPEECH_HUD_STYLES,
  type HudCustomSize,
  type HudSizeMode,
  type SpeechHudEdgeSide,
  type SpeechHudStyle,
} from '../speechHud';
import {
  DEFAULT_HUB_QUICK_ACTIONS,
  DEFAULT_HUB_DOT_ACTIONS,
  DEFAULT_HUB_TAB_ACTIONS,
  HUB_ACTION_IDS,
  HUD_CONTROL_MODES,
  HUD_PRESETS,
  normalizeHubActions,
  type HudControlMode,
  type HudPreset,
  type HubActionId,
} from '../hub';
import {
  DECISION_ACT_THRESHOLD_DEFAULT,
  DECISION_CONFIRM_THRESHOLD_DEFAULT,
  DECISION_DEFAULT_SLOT,
  DECISION_SLOTS,
  isDecisionSlot,
  mergeDecisionSettings,
} from '../ai/decisions';
import { uniqueModelSelectionKey } from '../ai/tasks';
import { withPersonaLocalizeAvailability } from '../ai/personaLocalize';
import { normalizeCustomLanguageCode, resolveLanguage } from '../languages';
import { DEFAULT_LOCALE, isShippedLocale, normalizeLocale, type ShippedLocale } from '../i18n';
import type { CustomLanguageEntry } from '../languages';
import { ThemeType } from '@shared/constants/themes';
import { v4 as uuidv4 } from 'uuid';

// =============================================================================
// INTERFACES
// =============================================================================


// =============================================================================
// DEFAULT CONFIGURATION
// =============================================================================

export interface ToolPolicySettings {
  /** Persistent "always allow" grants per tool name (non-secret). */
  toolGrants: Record<string, 'always'>;
  /** Per-tool kill switch: disabled tools never bind to the agent. */
  disabledTools: string[];
  /** Filesystem roots (user-granted via OS picker) file tools may touch. */
  grantedRoots: string[];
  /** Per-tool verification overrides keyed by tool name (namespaced for MCP). */
  toolSettings: Record<string, ToolVerificationSettings>;
  /** Class-level default verification (overridden by `toolSettings`). */
  classDefaults: ToolClassDefaults;
  /** Granted roots opted into the local-docs FTS index (plan 12 §5). */
  indexedRoots: string[];
}

export interface MemorySettings {
  /**
   * Smart merge (plan 16 S2): let the plumbing model arbitrate
   * near-duplicate memories on save. Off = deterministic dedupe only.
   */
  smartMerge: boolean;
}

/** Plan 87d local personas. On by default; false is the rollback kill-switch. */
export interface PersonaSettings {
  enabled: boolean;
  /** Optional config-level default; the PersonaDefault table wins when set. */
  defaultPersonaId: string | null;
  /** Plan 253 media upload rollback flag; false disables uploads but keeps asset refs readable. */
  mediaUploadEnabled: boolean;
  /** Plan 250 / ADR-0087 AI metadata localization flag; off by default. */
  localizeEnabled: boolean;
  /** Derived config-snapshot availability (never persisted). */
  localizeAvailable?: boolean;
  localizeDisabledReason?: import('@shared/types').PersonaLocalizeDisabledReason;
}

export interface SearchSettings {
  /** Ordered web-search provider instances (array order = priority; keys in the keyring). */
  providers: SearchProviderConfig[];
}

export interface CustomCommandDef {
  id: string;
  name: string;
  description?: string;
  kind: 'tool' | 'prompt';
  toolName?: string;
  argTemplate?: Record<string, string>;
  promptTemplate?: string;
  aliases: string[];
  icon?: string;
}

/** A custom command bound to a spare global hotkey (plan 12 §4). */
export interface CommandHotkeyBinding {
  accelerator: string;
  /** Dedicated conversation created on first run and reused. */
  conversationId?: string;
}

export interface IntegrationCommandDef {
  id: string;
  kind: 'http' | 'tool' | 'prompt';
  title: string;
  description?: string;
  aliases?: string[];
  icon?: string;
  args?: { name: string; description?: string; required?: boolean; type?: 'string' | 'number' | 'boolean' }[];
  toolName?: string;
  argTemplate?: Record<string, string>;
  promptTemplate?: string;
  method?: 'GET' | 'POST';
  urlTemplate?: string;
  headers?: Record<string, string>;
  bodyTemplate?: string;
}

export interface IntegrationPackConfig {
  id: string;
  name: string;
  enabled: boolean;
  commands: IntegrationCommandDef[];
  /** Set at boot when the stored pack no longer validates (D10 self-disable). */
  error?: string;
}

export interface SnippetDef {
  id: string;
  /** Palette word used as the alias; lowercase, no slash. */
  keyword: string;
  title?: string;
  body: string;
}

export const SNIPPET_KEYWORD = /^[a-z0-9][a-z0-9_-]*$/;

export function isValidSnippetKeyword(value: string): boolean {
  return SNIPPET_KEYWORD.test(value.trim().replace(/^\/+/, '').toLowerCase());
}

function sanitizeSnippets(value: unknown): SnippetDef[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seenIds = new Set<string>();
  const seenKeywords = new Set<string>();
  const rows: SnippetDef[] = [];
  for (const raw of value.slice(0, 200)) {
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const row = raw as Partial<SnippetDef>;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const keyword = typeof row.keyword === 'string' ? row.keyword.trim().replace(/^\/+/, '').toLowerCase() : '';
    const body = typeof row.body === 'string' ? row.body : '';
    if (!id || !keyword || !SNIPPET_KEYWORD.test(keyword) || !body.trim() || seenIds.has(id) || seenKeywords.has(keyword)) {
      continue;
    }
    seenIds.add(id);
    seenKeywords.add(keyword);
    rows.push({ id, keyword, body, ...(typeof row.title === 'string' && row.title.trim() ? { title: row.title.trim() } : {}) });
  }
  return rows;
}

export interface CommandsSettings {
  /** Feature kill switch: false hides the palette and restores the plain composer. */
  enabled: boolean;
  custom: CustomCommandDef[];
  snippets: SnippetDef[];
  /** Command ids hidden from the palette (not executable anywhere). */
  hidden: string[];
  pins: string[];
  /** User-added aliases on top of built-in ones, keyed by command id. */
  extraAliases: Record<string, string[]>;
  /** Per-argument defaults, keyed by command id then arg name. */
  argDefaults: Record<string, Record<string, unknown>>;
  /** Global-hotkey bindings for custom commands (plan 12 §4 macro half). */
  commandHotkeys: Record<string, CommandHotkeyBinding>;
  apps: {
    discovery: boolean;
    /** Master switch: false removes app entries from palette AND agent scope. */
    launchEnabled: boolean;
    hiddenApps: string[];
  };
  web: {
    behavior: 'inline' | 'browser';
    /** Engine URL template for the no-provider fallback (`?q=` style). */
    fallbackEngine: string;
  };
  history: {
    enabled: boolean;
    retentionDays: number;
  };
  integrations: IntegrationPackConfig[];
  /** Per-command agent scope (plan 14 D9); absent = off. */
  agentCallable: Record<string, boolean>;
}

export interface AppConfig {
  /** Config contract version (plan 36 D4); load upgrades, save writes head. */
  schemaVersion: number;
  theme: ThemeType;
  /** UI locale (plan 73) — one of the shipped dictionaries. */
  language: ShippedLocale;
  /** True once the UI language is a persisted choice; first-run detection yields to it. */
  languageExplicit: boolean;
  preferences: Preferences;
  window: WindowSettings;
  providers: LLMProvider[];
  defaultProviderId: string | null;
  defaultChatModelId: string | null;
  taskAssignments: TaskAssignmentMap;
  /** Fallback (secondary) assignments; decision slots today (plan 26 D3). */
  taskFallbackAssignments: TaskFallbackMap;
  conversation: ConversationSettings;
  voice: VoiceSettings;
  behavior: BehaviorSettings;
  hotkeys: HotkeySettings;
  tools: ToolPolicySettings;
  toolApps: ToolAppsSettings;
  miniApps: MiniAppsSettings;
  search: SearchSettings;
  memory: MemorySettings;
  translation: TranslationSettings;
  decision: DecisionSettings;
  commands: CommandsSettings;
  /** Plan 87d: local persona overlay/tool narrowing (default on; false is the rollback kill-switch). */
  personas: PersonaSettings;
  /** Derived config-snapshot persona-localization availability (never persisted). */
  localizeAvailable?: boolean;
  localizeDisabledReason?: import('@shared/types').PersonaLocalizeDisabledReason;
  updates: UpdateSettings;
  usage: UsageSettings;
  egress: EgressSettings;
  clipboard: ClipboardSettings;
  onboarding: OnboardingSettings;
}

const defaultOpenAIProvider: LLMProvider = {
  id: uuidv4(),
  name: 'OpenAI Default',
  type: LLMProviderType.OPENAI,
  apiKey: '',
  apiBase: 'https://api.openai.com/v1',
  timeout: 120000,
  // No temperature: unset rides the provider default (ADR-0038 addendum) —
  // reasoning families reject any explicitly-sent value.
  maxTokens: 2000,
  systemPrompt: "You're a friendly assistant delivering clear, concise answers for everyday learning and fun facts. Keep replies brief, use tables for clarity, and make learning quick and enjoyable.",
  availableModels: [],
  customModels: []
};


const SPEECH_VOICE_DEFAULTS = {
  speechCache: true,
  speechCacheMaxUtterances: 50,
  speechCacheMaxBytes: 512 * 1024 * 1024,
  speechSpeed: 1,
  speechVoice: '',
  selectionMaxChars: 8000,
  speechHudPosture: 'auto' as SpeechHudPosture,
  speechHudCorner: 'bottom-right' as SpeechHudCorner,
  speechHudStyle: 'card' as SpeechHudStyle,
  speechHudEdgeSide: 'right' as SpeechHudEdgeSide,
  speechHudEdgeRatio: 0.5,
  speechHudDotXRatio: 1,
  speechHudDotYRatio: 1,
  speechHudDisplayId: null as number | null,
  hudContentProtection: false,
  hubDockText: 'latest' as const,
  hubDockWidth: 'auto' as const,
  hubQuickActions: [...DEFAULT_HUB_QUICK_ACTIONS] as HubActionId[],
  hubTabActions: [...DEFAULT_HUB_TAB_ACTIONS] as HubActionId[],
  hubDotActions: [...DEFAULT_HUB_DOT_ACTIONS] as HubActionId[],
  hubLiveOnTab: true,
  hubResultAutoHideMs: 10_000,
  hudPreset: 'pulse' as HudPreset,
  hudControls: 'auto' as HudControlMode,
  hudMotion: true,
  hudTextScale: 1,
  hudSizePreset: 'comfort' as HudSizeMode,
  hudCustomSize: {
    faceWidth: HUD_SIZE_TOKENS.comfort.faceWidth,
    controlSize: HUD_SIZE_TOKENS.comfort.controlSize,
    textSize: HUD_SIZE_TOKENS.comfort.textSize,
  } as HudCustomSize,
} as const;

export const DEFAULT_CONFIG: AppConfig = {
  schemaVersion: CONFIG_SCHEMA_VERSION,
  theme: ThemeType.CLASSIC,
  language: DEFAULT_LOCALE,
  languageExplicit: false,
  preferences: {
    autostart: false,
    showDockIcon: true,
    confirmOnQuit: true,
    confirmOnDelete: true,
  },
  window: {
    dimensions: { width: 650, height: 130, minWidth: 400, minHeight: 130 },
    alwaysOnTop: true,
    startMinimized: false,
    frame: false,
    transparent: true,
    resizable: true,
  },
  providers: [defaultOpenAIProvider],
  defaultProviderId: defaultOpenAIProvider.id,
  defaultChatModelId: null,
  taskAssignments: {
    [AiTask.CHAT]: null,
    [AiTask.TITLES]: null,
    [AiTask.STT]: null,
    [AiTask.VOICE_ENDPOINT]: null,
    [AiTask.TTS]: null,
    [AiTask.TRANSLATE]: null,
    [AiTask.PERSONA_LOCALIZE]: null,
    [AiTask.PLUMBING]: null,
    [AiTask.VISION]: null,
    [AiTask.OCR]: null,
    [AiTask.EMBED]: null,
  } as TaskAssignmentMap,
  taskFallbackAssignments: {},
  conversation: {
      historyLimit: 100,
      clearHistoryOnMinimize: false,
      clearLastResponseOnMinimize: false,
      pdfProcessingStrategy: 'extractText'
  },
  voice: {
    enabled: true,
    language: 'auto',
    liveTranscript: true,
    phraseGapMs: 700,
    maxSegmentMs: 0,
    gain: 1,
    autoSend: false,
    autoSendEngine: 'decision',
    autoFix: false,
    formatting: false,
    customPrompt: '',
    attachContext: false,
    speakReplies: false,
    speakOnRequest: true,
    bargeInOnSpeakers: false,
    liveShowIgnored: false,
    liveTurnCap: 0,
    livePhraseGapMs: 400,
    liveIdleTimeoutMs: 60_000,
    liveSpokenMaxChars: 4000,
    ...SPEECH_VOICE_DEFAULTS,
  },
  behavior: {
      defaultMode: 'launcher',
      autoScroll: false,
      notifyOnComplete: true,
      notifyPreview: false,
      hideOnBlur: false,
      traceDetails: false,
      memoryContext: true,
      selectionCapture: false,
      captureStyle: 'window',
      clipboardWatcher: false,
      appContext: true,
      mcpResourceMaxBytes: 8_192,
      retention: {
        checkpointsDays: 7,
        graphNodeRunsDays: 7,
        notificationsDays: 30,
        toolResultsDays: 7,
        aiCallsDays: null,
        toolCallsDays: null,
        commandInvocationsDays: null,
      },
      notifyRate: {
        windowMs: 60_000,
        maxPerWindow: 10,
        dedupeWindowMs: 300_000,
      },
  },
  hotkeys: {
    [HotkeyAction.ToggleWindow]: {
      action: HotkeyAction.ToggleWindow,
      accelerator: 'Control+Space',
      label: defaultHotkeyLabel(HotkeyAction.ToggleWindow),
      isEditable: true,
    },
    [HotkeyAction.OpenSettings]: {
      action: HotkeyAction.OpenSettings,
      accelerator: 'CommandOrControl+,',
      label: defaultHotkeyLabel(HotkeyAction.OpenSettings),
      isEditable: true,
    },
    [HotkeyAction.StartRecording]: {
      action: HotkeyAction.StartRecording,
      accelerator: null,
      label: defaultHotkeyLabel(HotkeyAction.StartRecording),
      isEditable: true,
    },
    [HotkeyAction.ToggleExpand]: {
      action: HotkeyAction.ToggleExpand,
      accelerator: null,
      label: defaultHotkeyLabel(HotkeyAction.ToggleExpand),
      isEditable: true,
    },
    [HotkeyAction.OpenDesktop]: {
      action: HotkeyAction.OpenDesktop,
      accelerator: null,
      label: defaultHotkeyLabel(HotkeyAction.OpenDesktop),
      isEditable: true,
    },
    [HotkeyAction.OpenCommandPalette]: {
      action: HotkeyAction.OpenCommandPalette,
      accelerator: null,
      label: defaultHotkeyLabel(HotkeyAction.OpenCommandPalette),
      isEditable: true,
    },
    [HotkeyAction.StopSpeaking]: {
      action: HotkeyAction.StopSpeaking,
      accelerator: 'CommandOrControl+Shift+Space',
      label: defaultHotkeyLabel(HotkeyAction.StopSpeaking),
      isEditable: true,
    },
    [HotkeyAction.SpeakSelection]: {
      action: HotkeyAction.SpeakSelection,
      accelerator: 'CommandOrControl+Shift+S',
      label: defaultHotkeyLabel(HotkeyAction.SpeakSelection),
      isEditable: true,
    },
    [HotkeyAction.PauseSpeaking]: {
      action: HotkeyAction.PauseSpeaking,
      accelerator: null,
      label: defaultHotkeyLabel(HotkeyAction.PauseSpeaking),
      isEditable: true,
    },
    [HotkeyAction.CaptureScreen]: {
      action: HotkeyAction.CaptureScreen,
      accelerator: null,
      label: defaultHotkeyLabel(HotkeyAction.CaptureScreen),
      isEditable: true,
    },
    [HotkeyAction.CaptureRegion]: {
      action: HotkeyAction.CaptureRegion,
      accelerator: null,
      label: defaultHotkeyLabel(HotkeyAction.CaptureRegion),
      isEditable: true,
    },
    [HotkeyAction.StartLiveConversation]: {
      action: HotkeyAction.StartLiveConversation,
      accelerator: 'CommandOrControl+Alt+Space',
      label: defaultHotkeyLabel(HotkeyAction.StartLiveConversation),
      isEditable: true,
    },
  },
  tools: {
    toolGrants: {},
    disabledTools: [],
    grantedRoots: [],
    toolSettings: {},
    classDefaults: { stateChanging: 'standard' },
    indexedRoots: [],
  },
  toolApps: {
    masterEnabled: true,
    apps: [],
    toolBudget: 25,
  },
  miniApps: {
    masterEnabled: true,
    packs: [],
    removedBundled: [],
  },
  search: {
    providers: [],
  },
  memory: {
    smartMerge: false,
  },
  usage: { pricing: [], budget: { dailyMicros: null, monthlyMicros: null } },
  egress: { mode: 'off' },
  clipboard: { enabled: false, paused: false, retentionHours: 24, maxEntries: 200 },
  onboarding: { completed: false, completedAt: null, setupWizard: { ...DEFAULT_SETUP_WIZARD_STATE } },
  updates: {
    channel: 'stable',
  },
  translation: {
    mode: 'auto',
    defaultTarget: null,
    providers: [],
    customLanguages: [],
  },
  decision: {
    actThreshold: DECISION_ACT_THRESHOLD_DEFAULT,
    confirmThreshold: DECISION_CONFIRM_THRESHOLD_DEFAULT,
    scope: { apps: [], includeNatives: false },
    routeTools: [],
    prompt: '',
    rules: [],
    observedVersions: {},
  },
  commands: {
    enabled: true,
    custom: [],
    snippets: [],
    hidden: [],
    pins: [],
    extraAliases: {},
    argDefaults: {},
    commandHotkeys: {},
    apps: { discovery: true, launchEnabled: true, hiddenApps: [] },
    web: { behavior: 'inline', fallbackEngine: 'https://duckduckgo.com/?q=' },
    history: { enabled: true, retentionDays: 90 },
    integrations: [],
    agentCallable: {},
  },
  personas: {
    enabled: true,
    defaultPersonaId: null,
    mediaUploadEnabled: true,
    localizeEnabled: false,
  },
};

// =============================================================================
// UTILITY FUNCTIONS (no window dependencies)
// =============================================================================

/**
 * Validate configuration object
 */
/** Stored packs keep only well-shaped rows (digest/origin/enabled/config); violations drop the row. */
function sanitizeInstalledPacks(value: unknown): InstalledMiniApp[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const packs: InstalledMiniApp[] = [];
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) {
      continue;
    }
    const record = raw as Record<string, unknown>;
    const manifest = record.manifest;
    if (typeof manifest !== 'object' || manifest === null || typeof (manifest as { id?: unknown }).id !== 'string') {
      continue;
    }
    const originRaw = record.origin as { kind?: unknown; path?: unknown; importedAt?: unknown } | undefined;
    const origin =
      originRaw?.kind === 'bundled'
        ? { kind: 'bundled' as const }
        : {
            kind: 'imported' as const,
            ...(typeof originRaw?.path === 'string' ? { path: originRaw.path } : {}),
            ...(typeof originRaw?.importedAt === 'number' ? { importedAt: originRaw.importedAt } : {}),
          };
    packs.push({
      manifest,
      origin,
      digest: typeof record.digest === 'string' ? record.digest : '',
      enabled: record.enabled !== false,
      ...(typeof record.error === 'string' ? { error: record.error } : {}),
      ...(typeof record.config === 'object' && record.config !== null ? { config: record.config as Record<string, unknown> } : {}),
    });
  }
  return packs;
}

const SOURCE_STATUSES = new Set(['ok', 'degraded', 'failing', 'stale']);

/** Sources keep only well-shaped rows (validated descriptors carry no secret values). */
function sanitizeSources(value: unknown): MiniAppSourceRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const sources: MiniAppSourceRecord[] = [];
  for (const raw of value.slice(0, 32)) {
    if (typeof raw !== 'object' || raw === null) {
      continue;
    }
    const record = raw as Record<string, unknown>;
    if ((record.kind !== 'git' && record.kind !== 'local') || typeof record.origin !== 'string' || record.origin.length > 1024) {
      continue;
    }
    if (typeof record.descriptor !== 'object' || record.descriptor === null) {
      continue;
    }
    sources.push({
      id: typeof record.id === 'string' ? record.id : '',
      kind: record.kind,
      origin: record.origin,
      descriptor: record.descriptor as Record<string, unknown>,
      status: SOURCE_STATUSES.has(record.status as string) ? (record.status as MiniAppSourceRecord['status']) : 'stale',
      ...(typeof record.error === 'string' ? { error: record.error.slice(0, 600) } : {}),
      ...(typeof record.lastCheckedAt === 'number' ? { lastCheckedAt: record.lastCheckedAt } : {}),
      ...(typeof record.lastSuccessAt === 'number' ? { lastSuccessAt: record.lastSuccessAt } : {}),
      consecutiveFailures: typeof record.consecutiveFailures === 'number' ? record.consecutiveFailures : 0,
      candidates: Array.isArray(record.candidates) ? (record.candidates as MiniAppSourceRecord['candidates']).slice(0, 64) : [],
    });
  }
  return sources;
}

/** Install sidecars keep consent/pin/park/update state only (no secret material). */
function sanitizeSourceInstalls(value: unknown): SourceInstallRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const installs: SourceInstallRecord[] = [];
  for (const raw of value.slice(0, 128)) {
    if (typeof raw !== 'object' || raw === null) {
      continue;
    }
    const record = raw as Record<string, unknown>;
    if (typeof record.extensionId !== 'string' || typeof record.sourceId !== 'string') {
      continue;
    }
    installs.push({
      extensionId: record.extensionId,
      sourceId: record.sourceId,
      subpath: typeof record.subpath === 'string' ? record.subpath : '',
      version: typeof record.version === 'string' ? record.version : '',
      digest: typeof record.digest === 'string' ? record.digest : '',
      pinRef: typeof record.pinRef === 'string' ? record.pinRef : '',
      refHistory: Array.isArray(record.refHistory) ? (record.refHistory as SourceInstallRecord['refHistory']).slice(0, 64) : [],
      consents: Array.isArray(record.consents) ? (record.consents as SourceInstallRecord['consents']).slice(0, 64) : [],
      provenance:
        typeof record.provenance === 'object' && record.provenance !== null
          ? (record.provenance as SourceInstallRecord['provenance'])
          : {},
      contentPath: typeof record.contentPath === 'string' ? record.contentPath : '',
      ...(typeof record.parked === 'object' && record.parked !== null ? { parked: record.parked as SourceInstallRecord['parked'] } : {}),
      ...(record.update !== undefined && record.update !== null ? { update: record.update as SourceInstallRecord['update'] } : {}),
    });
  }
  return installs;
}

export function validateConfig(config: Partial<AppConfig>): boolean {
  try {
    // Validate theme
    if (config.theme && !Object.values(ThemeType).includes(config.theme)) {
      return false;
    }
    // Validate window dimensions
    if (config.window?.dimensions) {
      const { width, height, minWidth, minHeight } = config.window.dimensions;
      if (width < minWidth || height < minHeight) {
        return false;
      }
    }
    
    // Validate providers
    if (config.providers) {
      if (!Array.isArray(config.providers)) return false;
      for (const provider of config.providers) {
        if (!provider.id || !provider.name || !provider.type) {
          return false;
        }
      }
      if (config.defaultProviderId && !config.providers.some(p => p.id === config.defaultProviderId)) {
        return false; // defaultProviderId must exist in the providers list
      }
    }
    
    return true;
  } catch {
    return false;
  }
}

/**
 * Sanitize custom languages
 */
function sanitizeCustomLanguages(entries: CustomLanguageEntry[] | undefined): CustomLanguageEntry[] {
  if (!Array.isArray(entries)) {
    return [];
  }
  const seen = new Set<string>();
  const result: CustomLanguageEntry[] = [];
  for (const entry of entries) {
    const code = typeof entry?.code === 'string' ? normalizeCustomLanguageCode(entry.code) : null;
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    if (!code || !name || seen.has(code)) {
      continue;
    }
    seen.add(code);
    const nativeName = typeof entry?.nativeName === 'string' && entry.nativeName.trim() ? entry.nativeName.trim() : undefined;
    result.push(nativeName ? { code, name, nativeName } : { code, name });
  }
  return result;
}

function mergeTranslation(partial: TranslationSettings | undefined): TranslationSettings {
  const mode: TranslationMode = TRANSLATION_MODES.includes(partial?.mode as TranslationMode)
    ? (partial?.mode as TranslationMode)
    : DEFAULT_CONFIG.translation.mode;
  const customLanguages = sanitizeCustomLanguages(partial?.customLanguages);
  const rawTarget = partial?.defaultTarget ?? null;
  const defaultTarget = rawTarget && resolveLanguage(rawTarget, customLanguages) ? rawTarget.toLowerCase() : null;
  return {
    mode,
    defaultTarget,
    providers: partial?.providers ?? DEFAULT_CONFIG.translation.providers,
    customLanguages,
  };
}

const ASSIGNABLE_TASK_IDS: readonly string[] = Object.values(AiTask).filter(
  (task) => task !== AiTask.INTENT
);

/**
 * Keeps only known assignment keys (assignable tasks + `decision:<cap>`
 * slots) with string/null values. Retired keys (e.g. the retired `intent`
 * slot, the reserved `decision:open-args`) are dropped outright (plan 26
 * §13.8 — no old reads).
 */
function sanitizeTaskAssignments(raw: unknown): TaskAssignmentMap {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  // ADR-0036: the `decision` default slot joins the mirror map beside the
  // four kind overrides.
  const known = new Set<string>([...ASSIGNABLE_TASK_IDS, ...DECISION_SLOTS, DECISION_DEFAULT_SLOT]);
  const result = {} as TaskAssignmentMap;
  for (const task of ASSIGNABLE_TASK_IDS) {
    result[task as keyof TaskAssignmentMap] = null;
  }
  for (const [key, value] of Object.entries(source)) {
    if (!known.has(key)) {
      continue;
    }
    if (typeof value === 'string' ? value.trim().length > 0 : value === null) {
      (result as Record<string, string | null>)[key] = typeof value === 'string' ? value.trim().slice(0, 300) : null;
    }
  }
  return result;
}

const DECISION_SLOT_KEYS = new Set<string>([...DECISION_SLOTS, DECISION_DEFAULT_SLOT]);

/**
 * Provider-qualified task slots: a bare stored value becomes `provider-model:`
 * form once exactly one provider exposes it. Idempotent, and nulls, decision
 * slots and ambiguous/unresolvable values stay as written.
 */
function qualifyTaskAssignments(assignments: TaskAssignmentMap, providers: LLMProvider[]): TaskAssignmentMap {
  const result = { ...assignments };
  for (const [slot, value] of Object.entries(result)) {
    if (typeof value !== 'string' || DECISION_SLOT_KEYS.has(slot)) {
      continue;
    }
    const qualified = uniqueModelSelectionKey({ providers }, value);
    if (qualified) {
      (result as Record<string, string | null>)[slot] = qualified;
    }
  }
  return result;
}

function sanitizeTaskFallbacks(raw: unknown): TaskFallbackMap {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  // ADR-0036/0037: fallbacks live only on the specialist `decision:<kind>`
  // override rows — the single-slot `decision` default carries none.
  const result: TaskFallbackMap = {};
  for (const [key, value] of Object.entries(source)) {
    if (!isDecisionSlot(key)) {
      continue;
    }
    if (typeof value === 'string' ? value.trim().length > 0 : value === null) {
      result[key] = typeof value === 'string' ? value.trim().slice(0, 300) : null;
    }
  }
  return result;
}

function boundedNumber(fallback: number, min: number, max: number, step: number) {
  return z
    .number()
    .catch(fallback)
    .transform((value) => {
      const clamped = Math.min(max, Math.max(min, value));
      return Number((Math.round(clamped / step) * step).toFixed(3));
    });
}

/**
 * Narrow boundary for the flat speech keys inside `voice` (plan 58 D5/D12).
 * `voice` is a one-level merge, so a saved partial object must keep every
 * sibling default — and an out-of-range knob must be clamped here, never sent
 * to the wire as `NaN`.
 */
const boundedRatio = (fallback: number) =>
  z
    .number()
    .catch(fallback)
    .transform((value) => Number(Math.min(1, Math.max(0, value)).toFixed(3)));

const speechSettingsSchema = z.object({
  speechCache: z.boolean().catch(SPEECH_VOICE_DEFAULTS.speechCache),
  speechCacheMaxUtterances: boundedNumber(SPEECH_VOICE_DEFAULTS.speechCacheMaxUtterances, 1, 500, 1),
  speechCacheMaxBytes: boundedNumber(
    SPEECH_VOICE_DEFAULTS.speechCacheMaxBytes,
    8 * 1024 * 1024,
    8 * 1024 * 1024 * 1024,
    1
  ),
  speechSpeed: boundedNumber(SPEECH_VOICE_DEFAULTS.speechSpeed, 0.5, 2, 0.05),
  speechVoice: z
    .string()
    .catch(SPEECH_VOICE_DEFAULTS.speechVoice)
    .transform((value) => value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120)),
  selectionMaxChars: boundedNumber(SPEECH_VOICE_DEFAULTS.selectionMaxChars, 500, 20_000, 1),
  speechHudPosture: z.enum(SPEECH_HUD_POSTURES).catch(SPEECH_VOICE_DEFAULTS.speechHudPosture),
  speechHudCorner: z.enum(SPEECH_HUD_CORNERS).catch(SPEECH_VOICE_DEFAULTS.speechHudCorner),
  speechHudStyle: z
    .unknown()
    .transform((value) => (value === 'mini' ? 'dot' : value))
    .pipe(z.enum(SPEECH_HUD_STYLES))
    .catch(SPEECH_VOICE_DEFAULTS.speechHudStyle),
  speechHudEdgeSide: z.enum(SPEECH_HUD_EDGE_SIDES).catch(SPEECH_VOICE_DEFAULTS.speechHudEdgeSide),
  speechHudEdgeRatio: boundedRatio(SPEECH_VOICE_DEFAULTS.speechHudEdgeRatio),
  speechHudDotXRatio: boundedRatio(SPEECH_VOICE_DEFAULTS.speechHudDotXRatio),
  speechHudDotYRatio: boundedRatio(SPEECH_VOICE_DEFAULTS.speechHudDotYRatio),
  speechHudDisplayId: z.number().int().nullable().catch(SPEECH_VOICE_DEFAULTS.speechHudDisplayId),
  hudContentProtection: z.boolean().catch(SPEECH_VOICE_DEFAULTS.hudContentProtection),
  hubDockText: z.enum(['off', 'latest']).catch(SPEECH_VOICE_DEFAULTS.hubDockText),
  hubDockWidth: z
    .union([z.literal('auto'), z.literal(30), z.literal(96), z.literal(128), z.literal(160)])
    .catch(SPEECH_VOICE_DEFAULTS.hubDockWidth),
  hubQuickActions: z
    .unknown()
    .transform((value) =>
      value === undefined
        ? [...SPEECH_VOICE_DEFAULTS.hubQuickActions]
        : normalizeHubActions(value, { max: HUB_ACTION_IDS.length })
    )
    .catch([...SPEECH_VOICE_DEFAULTS.hubQuickActions]),
  hubTabActions: z
    .unknown()
    .transform((value) =>
      value === undefined
        ? [...SPEECH_VOICE_DEFAULTS.hubTabActions]
        : normalizeHubActions(value, { max: 2, exclude: ['live-toggle'] })
    )
    .catch([...SPEECH_VOICE_DEFAULTS.hubTabActions]),
  hubDotActions: z
    .unknown()
    .transform((value) =>
      value === undefined
        ? [...SPEECH_VOICE_DEFAULTS.hubDotActions]
        : normalizeHubActions(value, { max: 3, exclude: ['translate-selection', 'open-assistant', 'hide-hub'] })
    )
    .catch([...SPEECH_VOICE_DEFAULTS.hubDotActions]),
  hubLiveOnTab: z.boolean().catch(SPEECH_VOICE_DEFAULTS.hubLiveOnTab),
  hubResultAutoHideMs: boundedNumber(SPEECH_VOICE_DEFAULTS.hubResultAutoHideMs, 3_000, 60_000, 1_000),
  hudPreset: z.enum(HUD_PRESETS).catch(SPEECH_VOICE_DEFAULTS.hudPreset),
  hudControls: z.enum(HUD_CONTROL_MODES).catch(SPEECH_VOICE_DEFAULTS.hudControls),
  hudMotion: z.boolean().catch(SPEECH_VOICE_DEFAULTS.hudMotion),
  hudTextScale: boundedNumber(SPEECH_VOICE_DEFAULTS.hudTextScale, 0.9, 1.2, 0.05),
  hudSizePreset: z.enum(HUD_SIZE_OPTIONS).catch(SPEECH_VOICE_DEFAULTS.hudSizePreset),
  hudCustomSize: z
    .object({
      faceWidth: boundedNumber(220, 204, 280, 2),
      controlSize: boundedNumber(22, 22, 30, 1),
      textSize: boundedNumber(12, 11, 14, 0.5),
    })
    .catch(SPEECH_VOICE_DEFAULTS.hudCustomSize),
});

export type SpeechSettings = z.infer<typeof speechSettingsSchema>;

export function sanitizeSpeechSettings(value: unknown): SpeechSettings {
  const source =
    value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : {};
  if (source.hudSizePreset === undefined) {
    const previousScale =
      typeof source.hudTextScale === 'number' ? source.hudTextScale : SPEECH_VOICE_DEFAULTS.hudTextScale;
    const previousWidth = source.hubDockWidth;
    const previousCustom =
      previousScale !== 1 ||
      source.hudCustomSize !== undefined ||
      (previousWidth !== undefined && previousWidth !== 'auto' && previousWidth !== 160);
    source.hudSizePreset = previousCustom ? 'custom' : 'comfort';
    if (previousCustom && source.hudCustomSize === undefined) {
      source.hudCustomSize = {
        faceWidth: HUD_SIZE_TOKENS.comfort.faceWidth,
        controlSize: HUD_SIZE_TOKENS.comfort.controlSize,
        textSize: Math.min(14, Math.max(11, Math.round(11 * previousScale * 2) / 2)),
      };
    }
    if (previousWidth === 30) {
      source.hubDockText = 'off';
    }
  }
  return speechSettingsSchema.parse(source);
}

const usageSettingsSchema = z
  .object({
    pricing: z
      .array(
        z
          .object({
            model: z.string().trim().max(200),
            provider: z.string().trim().max(200).optional().nullable(),
            match: z.enum(['exact', 'prefix']).optional(),
            inputMicrosPerMillion: z
              .number()
              .finite()
              .transform((value) => Math.max(0, Math.round(value))),
            outputMicrosPerMillion: z
              .number()
              .finite()
              .transform((value) => Math.max(0, Math.round(value))),
            metering: z.enum(['tokens', 'input_only', 'output_only']).optional(),
          })
          .catch({
            model: '',
            inputMicrosPerMillion: 0,
            outputMicrosPerMillion: 0,
          })
      )
      .transform((rows) => rows.filter((row) => row.model.length > 0).slice(0, 200)),
    budget: z
      .object({
        dailyMicros: z.number().int().nonnegative().nullable().catch(null),
        monthlyMicros: z.number().int().nonnegative().nullable().catch(null),
      })
      .catch({ dailyMicros: null, monthlyMicros: null }),
  })
  .catch({ pricing: [], budget: { dailyMicros: null, monthlyMicros: null } });

const appConfigEnvelopeSchema = z.object({
  schemaVersion: z.unknown(),
  theme: z.unknown(),
  language: z.unknown(),
  languageExplicit: z.unknown(),
  preferences: z.unknown(),
  window: z.unknown(),
  providers: z.unknown(),
  defaultProviderId: z.unknown(),
  defaultChatModelId: z.unknown(),
  taskAssignments: z.unknown(),
  taskFallbackAssignments: z.unknown(),
  conversation: z.unknown(),
  voice: z.unknown(),
  behavior: z.unknown(),
  hotkeys: z.unknown(),
  tools: z.unknown(),
  toolApps: z.unknown(),
  miniApps: z.unknown(),
  search: z.unknown(),
  memory: z.unknown(),
  translation: z.unknown(),
  decision: z.unknown(),
  commands: z.unknown(),
  personas: z
    .object({
      enabled: z.boolean().catch(true),
      defaultPersonaId: z.string().max(200).nullable().catch(null),
      mediaUploadEnabled: z.boolean().catch(true),
      localizeEnabled: z.boolean().catch(false),
    })
    .catch({ enabled: true, defaultPersonaId: null, mediaUploadEnabled: true, localizeEnabled: false }),
  updates: z.unknown(),
  usage: usageSettingsSchema,
  egress: z
    .object({ mode: z.enum(['off', 'local-network', 'strict-local']).catch('off') })
    .catch({ mode: 'off' }),
  onboarding: z
    .object({
      completed: z.boolean().catch(false),
      completedAt: z.string().max(40).nullable().catch(null),
      setupWizard: z
        .object({
          completedAt: z.string().max(40).nullable().catch(null),
          dismissedAt: z.string().max(40).nullable().catch(null),
          version: z.number().int().min(1).max(1000).catch(SETUP_WIZARD_VERSION),
        })
        .optional(),
    })
    .catch({ completed: false, completedAt: null, setupWizard: { ...DEFAULT_SETUP_WIZARD_STATE } }),
  clipboard: z
    .object({
      enabled: z.boolean().catch(false),
      paused: z.boolean().catch(false),
      retentionHours: z.number().int().min(1).max(168).catch(24),
      maxEntries: z.number().int().min(10).max(500).catch(200),
    })
    .catch({ enabled: false, paused: false, retentionHours: 24, maxEntries: 200 }),
});

export function stripUnknownConfigKeys(config: Partial<AppConfig>): Partial<AppConfig> {
  const stripped = stripUnknownKeys(DEFAULT_CONFIG, config) as Partial<AppConfig>;
  if (typeof config.taskAssignments === 'object' && config.taskAssignments !== null) {
    stripped.taskAssignments = config.taskAssignments;
  }
  if (typeof config.taskFallbackAssignments === 'object' && config.taskFallbackAssignments !== null) {
    stripped.taskFallbackAssignments = config.taskFallbackAssignments;
  }
  return stripped;
}

/** Strict save output: strip unknown keys, stamp the current schema version. */
export function sanitizeConfigForSave(config: AppConfig): AppConfig {
  const base = stripUnknownConfigKeys({ ...config, schemaVersion: CONFIG_SCHEMA_VERSION });
  const stripped = {
    ...base,
    language: normalizeLocale(base.language) ?? DEFAULT_LOCALE,
    languageExplicit: base.languageExplicit === true,
    voice: { ...DEFAULT_CONFIG.voice, ...base.voice, ...sanitizeSpeechSettings(base.voice) },
    ...(base.commands ? { commands: { ...base.commands, snippets: sanitizeSnippets(base.commands.snippets) } } : {}),
    schemaVersion: CONFIG_SCHEMA_VERSION,
  };
  return appConfigEnvelopeSchema.parse(stripped) as AppConfig;
}

export function mergeWithDefaults(rawConfig: Partial<AppConfig>): AppConfig {  // Deep merge for nested objects is important
  const config = stripUnknownConfigKeys(rawConfig);
  const window: WindowSettings = { ...DEFAULT_CONFIG.window, ...config.window };
  if (window.transparentSet !== true) {
    window.transparent = DEFAULT_CONFIG.window.transparent;
  }
  const toolApps: ToolAppsSettings = {
    masterEnabled: config.toolApps?.masterEnabled ?? DEFAULT_CONFIG.toolApps.masterEnabled,
    apps: config.toolApps?.apps ?? DEFAULT_CONFIG.toolApps.apps,
    toolBudget: config.toolApps?.toolBudget ?? DEFAULT_CONFIG.toolApps.toolBudget,
  };
  // Providers pass through as stored — no load-time compatibility shims
  // (owner ruling plan 26 §13.8: no users, no compat migrations).
  const providers =
    config.providers && config.providers.length > 0
      ? config.providers
      : DEFAULT_CONFIG.providers;
  const defaultProviderId = config.defaultProviderId !== undefined ? config.defaultProviderId : DEFAULT_CONFIG.defaultProviderId;
  const taskAssignments: TaskAssignmentMap = (() => {
    const merged = sanitizeTaskAssignments(config.taskAssignments);
    if (merged[AiTask.CHAT] === null) {
      merged[AiTask.CHAT] = config.defaultChatModelId ?? null;
    }
    return qualifyTaskAssignments(merged, providers);
  })();
  const personas: PersonaSettings = {
    enabled:
      typeof config.personas?.enabled === 'boolean'
        ? config.personas.enabled
        : DEFAULT_CONFIG.personas.enabled,
    defaultPersonaId:
      typeof config.personas?.defaultPersonaId === 'string' && config.personas.defaultPersonaId.trim()
        ? config.personas.defaultPersonaId
        : null,
    mediaUploadEnabled:
      typeof config.personas?.mediaUploadEnabled === 'boolean'
        ? config.personas.mediaUploadEnabled
        : DEFAULT_CONFIG.personas.mediaUploadEnabled,
    localizeEnabled:
      typeof config.personas?.localizeEnabled === 'boolean'
        ? config.personas.localizeEnabled
        : DEFAULT_CONFIG.personas.localizeEnabled,
  };
  const merged: AppConfig = {
    ...DEFAULT_CONFIG,
    ...config,
    schemaVersion: CONFIG_SCHEMA_VERSION,
    language: normalizeLocale(config.language) ?? DEFAULT_LOCALE,
    languageExplicit:
      config.languageExplicit === undefined ? isShippedLocale(config.language) : config.languageExplicit === true,
    usage: usageSettingsSchema.parse(config.usage),
    egress: appConfigEnvelopeSchema.shape.egress.parse(config.egress),
    clipboard: appConfigEnvelopeSchema.shape.clipboard.parse(config.clipboard),
    onboarding: (() => {
      const parsed = appConfigEnvelopeSchema.shape.onboarding.parse(config.onboarding);
      return {
        completed: parsed.completed,
        completedAt: parsed.completedAt,
        setupWizard: {
          ...DEFAULT_SETUP_WIZARD_STATE,
          ...(parsed.setupWizard ?? {}),
        },
      };
    })(),
    preferences: { ...DEFAULT_CONFIG.preferences, ...config.preferences },
    window,
    conversation: { ...DEFAULT_CONFIG.conversation, ...config.conversation },
    voice: { ...DEFAULT_CONFIG.voice, ...config.voice, ...sanitizeSpeechSettings(config.voice) },
    behavior: { ...DEFAULT_CONFIG.behavior, ...config.behavior },
    hotkeys: localizeHotkeys({ ...DEFAULT_CONFIG.hotkeys, ...config.hotkeys }),
    tools: {
      toolGrants: { ...DEFAULT_CONFIG.tools.toolGrants, ...config.tools?.toolGrants },
      disabledTools: config.tools?.disabledTools ?? DEFAULT_CONFIG.tools.disabledTools,
      grantedRoots: config.tools?.grantedRoots ?? DEFAULT_CONFIG.tools.grantedRoots,
      toolSettings: { ...DEFAULT_CONFIG.tools.toolSettings, ...config.tools?.toolSettings },
      classDefaults: { ...DEFAULT_CONFIG.tools.classDefaults, ...config.tools?.classDefaults },
      indexedRoots: config.tools?.indexedRoots ?? DEFAULT_CONFIG.tools.indexedRoots,
    },
    toolApps,
    miniApps: {
      masterEnabled: config.miniApps?.masterEnabled ?? DEFAULT_CONFIG.miniApps.masterEnabled,
      packs: sanitizeInstalledPacks(config.miniApps?.packs),
      removedBundled: Array.isArray(config.miniApps?.removedBundled)
        ? config.miniApps.removedBundled.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 100).slice(0, 50)
        : [],
      sources: sanitizeSources(config.miniApps?.sources),
      sourceInstalls: sanitizeSourceInstalls(config.miniApps?.sourceInstalls),
    },
    search: {
      providers: config.search?.providers ?? DEFAULT_CONFIG.search.providers,
    },
    memory: {
      smartMerge: config.memory?.smartMerge ?? DEFAULT_CONFIG.memory.smartMerge,
    },
    updates: {
      channel: config.updates?.channel ?? DEFAULT_CONFIG.updates.channel,
    },
    translation: mergeTranslation(config.translation),
    decision: mergeDecisionSettings(config.decision),
    commands: {
      enabled: config.commands?.enabled ?? DEFAULT_CONFIG.commands.enabled,
      custom: config.commands?.custom ?? DEFAULT_CONFIG.commands.custom,
      snippets: sanitizeSnippets(config.commands?.snippets),
      hidden: config.commands?.hidden ?? DEFAULT_CONFIG.commands.hidden,
      pins: config.commands?.pins ?? DEFAULT_CONFIG.commands.pins,
      extraAliases: { ...DEFAULT_CONFIG.commands.extraAliases, ...config.commands?.extraAliases },
      argDefaults: { ...DEFAULT_CONFIG.commands.argDefaults, ...config.commands?.argDefaults },
      commandHotkeys: { ...DEFAULT_CONFIG.commands.commandHotkeys, ...config.commands?.commandHotkeys },
      apps: { ...DEFAULT_CONFIG.commands.apps, ...config.commands?.apps },
      web: { ...DEFAULT_CONFIG.commands.web, ...config.commands?.web },
      history: { ...DEFAULT_CONFIG.commands.history, ...config.commands?.history },
      integrations: config.commands?.integrations ?? DEFAULT_CONFIG.commands.integrations,
      agentCallable: { ...DEFAULT_CONFIG.commands.agentCallable, ...config.commands?.agentCallable },
    },
    personas,
    providers,
    defaultProviderId,
    taskAssignments,
    taskFallbackAssignments: sanitizeTaskFallbacks(config.taskFallbackAssignments),
  };
  return withPersonaLocalizeAvailability(merged);
}

/**
 * Export configuration to JSON string
 */
export function exportConfigToJSON(config: AppConfig): string {
  return JSON.stringify(config, null, 2);
}

/**
 * Import configuration from JSON string
 */
export function importConfigFromJSON(jsonString: string): AppConfig | null {
  try {
    const parsed = JSON.parse(jsonString);
    if (validateConfig(parsed)) {
      return mergeWithDefaults(parsed);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Get configuration difference between two configs
 */
export function getConfigDiff(
  oldConfig: AppConfig, 
  newConfig: AppConfig
): Partial<AppConfig> {
  const diff: any = {};
  
  Object.keys(newConfig).forEach(key => {
    const oldValue = (oldConfig as any)[key];
    const newValue = (newConfig as any)[key];
    
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      diff[key] = newValue;
    }
  });
  
  return diff;
}

// =============================================================================
// TYPE GUARDS
// =============================================================================

/**
 * Check if object is valid AppConfig
 */
export function isValidAppConfig(obj: any): obj is AppConfig {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    typeof obj.theme === 'string' &&
    typeof obj.window === 'object' &&
    Array.isArray(obj.providers) &&
    (typeof obj.defaultProviderId === 'string' || obj.defaultProviderId === null) &&
    typeof obj.conversation === 'object' &&
    (obj.voice === undefined || typeof obj.voice === 'object') &&
    typeof obj.hotkeys === 'object' &&
    typeof obj.preferences === 'object' &&
    typeof obj.tools === 'object'
  );
}

// =============================================================================
// HELPER FUNCTIONS FOR SPECIFIC SETTINGS
// =============================================================================
export function createLLMProvider(overrides: Partial<LLMProvider>): LLMProvider {
    const id = overrides.id || uuidv4();
    return {
        ...defaultOpenAIProvider, // Start with a base default
        ...overrides,
        id: id, // Ensure id is always present
    };
}
/**
 * Create minimal API settings
 */
// export function createApiSettings(overrides: Partial<ApiSettings> = {}): ApiSettings {
//   return {
//     ...DEFAULT_CONFIG.api,
//     ...overrides
//   };
// }

/**
 * Create minimal window settings
 */
export function createWindowSettings(overrides: Partial<WindowSettings> = {}): WindowSettings {
  return {
    ...DEFAULT_CONFIG.window,
    ...overrides
  };
}

/**
 * Create minimal hotkey settings
 */
export function createHotkeySettings(overrides: Partial<HotkeySettings> = {}): HotkeySettings {
  return {
    ...DEFAULT_CONFIG.hotkeys,
    ...overrides
  };
}
