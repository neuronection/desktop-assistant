import type { Persona, PrismaClient } from 'generated/prisma/client';
import { renderPersonaSafe, type RenderOutcome } from './render';
import {
  buildPersonaVariables,
  loadLatestPublishedVersion,
  loadVersionById,
  mapSkillDefaults,
  mapToolRules,
  personaStatusAllowsDefault,
  personaStatusAllowsPinned,
  selectLocale,
  type VersionBundle,
} from './resolve';
import {
  DESKTOP_PERSONA_VARIABLES,
  PersonaUnavailableError,
  type PersonaFallback,
  type PersonaResolveInput,
  type PersonaResolveOverrideInput,
  type PersonaTurnSnapshot,
} from './types';
import { recordPersonaEvent } from '@main/ai/audit';
import type { AppConfig } from '@shared/config/AppConfig';
import type { PersonaScope, PersonaStatus, PersonaTemplateEngine } from '@shared/schema/vocab';

/**
 * Plan 87d §6.1 — resolve once per turn and freeze.
 *
 * Order: pinned conversation persona → user default row → config default →
 * built-in default. The resolver never composes; it returns the immutable
 * snapshot the one composer and the tool resolver consume. The existing
 * free-text prompt stays in charge when the flag is off or the conversation
 * pins no persona and still has free text.
 */

function uiLocaleOf(config: AppConfig): string {
  const language = config.language;
  return typeof language === 'string' && language.trim() ? language : 'en';
}

/**
 * Adapt the stored version (camelCase + JSON text) to the vendor renderer's
 * snake_case contract. The engine is server-assigned: the desktop build only
 * accepts `restricted`; `jinja_sandboxed` is refused before render.
 */
export function renderPersonaVersionSafe(
  version: { promptTemplate: string; variablesSchema: unknown; templateEngine: string },
  context: Record<string, unknown>
): RenderOutcome {
  if (version.templateEngine !== 'restricted') {
    return {
      ok: false,
      output: null,
      error: {
        code: 'engine_unavailable',
        message: 'the desktop renderer only accepts the server-assigned restricted engine',
      },
    };
  }
  const schema =
    version.variablesSchema !== null &&
    typeof version.variablesSchema === 'object' &&
    !Array.isArray(version.variablesSchema)
      ? (version.variablesSchema as Record<string, { required?: boolean }>)
      : {};
  return renderPersonaSafe(
    { prompt_template: version.promptTemplate, variables_schema: schema },
    context,
    [...DESKTOP_PERSONA_VARIABLES]
  );
}

async function loadPersona(prisma: PrismaClient, personaId: string): Promise<Persona | null> {
  return prisma.persona.findUnique({ where: { id: personaId } });
}

async function defaultPersonaIds(prisma: PrismaClient, configDefault: string | null): Promise<string[]> {
  const [userDefault, builtInDefault] = await Promise.all([
    prisma.personaDefault.findFirst({ where: { scope: 'user' } }),
    prisma.personaDefault.findFirst({ where: { scope: 'built-in' } }),
  ]);
  const ids: string[] = [];
  const add = (id: string | null | undefined): void => {
    if (id && !ids.includes(id)) {
      ids.push(id);
    }
  };
  add(userDefault?.personaId);
  add(configDefault);
  add(builtInDefault?.personaId);
  return ids;
}

async function resolveDefaultPersona(
  prisma: PrismaClient,
  configDefault: string | null
): Promise<Persona | null> {
  for (const personaId of await defaultPersonaIds(prisma, configDefault)) {
    const persona = await loadPersona(prisma, personaId);
    if (persona && personaStatusAllowsDefault(persona)) {
      return persona;
    }
  }
  return null;
}

function emptySnapshot(
  persona: Persona,
  locale: string,
  fallback: PersonaFallback
): PersonaTurnSnapshot {
  return {
    personaId: persona.id,
    personaKey: persona.key,
    personaName: persona.name,
    description: persona.description,
    scope: persona.scope as PersonaScope,
    status: persona.status as PersonaStatus,
    versionId: persona.currentVersionId ?? '',
    version: 0,
    locale,
    defaultLocale: 'en',
    templateEngine: 'restricted',
    overlay: null,
    responseLanguage: 'auto',
    languageNotes: '',
    contentHash: '',
    cacheKey: `${persona.currentVersionId ?? 'missing'}:${locale}:`,
    variableSnapshot: {},
    toolRules: [],
    alwaysSkillKeys: [],
    skillDefaults: [],
    fallback,
  };
}

function chooseVersionBundle(
  persona: Persona,
  current: VersionBundle | null,
  latest: VersionBundle | null
): { bundle: VersionBundle | null; fallback: PersonaFallback | null } {
  if (current && current.version.personaId === persona.id && current.version.publishedAt !== null) {
    return { bundle: current, fallback: null };
  }
  if (latest) {
    return {
      bundle: latest,
      fallback: {
        from: current?.version.id ?? persona.currentVersionId ?? 'unavailable',
        to: latest.version.id,
        reason: 'version_unavailable',
      },
    };
  }
  return { bundle: null, fallback: null };
}

function snapshotFromBundle(
  persona: Persona,
  bundle: VersionBundle,
  input: PersonaResolveInput,
  now: Date,
  requestedLocale: string | null | undefined,
  fallback: PersonaFallback | null
): PersonaTurnSnapshot {
  const selected = selectLocale(bundle, requestedLocale);
  const responseLanguage = bundle.version.responseLanguage || 'auto';
  const skills = mapSkillDefaults(bundle);
  const variables = buildPersonaVariables({
    now,
    conversationTitle: input.conversation.title,
    locale: selected.locale,
    uiLocale: uiLocaleOf(input.config),
    responseLanguage,
    context: input.context,
  });
  // Imported read-only provenance rows hold raw pre-persona instructions, not
  // restricted templates: render them literally so `{{unknown}}`, `{%`, `{#`
  // or >8 KiB prompts remain readable instead of falling back to the base
  // prompt. Authored rows keep the restricted renderer.
  const rendered = persona.importedFromConversationId
    ? { ok: true as const, output: bundle.version.promptTemplate }
    : renderPersonaVersionSafe(
        {
          promptTemplate: bundle.version.promptTemplate,
          variablesSchema: bundle.version.variablesSchema,
          templateEngine: bundle.version.templateEngine,
        },
        variables
      );
  const overlay = rendered.ok ? rendered.output : null;
  const renderFallback: PersonaFallback | null = rendered.ok
    ? fallback
    : { from: bundle.version.id, to: 'base', reason: 'render_failed' };
  if (rendered.ok) {
    recordPersonaEvent({
      type: 'selection',
      personaId: persona.id,
      versionId: bundle.version.id,
      locale: selected.locale,
      promptHash: bundle.version.contentHash,
    });
  } else {
    recordPersonaEvent({
      type: 'fallback',
      personaId: persona.id,
      from: renderFallback?.from ?? bundle.version.id,
      to: 'base',
      reason: 'render_failed',
    });
  }
  return {
    personaId: persona.id,
    personaKey: persona.key,
    personaName: selected.row?.name ?? persona.name,
    description: selected.row?.description ?? persona.description,
    scope: persona.scope as PersonaScope,
    status: persona.status as PersonaStatus,
    versionId: bundle.version.id,
    version: bundle.version.version,
    locale: selected.locale,
    defaultLocale: bundle.version.defaultLocale,
    templateEngine: bundle.version.templateEngine as PersonaTemplateEngine,
    overlay,
    responseLanguage,
    languageNotes: selected.row?.languageNotes || bundle.version.languageNotes,
    contentHash: bundle.version.contentHash,
    cacheKey: `${bundle.version.id}:${selected.locale}:${bundle.version.contentHash}`,
    variableSnapshot: variables,
    toolRules: mapToolRules(bundle),
    alwaysSkillKeys: skills.always,
    skillDefaults: skills.defaults,
    fallback: renderFallback,
  };
}

async function snapshotForPersona(
  prisma: PrismaClient,
  persona: Persona,
  input: PersonaResolveInput,
  now: Date,
  requestedLocale: string | null | undefined,
  overrideVersionId?: string | null
): Promise<PersonaTurnSnapshot> {
  const [current, latest] = await Promise.all([
    overrideVersionId
      ? loadVersionById(prisma, overrideVersionId)
      : persona.currentVersionId
        ? loadVersionById(prisma, persona.currentVersionId)
        : Promise.resolve(null),
    loadLatestPublishedVersion(prisma, persona.id),
  ]);
  const chosen = chooseVersionBundle(persona, current, latest);
  if (!chosen.bundle) {
    return emptySnapshot(persona, requestedLocale || 'en', {
      from: persona.currentVersionId ?? 'missing',
      to: 'base',
      reason: 'base_prompt',
    });
  }

  const snapshot = snapshotFromBundle(
    persona,
    chosen.bundle,
    input,
    now,
    requestedLocale,
    chosen.fallback
  );
  if (snapshot.overlay !== null) {
    return snapshot;
  }

  // Render failed on the pinned/latest version: fall back to this same
  // persona's previous published version (last-good), never another persona.
  const previous = await loadLatestPublishedVersion(prisma, persona.id, {
    beforeVersion: chosen.bundle.version.version,
  });
  if (!previous) {
    recordPersonaEvent({
      type: 'fallback',
      personaId: persona.id,
      from: chosen.bundle.version.id,
      to: 'base',
      reason: 'render_failed',
    });
    return snapshot;
  }
  const fallback: PersonaFallback = {
    from: chosen.bundle.version.id,
    to: previous.version.id,
    reason: 'render_failed',
  };
  recordPersonaEvent({
    type: 'fallback',
    personaId: persona.id,
    from: fallback.from,
    to: fallback.to,
    reason: 'render_failed',
  });
  return snapshotFromBundle(persona, previous, input, now, requestedLocale, fallback);
}

/** Resolve a conversation's persona (null = persona off / old prompt path). */
export async function resolvePersonaForTurn(
  prisma: PrismaClient,
  input: PersonaResolveInput
): Promise<PersonaTurnSnapshot | null> {
  const personaSettings = input.config.personas;
  if (personaSettings?.enabled !== true) {
    return null;
  }
  const configDefault = personaSettings.defaultPersonaId?.trim() || null;
  const now = input.now ?? new Date();
  const pinned = input.conversation.personaId;
  if (!pinned) {
    if (input.conversation.freeTextPrompt?.trim()) {
      return null;
    }
    const persona = await resolveDefaultPersona(prisma, configDefault);
    if (!persona) {
      return null;
    }
    const requested =
      input.conversation.personaLocale ??
      input.context?.locale ??
      input.context?.uiLocale ??
      uiLocaleOf(input.config);
    return snapshotForPersona(prisma, persona, input, now, requested);
  }

  const persona = await loadPersona(prisma, pinned);
  if (!persona || !personaStatusAllowsPinned(persona)) {
    recordPersonaEvent({ type: 'denial', personaId: pinned, reason: 'not_found' });
    throw new PersonaUnavailableError(pinned);
  }
  const requested =
    input.conversation.personaLocale ??
    input.context?.locale ??
    input.context?.uiLocale ??
    uiLocaleOf(input.config);
  return snapshotForPersona(prisma, persona, input, now, requested);
}

/** Regenerate keeps the target turn's persona id/version (§6.5, A23). */
export async function resolvePersonaOverride(
  prisma: PrismaClient,
  input: PersonaResolveOverrideInput
): Promise<PersonaTurnSnapshot> {
  const now = input.now ?? new Date();
  const persona = await loadPersona(prisma, input.override.personaId);
  if (!persona) {
    recordPersonaEvent({ type: 'denial', personaId: input.override.personaId, reason: 'not_found' });
    throw new PersonaUnavailableError(input.override.personaId);
  }
  return snapshotForPersona(
    prisma,
    persona,
    input,
    now,
    input.override.locale ?? input.conversation.personaLocale,
    input.override.versionId
  );
}
