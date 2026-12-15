import { personaMediaToContract, type ContractPersonaMedia } from '@shared/personas';
import type {
  PersonaAvatar,
  PersonaDetailView,
  PersonaSkillDefaultView,
  PersonaTag,
  PersonaToolRuleView,
} from '@shared/types';

export interface PersonaPackLocaleDraft {
  locale: string;
  name: string;
  description: string;
  languageNotes: string;
}

export interface PersonaPackDraft {
  name: string;
  description: string;
  icon: string;
  accent: string;
  avatar: PersonaAvatar | null;
  tags: PersonaTag[];
  promptTemplate: string;
  responseLanguage: string;
  languageNotes: string;
  defaultLocale: string;
  locales: PersonaPackLocaleDraft[];
  toolRules: PersonaToolRuleView[];
  skillDefaults: PersonaSkillDefaultView[];
}

// Schema-required placeholder for the offline persona-pack preview only; not
// a model-call default (ADR-0038). Saves keep the server's configured values.
const PREVIEW_TEMPERATURE = 0.7;
const SHA256_RE = /^[0-9a-f]{64}$/;
const TIMESTAMP_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z$/;

function validShaOrNull(value: string | null | undefined): string | null {
  return typeof value === 'string' && SHA256_RE.test(value) ? value : null;
}

function validTimestampOrNull(value: string | null | undefined): string | null {
  return typeof value === 'string' && TIMESTAMP_RE.test(value) ? value : null;
}

function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

export function personaPackKeyPreview(name: string): string {
  const slug = slugify(name) || 'persona';
  return `user-${slug}-xxxxxxxx`;
}

function personaPackKey(name: string, detail: PersonaDetailView | null): string {
  if (detail?.key) {
    return detail.key;
  }
  const slug = slugify(name) || 'persona';
  const key = `user-${slug}-draft`;
  return key.length <= 64 ? key : key.slice(0, 64).replace(/-+$/g, '');
}

export function buildPersonaPackPreview(input: {
  detail: PersonaDetailView | null;
  draft: PersonaPackDraft;
  /** Optional portable media (data-URL resolved) for file export. */
  mediaOverride?: ContractPersonaMedia;
}): Record<string, unknown> {
  const { detail, draft } = input;
  const media = input.mediaOverride ?? personaMediaToContract({ avatar: draft.avatar, tags: draft.tags });
  const scope = detail?.scope === 'built-in' ? 'built-in' : 'user';
  const status = detail?.status ?? 'draft';
  const currentVersion =
    detail?.versions.find((version) => version.id === detail.currentVersionId) ?? null;
  const name = draft.name.trim() || detail?.name || 'Persona';
  const description = draft.description.trim();
  const localeMeta = new Map((detail?.locales ?? []).map((entry) => [entry.locale, entry]));
  const localeVariants = draft.locales
    .filter((row) => row.locale !== draft.defaultLocale)
    .filter(
      (row) =>
        row.name.trim().length > 0 ||
        row.description.trim().length > 0 ||
        row.languageNotes.trim().length > 0
    )
    .map((row) => {
      const meta = localeMeta.get(row.locale);
      return {
        locale: row.locale,
        revision: meta?.revision && meta.revision >= 1 ? meta.revision : 1,
        name: row.name.trim() || name,
        description: row.description.trim(),
        language_notes: row.languageNotes.trim(),
        status: meta?.status ?? 'draft',
        source: meta?.source === 'machine' ? 'machine' : 'authored',
        source_hash: validShaOrNull(meta?.sourceHash),
        reviewed_by: meta?.reviewedBy ?? null,
        reviewed_at: validTimestampOrNull(meta?.reviewedAt),
      };
    });
  return {
    schema_version: 1,
    kind: 'persona-pack',
    persona: {
      key: personaPackKey(name, detail),
      name,
      description,
      icon: draft.icon,
      accent: draft.accent,
      avatar: media.avatar,
      tags: media.tags,
      scope,
      tenant_ref: null,
      user_ref: scope === 'user' ? 'local' : null,
      scope_ref: null,
      forked_from: null,
      copyable: detail?.copyable ?? true,
      status,
      created_by: scope === 'user' ? 'local' : null,
      archived_at: status === 'archived' ? validTimestampOrNull(detail?.updatedAt) : null,
      deleted_at: null,
    },
    version: {
      version: detail?.version && detail.version >= 1 ? detail.version : 1,
      default_locale: draft.defaultLocale,
      prompt_template: draft.promptTemplate,
      template_engine: 'restricted',
      variables_schema: {},
      response_language: draft.responseLanguage || 'auto',
      language_notes: draft.languageNotes.trim(),
      generation: {
        temperature: PREVIEW_TEMPERATURE,
        top_p: 1,
        max_tokens: 2048,
        stop: [],
      },
      tool_rules: draft.toolRules.map((rule) => ({ tool_key: rule.toolKey, mode: rule.mode })),
      skill_defaults: draft.skillDefaults.map((skill) => ({
        skill_key: skill.skillKey,
        skill_version_id: null,
        activation: skill.activation,
        variables: {},
        priority: skill.priority,
      })),
      locale_variants: localeVariants,
      content_hash: validShaOrNull(currentVersion?.contentHash) ?? '0'.repeat(64),
      published_at: validTimestampOrNull(currentVersion?.publishedAt),
      change_note: '',
    },
  };
}
