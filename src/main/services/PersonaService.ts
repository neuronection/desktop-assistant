import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type Persona, type PrismaClient } from 'generated/prisma/client';
import { seedBuiltIns, normalizePersonaName, personaContentHash } from '@main/ai/personas/seed';
import {
  resolvePersonaForTurn,
  resolvePersonaOverride,
  renderPersonaVersionSafe,
} from '@main/ai/personas/service';
import { buildPersonaVariables } from '@main/ai/personas/resolve';
import {
  DESKTOP_PERSONA_VARIABLES,
  readPersonaConfig,
  type PersonaResolveInput,
  type PersonaResolveOverrideInput,
  type PersonaSkillDefaultInput,
  type PersonaToolCandidate,
  type PersonaToolRuleInput,
  type PersonaTurnSnapshot,
} from '@main/ai/personas/types';
import type {
  PersonaAvatar,
  PersonaBootstrapView,
  PersonaCreateInput,
  PersonaDefaultResult,
  PersonaDetailView,
  PersonaEnsureResult,
  PersonaErrorCode,
  PersonaLocaleInput,
  PersonaLocaleView,
  PersonaOperationResult,
  PersonaPreviewResult,
  PersonaTag,
  PersonaToolCatalogEntry,
  PersonaUpdateInput,
  PersonaView,
} from '@shared/types';

/**
 * Plan 87d persona service.
 *
 * T1 owns the boot seed. T2 adds the one resolution entry point the turn
 * manager calls once per turn. T3 adds the typed settings API, the feature
 * flag read, and the lazy one-way import of `metadata.systemPrompt` into a
 * private “Custom (imported)” persona.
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
const MAX_AVATAR_DECODED_BYTES = 96 * 1024;
const MAX_TAG_IMAGE_DECODED_BYTES = 32 * 1024;
const IMPORTED_PERSONA_NAME = 'Custom (imported)';
const USER_OWNER = 'local';

const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

type ImageMime = 'png' | 'jpeg' | 'webp';

function imageMagicMatches(mime: ImageMime, bytes: Buffer): boolean {
  if (mime === 'png') {
    return bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
  }
  if (mime === 'jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  return (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function parseImageDataUrl(
  value: unknown,
  maxDecodedBytes: number,
  reasonPrefix: 'avatar' | 'tag_image'
): { ok: true; dataUrl: string } | { ok: false; error: PersonaErrorCode; reason: string } {
  if (typeof value !== 'string') {
    return { ok: false, error: 'invalid_input', reason: `${reasonPrefix}_invalid` };
  }
  const match = IMAGE_DATA_URL_RE.exec(value);
  if (!match) {
    return { ok: false, error: 'invalid_input', reason: `${reasonPrefix}_invalid` };
  }
  const mime = match[1] as ImageMime;
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > maxDecodedBytes) {
    return { ok: false, error: 'invalid_input', reason: `${reasonPrefix}_too_large` };
  }
  if (!imageMagicMatches(mime, bytes)) {
    return { ok: false, error: 'invalid_input', reason: `${reasonPrefix}_magic` };
  }
  return { ok: true, dataUrl: value };
}

function storedAvatar(value: unknown): PersonaAvatar | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const dataUrl = (value as { dataUrl?: unknown }).dataUrl;
  return typeof dataUrl === 'string' && dataUrl ? { dataUrl } : null;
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
    tags.push(tag);
  }
  return tags;
}

/** Canonical locale set the desktop ships (plan 87d D2). */
export const PERSONA_LOCALES = ['en', 'el', 'es', 'de', 'fr', 'zh-Hans'] as const;
export type PersonaLocaleCode = (typeof PERSONA_LOCALES)[number];

const CANONICAL_LOCALE_BY_LOWER = new Map(
  PERSONA_LOCALES.map((locale) => [locale.toLowerCase(), locale])
);

const BCP47_LOCALE_RE = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/i;

interface NormalizedLocale {
  locale: PersonaLocaleCode;
  name: string;
  description: string;
  languageNotes: string;
  contentHash: string;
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
  prompt: string,
  options: { strict?: boolean } = {}
): { ok: true; schema: Record<string, { required?: boolean }> } | { ok: false; key: string } {
  const allow = new Set<string>(DESKTOP_PERSONA_VARIABLES);
  const schema: Record<string, { required?: boolean }> = {};
  for (const [key, value] of Object.entries(declared ?? {})) {
    if (!allow.has(key)) {
      if (options.strict !== false) {
        return { ok: false, key };
      }
      continue;
    }
    schema[key] = { ...(value?.required === true ? { required: true } : {}) };
  }
  for (const match of prompt.matchAll(TEMPLATE_TOKEN_RE)) {
    const key = match[1];
    if (!allow.has(key)) {
      if (options.strict !== false) {
        return { ok: false, key };
      }
      continue;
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
    const locales = this.resolveLocaleInputs(input.locales);
    if (!locales.ok) {
      return locales;
    }
    const media = this.resolveMediaInput(input);
    if (!media.ok) {
      return media;
    }
    const avatar = media.avatar ?? null;
    const tags = media.tags ?? [];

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
            icon: trimText(input.icon, 40) || 'sparkles',
            accent: trimText(input.accent, 40) || 'neutral',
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
            defaultLocale: 'en',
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
                      source: 'authored',
                      sourceHash: locale.contentHash,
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
    const media = this.resolveMediaInput(input);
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
    let nextLocales: NormalizedLocale[] | null = null;
    if (input.locales !== undefined) {
      const resolved = this.resolveLocaleInputs(input.locales);
      if (!resolved.ok) {
        return resolved;
      }
      nextLocales = resolved.rows;
    }

    const now = this.options.now?.() ?? new Date();
    const nextVersion = (current?.version ?? 0) + 1;
    try {
      await prisma.$transaction(async (tx) => {
        const version = await tx.personaVersion.create({
          data: {
            personaId: row.id,
            version: nextVersion,
            defaultLocale: current?.defaultLocale ?? 'en',
            promptTemplate: prompt,
            templateEngine: 'restricted',
            variablesSchema: variables.schema,
            responseLanguage: responseLanguageOf(input.responseLanguage ?? current?.responseLanguage),
            languageNotes:
              input.languageNotes === undefined
                ? current?.languageNotes ?? ''
                : trimText(input.languageNotes, MAX_LANGUAGE_NOTES),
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
                        source: 'authored',
                        sourceHash: locale.contentHash,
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
                        reviewedBy: locale.reviewedBy,
                        reviewedAt: locale.reviewedAt,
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
            description:
              input.description === undefined
                ? row.description
                : trimText(input.description, MAX_DESCRIPTION),
            icon: input.icon === undefined ? row.icon : trimText(input.icon, 40) || 'sparkles',
            accent: input.accent === undefined ? row.accent : trimText(input.accent, 40) || 'neutral',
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
      data: { status: 'archived', deletedAt: now, updatedAt: now },
    });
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
            icon: row.icon,
            accent: row.accent,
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
    if (persona.scope === 'user') {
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
    } else {
      // A built-in selection is the fallback, not an owner default row.
      await prisma.personaDefault.deleteMany({ where: { scope: 'user', ownerId: USER_OWNER } });
    }
    const defaults = await prisma.personaDefault.findMany({
      where: { OR: [{ scope: 'built-in' }, { scope: 'user', ownerId: USER_OWNER }] },
    });
    return { ok: true, defaultPersonaId: this.effectiveDefaultId(this.defaultIds(defaults, null)) };
  }

  async preview(id: string, sample: Record<string, unknown> = {}): Promise<PersonaPreviewResult> {
    const found = await this.get(id);
    if (!found.ok) {
      return found.error === 'not_found'
        ? { ok: false, error: 'not_found' }
        : { ok: false, error: found.error };
    }
    const detail = found.persona;
    const now = this.options.now?.() ?? new Date();
    const base = buildPersonaVariables({
      now,
      conversationTitle: '',
      locale: detail.defaultLocale || 'en',
      uiLocale: 'en',
      responseLanguage: detail.responseLanguage,
    });
    for (const [key, value] of Object.entries(sample)) {
      if (!DESKTOP_PERSONA_VARIABLES.some((allowed) => allowed === key || allowed.startsWith(`${key}.`))) {
        continue;
      }
      if (key.includes('.')) {
        const [head, ...rest] = key.split('.');
        const nested = (base[head] as Record<string, unknown> | undefined) ?? {};
        let cursor = nested;
        for (const part of rest.slice(0, -1)) {
          const next = (cursor[part] as Record<string, unknown> | undefined) ?? {};
          cursor[part] = next;
          cursor = next;
        }
        cursor[rest[rest.length - 1] ?? ''] = value;
        base[head] = nested;
      } else {
        base[key] = value;
      }
    }
    const rendered = renderPersonaVersionSafe(
      {
        promptTemplate: detail.promptTemplate,
        variablesSchema:
          detail.versions.find((version) => version.id === detail.currentVersionId)?.variablesSchema ?? {},
        templateEngine:
          detail.versions.find((version) => version.id === detail.currentVersionId)?.templateEngine ??
          'restricted',
      },
      base
    );
    if (!rendered.ok || rendered.output === null) {
      const token = rendered.error?.token;
      return {
        ok: false,
        error: 'invalid_input',
        reason: rendered.error?.code ?? 'render_failed',
        ...(token ? { unknownVariables: [token] } : {}),
      };
    }
    return {
      ok: true,
      preview: {
        rendered: rendered.output,
        tokenEstimate: Math.ceil(rendered.output.length / 4),
        unknownVariables: [],
      },
    };
  }

  /** Rows for `personas:bootstrap`; flag-off returns an inert payload. */
  async bootstrap(
    conversationId: string | undefined,
    config: unknown,
    toolCatalog: PersonaToolCatalogEntry[] = []
  ): Promise<PersonaBootstrapView> {
    const runtime = readPersonaConfig(config);
    if (!runtime.enabled) {
      return {
        enabled: false,
        personas: [],
        defaultPersonaId: null,
        pinned: { personaId: null, locale: null },
        toolCatalog: [],
        unavailableTools: [],
      };
    }
    const prisma = this.getClient();
    const [personas, conversation] = await Promise.all([
      this.list(runtime.defaultPersonaId),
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
  // Pre-persona `metadata.systemPrompt` — one-way lazy import (§6.6)
  // ---------------------------------------------------------------------------

  /**
   * Idempotent. The first enabled call for a conversation with free-text
   * instructions creates exactly one private “Custom (imported)” persona and
   * pins the conversation to it. The old prompt text stays in `metadata`
   * read-only; it is never composed alongside the persona. A conversation with
   * no prompt is left untouched.
   */
  async ensureConversationPersona(
    conversationId: string,
    config: unknown,
    now: Date = this.options.now?.() ?? new Date()
  ): Promise<PersonaEnsureResult> {
    const runtime = readPersonaConfig(config);
    if (!runtime.enabled) {
      return { personaId: null, imported: false, promptImportedAt: null };
    }
    const prisma = this.getClient();
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { id: true, metadata: true, personaId: true, promptImportedAt: true },
    });
    if (!conversation) {
      return { personaId: null, imported: false, promptImportedAt: null };
    }
    if (conversation.personaId || conversation.promptImportedAt) {
      return {
        personaId: conversation.personaId,
        imported: false,
        promptImportedAt: iso(conversation.promptImportedAt),
      };
    }
    const metadata = conversation.metadata as { systemPrompt?: unknown } | null;
    const oldPrompt =
      metadata && typeof metadata.systemPrompt === 'string' ? metadata.systemPrompt : '';
    if (!oldPrompt.trim()) {
      // No prompt at all: leave the conversation exactly as it was (task T3).
      return { personaId: null, imported: false, promptImportedAt: null };
    }

    const existing = await prisma.persona.findFirst({
      where: {
        importedFromConversationId: conversationId,
        scope: 'user',
        ownerId: USER_OWNER,
      },
    });
    if (existing) {
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { personaId: existing.id, promptImportedAt: now, updatedAt: now },
      });
      return { personaId: existing.id, imported: true, promptImportedAt: now.toISOString() };
    }

    const baseName = IMPORTED_PERSONA_NAME;
    const importedVariables = normalizeVariablesSchema(undefined, oldPrompt, { strict: false });
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const name = await this.uniqueImportedName(prisma, baseName, attempt);
      try {
        const personaId = await prisma.$transaction(async (tx) => {
          const persona = await tx.persona.create({
            data: {
              key: this.newImportedKey(),
              seedKey: null,
              scope: 'user',
              ownerId: USER_OWNER,
              name,
              nameNormalized: normalizePersonaName(name),
              description: 'Imported from the custom instructions that predate personas.',
              icon: 'file-text',
              accent: 'neutral',
              status: 'published',
              copyable: true,
              importedFromConversationId: conversationId,
              createdBy: USER_OWNER,
              updatedBy: USER_OWNER,
              createdAt: now,
              updatedAt: now,
            },
          });
          const version = await tx.personaVersion.create({
            data: {
              personaId: persona.id,
              version: 1,
              defaultLocale: 'en',
              // The exact old prompt text; the metadata copy stays read-only.
              promptTemplate: oldPrompt,
              templateEngine: 'restricted',
              variablesSchema: importedVariables.ok ? importedVariables.schema : {},
              responseLanguage: 'auto',
              languageNotes: '',
              generationConfig: {},
              contentHash: personaContentHash(oldPrompt),
              publishedAt: now,
              createdBy: USER_OWNER,
              createdAt: now,
            },
          });
          await tx.persona.update({
            where: { id: persona.id },
            data: { currentVersionId: version.id },
          });
          await tx.conversation.update({
            where: { id: conversationId },
            data: { personaId: persona.id, promptImportedAt: now, updatedAt: now },
          });
          return persona.id;
        });
        return { personaId, imported: true, promptImportedAt: now.toISOString() };
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error;
        }
        // A concurrent window may have won the import race.
        const winner = await prisma.persona.findFirst({
          where: {
            importedFromConversationId: conversationId,
            scope: 'user',
            ownerId: USER_OWNER,
          },
        });
        if (winner) {
          await prisma.conversation.update({
            where: { id: conversationId },
            data: { personaId: winner.id, promptImportedAt: now, updatedAt: now },
          });
          return { personaId: winner.id, imported: true, promptImportedAt: now.toISOString() };
        }
        // Otherwise the name collided with another import; retry with a suffix.
      }
    }
    throw new Error('Could not create the imported persona (name collision).');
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
    if (input.toolRules && input.toolRules.length > MAX_TOOL_RULES) {
      return { ok: false, error: 'invalid_input', reason: 'tool_rules' };
    }
    if (input.skillDefaults && input.skillDefaults.length > MAX_SKILL_DEFAULTS) {
      return { ok: false, error: 'invalid_input', reason: 'skill_defaults' };
    }
    return { ok: true };
  }

  /**
   * Validate and normalize optional avatar + tags. Omitted fields stay
   * `undefined` (update leaves them); `avatar: null` clears; tags replace.
   */
  private resolveMediaInput(
    input: PersonaCreateInput | PersonaUpdateInput
  ):
    | { ok: true; avatar: PersonaAvatar | null | undefined; tags: PersonaTag[] | undefined }
    | { ok: false; error: PersonaErrorCode; reason?: string } {
    let avatar: PersonaAvatar | null | undefined;
    if (input.avatar !== undefined) {
      if (input.avatar === null) {
        avatar = null;
      } else if (typeof input.avatar !== 'object' || Array.isArray(input.avatar)) {
        return { ok: false, error: 'invalid_input', reason: 'avatar_invalid' };
      } else {
        const checked = parseImageDataUrl(
          (input.avatar as { dataUrl?: unknown }).dataUrl,
          MAX_AVATAR_DECODED_BYTES,
          'avatar'
        );
        if (!checked.ok) {
          return checked;
        }
        avatar = { dataUrl: checked.dataUrl };
      }
    }

    let tags: PersonaTag[] | undefined;
    if (input.tags !== undefined) {
      if (!Array.isArray(input.tags)) {
        return { ok: false, error: 'invalid_input', reason: 'tags' };
      }
      if (input.tags.length > MAX_TAGS) {
        return { ok: false, error: 'invalid_input', reason: 'tags' };
      }
      const seen = new Set<string>();
      const normalized: PersonaTag[] = [];
      for (const rawTag of input.tags) {
        if (typeof rawTag !== 'object' || rawTag === null || Array.isArray(rawTag)) {
          return { ok: false, error: 'invalid_input', reason: 'tag_label' };
        }
        const record = rawTag as unknown as Record<string, unknown>;
        const label = typeof record.label === 'string' ? record.label.trim() : '';
        if (!label || label.length > MAX_TAG_LABEL) {
          return { ok: false, error: 'invalid_input', reason: 'tag_label' };
        }
        const key = label.toLowerCase();
        if (seen.has(key)) {
          return { ok: false, error: 'invalid_input', reason: 'duplicate_tag' };
        }
        seen.add(key);
        const tag: PersonaTag = { label };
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
            const checked = parseImageDataUrl(
              imageUrl,
              MAX_TAG_IMAGE_DECODED_BYTES,
              'tag_image'
            );
            if (!checked.ok) {
              return checked;
            }
            tag.imageUrl = checked.dataUrl;
          }
        }
        normalized.push(tag);
      }
      tags = normalized;
    }

    return { ok: true, avatar, tags };
  }

  /**
   * Validate and normalize localized metadata. Rows whose name, description
   * and notes are all empty are the editor's "inherit from source" state and
   * are dropped (which is also how a locale is cleared). Prompts stay
   * English-only in v1: a localized prompt field is a typed refusal.
   */
  private resolveLocaleInputs(
    inputs: PersonaLocaleInput[] | undefined
  ):
    | { ok: true; rows: NormalizedLocale[] }
    | { ok: false; error: PersonaErrorCode; reason?: string; key?: string } {
    if (!inputs?.length) {
      return { ok: true, rows: [] };
    }
    const seen = new Set<string>();
    const rows: NormalizedLocale[] = [];
    for (const input of inputs) {
      if (input.promptTemplate !== undefined || input.prompt !== undefined) {
        return { ok: false, error: 'prompt_unsupported' };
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
      rows.push({
        locale: canonical,
        name,
        description,
        languageNotes,
        contentHash: personaLocaleContentHash(canonical, name, description, languageNotes),
      });
    }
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
    return ids.configDefault ?? ids.userId ?? ids.builtInId;
  }

  private mapView(
    row: Persona,
    versions: Array<{
      id: string;
      version: number;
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
        contentHash: string;
      }>;
    }>,
    defaultId: string | null
  ): PersonaView {
    const current =
      versions.find((version) => version.id === row.currentVersionId) ??
      versions.slice().sort((a, b) => b.version - a.version)[0] ??
      null;
    return {
      id: row.id,
      key: row.key,
      scope: row.scope as PersonaView['scope'],
      name: row.name,
      description: row.description,
      icon: row.icon,
      accent: row.accent,
      avatar: storedAvatar(row.avatar),
      tags: storedTags(row.tags),
      status: row.status as PersonaView['status'],
      copyable: row.copyable,
      imported: Boolean(row.importedFromConversationId),
      isDefault: row.id === defaultId,
      currentVersionId: row.currentVersionId ?? null,
      version: current?.version ?? null,
      responseLanguage: current?.responseLanguage ?? 'auto',
      locales: (current?.locales ?? []).map((locale) => this.mapLocaleView(locale)),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapLocaleView(locale: {
    id: string;
    locale: string;
    revision: number;
    name: string;
    description: string;
    languageNotes: string;
    status: string;
    source: string;
    contentHash: string;
  }): PersonaLocaleView {
    return {
      id: locale.id,
      locale: locale.locale,
      revision: locale.revision,
      name: locale.name,
      description: locale.description,
      languageNotes: locale.languageNotes,
      status: locale.status as PersonaLocaleView['status'],
      source: locale.source as PersonaLocaleView['source'],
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
      locales: current ? current.locales.map((locale) => this.mapLocaleView(locale)) : [],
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

  private async uniqueImportedName(
    prisma: PrismaClient,
    base: string,
    attempt: number
  ): Promise<string> {
    if (attempt === 0 && !(await this.nameTaken(prisma, normalizePersonaName(base)))) {
      return base;
    }
    const preferred = `${base} (${attempt + 2})`;
    return this.uniqueUserName(prisma, preferred);
  }

  private newUserKey(name: string): string {
    const prefix = slug(name) || 'persona';
    return `user-${prefix}-${randomUUID().slice(0, 8)}`;
  }

  private newImportedKey(): string {
    return `imported-${randomUUID()}`;
  }
}
