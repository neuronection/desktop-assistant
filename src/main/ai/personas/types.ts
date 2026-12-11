import type { PersonaScope, PersonaStatus, PersonaTemplateEngine } from '@shared/schema/vocab';
import type { TurnPersonaAttribution } from '@shared/schema/turnMetadata';

/**
 * Plan 87d T2: the desktop persona runtime contract.
 *
 * Resolution produces an immutable per-turn snapshot; composition only reads
 * that snapshot. The base prompt, provider prompt and app guidance stay
 * code/config-owned — a persona narrows tone/role/behavior and (optionally)
 * the native tool set, never the trust boundary or the model assignment.
 */

/** `config.personas` (T3 owns the persisted typed flag; T2 reads it defensively). */
export interface PersonaRuntimeConfig {
  enabled: boolean;
  defaultPersonaId: string | null;
}

/** Read the feature flag without requiring T3's AppConfig change to land first. */
export function readPersonaConfig(config: unknown): PersonaRuntimeConfig {
  if (config === null || typeof config !== 'object') {
    return { enabled: false, defaultPersonaId: null };
  }
  const raw = (config as { personas?: unknown }).personas;
  if (raw === null || typeof raw !== 'object') {
    return { enabled: false, defaultPersonaId: null };
  }
  const record = raw as { enabled?: unknown; defaultPersonaId?: unknown };
  return {
    enabled: record.enabled === true,
    defaultPersonaId:
      typeof record.defaultPersonaId === 'string' && record.defaultPersonaId.trim()
        ? record.defaultPersonaId
        : null,
  };
}

/** The desktop projection of the family render allowlist (§8). */
export const DESKTOP_PERSONA_VARIABLES = [
  'now',
  'today',
  'time',
  'timezone',
  'day_of_week',
  'locale',
  'ui_locale',
  'user.display_name',
  'user.first_name',
  'product.name',
  'product.version',
  'conversation.title',
  'response_language',
  'device.os',
  'workspace.name',
] as const;

export type PersonaToolMode = 'allow' | 'deny';

export interface PersonaToolRuleInput {
  toolKey: string;
  mode: PersonaToolMode;
}

/** Runtime projection of `NativeToolDefinition` metadata + policy entitlement. */
export interface PersonaToolCandidate {
  key: string;
  category: string;
  risk: string;
  internal: boolean;
  personaSelectable: boolean;
  alwaysOn: boolean;
  defaultEnabled: boolean;
}

export interface PersonaSkillDefaultInput {
  skillKey: string;
  activation: 'always' | 'off';
  priority: number;
  /** Populated when a stored activation is unsupported in v1. */
  unsupportedReason?: 'activation_unsupported';
}

export interface PersonaFallback {
  from: string;
  to: string;
  reason: 'version_unavailable' | 'render_failed' | 'base_prompt';
}

/** Frozen per-turn persona state; nothing here is re-read mid-turn. */
export interface PersonaTurnSnapshot {
  personaId: string;
  personaKey: string;
  personaName: string;
  description: string;
  scope: PersonaScope;
  status: PersonaStatus;
  versionId: string;
  version: number;
  /** Locale whose display text/language notes resolved (selection or fallback). */
  locale: string;
  defaultLocale: string;
  templateEngine: PersonaTemplateEngine;
  /** Rendered overlay; null means the code base prompt (same persona, no overlay). */
  overlay: string | null;
  responseLanguage: string;
  languageNotes: string;
  contentHash: string;
  /** Stable compile-cache key: version + locale + template content hash. */
  cacheKey: string;
  variableSnapshot: Record<string, unknown>;
  toolRules: PersonaToolRuleInput[];
  alwaysSkillKeys: string[];
  skillDefaults: PersonaSkillDefaultInput[];
  fallback: PersonaFallback | null;
}

/** The conversation facts resolution needs; the service does not read turn state. */
export interface PersonaConversationRef {
  id: string;
  title: string;
  personaId: string | null;
  personaLocale: string | null;
  /** Free-text instructions, used only to keep the old prompt path in charge. */
  freeTextPrompt?: string | null;
}

export interface PersonaResolveContext {
  uiLocale?: string | null;
  locale?: string | null;
  userDisplayName?: string | null;
  productName?: string | null;
  productVersion?: string | null;
  deviceOs?: string | null;
  workspaceName?: string | null;
  timezone?: string | null;
}

export interface PersonaResolveInput {
  conversation: PersonaConversationRef;
  config: unknown;
  now?: Date;
  context?: PersonaResolveContext;
}

/** Regenerate keeps the target turn's persona version (A23). */
export interface PersonaResolveOverride {
  personaId: string;
  versionId?: string | null;
  locale?: string | null;
}

export interface PersonaResolveOverrideInput extends PersonaResolveInput {
  override: PersonaResolveOverride;
}

export interface PersonaTurnResolution {
  snapshot: PersonaTurnSnapshot;
  boundToolKeys: ReadonlySet<string> | null;
  /** Every native tool key that could have bound (for subset honesty). */
  nativeToolKeys: ReadonlySet<string>;
  attribution: TurnPersonaAttribution;
}

/** Thrown when a conversation pin points at a deleted/unknown persona. */
export class PersonaUnavailableError extends Error {
  constructor(readonly personaId: string) {
    super('This persona is no longer available. Choose another persona to continue.');
    this.name = 'PersonaUnavailableError';
  }
}
