import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  mergeWithDefaults,
  sanitizeConfigForSave,
} from '@shared/config/AppConfig';
import { AiTask, LLMProviderType } from '@shared/types';
import { personaLocalizeAvailability } from '@shared/ai/personaLocalize';

const provider = {
  ...DEFAULT_CONFIG.providers[0],
  id: 'p1',
  type: LLMProviderType.OPENAI,
  availableModels: [
    {
      id: 'm-localize',
      name: 'Localize',
      providerType: LLMProviderType.OPENAI,
      providerId: 'p1',
    },
  ],
};

describe('plan 87d persona feature flag (T3)', () => {
  it('defaults on with no default persona', () => {
    expect(DEFAULT_CONFIG.personas).toEqual({
      enabled: true,
      defaultPersonaId: null,
      mediaUploadEnabled: true,
      localizeEnabled: false,
    });
    expect(mergeWithDefaults({}).personas).toEqual({
      enabled: true,
      defaultPersonaId: null,
      mediaUploadEnabled: true,
      localizeEnabled: false,
      localizeAvailable: false,
      localizeDisabledReason: 'disabled',
    });
  });

  it('round-trips an enabled flag and default id', () => {
    const merged = mergeWithDefaults({
      personas: { enabled: true, defaultPersonaId: 'persona-1' },
    });
    expect(merged.personas).toEqual({
      enabled: true,
      defaultPersonaId: 'persona-1',
      mediaUploadEnabled: true,
      localizeEnabled: false,
      localizeAvailable: false,
      localizeDisabledReason: 'disabled',
    });
    const saved = sanitizeConfigForSave(merged);
    expect(saved.personas).toEqual({
      enabled: true,
      defaultPersonaId: 'persona-1',
      mediaUploadEnabled: true,
      localizeEnabled: false,
    });
    expect('localizeAvailable' in saved.personas).toBe(false);
    expect('localizeAvailable' in saved).toBe(false);
    expect('localizeDisabledReason' in saved).toBe(false);
    expect(merged.localizeAvailable).toBe(false);
    expect(merged.localizeDisabledReason).toBe('disabled');
  });

  it('keeps an explicit disabled flag as the rollback kill-switch', () => {
    const merged = mergeWithDefaults({
      personas: { enabled: false, defaultPersonaId: 'persona-1' },
    });
    expect(merged.personas).toEqual({
      enabled: false,
      defaultPersonaId: 'persona-1',
      mediaUploadEnabled: true,
      localizeEnabled: false,
      localizeAvailable: false,
      localizeDisabledReason: 'disabled',
    });
    const saved = sanitizeConfigForSave(merged);
    expect(saved.personas).toEqual({
      enabled: false,
      defaultPersonaId: 'persona-1',
      mediaUploadEnabled: true,
      localizeEnabled: false,
    });
  });

  it('defaults to enabled on malformed stored values', () => {
    const merged = mergeWithDefaults({
      personas: { enabled: 'yes', defaultPersonaId: 42 },
    } as never);
    expect(merged.personas.enabled).toBe(true);
    const saved = sanitizeConfigForSave(merged);
    expect(saved.personas).toEqual({
      enabled: true,
      defaultPersonaId: null,
      mediaUploadEnabled: true,
      localizeEnabled: false,
    });
  });

  it('keeps an explicit mediaUploadEnabled false as the media rollback flag', () => {
    const merged = mergeWithDefaults({
      personas: { enabled: true, defaultPersonaId: null, mediaUploadEnabled: false },
    });
    expect(merged.personas.mediaUploadEnabled).toBe(false);
    expect(sanitizeConfigForSave(merged).personas.mediaUploadEnabled).toBe(false);
  });
});

describe('plan 250 persona localization flag and availability', () => {
  it('defaults the localization flag off and reports disabled', () => {
    expect(DEFAULT_CONFIG.personas.localizeEnabled).toBe(false);
    expect(personaLocalizeAvailability(DEFAULT_CONFIG)).toEqual({
      available: false,
      disabledReason: 'disabled',
    });
  });

  it('requires both the flag and an assigned persona_localize model', () => {
    const offButAssigned = mergeWithDefaults({
      providers: [provider],
      taskAssignments: { [AiTask.PERSONA_LOCALIZE]: 'm-localize' },
    });
    expect(offButAssigned.taskAssignments[AiTask.PERSONA_LOCALIZE]).toMatch(/m-localize/);
    expect(offButAssigned.personas).toMatchObject({
      localizeEnabled: false,
      localizeAvailable: false,
      localizeDisabledReason: 'disabled',
    });

    const onButUnassigned = mergeWithDefaults({
      providers: [provider],
      personas: { enabled: true, defaultPersonaId: null, localizeEnabled: true },
    });
    expect(onButUnassigned.personas).toMatchObject({
      localizeEnabled: true,
      localizeAvailable: false,
      localizeDisabledReason: 'unassigned',
    });

    const available = mergeWithDefaults({
      providers: [provider],
      taskAssignments: { [AiTask.PERSONA_LOCALIZE]: 'm-localize' },
      personas: { enabled: true, defaultPersonaId: null, localizeEnabled: true },
    });
    expect(available.personas).toMatchObject({
      localizeEnabled: true,
      localizeAvailable: true,
      localizeDisabledReason: null,
    });
    expect(sanitizeConfigForSave(available).personas).toEqual({
      enabled: true,
      defaultPersonaId: null,
      mediaUploadEnabled: true,
      localizeEnabled: true,
    });
  });

  it('never falls back to the chat model for persona localization', () => {
    const merged = mergeWithDefaults({
      providers: [provider],
      taskAssignments: { [AiTask.CHAT]: 'm-localize', [AiTask.PERSONA_LOCALIZE]: null },
      personas: { enabled: true, defaultPersonaId: null, localizeEnabled: true },
    });
    expect(merged.personas.localizeAvailable).toBe(false);
    expect(merged.personas.localizeDisabledReason).toBe('unassigned');
  });

  it('round-trips localizeEnabled through save sanitization', () => {
    const merged = mergeWithDefaults({
      providers: [provider],
      personas: { enabled: true, defaultPersonaId: null, localizeEnabled: true },
    });
    expect(merged.personas.localizeEnabled).toBe(true);
    expect(sanitizeConfigForSave(merged).personas.localizeEnabled).toBe(true);
  });
});
