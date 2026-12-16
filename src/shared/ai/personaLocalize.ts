import { AiTask } from '@shared/types';
import type { PersonaLocalizeAvailability } from '@shared/types';
import { resolveTaskModel } from '@shared/ai/tasks';
import type { AppConfig } from '@shared/config/AppConfig';

export const PERSONA_LOCALIZE_MAX_TARGETS = 5;
export const PERSONA_LOCALIZE_MAX_NAME = 40;
export const PERSONA_LOCALIZE_MAX_DESCRIPTION = 120;
export const PERSONA_LOCALIZE_MAX_NOTES = 500;
export const PERSONA_LOCALIZE_SOURCE_LOCALES = ['en', 'el', 'es', 'de', 'fr', 'zh-Hans'] as const;

type AvailabilityConfig = Pick<
  AppConfig,
  'personas' | 'taskAssignments' | 'providers' | 'defaultProviderId' | 'defaultChatModelId'
>;

/**
 * Plan 250 / ADR-0087 availability: the feature flag and a resolved task
 * assignment are BOTH required. The task never falls back to chat. The
 * snapshot fields below are derived and never persisted.
 */
export function personaLocalizeAvailability(config: AvailabilityConfig): PersonaLocalizeAvailability {
  if (config.personas?.enabled !== true || config.personas?.localizeEnabled !== true) {
    return { available: false, disabledReason: 'disabled' };
  }
  const resolved = resolveTaskModel(
    config as Parameters<typeof resolveTaskModel>[0],
    AiTask.PERSONA_LOCALIZE,
    null
  );
  if (!resolved) {
    return { available: false, disabledReason: 'unassigned' };
  }
  return { available: true, disabledReason: null };
}

/** Attach the non-persisted derived availability to a config snapshot. */
export function withPersonaLocalizeAvailability<T extends AvailabilityConfig>(
  config: T
): T & {
  localizeAvailable?: boolean;
  localizeDisabledReason?: AppConfig['localizeDisabledReason'];
} {
  const availability = personaLocalizeAvailability(config);
  return {
    ...config,
    localizeAvailable: availability.available,
    localizeDisabledReason: availability.disabledReason,
    personas: {
      ...config.personas,
      localizeAvailable: availability.available,
      localizeDisabledReason: availability.disabledReason,
    },
  };
}

export function isCanonicalPersonaLocalizeLocale(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (PERSONA_LOCALIZE_SOURCE_LOCALES as readonly string[]).includes(value)
  );
}
