import { describe, it, expect } from 'vitest';
import { CONFIG_SCHEMA_VERSION, upgradeConfig } from '@shared/config/configVersion';
import { mergeWithDefaults } from '@shared/config/AppConfig';

describe('config schema v3 persona default-on migration', () => {
  it('targets schema version 3', () => {
    expect(CONFIG_SCHEMA_VERSION).toBe(3);
  });

  it('flips a v2 profile with personas.enabled false on, preserving defaultPersonaId', () => {
    const upgraded = upgradeConfig({
      schemaVersion: 2,
      language: 'en',
      personas: { enabled: false, defaultPersonaId: 'persona-1' },
    });
    expect(upgraded.schemaVersion).toBe(3);
    expect(upgraded.personas).toEqual({ enabled: true, defaultPersonaId: 'persona-1' });
    expect(mergeWithDefaults(upgraded).personas).toEqual({
      enabled: true,
      defaultPersonaId: 'persona-1',
      mediaUploadEnabled: true,
      localizeEnabled: false,
      localizeAvailable: false,
      localizeDisabledReason: 'disabled',
    });
  });

  it('yields personas enabled for a v2 profile without personas', () => {
    const upgraded = upgradeConfig({ schemaVersion: 2, language: 'en' });
    expect(upgraded.schemaVersion).toBe(3);
    expect(mergeWithDefaults(upgraded).personas).toEqual({
      enabled: true,
      defaultPersonaId: null,
      mediaUploadEnabled: true,
      localizeEnabled: false,
      localizeAvailable: false,
      localizeDisabledReason: 'disabled',
    });
  });

  it('leaves an explicit v3 disabled flag untouched', () => {
    const stored = {
      schemaVersion: 3,
      language: 'en',
      personas: { enabled: false, defaultPersonaId: null },
    };
    const upgraded = upgradeConfig(stored);
    expect(upgraded).toEqual(stored);
    expect(mergeWithDefaults(upgraded).personas).toEqual({
      enabled: false,
      defaultPersonaId: null,
      mediaUploadEnabled: true,
      localizeEnabled: false,
      localizeAvailable: false,
      localizeDisabledReason: 'disabled',
    });
  });

  it('keeps the v2 usage pricing upgrade in the chain', () => {
    const upgraded = upgradeConfig({
      schemaVersion: 1,
      personas: { enabled: false, defaultPersonaId: null },
      usage: { pricing: [{ model: 'm', inputPerMillion: 1.5, outputPerMillion: 3 }] },
    });
    expect(upgraded.schemaVersion).toBe(3);
    expect(upgraded.personas).toEqual({ enabled: true, defaultPersonaId: null });
    expect(upgraded.usage).toEqual({
      pricing: [{ model: 'm', inputMicrosPerMillion: 1_500_000, outputMicrosPerMillion: 3_000_000 }],
    });
  });
});
