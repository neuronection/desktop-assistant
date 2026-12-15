/**
 * Plan 87d — the shared persona projection.
 *
 * The variable allowlist is the desktop projection of the family contract
 * (`dev/contracts/personas/README.md`). The main process is authoritative;
 * the settings editor imports the same list to validate a draft and to offer
 * variable chips, so the two can never drift.
 *
 * `PERSONA_PREVIEW_SAMPLES` are fixed, non-personal example values. Preview
 * text is display-only and is never sent to a provider or persisted.
 */

import type { PersonaAvatar, PersonaTag } from './types';

/** Local content-addressed media scheme (plan 253). */
export const PERSONA_MEDIA_SCHEME = 'persona-media';
export const PERSONA_MEDIA_ASSET_ID_RE = /^[0-9a-f]{64}$/;
export const PERSONA_MEDIA_PATH_RE = /^\/api\/v1\/personas\/media\/([0-9a-f]{64})(?:\/thumb)?$/;

export function isPersonaMediaAssetId(value: unknown): value is string {
  return typeof value === 'string' && PERSONA_MEDIA_ASSET_ID_RE.test(value);
}

export function personaMediaUrl(assetId: string, thumb = false): string {
  return `${PERSONA_MEDIA_SCHEME}://asset/${assetId}${thumb ? '/thumb' : ''}`;
}

/** Contract (snake_case) media shapes used by persona packs and fixtures. */
export interface ContractPersonaTag {
  label: string;
  icon?: string;
  image_url?: string;
  asset_id?: string;
  url?: string;
}

export interface ContractPersonaAvatar {
  data_url?: string;
  asset_id?: string;
  url?: string;
}

export interface ContractPersonaMedia {
  avatar: ContractPersonaAvatar | null;
  tags: ContractPersonaTag[];
}

/** Desktop IPC camelCase media → contract snake_case pack shape. */
export function personaMediaToContract(input: {
  avatar?: PersonaAvatar | null;
  tags?: PersonaTag[];
}): ContractPersonaMedia {
  const avatar = input.avatar;
  const contractAvatar: ContractPersonaAvatar | null = avatar
    ? {
        ...(avatar.dataUrl ? { data_url: avatar.dataUrl } : {}),
        ...(avatar.assetId ? { asset_id: avatar.assetId } : {}),
        ...(avatar.assetId && avatar.url ? { url: avatar.url } : {}),
      }
    : null;
  return {
    avatar: contractAvatar && (contractAvatar.data_url || contractAvatar.asset_id) ? contractAvatar : null,
    tags: (input.tags ?? []).map((tag) => ({
      label: tag.label,
      ...(tag.icon ? { icon: tag.icon } : {}),
      ...(tag.imageUrl ? { image_url: tag.imageUrl } : {}),
      ...(tag.assetId ? { asset_id: tag.assetId } : {}),
      ...(tag.assetId && tag.url ? { url: tag.url } : {}),
    })),
  };
}

/** Contract snake_case pack media → desktop IPC camelCase payload shape. */
export function personaMediaFromContract(input: {
  avatar?: ContractPersonaAvatar | null;
  tags?: ContractPersonaTag[];
}): { avatar: PersonaAvatar | null; tags: PersonaTag[] } {
  const avatar = input.avatar;
  const contractAvatar: PersonaAvatar | null =
    avatar && (avatar.data_url || avatar.asset_id)
      ? {
          ...(avatar.data_url ? { dataUrl: avatar.data_url } : {}),
          ...(avatar.asset_id ? { assetId: avatar.asset_id } : {}),
          ...(avatar.asset_id && avatar.url ? { url: avatar.url } : {}),
        }
      : null;
  return {
    avatar: contractAvatar,
    tags: (input.tags ?? []).map((tag) => ({
      label: tag.label,
      ...(tag.icon ? { icon: tag.icon } : {}),
      ...(tag.image_url ? { imageUrl: tag.image_url } : {}),
      ...(tag.asset_id ? { assetId: tag.asset_id } : {}),
      ...(tag.asset_id && tag.url ? { url: tag.url } : {}),
    })),
  };
}

/** Contract icon vocabulary (`contracts/personas/persona.schema.json`). */
export const PERSONA_ICON_TOKENS = [
  'sparkles',
  'compass',
  'briefcase',
  'graduation-cap',
  'heart-pulse',
  'search',
  'focus',
  'book-open',
  'message-circle',
  'wand',
] as const;

export type PersonaIconToken = (typeof PERSONA_ICON_TOKENS)[number];

/** Contract accent tokens (`contracts/personas/persona.schema.json`). */
export const PERSONA_ACCENT_TOKENS = ['primary', 'ai', 'success', 'warning', 'neutral'] as const;

export type PersonaAccentToken = (typeof PERSONA_ACCENT_TOKENS)[number];

export const PERSONA_DEFAULT_ICON: PersonaIconToken = 'sparkles';
export const PERSONA_DEFAULT_ACCENT: PersonaAccentToken = 'neutral';

export function isPersonaIconToken(value: unknown): value is PersonaIconToken {
  return typeof value === 'string' && (PERSONA_ICON_TOKENS as readonly string[]).includes(value);
}

export function isPersonaAccentToken(value: unknown): value is PersonaAccentToken {
  return (
    typeof value === 'string' && (PERSONA_ACCENT_TOKENS as readonly string[]).includes(value)
  );
}

export function normalizePersonaIconToken(value: unknown): PersonaIconToken {
  return isPersonaIconToken(value) ? value : PERSONA_DEFAULT_ICON;
}

export function normalizePersonaAccentToken(value: unknown): PersonaAccentToken {
  return isPersonaAccentToken(value) ? value : PERSONA_DEFAULT_ACCENT;
}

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

export type DesktopPersonaVariable = (typeof DESKTOP_PERSONA_VARIABLES)[number];

/** Stable sample values shown in the editor preview (never real user data). */
export const PERSONA_PREVIEW_SAMPLES: Record<DesktopPersonaVariable, string> = {
  now: '12 December 2026, 10:30',
  today: '12 December 2026',
  time: '10:30',
  timezone: 'UTC',
  day_of_week: 'Friday',
  locale: 'en',
  ui_locale: 'en',
  'user.display_name': 'Alex Example',
  'user.first_name': 'Alex',
  'product.name': 'Desktop Assistant',
  'product.version': '0.13.1',
  'conversation.title': 'Weekly planning',
  response_language: 'English',
  'device.os': 'Linux',
  'workspace.name': 'Desktop',
};
