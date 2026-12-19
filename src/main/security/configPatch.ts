import type { AppConfig, ToolPolicySettings } from '@shared/config/AppConfig';
import type { ToolClassDefaults } from '@shared/turns';

function sanitizeClassDefaults(value: ToolClassDefaults | undefined, fallback: ToolClassDefaults): ToolClassDefaults {
  const next: ToolClassDefaults = { ...fallback };
  if (value?.readOnly === 'run' || value?.readOnly === 'always_ask') {
    next.readOnly = value.readOnly;
  }
  if (value?.stateChanging === 'standard' || value?.stateChanging === 'never' || value?.stateChanging === 'always_ask') {
    next.stateChanging = value.stateChanging;
  }
  return next;
}

function sanitizeToolsPatch(
  incoming: Partial<ToolPolicySettings> | undefined,
  current: ToolPolicySettings,
  allowSetupTools: boolean
): ToolPolicySettings {
  if (!incoming || !allowSetupTools) {
    return current;
  }
  const currentRoots = new Set(current.grantedRoots ?? []);
  const roots = Array.isArray(incoming.grantedRoots)
    ? incoming.grantedRoots.filter((root): root is string => typeof root === 'string' && currentRoots.has(root))
    : current.grantedRoots;
  return {
    ...current,
    grantedRoots: roots,
    classDefaults: sanitizeClassDefaults(incoming.classDefaults, current.classDefaults ?? {}),
    indexedRoots: (current.indexedRoots ?? []).filter((root) => roots.includes(root)),
  };
}

/** Field-allowlisted renderer config patch: main-owned tool grants, roots, MCP apps and provider endpoints cannot be forged. */
export function sanitizeConfigPatch(
  incoming: Partial<AppConfig>,
  current: AppConfig,
  options: { allowSetupTools?: boolean } = {}
): Partial<AppConfig> {
  const next: Partial<AppConfig> = {};
  const safeKeys: Array<keyof AppConfig> = [
    'theme', 'language', 'languageExplicit', 'preferences', 'window', 'conversation', 'voice',
    'behavior', 'updates', 'usage', 'egress', 'clipboard', 'commands', 'decision', 'memory',
    'defaultChatModelId', 'taskAssignments', 'taskFallbackAssignments',
  ];
  for (const key of safeKeys) {
    if (incoming[key] !== undefined) {
      (next as Record<string, unknown>)[key] = incoming[key];
    }
  }
  if (next.voice && typeof next.voice === 'object') {
    next.voice = {
      ...(next.voice as AppConfig['voice']),
      speechHudDisplayId: current.voice.speechHudDisplayId ?? null,
    };
  }
  if (Array.isArray(incoming.providers)) {
    next.providers = current.providers.map((existing) => {
      const incomingProvider = incoming.providers?.find((candidate) => candidate.id === existing.id);
      if (!incomingProvider) {
        return existing;
      }
      return {
        ...existing,
        ...(typeof incomingProvider.name === 'string' ? { name: incomingProvider.name.slice(0, 200) } : {}),
        ...(incomingProvider.availableModels !== undefined ? { availableModels: incomingProvider.availableModels } : {}),
        ...(incomingProvider.customModels !== undefined ? { customModels: incomingProvider.customModels } : {}),
        ...(typeof incomingProvider.systemPrompt === 'string' ? { systemPrompt: incomingProvider.systemPrompt } : {}),
        ...(typeof incomingProvider.timeout === 'number' ? { timeout: incomingProvider.timeout } : {}),
        ...(typeof incomingProvider.maxTokens === 'number' ? { maxTokens: incomingProvider.maxTokens } : {}),
        ...(typeof incomingProvider.temperature === 'number' ? { temperature: incomingProvider.temperature } : {}),
        ...(incomingProvider.maxTokensParam !== undefined ? { maxTokensParam: incomingProvider.maxTokensParam } : {}),
        apiBase: existing.apiBase,
        type: existing.type,
        apiKey: existing.apiKey,
        apiKeyHint: existing.apiKeyHint,
        presetKey: existing.presetKey,
      };
    });
  }
  if (typeof incoming.defaultProviderId === 'string' && current.providers.some((provider) => provider.id === incoming.defaultProviderId)) {
    next.defaultProviderId = incoming.defaultProviderId;
  }
  if (incoming.translation) {
    const incomingTranslation = incoming.translation;
    next.translation = {
      ...current.translation,
      ...(incomingTranslation.mode !== undefined ? { mode: incomingTranslation.mode } : {}),
      ...(incomingTranslation.defaultTarget !== undefined ? { defaultTarget: incomingTranslation.defaultTarget } : {}),
      ...(Array.isArray(incomingTranslation.customLanguages)
        ? { customLanguages: incomingTranslation.customLanguages }
        : {}),
      providers: current.translation.providers,
    };
  }
  if (incoming.toolApps) {
    next.toolApps = {
      ...current.toolApps,
      ...(typeof incoming.toolApps.masterEnabled === 'boolean' ? { masterEnabled: incoming.toolApps.masterEnabled } : {}),
      ...(typeof incoming.toolApps.toolBudget === 'number' && Number.isFinite(incoming.toolApps.toolBudget)
        ? { toolBudget: Math.max(1, Math.min(200, Math.round(incoming.toolApps.toolBudget))) }
        : {}),
      apps: current.toolApps.apps,
    };
  }
  next.tools = sanitizeToolsPatch(incoming.tools, current.tools, options.allowSetupTools === true);
  return next;
}


export function parseImportedConfigJson(configJson: string): Partial<AppConfig> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(configJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  return parsed as Partial<AppConfig>;
}
