import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  mergeWithDefaults,
  sanitizeConfigForSave,
} from '@shared/config/AppConfig';

describe('plan 87d persona feature flag (T3)', () => {
  it('defaults on with no default persona', () => {
    expect(DEFAULT_CONFIG.personas).toEqual({
      enabled: true,
      defaultPersonaId: null,
      mediaUploadEnabled: true,
    });
    expect(mergeWithDefaults({}).personas).toEqual({
      enabled: true,
      defaultPersonaId: null,
      mediaUploadEnabled: true,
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
    });
    const saved = sanitizeConfigForSave(merged);
    expect(saved.personas).toEqual({
      enabled: true,
      defaultPersonaId: 'persona-1',
      mediaUploadEnabled: true,
    });
  });

  it('keeps an explicit disabled flag as the rollback kill-switch', () => {
    const merged = mergeWithDefaults({
      personas: { enabled: false, defaultPersonaId: 'persona-1' },
    });
    expect(merged.personas).toEqual({
      enabled: false,
      defaultPersonaId: 'persona-1',
      mediaUploadEnabled: true,
    });
    const saved = sanitizeConfigForSave(merged);
    expect(saved.personas).toEqual({
      enabled: false,
      defaultPersonaId: 'persona-1',
      mediaUploadEnabled: true,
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
