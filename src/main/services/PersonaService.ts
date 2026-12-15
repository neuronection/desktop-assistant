import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type Persona, type PrismaClient } from 'generated/prisma/client';
import { seedBuiltIns, normalizePersonaName, personaContentHash } from '@main/ai/personas/seed';
import { recordPersonaEvent } from '@main/ai/audit';
import {
  resolvePersonaForTurn,
  resolvePersonaOverride,
} from '@main/ai/personas/service';
import {
  DESKTOP_PERSONA_VARIABLES,
  type PersonaResolveInput,
  type PersonaResolveOverrideInput,
  type PersonaSkillDefaultInput,
  type PersonaToolCandidate,
  type PersonaToolRuleInput,
  type PersonaTurnSnapshot,
} from '@main/ai/personas/types';
import type { AppConfig } from '@shared/config/AppConfig';
import {
  PERSONA_DEFAULT_ACCENT,
  PERSONA_DEFAULT_ICON,
  PERSONA_MEDIA_PATH_RE,
  isPersonaAccentToken,
  isPersonaIconToken,
  isPersonaMediaAssetId,
  normalizePersonaAccentToken,
  normalizePersonaIconToken,
  personaMediaUrl,
} from '@shared/personas';
import {
  MAX_AVATAR_DECODED_BYTES,
  MAX_PERSONA_MEDIA_DECODED_BYTES,
  MAX_TAG_IMAGE_DECODED_BYTES,
  normalizePersonaImageDataUrl,
} from './personaMedia';
import type { PersonaMediaService } from './PersonaMediaService';
import type { ContractPersonaMedia } from '@shared/personas';
import type {
  PersonaAvatar,
  PersonaBootstrapView,
  PersonaCreateInput,
  PersonaDefaultResult,
  PersonaDetailView,
  PersonaErrorCode,
  PersonaLocaleInput,
  PersonaLocaleView,
  PersonaOperationResult,
  PersonaTag,
  PersonaToolCatalogEntry,
  PersonaUpdateInput,
  PersonaView,
} from '@shared/types';

/**
 * Plan 87d persona service.
 *
 * T1 owns the boot seed. T2 adds the one resolution entry point the turn
 * manager calls once per turn. T3 adds the typed settings API and feature
 * flag read.
 *
 * Every write here is local and single-user. Built-in rows and imported
 * provenance rows are read-only; user rows are immutable-by-version. No
 * prompt text is ever logged.
 */

const MAX_NAME = 40;
const MAX_DESCRIPTION = 120;
const MAX_LANGUAGE_NOTES = 500;
const MAX_PROMPT_BYTES = 8 * 1024;
const MAX_TOOL_RULES = 200;
const MAX_SKILL_DEFAULTS = 20;
const MAX_TAGS = 8;
const MAX_TAG_LABEL = 32;
const MAX_TAG_ICON = 16;
const USER_OWNER = 'local';

function decodeDataUrlBytes(value: unknown): number {
  if (typeof value !== 'string') {
    return 0;
  }
  const comma = value.indexOf(',');
  if (comma < 0) {
    return 0;
  }
  const payload = value.slice(comma + 1);
  if (payload.length % 4 !== 0) {
    return 0;
  }
  return Buffer.from(payload, 'base64').length;
}

function foldTagLabel(label: string): string {
  return label.normalize('NFKC').toLowerCase().replace(/ß/g, 'ss');
}

function storedAvatar(value: unknown): PersonaAvatar | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const avatar: PersonaAvatar = {};
  if (typeof record.dataUrl === 'string' && record.dataUrl) {
    avatar.dataUrl = record.dataUrl;
  }
  if (typeof record.assetId === 'string' && record.assetId) {
    avatar.assetId = record.assetId;
  }
  if (avatar.assetId && typeof record.url === 'string' && PERSONA_MEDIA_PATH_RE.test(record.url)) {
    avatar.url = record.url;
  }
  return avatar.dataUrl || avatar.assetId ? avatar : null;
}

function viewAvatar(avatar: PersonaAvatar | null): PersonaAvatar | null {
  if (!avatar) {
    return null;
  }
  if (!avatar.assetId || !isPersonaMediaAssetId(avatar.assetId)) {
    return avatar;
  }
  return {
    ...avatar,
    mediaUrl: personaMediaUrl(avatar.assetId),
    thumbUrl: personaMediaUrl(avatar.assetId, true),
  };
}

function storedTags(value: unknown): PersonaTag[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const tags: PersonaTag[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.label !== 'string' || !record.label) {
      continue;
    }
    const tag: PersonaTag = { label: record.label };
    if (typeof record.icon === 'string' && record.icon) {
      tag.icon = record.icon;
    }
    if (typeof record.imageUrl === 'string' && record.imageUrl) {
      tag.imageUrl = record.imageUrl;
    }
    if (typeof record.assetId === 'string' && record.assetId) {
      tag.assetId = record.assetId;
    }
    if (tag.assetId && typeof record.url === 'string' && PERSONA_MEDIA_PATH_RE.test(record.url)) {
      tag.url = record.url;
    }
    tags.push(tag);
  }
  return tags;
}

function viewTags(tags: PersonaTag[]): PersonaTag[] {
  return tags.map((tag) => {
    if (!tag.assetId || !isPersonaMediaAssetId(tag.assetId)) {
      return tag;
    }
    return {
      ...tag,
      mediaUrl: personaMediaUrl(tag.assetId),
      thumbUrl: personaMediaUrl(tag.assetId, true),
    };
  });
}

/** Canonical locale set the desktop ships (plan 87d D2). */
export const PERSONA_LOCALES = ['en', 'el', 'es', 'de', 'fr', 'zh-Hans'] as const;
export type PersonaLocaleCode = (typeof PERSONA_LOCALES)[number];

const CANONICAL_LOCALE_BY_LOWER = new Map(
  PERSONA_LOCALES.map((locale) => [locale.toLowerCase(), locale])
);

const BCP47_LOCALE_RE = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/i;

/** Canonical shipped locale code for an input value, or null when unsupported. */
function canonicalPersonaLocale(value: unknown): PersonaLocaleCode | null {
  if (typeof value !== 'string') {
    return null;
  }
  const raw = value.trim();
  if (!raw || !BCP47_LOCALE_RE.test(raw)) {
    return null;
  }
  return CANONICAL_LOCALE_BY_LOWER.get(raw.toLowerCase()) ?? null;
}

interface NormalizedLocale {
  locale: PersonaLocaleCode;
  name: string;
  description: string;
  languageNotes: string;
  contentHash: string;
  source: 'authored' | 'machine';
  sourceHash: string;
  reviewedBy: string | null;
  reviewedAt: Date | null;
}

interface ExistingLocaleRow {
  locale: string;
  name: string;
  description: string;
  languageNotes: string;
  contentHash: string;
  source: string;
  sourceHash: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
}

export function personaLocaleContentHash(
  locale: string,
  name: string,
  description: string,
  languageNotes: string
): string {
  return createHash('sha256')
    .update(`${locale}:${name}:${description}:${languageNotes}`, 'utf8')
    .digest('hex');
}

interface LocaleSourceBase {
  defaultLocale: string;
  name: string;
  description: string;
  languageNotes: string;
}

interface LocaleContentRow {
  locale: string;
  name: string;
  description: string;
  languageNotes: string;
}

/**
 * The source locale is `defaultLocale`'s localized row when present, else the
 * persona's source fields. This hash is what machine rows carry in `sourceHash`
 * (and what a stale/needs-review comparison checks).
 */
function localeSourceHash(base: LocaleSourceBase, rows: readonly LocaleContentRow[]): string {
  const sourceRow = rows.find((row) => row.locale === base.defaultLocale);
  return personaLocaleContentHash(
    base.defaultLocale,
    sourceRow?.name ?? base.name,
    sourceRow?.description ?? base.description,
    sourceRow?.languageNotes ?? base.languageNotes
  );
}

type VersionWithChildren = Prisma.PersonaVersionGetPayload<{
  include: { locales: true; toolRules: true; skillDefaults: true };
}>;

type PersonaWithVersions = Prisma.PersonaGetPayload<{ include: { versions: true } }>;

type PersonaDetailRow = Prisma.PersonaGetPayload<{
  include: {
    versions: { include: { locales: true; toolRules: true; skillDefaults: true } };
  };
}>;

const DETAIL_INCLUDE = {
  versions: {
    orderBy: { version: 'desc' },
    include: { locales: true, toolRules: true, skillDefaults: true },
  },
} as const;

export interface PersonaServiceOptions {
  /** Native tool catalog + entitlement for save-time narrowing validation. */
  toolCatalog?: () => PersonaToolCandidate[];
  isEntitled?: (key: string) => boolean;
  /** D2: grant/risk-aware bind predicate; missing means "granted". */
  isGranted?: (key: string, risk: string) => boolean;
  /** Injectable clock; the production callers use `new Date()`. */
  now?: () => Date;
  /** Plan 253 local content-addressed media store (absent = data URLs only). */
  media?: PersonaMediaService;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function trimText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function responseLanguageOf(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? text.slice(0, 35) : 'auto';
}

function activationOf(value: unknown): 'always' | 'off' {
  return value === 'always' ? 'always' : 'off';
}

const TEMPLATE_TOKEN_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*\}\}/g;

/**
 * The pack schema is the source of the allowed set. Every token used in the
 * template must be declared (or is inferred as non-required) and must exist in
 * the desktop code allowlist; anything else is a typed `unknown_variable`.
 */
function normalizeVariablesSchema(
  declared: Record<string, { required?: boolean }> | undefined,
  prompt: string
): { ok: true; schema: Record<string, { required?: boolean }> } | { ok: false; key: string } {
  const allow = new Set<string>(DESKTOP_PERSONA_VARIABLES);
  const schema: Record<string, { required?: boolean }> = {};
  for (const [key, value] of Object.entries(declared ?? {})) {
    if (!allow.has(key)) {
      return { ok: false, key };
    }
    schema[key] = { ...(value?.required === true ? { required: true } : {}) };
  }
  for (const match of prompt.matchAll(TEMPLATE_TOKEN_RE)) {
    const key = match[1];
    if (!allow.has(key)) {
      return { ok: false, key };
    }
    schema[key] ??= {};
  }
  return { ok: true, schema };
}

export class PersonaService {
  constructor(
    private readonly getClient: () => PrismaClient,
    private readonly options: PersonaServiceOptions = {}
  ) {}

  // ---------------------------------------------------------------------------
  // Boot / turn seam (T1/T2)
  // ---------------------------------------------------------------------------

  /** Idempotent by `seedKey`; never updates an existing row. */
  async seedBuiltIns(): Promise<number> {
    return seedBuiltIns(this.getClient());
  }

  /**
   * `null` means "persona off or old prompt path": the caller keeps reading
   * `metadata.systemPrompt` exactly as before (flag-off byte identity).
   */
  async resolveForTurn(input: PersonaResolveInput): Promise<PersonaTurnSnapshot | null> {
    return resolvePersonaForTurn(this.getClient(), input);
  }

  /** Regenerate/approval resume keeps the original persona version. */
  async resolveOverride(input: PersonaResolveOverrideInput): Promise<PersonaTurnSnapshot> {
    return resolvePersonaOverride(this.getClient(), input);
  }

  // ---------------------------------------------------------------------------
  // Typed settings API (T3)
  // ---------------------------------------------------------------------------

  async list(configDefaultPersonaId: string | null = null): Promise<PersonaView[]> {
    const prisma = this.getClient();
    const [rows, defaults] = await Promise.all([
      prisma.persona.findMany({
        where: this.ownerScopeWhere({ deletedAt: null }),
        include: {
          versions: { orderBy: { version: 'desc' }, include: { locales: true } },
        },
        orderBy: [{ scope: 'asc' }, { nameNormalized: 'asc' }],
      }),
      prisma.personaDefault.findMany({
        where: { OR: [{ scope: 'built-in' }, { scope: 'user', ownerId: USER_OWNER }] },
      }),
    ]);
    const defaultIds = this.defaultIds(defaults, configDefaultPersonaId);
    const defaultId = this.effectiveDefaultId(defaultIds);
    return rows.map((row) => this.mapView(row, row.versions, defaultId));
  }

  async get(
    id: string,
    configDefaultPersonaId: string | null = null
  ): Promise<PersonaOperationResult<PersonaDetailView>> {
    const prisma = this.getClient();
    const [row, defaults] = await Promise.all([
      prisma.persona.findFirst({ where: this.ownerScopeWhere({ id, deletedAt: null }), include: DETAIL_INCLUDE }),
      prisma.personaDefault.findMany({
        where: { OR: [{ scope: 'built-in' }, { scope: 'user', ownerId: USER_OWNER }] },
      }),
    ]);
    if (!row) {
      return { ok: false, error: 'not_found' };
    }
    const defaultId = this.effectiveDefaultId(this.defaultIds(defaults, configDefaultPersonaId));
    return { ok: true, persona: this.mapDetail(row, defaultId) };
  }

  async create(input: PersonaCreateInput): Promise<PersonaOperationResult<PersonaDetailView>> {
    const validation = this.validateInput(input, { requirePrompt: true });
    if (!validation.ok) {
      return validation;
    }
    const name = normalizeName(input.name);
    const normalized = normalizePersonaName(name);
    const prompt = input.promptTemplate;
    const defaultLocale =
      input.defaultLocale === undefined ? 'en' : canonicalPersonaLocale(input.defaultLocale);
    if (!defaultLocale) {
      return {
        ok: false,
        error: 'invalid_locale',
        key: typeof input.defaultLocale === 'string' ? input.defaultLocale : '',
      };
    }
    const variables = normalizeVariablesSchema(input.variablesSchema, prompt);
    if (!variables.ok) {
      return { ok: false, error: 'invalid_input', reason: 'unknown_variable', key: variables.key };
    }
    const toolRules = this.resolveToolRules(input.toolRules);
    if (!toolRules.ok) {
      return toolRules;
    }
    const skills = this.resolveSkillDefaults(input.skillDefaults);
    if (!skills.ok) {
      return skills;
    }
    const locales = this.resolveLocaleInputs(input.locales, {
      defaultLocale,
      name,
      description: trimText(input.description, MAX_DESCRIPTION),
      languageNotes: trimText(input.languageNotes, MAX_LANGUAGE_NOTES),
    });
    if (!locales.ok) {
      return locales;
    }
    const media = await this.resolveMediaInput(input);
    if (!media.ok) {
      return media;
    }
    const avatar = media.avatar ?? null;
    const tags = media.tags ?? [];
    const icon = input.icon === undefined ? PERSONA_DEFAULT_ICON : input.icon;
    const accent = input.accent === undefined ? PERSONA_DEFAULT_ACCENT : input.accent;

    const prisma = this.getClient();
    if (await this.nameTaken(prisma, normalized)) {
      return { ok: false, error: 'duplicate_name' };
    }
    const now = this.options.now?.() ?? new Date();
    try {
      const id = await prisma.$transaction(async (tx) => {
        const persona = await tx.persona.create({
          data: {
            key: this.newUserKey(name),
            seedKey: null,
            scope: 'user',
            ownerId: USER_OWNER,
            name,
            nameNormalized: normalized,
            description: trimText(input.description, MAX_DESCRIPTION),
            icon,
            accent,
            avatar: avatar ? (avatar as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
            tags: tags as unknown as Prisma.InputJsonValue,
            status: 'published',
            copyable: true,
            createdAt: now,
            updatedAt: now,
          },
        });
        const version = await tx.personaVersion.create({
          data: {
            personaId: persona.id,
            version: 1,
            defaultLocale,
            promptTemplate: prompt,
            templateEngine: 'restricted',
            variablesSchema: variables.schema,
            responseLanguage: responseLanguageOf(input.responseLanguage),
            languageNotes: trimText(input.languageNotes, MAX_LANGUAGE_NOTES),
            generationConfig: {},
            contentHash: personaContentHash(prompt),
            publishedAt: now,
            createdAt: now,
            ...(locales.rows.length
              ? {
                  locales: {
                    create: locales.rows.map((locale) => ({
                      locale: locale.locale,
                      revision: 1,
                      name: locale.name,
                      description: locale.description,
                      languageNotes: locale.languageNotes,
                      status: 'published',
                      source: locale.source,
                      sourceHash: locale.sourceHash,
                      contentHash: locale.contentHash,
                    })),
                  },
                }
              : {}),
            ...(toolRules.rules.length
              ? {
                  toolRules: {
                    create: toolRules.rules.map((rule) => ({
                      toolKey: rule.toolKey,
                      mode: rule.mode,
                    })),
                  },
                }
              : {}),
            ...(skills.skills.length
              ? {
                  skillDefaults: {
                    create: skills.skills.map((skill) => ({
                      skillKey: skill.skillKey,
                      activation: skill.activation,
                      priority: skill.priority,
                      variables: {},
                    })),
                  },
                }
              : {}),
          },
        });
        await tx.persona.update({
          where: { id: persona.id },
          data: { currentVersionId: version.id },
        });
        return persona.id;
      });
      await this.reclaimMedia();
      return this.get(id);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, error: 'duplicate_name' };
      }
      throw error;
    }
  }

  async update(
    id: string,
    input: PersonaUpdateInput
  ): Promise<PersonaOperationResult<PersonaDetailView>> {
    const prisma = this.getClient();
    const row = await prisma.persona.findFirst({ where: this.ownerScopeWhere({ id, deletedAt: null }), include: DETAIL_INCLUDE });
    if (!row) {
      return { ok: false, error: 'not_found' };
    }
    if (row.scope === 'built-in' || row.importedFromConversationId) {
      return { ok: false, error: 'read_only' };
    }
    const validation = this.validateInput(input, { requirePrompt: false });
    if (!validation.ok) {
      return validation;
    }
    const media = await this.resolveMediaInput(input, { avatar: row.avatar, tags: row.tags });
    if (!media.ok) {
      return media;
    }

    const current = this.currentVersion(row);
    const prompt = input.promptTemplate ?? current?.promptTemplate ?? '';
    if (byteLength(prompt) > MAX_PROMPT_BYTES) {
      return { ok: false, error: 'invalid_input', reason: 'template_too_large' };
    }
    const variables = normalizeVariablesSchema(
      input.variablesSchema ??
        (current?.variablesSchema as Record<string, { required?: boolean }> | undefined),
      prompt
    );
    if (!variables.ok) {
      return { ok: false, error: 'invalid_input', reason: 'unknown_variable', key: variables.key };
    }
    const name = input.name === undefined ? row.name : normalizeName(input.name);
    const normalized = normalizePersonaName(name);
    if (normalized !== row.nameNormalized && (await this.nameTaken(prisma, normalized, row.id))) {
      return { ok: false, error: 'duplicate_name' };
    }
    const description =
      input.description === undefined
        ? row.description
        : trimText(input.description, MAX_DESCRIPTION);
    const languageNotes =
      input.languageNotes === undefined
        ? current?.languageNotes ?? ''
        : trimText(input.languageNotes, MAX_LANGUAGE_NOTES);
    const currentRules = current?.toolRules
      .filter((rule) => rule.mode === 'allow' || rule.mode === 'deny')
      .map((rule) => ({
        toolKey: rule.toolKey,
        mode: rule.mode === 'deny' ? ('deny' as const) : ('allow' as const),
      }));
    const toolRules = this.resolveToolRules(input.toolRules ?? currentRules);
    if (!toolRules.ok) {
      return toolRules;
    }
    const currentSkills = current?.skillDefaults.map((skill) => ({
      skillKey: skill.skillKey,
      activation: activationOf(skill.activation),
      priority: skill.priority,
    }));
    const skills = this.resolveSkillDefaults(input.skillDefaults ?? currentSkills);
    if (!skills.ok) {
      return skills;
    }
    // `undefined` keeps the current rows; an array replaces the set, so an
    // empty row (or []) clears that locale on the new version.
    const defaultLocale =
      input.defaultLocale === undefined
        ? current?.defaultLocale ?? 'en'
        : canonicalPersonaLocale(input.defaultLocale);
    if (!defaultLocale) {
      return {
        ok: false,
        error: 'invalid_locale',
        key: typeof input.defaultLocale === 'string' ? input.defaultLocale : '',
      };
    }
    const localeSourceBase: LocaleSourceBase = {
      defaultLocale,
      name,
      description,
      languageNotes,
    };
    let nextLocales: NormalizedLocale[] | null = null;
    if (input.locales !== undefined) {
      const resolved = this.resolveLocaleInputs(
        input.locales,
        localeSourceBase,
        current?.locales ?? []
      );
      if (!resolved.ok) {
        return resolved;
      }
      nextLocales = resolved.rows;
    }
    const nextSourceHash = current
      ? localeSourceHash(localeSourceBase, current.locales)
      : null;
    const icon = input.icon === undefined ? normalizePersonaIconToken(row.icon) : input.icon;
    const accent = input.accent === undefined ? normalizePersonaAccentToken(row.accent) : input.accent;

    const now = this.options.now?.() ?? new Date();
    const nextVersion = (current?.version ?? 0) + 1;
    try {
      await prisma.$transaction(async (tx) => {
        const version = await tx.personaVersion.create({
          data: {
            personaId: row.id,
            version: nextVersion,
            defaultLocale,
            promptTemplate: prompt,
            templateEngine: 'restricted',
            variablesSchema: variables.schema,
            responseLanguage: responseLanguageOf(input.responseLanguage ?? current?.responseLanguage),
            languageNotes,
            generationConfig: {},
            contentHash: personaContentHash(prompt),
            publishedAt: now,
            createdAt: now,
            ...(nextLocales !== null
              ? nextLocales.length
                ? {
                    locales: {
                      create: nextLocales.map((locale) => ({
                        locale: locale.locale,
                        revision: 1,
                        name: locale.name,
                        description: locale.description,
                        languageNotes: locale.languageNotes,
                        status: 'published',
                        source: locale.source,
                        sourceHash: locale.sourceHash,
                        reviewedBy: locale.reviewedBy,
                        reviewedAt: locale.reviewedAt,
                        contentHash: locale.contentHash,
                      })),
                    },
                  }
                : {}
              : current?.locales.length
                ? {
                    locales: {
                      create: current.locales.map((locale) => ({
                        locale: locale.locale,
                        revision: locale.revision,
                        name: locale.name,
                        description: locale.description,
                        languageNotes: locale.languageNotes,
                        promptTemplate: locale.promptTemplate,
                        status: locale.status,
                        source: locale.source,
                        sourceHash: locale.sourceHash,
                        reviewedBy:
                          locale.source === 'machine' &&
                          locale.sourceHash !== nextSourceHash
                            ? null
                            : locale.reviewedBy,
                        reviewedAt:
                          locale.source === 'machine' &&
                          locale.sourceHash !== nextSourceHash
                            ? null
                            : locale.reviewedAt,
                        contentHash: locale.contentHash,
                      })),
                    },
                  }
                : {}),
            ...(toolRules.rules.length
              ? {
                  toolRules: {
                    create: toolRules.rules.map((rule) => ({
                      toolKey: rule.toolKey,
                      mode: rule.mode,
                    })),
                  },
                }
              : {}),
            ...(skills.skills.length
              ? {
                  skillDefaults: {
                    create: skills.skills.map((skill) => ({
                      skillKey: skill.skillKey,
                      activation: skill.activation,
                      priority: skill.priority,
                      variables: {},
                    })),
                  },
                }
              : {}),
          },
        });
        await tx.persona.update({
          where: { id: row.id },
          data: {
            name,
            nameNormalized: normalized,
            description,
            icon,
            accent,
            ...(media.avatar !== undefined
              ? {
                  avatar: media.avatar
                    ? (media.avatar as unknown as Prisma.InputJsonValue)
                    : Prisma.DbNull,
                }
              : {}),
            ...(media.tags !== undefined
              ? { tags: media.tags as unknown as Prisma.InputJsonValue }
              : {}),
            currentVersionId: version.id,
            updatedBy: USER_OWNER,
            updatedAt: now,
          },
        });
      });
      await this.reclaimMedia();
      return this.get(row.id);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, error: 'duplicate_name' };
      }
      throw error;
    }
  }

  /** Tombstone; conversations keep the pin and show “Deleted persona”. */
  async remove(id: string): Promise<{ ok: true } | { ok: false; error: PersonaErrorCode }> {
    const prisma = this.getClient();
    const row = await prisma.persona.findFirst({ where: this.ownerScopeWhere({ id, deletedAt: null }) });
    if (!row) {
      return { ok: false, error: 'not_found' };
    }
    if (row.scope === 'built-in' || row.importedFromConversationId) {
      return { ok: false, error: 'read_only' };
    }
    const now = this.options.now?.() ?? new Date();
    await prisma.persona.update({
      where: { id },
      data: {
        status: 'archived',
        deletedAt: now,
        avatar: Prisma.DbNull,
        tags: [] as unknown as Prisma.InputJsonValue,
        updatedAt: now,
      },
    });
    await this.reclaimMedia();
    return { ok: true };
  }

  /**
   * Copy a built-in/user persona. Unavailable tool rules are dropped and named
   * (A6); `copyable=false` is a typed refusal (A26).
   */
  async duplicate(
    id: string,
    input: { name?: string } = {}
  ): Promise<PersonaOperationResult<PersonaDetailView>> {
    const prisma = this.getClient();
    const row = await prisma.persona.findFirst({ where: this.ownerScopeWhere({ id, deletedAt: null }), include: DETAIL_INCLUDE });
    if (!row) {
      return { ok: false, error: 'not_found' };
    }
    if (!row.copyable) {
      return { ok: false, error: 'copyable_false' };
    }
    const current = this.currentVersion(row);
    if (!current) {
      return { ok: false, error: 'invalid_input', reason: 'missing_version' };
    }
    const requested = typeof input.name === 'string' ? normalizeName(input.name) : '';
    const base = requested || normalizeName(`${row.name} copy`).slice(0, MAX_NAME);
    const name = requested
      ? base
      : await this.uniqueUserName(prisma, base);
    if (requested && (await this.nameTaken(prisma, normalizePersonaName(name)))) {
      return { ok: false, error: 'duplicate_name' };
    }

    const resolved = this.resolveToolRules(
      current.toolRules
        .filter((rule) => rule.mode === 'allow' || rule.mode === 'deny')
        .map((rule) => ({
          toolKey: rule.toolKey,
          mode: rule.mode === 'deny' ? ('deny' as const) : ('allow' as const),
        })),
      { dropUnavailable: true }
    );
    const rules = resolved.ok ? resolved.rules : [];
    const droppedTools = resolved.ok ? resolved.dropped ?? [] : [];
    const skills = this.resolveSkillDefaults(
      current.skillDefaults.map((skill) => ({
        skillKey: skill.skillKey,
        activation: activationOf(skill.activation),
        priority: skill.priority,
      }))
    );
    const copiedAvatar = storedAvatar(row.avatar);
    const copiedTags = storedTags(row.tags);
    const now = this.options.now?.() ?? new Date();
    try {
      const copyId = await prisma.$transaction(async (tx) => {
        const persona = await tx.persona.create({
          data: {
            key: this.newUserKey(name),
            seedKey: null,
            scope: 'user',
            ownerId: USER_OWNER,
            name,
            nameNormalized: normalizePersonaName(name),
            description: row.description,
            icon: normalizePersonaIconToken(row.icon),
            accent: normalizePersonaAccentToken(row.accent),
            avatar: copiedAvatar
              ? (copiedAvatar as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
            tags: copiedTags as unknown as Prisma.InputJsonValue,
            status: 'published',
            forkedFromId: row.id,
            copyable: true,
            createdAt: now,
            updatedAt: now,
          },
        });
        const version = await tx.personaVersion.create({
          data: {
            personaId: persona.id,
            version: 1,
            defaultLocale: current.defaultLocale,
            promptTemplate: current.promptTemplate,
            templateEngine: 'restricted',
            variablesSchema: (current.variablesSchema ?? {}) as Prisma.InputJsonValue,
            responseLanguage: current.responseLanguage,
            languageNotes: current.languageNotes,
            generationConfig: {},
            contentHash: current.contentHash,
            publishedAt: now,
            createdAt: now,
            ...(current.locales.length
              ? {
                  locales: {
                    create: current.locales.map((locale) => ({
                      locale: locale.locale,
                      revision: locale.revision,
                      name: locale.name,
                      description: locale.description,
                      languageNotes: locale.languageNotes,
                      promptTemplate: locale.promptTemplate,
                      status: locale.status,
                      source: locale.source,
                      sourceHash: locale.sourceHash,
                      reviewedBy: locale.reviewedBy,
                      reviewedAt: locale.reviewedAt,
                      contentHash: locale.contentHash,
                    })),
                  },
                }
              : {}),
            ...(rules.length
              ? {
                  toolRules: {
                    create: rules.map((rule) => ({ toolKey: rule.toolKey, mode: rule.mode })),
                  },
                }
              : {}),
            ...(skills.ok && skills.skills.length
              ? {
                  skillDefaults: {
                    create: skills.skills.map((skill) => ({
                      skillKey: skill.skillKey,
                      activation: skill.activation,
                      priority: skill.priority,
                      variables: {},
                    })),
                  },
                }
              : {}),
          },
        });
        await tx.persona.update({
          where: { id: persona.id },
          data: { currentVersionId: version.id },
        });
        return persona.id;
      });
      const result = await this.get(copyId);
      return result.ok ? { ...result, droppedTools } : result;
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, error: 'duplicate_name' };
      }
      throw error;
    }
  }

  async setDefault(personaId: string): Promise<PersonaDefaultResult> {
    const prisma = this.getClient();
    const persona = await prisma.persona.findFirst({ where: this.ownerScopeWhere({ id: personaId, deletedAt: null }) });
    if (!persona || persona.status !== 'published') {
      return { ok: false, defaultPersonaId: null, error: 'persona_unavailable' };
    }
    const existing = await prisma.personaDefault.findFirst({
      where: { scope: 'user', ownerId: USER_OWNER },
    });
    if (existing) {
      await prisma.personaDefault.update({
        where: { id: existing.id },
        data: { personaId, ownerId: USER_OWNER, locked: false },
      });
    } else {
      await prisma.personaDefault.create({
        data: {
          scope: 'user',
          ownerId: USER_OWNER,
          personaId,
          locked: false,
          createdAt: this.options.now?.() ?? new Date(),
        },
      });
    }
    const defaults = await prisma.personaDefault.findMany({
      where: { OR: [{ scope: 'built-in' }, { scope: 'user', ownerId: USER_OWNER }] },
    });
    return { ok: true, defaultPersonaId: this.effectiveDefaultId(this.defaultIds(defaults, null)) };
  }

  /**
   * Audited review of a current-version locale row. Reviewed fields are
   * server-controlled: the IPC schema never accepts them on create/update and
   * this action records `reviewedBy`/`reviewedAt` plus a bounded audit event.
   * `contentHash` pins the review to the exact content the reviewer saw.
   */
  async reviewLocale(
    id: string,
    input: { locale: string; contentHash: string }
  ): Promise<PersonaOperationResult<PersonaDetailView>> {
    const prisma = this.getClient();
    const row = await prisma.persona.findFirst({
      where: this.ownerScopeWhere({ id, deletedAt: null }),
      include: DETAIL_INCLUDE,
    });
    if (!row) {
      return { ok: false, error: 'not_found' };
    }
    if (row.scope === 'built-in' || row.importedFromConversationId) {
      return { ok: false, error: 'read_only' };
    }
    const current = this.currentVersion(row);
    if (!current) {
      return { ok: false, error: 'invalid_input', reason: 'missing_version' };
    }
    const rawLocale = typeof input.locale === 'string' ? input.locale.trim() : '';
    const canonical = CANONICAL_LOCALE_BY_LOWER.get(rawLocale.toLowerCase());
    if (!canonical) {
      return { ok: false, error: 'invalid_locale', key: rawLocale };
    }
    const locale = current.locales.find((entry) => entry.locale === canonical);
    if (!locale) {
      return {
        ok: false,
        error: 'invalid_input',
        reason: 'locale_not_found',
        key: canonical,
      };
    }
    if (locale.contentHash !== input.contentHash) {
      return {
        ok: false,
        error: 'invalid_input',
        reason: 'locale_changed',
        key: canonical,
      };
    }
    const now = this.options.now?.() ?? new Date();
    const sourceHash = localeSourceHash(
      {
        defaultLocale: current.defaultLocale,
        name: row.name,
        description: row.description,
        languageNotes: current.languageNotes,
      },
      current.locales
    );
    await prisma.personaLocale.update({
      where: { id: locale.id },
      data: {
        reviewedBy: USER_OWNER,
        reviewedAt: now,
        ...(locale.source === 'machine' ? { sourceHash } : {}),
      },
    });
    recordPersonaEvent({
      type: 'review',
      personaId: row.id,
      versionId: current.id,
      locale: canonical,
      contentHash: locale.contentHash,
    });
    return this.get(row.id);
  }

  /** Rows for `personas:bootstrap`; flag-off returns an inert payload. */
  async bootstrap(
    conversationId: string | undefined,
    config: AppConfig,
    toolCatalog: PersonaToolCatalogEntry[] = []
  ): Promise<PersonaBootstrapView> {
    if (config.personas.enabled !== true) {
      return {
        enabled: false,
        personas: [],
        defaultPersonaId: null,
        pinned: { personaId: null, locale: null },
        toolCatalog: [],
        unavailableTools: [],
      };
    }
    const configDefault = config.personas.defaultPersonaId?.trim() || null;
    const prisma = this.getClient();
    const [personas, conversation] = await Promise.all([
      this.list(configDefault),
      conversationId
        ? prisma.conversation.findUnique({
            where: { id: conversationId },
            select: { personaId: true, personaLocale: true },
          })
        : Promise.resolve(null),
    ]);
    return {
      enabled: true,
      personas,
      defaultPersonaId: personas.find((persona) => persona.isDefault)?.id ?? null,
      pinned: {
        personaId: conversation?.personaId ?? null,
        locale: conversation?.personaLocale ?? null,
      },
      toolCatalog,
      unavailableTools: toolCatalog
        .filter((entry) => !entry.entitled)
        .map((entry) => ({ key: entry.key, reason: 'not_entitled' })),
    };
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private validateInput(
    input: PersonaCreateInput | PersonaUpdateInput,
    options: { requirePrompt: boolean }
  ): { ok: true } | { ok: false; error: PersonaErrorCode; reason?: string } {
    if (input.name !== undefined) {
      const name = normalizeName(input.name);
      if (!name || name.length > MAX_NAME) {
        return { ok: false, error: 'invalid_input', reason: 'name' };
      }
    } else if (options.requirePrompt) {
      return { ok: false, error: 'invalid_input', reason: 'name' };
    }
    if (input.description !== undefined && input.description.length > MAX_DESCRIPTION) {
      return { ok: false, error: 'invalid_input', reason: 'description' };
    }
    if (input.languageNotes !== undefined && input.languageNotes.length > MAX_LANGUAGE_NOTES) {
      return { ok: false, error: 'invalid_input', reason: 'language_notes' };
    }
    if (input.promptTemplate !== undefined) {
      if (byteLength(input.promptTemplate) > MAX_PROMPT_BYTES) {
        return { ok: false, error: 'invalid_input', reason: 'template_too_large' };
      }
    } else if (options.requirePrompt) {
      return { ok: false, error: 'invalid_input', reason: 'prompt' };
    }
    if (input.icon !== undefined && !isPersonaIconToken(input.icon)) {
      return { ok: false, error: 'invalid_input', reason: 'icon' };
    }
    if (input.accent !== undefined && !isPersonaAccentToken(input.accent)) {
      return { ok: false, error: 'invalid_input', reason: 'accent' };
    }
    if (input.toolRules && input.toolRules.length > MAX_TOOL_RULES) {
      return { ok: false, error: 'invalid_input', reason: 'tool_rules' };
    }
    if (input.skillDefaults && input.skillDefaults.length > MAX_SKILL_DEFAULTS) {
      return { ok: false, error: 'invalid_input', reason: 'skill_defaults' };
    }
    return { ok: true };
  }

  private async existingMediaBytes(existing: {
    avatar: unknown;
    tags: unknown;
  }): Promise<{ avatarBytes: number; tagsBytes: number }> {
    const avatar = storedAvatar(existing.avatar);
    let avatarBytes = decodeDataUrlBytes(avatar?.dataUrl);
    if (avatar?.assetId && this.options.media) {
      avatarBytes += await this.options.media.assetBytes(avatar.assetId, 'avatar');
    }
    let tagsBytes = 0;
    for (const tag of storedTags(existing.tags)) {
      tagsBytes += decodeDataUrlBytes(tag.imageUrl);
      if (tag.assetId && this.options.media) {
        tagsBytes += await this.options.media.assetBytes(tag.assetId, 'tag');
      }
    }
    return { avatarBytes, tagsBytes };
  }

  private async resolveAssetRef(
    rawAssetId: unknown,
    rawUrl: unknown,
    kind: 'avatar' | 'tag',
    prefix: 'avatar' | 'tag_image'
  ): Promise<
    | { ok: true; assetId: string; url?: string; bytes: number }
    | { ok: false; error: PersonaErrorCode; reason?: string }
  > {
    if (typeof rawAssetId !== 'string' || !isPersonaMediaAssetId(rawAssetId)) {
      return { ok: false, error: 'invalid_input', reason: `${prefix}_asset_invalid` };
    }
    if (!this.options.media) {
      return { ok: false, error: 'invalid_input', reason: `${prefix}_asset_unknown` };
    }
    const resolved = await this.options.media.requireAsset(rawAssetId, kind);
    if (!resolved.ok) {
      return resolved;
    }
    let url: string | undefined;
    if (rawUrl !== undefined && rawUrl !== null) {
      if (typeof rawUrl !== 'string') {
        return { ok: false, error: 'invalid_input', reason: `${prefix}_url_invalid` };
      }
      const trimmed = rawUrl.trim();
      if (!trimmed) {
        return { ok: false, error: 'invalid_input', reason: `${prefix}_url_invalid` };
      }
      if (/^(?:https?:)?\/\//i.test(trimmed)) {
        return { ok: false, error: 'invalid_input', reason: `${prefix}_remote_url` };
      }
      const match = PERSONA_MEDIA_PATH_RE.exec(trimmed);
      if (!match) {
        return { ok: false, error: 'invalid_input', reason: `${prefix}_url_invalid` };
      }
      if (match[1] !== rawAssetId) {
        return { ok: false, error: 'invalid_input', reason: `${prefix}_url_mismatch` };
      }
      url = trimmed;
    }
    return {
      ok: true,
      assetId: rawAssetId,
      ...(url ? { url } : {}),
      bytes: resolved.asset.bytes,
    };
  }

  /**
   * Validate and normalize optional avatar + tags. Omitted fields stay
   * `undefined` (update leaves them); `avatar: null` clears; tags replace.
   * Every data URL is canonicalized (bounded decode, magic/MIME match,
   * dimension cap, metadata strip + re-encode); asset refs must exist with
   * the matching kind; the effective avatar+tags bytes must stay within the
   * per-persona aggregate cap.
   */
  private async resolveMediaInput(
    input: PersonaCreateInput | PersonaUpdateInput,
    existing: { avatar: unknown; tags: unknown } = { avatar: null, tags: [] }
  ): Promise<
    | { ok: true; avatar: PersonaAvatar | null | undefined; tags: PersonaTag[] | undefined }
    | { ok: false; error: PersonaErrorCode; reason?: string }
  > {
    let avatar: PersonaAvatar | null | undefined;
    const existingBytes = await this.existingMediaBytes(existing);
    let avatarBytes = existingBytes.avatarBytes;
    if (input.avatar !== undefined) {
      if (input.avatar === null) {
        avatar = null;
        avatarBytes = 0;
      } else if (typeof input.avatar !== 'object' || Array.isArray(input.avatar)) {
        return { ok: false, error: 'invalid_input', reason: 'avatar_invalid' };
      } else {
        const record = input.avatar as unknown as Record<string, unknown>;
        const hasDataUrl = record.dataUrl !== undefined && record.dataUrl !== null;
        const hasAssetId = record.assetId !== undefined && record.assetId !== null;
        if (!hasDataUrl && !hasAssetId) {
          return { ok: false, error: 'invalid_input', reason: 'avatar_invalid' };
        }
        const next: PersonaAvatar = {};
        let bytes = 0;
        if (hasDataUrl) {
          const checked = normalizePersonaImageDataUrl(
            record.dataUrl,
            MAX_AVATAR_DECODED_BYTES,
            'avatar'
          );
          if (!checked.ok) {
            return checked;
          }
          next.dataUrl = checked.image.dataUrl;
          bytes += checked.image.bytes;
        }
        if (hasAssetId) {
          const asset = await this.resolveAssetRef(record.assetId, record.url, 'avatar', 'avatar');
          if (!asset.ok) {
            return asset;
          }
          next.assetId = asset.assetId;
          if (asset.url) {
            next.url = asset.url;
          }
          bytes += asset.bytes;
        } else if (record.url !== undefined && record.url !== null) {
          return { ok: false, error: 'invalid_input', reason: 'avatar_url_without_asset' };
        }
        avatar = next;
        avatarBytes = bytes;
      }
    }

    let tags: PersonaTag[] | undefined;
    let tagsBytes = existingBytes.tagsBytes;
    if (input.tags !== undefined) {
      if (!Array.isArray(input.tags)) {
        return { ok: false, error: 'invalid_input', reason: 'tags' };
      }
      if (input.tags.length > MAX_TAGS) {
        return { ok: false, error: 'invalid_input', reason: 'tags' };
      }
      const seen = new Set<string>();
      const normalized: PersonaTag[] = [];
      tagsBytes = 0;
      for (const rawTag of input.tags) {
        if (typeof rawTag !== 'object' || rawTag === null || Array.isArray(rawTag)) {
          return { ok: false, error: 'invalid_input', reason: 'tag_label' };
        }
        const record = rawTag as unknown as Record<string, unknown>;
        const label = typeof record.label === 'string' ? record.label.trim() : '';
        if (!label || label.length > MAX_TAG_LABEL) {
          return { ok: false, error: 'invalid_input', reason: 'tag_label' };
        }
        const key = foldTagLabel(label);
        if (seen.has(key)) {
          return { ok: false, error: 'invalid_input', reason: 'duplicate_tag' };
        }
        seen.add(key);
        const tag: PersonaTag = { label };
        let tagBytes = 0;
        if (record.icon !== undefined && record.icon !== null) {
          if (typeof record.icon !== 'string') {
            return { ok: false, error: 'invalid_input', reason: 'tag_icon' };
          }
          const icon = record.icon.trim();
          if (icon) {
            if (icon.length > MAX_TAG_ICON) {
              return { ok: false, error: 'invalid_input', reason: 'tag_icon' };
            }
            tag.icon = icon;
          }
        }
        if (record.imageUrl !== undefined && record.imageUrl !== null) {
          if (typeof record.imageUrl !== 'string') {
            return { ok: false, error: 'invalid_input', reason: 'tag_image_invalid' };
          }
          const imageUrl = record.imageUrl.trim();
          if (imageUrl) {
            const checked = normalizePersonaImageDataUrl(
              imageUrl,
              MAX_TAG_IMAGE_DECODED_BYTES,
              'tag_image'
            );
            if (!checked.ok) {
              return checked;
            }
            tag.imageUrl = checked.image.dataUrl;
            tagBytes += checked.image.bytes;
          }
        }
        if (record.assetId !== undefined && record.assetId !== null) {
          const asset = await this.resolveAssetRef(
            record.assetId,
            record.url,
            'tag',
            'tag_image'
          );
          if (!asset.ok) {
            return asset;
          }
          tag.assetId = asset.assetId;
          if (asset.url) {
            tag.url = asset.url;
          }
          tagBytes += asset.bytes;
        } else if (record.url !== undefined && record.url !== null) {
          return { ok: false, error: 'invalid_input', reason: 'tag_image_url_without_asset' };
        }
        tagsBytes += tagBytes;
        normalized.push(tag);
      }
      tags = normalized;
    }

    if (
      (input.avatar !== undefined || input.tags !== undefined) &&
      avatarBytes + tagsBytes > MAX_PERSONA_MEDIA_DECODED_BYTES
    ) {
      return { ok: false, error: 'invalid_input', reason: 'media_too_large' };
    }

    return { ok: true, avatar, tags };
  }

  private async reclaimMedia(): Promise<void> {
    if (!this.options.media) {
      return;
    }
    try {
      await this.options.media.reclaimUnreferenced();
    } catch (error) {
      console.warn('[personas] media reclaim failed:', error instanceof Error ? error.message : String(error));
    }
  }

  /** Portable contract media (asset refs resolved to data URLs) for export/backup. */
  async exportPortableMedia(
    id: string
  ): Promise<{ ok: true; media: ContractPersonaMedia } | { ok: false; error: PersonaErrorCode }> {
    const prisma = this.getClient();
    const row = await prisma.persona.findFirst({
      where: this.ownerScopeWhere({ id, deletedAt: null }),
    });
    if (!row) {
      return { ok: false, error: 'not_found' };
    }
    const avatar = storedAvatar(row.avatar);
    let contractAvatar: ContractPersonaMedia['avatar'] = null;
    if (avatar) {
      if (avatar.dataUrl) {
        contractAvatar = { data_url: avatar.dataUrl };
      } else if (avatar.assetId) {
        const resolved = await this.options.media?.readDataUrl({ assetId: avatar.assetId });
        if (!resolved?.ok) {
          return { ok: false, error: 'invalid_input' };
        }
        contractAvatar = { data_url: resolved.dataUrl };
      }
    }
    const tags: ContractPersonaMedia['tags'] = [];
    for (const tag of storedTags(row.tags)) {
      let imageUrl = tag.imageUrl;
      if (!imageUrl && tag.assetId) {
        const resolved = await this.options.media?.readDataUrl({ assetId: tag.assetId });
        if (!resolved?.ok) {
          return { ok: false, error: 'invalid_input' };
        }
        imageUrl = resolved.dataUrl;
      }
      tags.push({
        label: tag.label,
        ...(tag.icon ? { icon: tag.icon } : {}),
        ...(imageUrl ? { image_url: imageUrl } : {}),
      });
    }
    return { ok: true, media: { avatar: contractAvatar, tags } };
  }

  /**
   * Validate and normalize localized metadata. Rows whose name, description
   * and notes are all empty are the editor's "inherit from source" state and
   * are dropped (which is also how a locale is cleared). Prompts stay
   * English-only in v1: a localized prompt field is a typed refusal.
   *
   * `source: 'machine'` is the only client-declarable provenance; the server
   * computes `sourceHash` from the source-locale content. Authored rows keep
   * today's `sourceHash = contentHash` behaviour. Reviewed fields are never
   * part of the input (strict zod rejects them).
   */
  private resolveLocaleInputs(
    inputs: PersonaLocaleInput[] | undefined,
    sourceBase: LocaleSourceBase,
    existingRows: readonly ExistingLocaleRow[] = []
  ):
    | { ok: true; rows: NormalizedLocale[] }
    | { ok: false; error: PersonaErrorCode; reason?: string; key?: string } {
    if (!inputs?.length) {
      return { ok: true, rows: [] };
    }
    const seen = new Set<string>();
    const allowedKeys = new Set([
      'locale',
      'name',
      'description',
      'languageNotes',
      'promptTemplate',
      'source',
    ]);
    const reservedReviewKeys = new Set(['reviewedBy', 'reviewedAt', 'sourceHash', 'id', 'versionId']);
    const drafted: Array<{
      locale: PersonaLocaleCode;
      name: string;
      description: string;
      languageNotes: string;
      contentHash: string;
      declaredSource: 'authored' | 'machine';
    }> = [];
    for (const input of inputs) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return { ok: false, error: 'invalid_input', reason: 'locale_input' };
      }
      const rawRecord = input as unknown as Record<string, unknown>;
      const key = Object.keys(rawRecord);
      if (key.some((name) => reservedReviewKeys.has(name))) {
        return { ok: false, error: 'invalid_input', reason: 'locale_review' };
      }
      if (key.some((name) => !allowedKeys.has(name))) {
        return { ok: false, error: 'invalid_input', reason: 'locale_input' };
      }
      if (input.promptTemplate !== undefined) {
        return { ok: false, error: 'prompt_unsupported' };
      }
      if (input.source !== undefined && input.source !== 'machine') {
        return { ok: false, error: 'invalid_input', reason: 'locale_source' };
      }
      const rawLocale = typeof input.locale === 'string' ? input.locale.trim() : '';
      const canonical = CANONICAL_LOCALE_BY_LOWER.get(rawLocale.toLowerCase());
      if (!canonical || !BCP47_LOCALE_RE.test(rawLocale)) {
        return { ok: false, error: 'invalid_locale', key: rawLocale };
      }
      if (seen.has(canonical)) {
        return { ok: false, error: 'duplicate_locale', key: canonical };
      }
      seen.add(canonical);
      const name = trimText(input.name, MAX_NAME);
      const description = trimText(input.description, MAX_DESCRIPTION);
      const languageNotes = trimText(input.languageNotes, MAX_LANGUAGE_NOTES);
      if (!name && !description && !languageNotes) {
        continue;
      }
      if (!name) {
        return { ok: false, error: 'invalid_input', reason: 'locale_name', key: canonical };
      }
      if (
        (input.name ?? '').trim().length > MAX_NAME ||
        (input.description ?? '').trim().length > MAX_DESCRIPTION ||
        (input.languageNotes ?? '').trim().length > MAX_LANGUAGE_NOTES
      ) {
        return { ok: false, error: 'invalid_input', reason: 'locale_length', key: canonical };
      }
      drafted.push({
        locale: canonical,
        name,
        description,
        languageNotes,
        contentHash: personaLocaleContentHash(canonical, name, description, languageNotes),
        declaredSource: input.source === 'machine' ? 'machine' : 'authored',
      });
    }
    const sourceHash = localeSourceHash(sourceBase, drafted);
    const existingByLocale = new Map(existingRows.map((row) => [row.locale, row]));
    const rows: NormalizedLocale[] = drafted.map((row) => {
      const existing = existingByLocale.get(row.locale);
      const computedSourceHash = row.declaredSource === 'machine' ? sourceHash : row.contentHash;
      if (!existing) {
        return {
          locale: row.locale,
          name: row.name,
          description: row.description,
          languageNotes: row.languageNotes,
          contentHash: row.contentHash,
          source: row.declaredSource,
          sourceHash: computedSourceHash,
          reviewedBy: null,
          reviewedAt: null,
        };
      }
      const sameSource = existing.source === row.declaredSource;
      const sameContent = existing.contentHash === row.contentHash;
      if (!sameSource) {
        return {
          locale: row.locale,
          name: row.name,
          description: row.description,
          languageNotes: row.languageNotes,
          contentHash: row.contentHash,
          source: row.declaredSource,
          sourceHash: computedSourceHash,
          reviewedBy: null,
          reviewedAt: null,
        };
      }
      if (row.declaredSource === 'authored') {
        return {
          locale: row.locale,
          name: row.name,
          description: row.description,
          languageNotes: row.languageNotes,
          contentHash: row.contentHash,
          source: 'authored',
          sourceHash: row.contentHash,
          reviewedBy: sameContent ? existing.reviewedBy : null,
          reviewedAt: sameContent ? existing.reviewedAt : null,
        };
      }
      const sourceUnchanged =
        existing.sourceHash !== null && existing.sourceHash === sourceHash;
      const preserveReview = sameContent && sourceUnchanged;
      return {
        locale: row.locale,
        name: row.name,
        description: row.description,
        languageNotes: row.languageNotes,
        contentHash: row.contentHash,
        source: 'machine',
        sourceHash:
          sameContent && existing.sourceHash !== null ? existing.sourceHash : computedSourceHash,
        reviewedBy: preserveReview ? existing.reviewedBy : null,
        reviewedAt: preserveReview ? existing.reviewedAt : null,
      };
    });
    rows.sort(
      (a, b) => PERSONA_LOCALES.indexOf(a.locale) - PERSONA_LOCALES.indexOf(b.locale)
    );
    return { ok: true, rows };
  }

  /**
   * Validate a draft against the current native catalog. With no catalog wired
   * (unit doubles) only the shape matters; the turn path still re-checks.
   */
  private resolveToolRules(
    rules: PersonaToolRuleInput[] | undefined,
    options: { dropUnavailable?: boolean } = {}
  ):
    | { ok: true; rules: PersonaToolRuleInput[]; dropped?: string[] }
    | { ok: false; error: PersonaErrorCode; key?: string; reason?: string } {
    if (!rules?.length) {
      return { ok: true, rules: [] };
    }
    const catalog = this.options.toolCatalog?.();
    const entitled = this.options.isEntitled ?? (() => true);
    const granted = this.options.isGranted ?? (() => true);
    const seen = new Set<string>();
    const resolved: PersonaToolRuleInput[] = [];
    const dropped: string[] = [];
    for (const rule of rules) {
      const key = typeof rule.toolKey === 'string' ? rule.toolKey.trim() : '';
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      if (catalog) {
        const candidate = catalog.find((entry) => entry.key === key);
        const reason = !candidate
          ? 'not_found'
          : !candidate.personaSelectable || candidate.internal || candidate.alwaysOn
            ? 'not_selectable'
            : !entitled(key)
              ? 'not_entitled'
              : !granted(key, candidate.risk)
                ? 'grant_missing'
                : null;
        if (reason) {
          if (options.dropUnavailable) {
            dropped.push(key);
            continue;
          }
          return { ok: false, error: 'tool_unavailable', key, reason };
        }
      }
      resolved.push({ toolKey: key, mode: rule.mode === 'deny' ? 'deny' : 'allow' });
    }
    resolved.sort((a, b) => a.toolKey.localeCompare(b.toolKey));
    return { ok: true, rules: resolved, ...(dropped.length ? { dropped } : {}) };
  }

  private resolveSkillDefaults(
    skills: PersonaSkillDefaultInput[] | undefined
  ):
    | { ok: true; skills: PersonaSkillDefaultInput[] }
    | { ok: false; error: PersonaErrorCode; reason?: string } {
    if (!skills?.length) {
      return { ok: true, skills: [] };
    }
    const resolved: PersonaSkillDefaultInput[] = [];
    const seen = new Set<string>();
    for (const skill of skills) {
      const key = typeof skill.skillKey === 'string' ? skill.skillKey.trim().slice(0, 128) : '';
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      const activation = activationOf(skill.activation);
      resolved.push({
        skillKey: key,
        activation,
        priority: Number.isInteger(skill.priority) ? skill.priority : 0,
      });
      if ((skill as { unsupportedReason?: string }).unsupportedReason) {
        return { ok: false, error: 'activation_unsupported', reason: 'activation_unsupported' };
      }
    }
    return { ok: true, skills: resolved };
  }

  private defaultIds(
    defaults: Array<{ scope: string; personaId: string }>,
    configDefault: string | null
  ): { configDefault: string | null; userId: string | null; builtInId: string | null } {
    return {
      configDefault: configDefault?.trim() || null,
      userId: defaults.find((row) => row.scope === 'user')?.personaId ?? null,
      builtInId: defaults.find((row) => row.scope === 'built-in')?.personaId ?? null,
    };
  }

  private effectiveDefaultId(ids: {
    configDefault: string | null;
    userId: string | null;
    builtInId: string | null;
  }): string | null {
    return ids.userId ?? ids.configDefault ?? ids.builtInId;
  }

  private mapView(
    row: Persona,
    versions: Array<{
      id: string;
      version: number;
      defaultLocale: string;
      languageNotes: string;
      responseLanguage: string;
      locales?: Array<{
        id: string;
        locale: string;
        revision: number;
        name: string;
        description: string;
        languageNotes: string;
        status: string;
        source: string;
        sourceHash: string | null;
        reviewedBy: string | null;
        reviewedAt: Date | null;
        contentHash: string;
      }>;
    }>,
    defaultId: string | null
  ): PersonaView {
    const current =
      versions.find((version) => version.id === row.currentVersionId) ??
      versions.slice().sort((a, b) => b.version - a.version)[0] ??
      null;
    const sourceHash = current
      ? localeSourceHash(
          {
            defaultLocale: current.defaultLocale,
            name: row.name,
            description: row.description,
            languageNotes: current.languageNotes,
          },
          current.locales ?? []
        )
      : null;
    return {
      id: row.id,
      key: row.key,
      scope: row.scope as PersonaView['scope'],
      name: row.name,
      description: row.description,
      icon: row.icon,
      accent: row.accent,
      avatar: viewAvatar(storedAvatar(row.avatar)),
      tags: viewTags(storedTags(row.tags)),
      status: row.status as PersonaView['status'],
      copyable: row.copyable,
      imported: Boolean(row.importedFromConversationId),
      isDefault: row.id === defaultId,
      currentVersionId: row.currentVersionId ?? null,
      version: current?.version ?? null,
      responseLanguage: current?.responseLanguage ?? 'auto',
      locales: (current?.locales ?? []).map((locale) =>
        this.mapLocaleView(locale, sourceHash)
      ),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapLocaleView(
    locale: {
      id: string;
      locale: string;
      revision: number;
      name: string;
      description: string;
      languageNotes: string;
      status: string;
      source: string;
      sourceHash: string | null;
      reviewedBy: string | null;
      reviewedAt: Date | null;
      contentHash: string;
    },
    currentSourceHash: string | null
  ): PersonaLocaleView {
    const source = locale.source as PersonaLocaleView['source'];
    const reviewedAt = iso(locale.reviewedAt);
    return {
      id: locale.id,
      locale: locale.locale,
      revision: locale.revision,
      name: locale.name,
      description: locale.description,
      languageNotes: locale.languageNotes,
      status: locale.status as PersonaLocaleView['status'],
      source,
      sourceHash: locale.sourceHash ?? null,
      reviewedBy: locale.reviewedBy ?? null,
      reviewedAt,
      needsReview:
        source === 'machine' &&
        (reviewedAt === null ||
          (locale.sourceHash !== null &&
            currentSourceHash !== null &&
            locale.sourceHash !== currentSourceHash)),
      contentHash: locale.contentHash,
    };
  }

  private mapDetail(row: PersonaDetailRow, defaultId: string | null): PersonaDetailView {
    const current = this.currentVersion(row);
    return {
      ...this.mapView(row, row.versions, defaultId),
      promptTemplate: current?.promptTemplate ?? '',
      defaultLocale: current?.defaultLocale ?? 'en',
      languageNotes: current?.languageNotes ?? '',
      versions: row.versions.map((version) => ({
        id: version.id,
        version: version.version,
        promptTemplate: version.promptTemplate,
        variablesSchema:
          version.variablesSchema !== null &&
          typeof version.variablesSchema === 'object' &&
          !Array.isArray(version.variablesSchema)
            ? (version.variablesSchema as Record<string, { required?: boolean }>)
            : {},
        defaultLocale: version.defaultLocale,
        templateEngine: version.templateEngine as PersonaDetailView['versions'][number]['templateEngine'],
        responseLanguage: version.responseLanguage,
        languageNotes: version.languageNotes,
        contentHash: version.contentHash,
        publishedAt: iso(version.publishedAt),
        createdAt: version.createdAt.toISOString(),
      })),
      locales: current
        ? current.locales.map((locale) =>
            this.mapLocaleView(
              locale,
              localeSourceHash(
                {
                  defaultLocale: current.defaultLocale,
                  name: row.name,
                  description: row.description,
                  languageNotes: current.languageNotes,
                },
                current.locales
              )
            )
          )
        : [],
      toolRules: current
        ? current.toolRules
            .filter((rule) => rule.mode === 'allow' || rule.mode === 'deny')
            .map((rule) => ({ toolKey: rule.toolKey, mode: rule.mode as 'allow' | 'deny' }))
            .sort((a, b) => a.toolKey.localeCompare(b.toolKey))
        : [],
      skillDefaults: current
        ? current.skillDefaults.map((skill) => ({
            skillKey: skill.skillKey,
            activation: activationOf(skill.activation),
            priority: skill.priority,
          }))
        : [],
    };
  }

  private currentVersion(row: PersonaWithVersions | PersonaDetailRow): VersionWithChildren | null {
    const versions = row.versions as VersionWithChildren[];
    return (
      versions.find((version) => version.id === row.currentVersionId) ??
      versions.filter((version) => version.publishedAt !== null).sort((a, b) => b.version - a.version)[0] ??
      versions.slice().sort((a, b) => b.version - a.version)[0] ??
      null
    );
  }

  /**
   * D5: the visible set is built-ins + the local owner's rows. Single-owner
   * today, but every read carries the predicates so a future owner column is
   * already scoped.
   */
  private ownerScopeWhere(
    extra: Prisma.PersonaWhereInput = {}
  ): Prisma.PersonaWhereInput {
    return {
      ...extra,
      OR: [{ scope: 'built-in' }, { scope: 'user', ownerId: USER_OWNER }],
    };
  }

  private async nameTaken(
    prisma: PrismaClient,
    normalized: string,
    exceptId?: string
  ): Promise<boolean> {
    const row = await prisma.persona.findFirst({
      where: {
        scope: 'user',
        ownerId: USER_OWNER,
        deletedAt: null,
        nameNormalized: normalized,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    return Boolean(row);
  }

  private async uniqueUserName(prisma: PrismaClient, base: string): Promise<string> {
    let candidate = base.slice(0, MAX_NAME);
    for (let index = 2; index < 50; index += 1) {
      if (!(await this.nameTaken(prisma, normalizePersonaName(candidate)))) {
        return candidate;
      }
      const suffix = ` (${index})`;
      candidate = `${base.slice(0, MAX_NAME - suffix.length)}${suffix}`;
    }
    return `${base.slice(0, MAX_NAME - 7)} ${randomUUID().slice(0, 4)}`;
  }

  private newUserKey(name: string): string {
    const prefix = slug(name) || 'persona';
    return `user-${prefix}-${randomUUID().slice(0, 8)}`;
  }
}
