import { useCallback, useState } from 'react';
import type { AppConfig } from '@shared/config/AppConfig';
import { AiTask, type TaskAssignmentMap } from '@shared/types';
import type { EgressMode } from '@shared/egress';
import type { ToolClassDefaults } from '@shared/turns';
import { DEFAULT_LOCALE, normalizeLocale } from '@shared/i18n';

export type ToolPresetId = 'cautious' | 'trusted' | 'manual';

export const TOOL_PRESET_DEFAULTS: Record<ToolPresetId, ToolClassDefaults> = {
  cautious: { stateChanging: 'standard' },
  trusted: { stateChanging: 'never' },
  manual: { readOnly: 'always_ask', stateChanging: 'always_ask' },
};

export function presetFromDefaults(defaults: ToolClassDefaults): ToolPresetId | 'custom' {
  for (const [key, value] of Object.entries(TOOL_PRESET_DEFAULTS)) {
    if (JSON.stringify(value) === JSON.stringify(defaults)) {
      return key as ToolPresetId;
    }
  }
  return 'custom';
}

export interface SetupDraft {
  language: string;
  voice: {
    enabled: boolean;
    speakReplies: boolean;
    language: string;
  };
  classDefaults: ToolClassDefaults;
  grantedRoots: string[];
  egressMode: EgressMode;
  clipboardEnabled: boolean;
  taskOverrides: Partial<Record<AiTask, string | null>>;
  providerDeferred: boolean;
  chatDeferred: boolean;
}

export function draftFromConfig(config: AppConfig): SetupDraft {
  return {
    language: normalizeLocale(config.language) ?? DEFAULT_LOCALE,
    voice: {
      enabled: config.voice?.enabled !== false,
      speakReplies: config.voice?.speakReplies === true,
      language: config.voice?.language ?? 'auto',
    },
    classDefaults: config.tools?.classDefaults ?? TOOL_PRESET_DEFAULTS.cautious,
    grantedRoots: [...(config.tools?.grantedRoots ?? [])],
    egressMode: config.egress?.mode ?? 'off',
    clipboardEnabled: config.clipboard?.enabled === true,
    taskOverrides: {},
    providerDeferred: false,
    chatDeferred: false,
  };
}

export function buildSetupPatch(config: AppConfig, draft: SetupDraft): Partial<AppConfig> {
  const patch: Partial<AppConfig> = {};
  if (draft.language && (normalizeLocale(draft.language) ?? DEFAULT_LOCALE) !== (normalizeLocale(config.language) ?? DEFAULT_LOCALE)) {
    patch.language = normalizeLocale(draft.language) ?? DEFAULT_LOCALE;
    patch.languageExplicit = true;
  }
  patch.voice = {
    ...config.voice,
    enabled: draft.voice.enabled,
    speakReplies: draft.voice.speakReplies,
    language: draft.voice.language,
  };
  patch.tools = {
    ...config.tools,
    classDefaults: draft.classDefaults,
    grantedRoots: draft.grantedRoots,
  };
  patch.egress = { ...config.egress, mode: draft.egressMode };
  patch.clipboard = { ...config.clipboard, enabled: draft.clipboardEnabled };
  if (Object.keys(draft.taskOverrides).length > 0) {
    const merged: TaskAssignmentMap = { ...config.taskAssignments };
    for (const [task, value] of Object.entries(draft.taskOverrides)) {
      merged[task as AiTask] = value;
    }
    patch.taskAssignments = merged;
  }
  return patch;
}

export function effectiveAssignment(config: AppConfig, draft: SetupDraft, task: AiTask): string | null {
  if (task in draft.taskOverrides) {
    return draft.taskOverrides[task] ?? null;
  }
  return config.taskAssignments?.[task] ?? (task === AiTask.CHAT ? config.defaultChatModelId ?? null : null);
}

export function useSetupWizardDraft(config: AppConfig): {
  draft: SetupDraft;
  updateDraft: (updater: (current: SetupDraft) => SetupDraft) => void;
  patchDraft: (patch: Partial<SetupDraft>) => void;
} {
  const [draft, setDraft] = useState<SetupDraft>(() => draftFromConfig(config));
  const updateDraft = useCallback((updater: (current: SetupDraft) => SetupDraft): void => {
    setDraft(updater);
  }, []);
  const patchDraft = useCallback((patch: Partial<SetupDraft>): void => {
    setDraft((current) => ({ ...current, ...patch }));
  }, []);
  return { draft, updateDraft, patchDraft };
}
