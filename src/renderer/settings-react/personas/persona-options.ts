import {
  BookOpen,
  Briefcase,
  Compass,
  Focus,
  GraduationCap,
  HeartPulse,
  MessageCircle,
  Search,
  Sparkles,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react';
import type { AdminResourceTableLabels } from '@neuronection/assistant-ui/admin-resource-table';
import type { TemplatePromptFieldLabels, TemplateVariable } from '@neuronection/assistant-ui/template-prompt-field';
import type { ToolAccessItem, ToolAccessMatrixLabels } from '@neuronection/assistant-ui/tool-access-matrix';
import { localeLabel, localeOptions } from '@neuronection/assistant-ui/languages';
import type { ToolAppView } from '@shared/apps';
import { TEXT, interpolate } from '@shared/constants/text';
import { SHIPPED_LOCALES } from '@shared/i18n';
import {
  DESKTOP_PERSONA_VARIABLES,
  PERSONA_ACCENT_TOKENS,
  PERSONA_ICON_TOKENS,
  PERSONA_PREVIEW_SAMPLES,
} from '@shared/personas';
import type { PersonaDetailView, PersonaToolCatalogEntry } from '@shared/types';
import type { ToolCatalogEntry, ToolRiskClass } from '@shared/turns';
import { categoryMeta } from '../tools/shared';

/** Contract icon vocabulary; unknown historical keys fall back to sparkles. */
export const PERSONA_ICONS: Record<(typeof PERSONA_ICON_TOKENS)[number], LucideIcon> = {
  sparkles: Sparkles,
  compass: Compass,
  briefcase: Briefcase,
  'graduation-cap': GraduationCap,
  'heart-pulse': HeartPulse,
  search: Search,
  focus: Focus,
  'book-open': BookOpen,
  'message-circle': MessageCircle,
  wand: WandSparkles,
};

export const PERSONA_ACCENTS = PERSONA_ACCENT_TOKENS;
export type PersonaAccentToken = (typeof PERSONA_ACCENTS)[number];

export function personaIcon(key: string | undefined): LucideIcon {
  return (key && PERSONA_ICONS[key as keyof typeof PERSONA_ICONS]) || Sparkles;
}

export function iconLabel(key: string): string {
  switch (key) {
    case 'sparkles':
      return TEXT.PERSONA_ICON_SPARKLES;
    case 'compass':
      return TEXT.PERSONA_ICON_COMPASS;
    case 'briefcase':
      return TEXT.PERSONA_ICON_BRIEFCASE;
    case 'graduation-cap':
      return TEXT.PERSONA_ICON_GRADUATION_CAP;
    case 'heart-pulse':
      return TEXT.PERSONA_ICON_HEART_PULSE;
    case 'search':
      return TEXT.PERSONA_ICON_SEARCH;
    case 'focus':
      return TEXT.PERSONA_ICON_FOCUS;
    case 'book-open':
      return TEXT.PERSONA_ICON_BOOK_OPEN;
    case 'message-circle':
      return TEXT.PERSONA_ICON_MESSAGE_CIRCLE;
    case 'wand':
      return TEXT.PERSONA_ICON_WAND;
    default:
      return key;
  }
}

export function accentLabel(token: string): string {
  switch (token) {
    case 'primary':
      return TEXT.PERSONA_ACCENT_PRIMARY;
    case 'ai':
      return TEXT.PERSONA_ACCENT_AI;
    case 'success':
      return TEXT.PERSONA_ACCENT_SUCCESS;
    case 'warning':
      return TEXT.PERSONA_ACCENT_WARNING;
    case 'neutral':
      return TEXT.PERSONA_ACCENT_NEUTRAL;
    default:
      return token;
  }
}

export function accentSwatchClass(token: string): string {
  switch (token) {
    case 'primary':
      return 'bg-[var(--as-primary)]';
    case 'ai':
      return 'bg-[var(--as-ai,var(--as-primary))]';
    case 'success':
      return 'bg-[var(--as-success)]';
    case 'warning':
      return 'bg-[var(--as-warning)]';
    default:
      return 'bg-[var(--as-muted-fg)]';
  }
}

export function joinClass(...values: Array<string | null | false | undefined>): string {
  return values.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Reply language / locale metadata
// ---------------------------------------------------------------------------

export function responseLanguageOptions(): { value: string; label: string }[] {
  return [
    { value: 'auto', label: TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE_AUTO },
    ...localeOptions([...SHIPPED_LOCALES]),
  ];
}

export function isShippedResponseLanguage(code: string | undefined): boolean {
  if (!code || code === 'auto') {
    return true;
  }
  return (SHIPPED_LOCALES as readonly string[]).some(
    (locale) => locale.toLowerCase() === code.toLowerCase()
  );
}

export function replyLanguageName(code: string | undefined): string | null {
  if (!code || code === 'auto') {
    return null;
  }
  const label = localeLabel(code);
  return label ? label.label : code;
}

export interface PersonaLocaleRow {
  code: string;
  label: string;
  /** Editable variant value (empty means inherit from the source persona). */
  name: string;
  description: string;
  languageNotes: string;
  /** Read-only fallback shown as the placeholder for an inherited row. */
  inheritedName: string;
  inheritedDescription: string;
  localized: boolean;
  isSource: boolean;
  status: string | null;
  source: string | null;
}

/**
 * The six shipped locale rows. The source locale falls back to the persona's
 * own name/description; any other missing variant is shown as not localized
 * (never as a raw key). Rows are editable in v1 (name/description/notes);
 * instructions stay shared and English-only.
 */
export function localeRows(
  detail: Pick<PersonaDetailView, 'name' | 'description' | 'defaultLocale' | 'locales'> | null,
  fallback: { name?: string; description?: string } = {}
): PersonaLocaleRow[] {
  const defaultLocale = detail?.defaultLocale || 'en';
  const sourceName = detail?.name || fallback.name || '';
  const sourceDescription = detail?.description || fallback.description || '';
  return SHIPPED_LOCALES.map((code) => {
    const variant = (detail?.locales ?? [])
      .filter((entry) => entry.locale.toLowerCase() === code.toLowerCase())
      .sort((a, b) => b.revision - a.revision)[0];
    const isSource = code.toLowerCase() === defaultLocale.toLowerCase();
    return {
      code,
      label: localeLabel(code)?.label ?? code,
      name: variant?.name ?? '',
      description: variant?.description ?? '',
      languageNotes: variant?.languageNotes ?? '',
      inheritedName: sourceName,
      inheritedDescription: sourceDescription,
      localized: isSource || Boolean(variant),
      isSource,
      status: variant?.status ?? null,
      source: variant?.source ?? null,
    };
  });
}

// ---------------------------------------------------------------------------
// Template analysis (mirrors template-prompt-field's validation, and the
// restricted renderer's caps). Kept here so Save can block before IPC.
// ---------------------------------------------------------------------------

const TOKEN_PATTERN = /\{\{[ \t\n\r\f\v]*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)[ \t\n\r\f\v]*\}\}/g;
const UNSUPPORTED_MARKERS = ['{{', '{%', '{#'];
const MAX_SUBSTITUTIONS = 100;
const encoder = new TextEncoder();

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (index + 1 >= value.length || next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function containsUnsupportedMarker(fragment: string): boolean {
  return UNSUPPORTED_MARKERS.some((marker) => fragment.includes(marker));
}

function hasUnsupportedSyntax(value: string, matches: RegExpMatchArray[]): boolean {
  let last = 0;
  for (const match of matches) {
    const start = match.index ?? 0;
    if (containsUnsupportedMarker(value.slice(last, start))) {
      return true;
    }
    last = start + match[0].length;
  }
  return containsUnsupportedMarker(value.slice(last));
}

export interface TemplateAnalysis {
  bytes: number;
  substitutions: number;
  unknown: string[];
  unsupported: boolean;
  invalidEncoding: boolean;
  tooMany: boolean;
  overLimit: boolean;
}

export function analyzeTemplate(value: string, maxBytes = 8192): TemplateAnalysis {
  const allowed = new Set<string>(DESKTOP_PERSONA_VARIABLES);
  const matches = Array.from(value.matchAll(new RegExp(TOKEN_PATTERN)));
  const unknown = new Set<string>();
  for (const match of matches) {
    const name = match[1] ?? '';
    if (!allowed.has(name)) {
      unknown.add(name);
    }
  }
  const bytes = encoder.encode(value).length;
  return {
    bytes,
    substitutions: matches.length,
    unknown: [...unknown].sort(),
    unsupported: hasUnsupportedSyntax(value, matches),
    invalidEncoding: hasLoneSurrogate(value),
    tooMany: matches.length > MAX_SUBSTITUTIONS,
    overLimit: bytes > maxBytes,
  };
}

export function templateIsValid(analysis: TemplateAnalysis): boolean {
  return (
    !analysis.invalidEncoding &&
    !analysis.unsupported &&
    !analysis.tooMany &&
    !analysis.overLimit &&
    analysis.unknown.length === 0
  );
}

/** Display-only sample render; null means "fix the template to preview it". */
export function renderSamplePreview(value: string): string | null {
  const analysis = analyzeTemplate(value);
  if (!templateIsValid(analysis)) {
    return null;
  }
  if (!value.trim()) {
    return '';
  }
  return value.replace(TOKEN_PATTERN, (token, key: string) => {
    return (PERSONA_PREVIEW_SAMPLES as Record<string, string>)[key] ?? token;
  });
}

export function previewTokenEstimate(rendered: string): number {
  return Math.ceil(rendered.length / 4);
}

export function templateVariables(): TemplateVariable[] {
  return DESKTOP_PERSONA_VARIABLES.map((key) => ({ key }));
}

// ---------------------------------------------------------------------------
// Tool matrix adapter
// ---------------------------------------------------------------------------

const RISK_MAP: Record<ToolRiskClass, ToolAccessItem['risk']> = {
  'read-only': 'read',
  'state-changing': 'state-changing',
  destructive: 'destructive',
};

export function buildToolItems(
  catalog: PersonaToolCatalogEntry[],
  toolRows: ToolCatalogEntry[]
): ToolAccessItem[] {
  const rows = new Map(toolRows.filter((row) => row.source === 'native').map((row) => [row.name, row]));
  const groups = categoryMeta();
  return catalog
    .filter((entry) => entry.alwaysOn || entry.personaSelectable)
    .map((entry) => {
      const row = rows.get(entry.key);
      const category = row?.category;
      const group = category ? groups[category]?.label ?? category : TEXT.PERSONA_TOOLS_GROUP_OTHER;
      const available = entry.alwaysOn ? entry.entitled : entry.personaSelectable && entry.entitled;
      return {
        key: entry.key,
        label: entry.key,
        description: row?.description,
        group,
        risk: row ? RISK_MAP[row.risk] : undefined,
        requiresApproval: row ? row.risk === 'destructive' || row.risk === 'state-changing' : false,
        available,
        reason: available ? undefined : TEXT.PERSONA_TOOLS_NOT_AVAILABLE,
        alwaysOn: entry.alwaysOn,
      };
    })
    .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
}

export function defaultToolKeys(catalog: PersonaToolCatalogEntry[]): string[] {
  return catalog
    .filter((entry) => entry.personaSelectable && !entry.alwaysOn && entry.entitled)
    .map((entry) => entry.key);
}

// ---------------------------------------------------------------------------
// Skills adapter (the trusted app-skill channel)
// ---------------------------------------------------------------------------

export interface PersonaSkillRow {
  key: string;
  name: string;
  activation: 'always' | 'off';
  orphan: boolean;
}

export function buildSkillRows(
  apps: ToolAppView[],
  defaults: PersonaDetailView['skillDefaults']
): PersonaSkillRow[] {
  const rows = new Map<string, PersonaSkillRow>();
  for (const app of apps) {
    if (!app.app.enabled || !app.app.skill?.trim()) {
      continue;
    }
    const existing = defaults.find((entry) => entry.skillKey === app.app.id);
    rows.set(app.app.id, {
      key: app.app.id,
      name: app.app.name,
      activation: existing?.activation === 'always' ? 'always' : 'off',
      orphan: false,
    });
  }
  for (const entry of defaults) {
    if (!rows.has(entry.skillKey)) {
      rows.set(entry.skillKey, {
        key: entry.skillKey,
        name: entry.skillKey,
        activation: entry.activation === 'always' ? 'always' : 'off',
        orphan: true,
      });
    }
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Library labels — every visible string resolves through TEXT.
// ---------------------------------------------------------------------------

export function templatePromptLabels(): Partial<TemplatePromptFieldLabels> {
  return {
    label: TEXT.PERSONA_FIELD_INSTRUCTIONS,
    placeholder: TEXT.PERSONA_PROMPT_PLACEHOLDER,
    hint: TEXT.PERSONA_FIELD_INSTRUCTIONS_HINT,
    variablesLabel: TEXT.PERSONA_VARIABLES_LABEL,
    variablesHint: TEXT.PERSONA_VARIABLES_HINT,
    insertVariable: (key) => TEXT.PERSONA_INSERT_VARIABLE.replace('{{key}}', `{{${key}}}`),
    byteCount: (bytes, max) => interpolate(TEXT.PERSONA_BYTE_COUNT, { bytes, max }),
    softWarning: (max) => interpolate(TEXT.PERSONA_SOFT_WARNING, { max }),
    overLimit: (max) => interpolate(TEXT.PERSONA_OVER_LIMIT, { max }),
    tooManySubstitutions: (max) => interpolate(TEXT.PERSONA_TOO_MANY_SUBSTITUTIONS, { max }),
    unsupportedSyntax: TEXT.PERSONA_UNSUPPORTED_SYNTAX,
    invalidEncoding: TEXT.PERSONA_INVALID_ENCODING,
    unknownTokens: (tokens) => interpolate(TEXT.PERSONA_UNKNOWN_TOKENS, { tokens: tokens.join(', ') }),
    preview: TEXT.PERSONA_PREVIEW_TITLE,
    emptyVariables: TEXT.PERSONA_NO_VARIABLES,
  };
}

export function toolMatrixLabels(): Partial<ToolAccessMatrixLabels> {
  return {
    selectGroup: (group) => interpolate(TEXT.PERSONA_MATRIX_SELECT_GROUP, { group }),
    groupCount: (selected, available) =>
      interpolate(TEXT.PERSONA_MATRIX_GROUP_COUNT, { selected, available }),
    alwaysAvailable: TEXT.PERSONA_MATRIX_ALWAYS,
    alwaysAvailableReason: TEXT.PERSONA_MATRIX_ALWAYS_REASON,
    unavailable: TEXT.PERSONA_TOOLS_NOT_AVAILABLE,
    requiresApproval: TEXT.PERSONA_MATRIX_REQUIRES_APPROVAL,
    riskRead: TEXT.PERSONA_RISK_READ,
    riskExternal: TEXT.PERSONA_RISK_EXTERNAL,
    riskNeedsApproval: TEXT.PERSONA_RISK_STATE,
    riskAlwaysApproval: TEXT.PERSONA_RISK_DESTRUCTIVE,
    riskPhi: TEXT.PERSONA_RISK_PHI,
    empty: TEXT.PERSONA_MATRIX_EMPTY,
    staleGroup: TEXT.PERSONA_MATRIX_STALE_GROUP,
    staleTool: (key) => interpolate(TEXT.PERSONA_MATRIX_STALE_TOOL, { key }),
    staleReason: TEXT.PERSONA_MATRIX_STALE_REASON,
    remove: TEXT.PERSONA_MATRIX_REMOVE,
    removeTool: (label) => interpolate(TEXT.PERSONA_MATRIX_REMOVE_TOOL, { label }),
  };
}

export function personaLabels(): Partial<AdminResourceTableLabels> {
  return {
    searchLabel: TEXT.PERSONA_SEARCH_LABEL,
    searchPlaceholder: TEXT.PERSONA_LIST_SEARCH_PLACEHOLDER,
    filtersLabel: TEXT.PERSONA_LIST_FILTERS,
    actions: TEXT.PERSONA_ACTIONS,
    selectAll: TEXT.PERSONA_SELECT_ALL,
    selectRow: (label) => interpolate(TEXT.PERSONA_SELECT_ROW, { label }),
    status: TEXT.PERSONA_STATUS,
    scope: TEXT.PERSONA_LIST_FILTER_SCOPE,
    defaultBadge: TEXT.PERSONA_DEFAULT_BADGE,
    empty: TEXT.PERSONA_LIST_EMPTY,
    emptyFiltered: TEXT.PERSONA_LIST_EMPTY_FILTERED,
    loading: TEXT.PERSONA_LOADING,
    resultCount: (shown, total) => interpolate(TEXT.PERSONA_RESULT_COUNT, { shown, total }),
    selectionCount: (count) => interpolate(TEXT.PERSONA_SELECTION_COUNT, { count }),
    clearSelection: TEXT.PERSONA_CLEAR_SELECTION,
    bulkLimitReached: (max) => interpolate(TEXT.PERSONA_BULK_LIMIT, { max }),
    previousPage: TEXT.PERSONA_PREVIOUS_PAGE,
    nextPage: TEXT.PERSONA_NEXT_PAGE,
    page: (page, total) => interpolate(TEXT.PERSONA_PAGE, { page, total }),
    retry: TEXT.PERSONA_RETRY,
  };
}

export function formatPersonaDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}
