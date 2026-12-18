import { v4 as uuidv4 } from 'uuid';
import { AiTask, LLMProvider, LLMProviderType, Model, SetupPresetOptions, SetupProviderResult } from '@shared/types';
import { AppConfig } from '@shared/config/AppConfig';
import { inferModelCaps, hasCap, findModel, modelSelectionKey } from '@shared/ai/tasks';
import { DECISION_DEFAULT_SLOT } from '@shared/ai/decisions';
import {
  PROVIDER_SETUP_DEFAULTS,
  ALL_PROVIDER_PRESETS,
  ProviderPreset,
  isAnyPresetKey,
  isProviderPresetKey,
} from '@shared/ai/providerPresets';
import { classifyProviderError, extractErrorStatus } from '@shared/ai/providerErrors';
import { fetchProviderCatalog } from '@main/ai/catalog';
import { probeDecisionProvider } from '@main/ai/decide/systemone/probe';

/** Normalize the renderer-supplied review options at the IPC boundary; every
 * feature flag (including `bindDecision`) must survive the whitelist. */
export function sanitizeSetupOptions(options?: SetupPresetOptions): SetupPresetOptions | undefined {
  if (!options) {
    return undefined;
  }
  return {
    ...(options.curatedIds ? { curatedIds: options.curatedIds.slice(0, 30) } : {}),
    ...(options.bindChat !== undefined ? { bindChat: options.bindChat } : {}),
    ...(options.bindVision !== undefined ? { bindVision: options.bindVision } : {}),
    ...(options.bindStt !== undefined ? { bindStt: options.bindStt } : {}),
    ...(options.bindEmbeddings !== undefined ? { bindEmbeddings: options.bindEmbeddings } : {}),
    ...(options.bindDecision !== undefined ? { bindDecision: options.bindDecision } : {}),
  };
}

export interface ProviderSetupStore {
  getConfig(): AppConfig;
  addLLMProvider(provider: Omit<LLMProvider, 'id'>): Promise<LLMProvider>;
  updateLLMProvider(provider: LLMProvider): Promise<void>;
  setDefaultLLMProvider(id: string): Promise<void>;
  updateConfig(updates: Partial<AppConfig>): Promise<void>;
  resolveSecret?(id: string): Promise<string | null>;
}

function resolveTargetRow(config: AppConfig, preset: ProviderPreset): LLMProvider | undefined {
  const providers = config.providers ?? [];
  return (
    providers.find((p) => p.presetKey === preset.key) ??
    providers.find((p) => !p.presetKey && p.type === preset.type && p.apiBase === preset.apiBase)
  );
}

/** Decision model rows a preset declares (plan 26 D5) — sparse `decision` cap + transport seam. */
function decisionModelRows(preset: ProviderPreset, providerId: string, providerType: LLMProviderType): Model[] {
  return (preset.decisionModels ?? []).map((decisionModel) => ({
    id: decisionModel.modelId,
    name: decisionModel.name,
    providerType,
    providerId,
    caps: ['decision'],
    decisionTransport: decisionModel.transport,
  }));
}

function draftFromPreset(preset: ProviderPreset, existing: LLMProvider | undefined, apiKey: string, name?: string): LLMProvider {
  if (existing) {
    return {
      ...existing,
      type: preset.type,
      apiBase: preset.apiBase,
      apiKey,
      presetKey: preset.key,
    };
  }
  return {
    id: uuidv4(),
    name: name?.trim() || preset.label,
    type: preset.type,
    apiKey,
    apiBase: preset.apiBase,
    presetKey: preset.key,
    timeout: PROVIDER_SETUP_DEFAULTS.timeout,
    // No temperature: unset rides the provider default (ADR-0038 addendum).
    maxTokens: PROVIDER_SETUP_DEFAULTS.maxTokens,
    systemPrompt: PROVIDER_SETUP_DEFAULTS.systemPrompt,
    availableModels: [],
    customModels: [],
  };
}

async function persistRow(
  store: ProviderSetupStore,
  draft: LLMProvider,
  existing: LLMProvider | undefined,
  catalog: Model[],
  decisionRows: Model[] = []
): Promise<LLMProvider> {
  if (existing) {
    const merged = (existing.availableModels ?? []).map((model) =>
      model.caps && model.caps.length > 0 ? model : { ...model, caps: inferModelCaps(model.id) }
    );
    for (const model of [...catalog, ...decisionRows]) {
      if (!merged.some((m) => m.id === model.id)) {
        merged.push(model);
      }
    }
    const saved: LLMProvider = { ...draft, availableModels: merged, customModels: existing.customModels ?? [] };
    await store.updateLLMProvider(saved);
    return saved;
  }
  const added = await store.addLLMProvider({ ...draft, availableModels: [], customModels: [] });
  const saved: LLMProvider = {
    ...added,
    availableModels: [...catalog, ...decisionRows].map((model) => ({ ...model, providerId: added.id })),
  };
  await store.updateLLMProvider(saved);
  return saved;
}

export async function setupProviderFromPreset(
  store: ProviderSetupStore,
  presetKey: string,
  apiKey: string,
  name?: string,
  options?: SetupPresetOptions
): Promise<SetupProviderResult> {
  if (!isAnyPresetKey(presetKey)) {
    return { ok: false, assignedModelId: null, catalogCount: 0, errorCode: 'unknown_preset', vendorMessage: null };
  }

  const preset = ALL_PROVIDER_PRESETS[presetKey];
  const decisionOnly = preset.type === LLMProviderType.DECISION;
  let key = preset.local && !decisionOnly ? '' : apiKey.trim();
  const config = store.getConfig();
  const existing = resolveTargetRow(config, preset);
  if (!key && existing && store.resolveSecret) {
    const stored = await store.resolveSecret(existing.id);
    if (stored) {
      key = stored;
    }
  }
  const draft = draftFromPreset(preset, existing, key, name);
  const decisionRows = decisionModelRows(preset, existing?.id ?? draft.id, preset.type);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), draft.timeout || PROVIDER_SETUP_DEFAULTS.timeout);

  let catalog: Model[];
  if (decisionOnly) {
    try {
      // §15 single-source: a key-only probe derives its model id from the
      // preset's canonical decision data (decisionDefault → first decision
      // model) — never a code literal. A decision preset declaring neither
      // is a data inconsistency: classified failure, not an invented id.
      const probeId = preset.decisionDefault ?? preset.decisionModels?.[0]?.modelId ?? '';
      if (!probeId) {
        return {
          ok: false,
          assignedModelId: null,
          catalogCount: 0,
          errorCode: 'unknown',
          vendorMessage: 'preset declares no decision models',
          suspectedVendor: null,
        };
      }
      const probeModel = decisionRows[0] ?? {
        id: probeId,
        name: probeId,
        providerType: preset.type,
        providerId: draft.id,
        caps: ['decision'],
      };
      const probe = await probeDecisionProvider({
        provider: { ...draft, id: existing?.id ?? draft.id },
        model: probeModel,
        apiKey: key,
      });
      if (!probe.ok) {
        const classified = classifyProviderError({
          status: probe.status ?? extractErrorStatus(probe.error ?? ''),
          message: probe.error ?? 'decision probe failed',
          localProvider: preset.local,
          apiKey: key,
          ...(isProviderPresetKey(preset.key) ? { attemptedPreset: preset.key } : {}),
        });
        return {
          ok: false,
          assignedModelId: null,
          catalogCount: 0,
          errorCode: classified.code,
          vendorMessage: probe.error ?? null,
          suspectedVendor: classified.suspectedVendor ?? null,
        };
      }
      catalog = [];
    } finally {
      clearTimeout(timer);
    }
  } else {
    try {
      catalog = await fetchProviderCatalog(draft, key, { signal: controller.signal });
    } catch (error) {
      const err = error as Error;
      const classified = classifyProviderError({
        status: extractErrorStatus(err.message),
        message: err.message,
        name: err.name,
        localProvider: preset.local,
        apiKey: key,
        ...(isProviderPresetKey(preset.key) ? { attemptedPreset: preset.key } : {}),
      });
      return {
        ok: false,
        assignedModelId: null,
        catalogCount: 0,
        errorCode: classified.code,
        vendorMessage: err.message,
        suspectedVendor: classified.suspectedVendor ?? null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const usePresetCurated = options?.curatedIds === undefined;
  const curated = usePresetCurated ? preset.curatedModels : options?.curatedIds;
  const cappedCatalog = catalog.map((model) => ({
    ...model,
    caps: model.caps && model.caps.length > 0 ? model.caps : inferModelCaps(model.id),
  }));
  const matchCurated = (modelId: string): string | null => {
    for (const curatedId of curated ?? []) {
      if (modelId === curatedId || modelId.startsWith(`${curatedId}-`)) {
        return curatedId;
      }
    }
    return null;
  };
  const anyCuratedMatch = cappedCatalog.some((model) => matchCurated(model.id) !== null);
  let persistCatalog: Model[];
  if (curated && curated.length > 0) {
    persistCatalog = anyCuratedMatch ? cappedCatalog.filter((model) => matchCurated(model.id) !== null) : usePresetCurated ? cappedCatalog : [];
  } else {
    persistCatalog = usePresetCurated ? cappedCatalog : [];
  }
  const curatedMissed = Boolean(usePresetCurated && curated && curated.length > 0 && !anyCuratedMatch);

  const saved = await persistRow(store, draft, existing, persistCatalog, decisionRows);

  const updates: Partial<AppConfig> = {};
  const liveConfig = store.getConfig();
  const assignmentAlive = (id: string | null): boolean =>
    id !== null && findModel(liveConfig, id) !== null;
  // A slot counts as present only while it resolves: a dangling qualified id
  // (its provider left the catalog) is rebuilt, not preserved.
  const assignmentPresent = (id: string | null): boolean => assignmentAlive(id);
  const chatAssignmentRaw = liveConfig.taskAssignments?.[AiTask.CHAT] ?? null;
  const visionAssignmentRaw = liveConfig.taskAssignments?.[AiTask.VISION] ?? null;
  const chatAssignment = chatAssignmentRaw ? findModel(liveConfig, chatAssignmentRaw) : null;
  let assignedModelId: string | null = null;
  let assignedVisionModelId: string | null = null;
  let assignedSttModelId: string | null = null;
  const assignedDecisionSlots: Record<string, string> = {};
  const preferred = preset.preferredModel;
  const preferredModelId = preferred?.modelId;
  const preferredResolvedId = preferredModelId
    ? persistCatalog.find((model) => model.id === preferredModelId || matchCurated(model.id) === preferredModelId)?.id ?? null
    : null;
  const fallbackCandidateId =
    (curated ?? [])
      .map((curatedId) => persistCatalog.find((model) => model.id === curatedId || matchCurated(model.id) === curatedId)?.id)
      .find((id): id is string => Boolean(id)) ?? null;
  const assignmentCandidateId = preferredResolvedId ?? fallbackCandidateId;
  const assignmentVisionCapable = preferredResolvedId
    ? preferred?.caps.includes('vision') ?? false
    : assignmentCandidateId
      ? inferModelCaps(assignmentCandidateId).includes('vision')
      : false;
  let visionCandidateId: string | null = null;
  let visionCapableFlag = false;
  const chatModel = chatAssignment?.provider.id === saved.id ? chatAssignment.model : undefined;
  const chatVisionCapable = Boolean(
    chatModel && (chatModel.caps?.includes('vision') ?? inferModelCaps(chatModel.id).includes('vision'))
  );
  if (chatModel && chatVisionCapable) {
    visionCandidateId = chatModel.id;
    visionCapableFlag = true;
  } else if (assignmentCandidateId) {
    visionCandidateId = assignmentCandidateId;
    visionCapableFlag = assignmentVisionCapable;
  }
  const nextAssignments = { ...liveConfig.taskAssignments };
  if (options?.bindChat !== false && assignmentCandidateId && !assignmentPresent(chatAssignmentRaw)) {
    assignedModelId = assignmentCandidateId;
    nextAssignments[AiTask.CHAT] = modelSelectionKey(saved.id, assignmentCandidateId);
  }
  if (options?.bindVision !== false && visionCandidateId && visionCapableFlag && !assignmentPresent(visionAssignmentRaw)) {
    assignedVisionModelId = visionCandidateId;
    nextAssignments[AiTask.VISION] = modelSelectionKey(saved.id, visionCandidateId);
  }
  const sttAssignmentRaw = liveConfig.taskAssignments?.[AiTask.STT] ?? null;
  const sttResolvedId = preset.sttModel
    ? persistCatalog.find((model) => model.id === preset.sttModel || matchCurated(model.id) === preset.sttModel)?.id ?? null
    : null;
  if (options?.bindStt !== false && sttResolvedId && !assignmentPresent(sttAssignmentRaw)) {
    assignedSttModelId = sttResolvedId;
    nextAssignments[AiTask.STT] = modelSelectionKey(saved.id, sttResolvedId);
  }
  // Embeddings gap-fill (plan 26): mirrors the sttModel binding — empty
  // slot only, resolved against the fetched catalog (exact id or curated
  // prefix), never clobbers a live `embed` assignment.
  const embedAssignmentRaw = liveConfig.taskAssignments?.[AiTask.EMBED] ?? null;
  let assignedEmbeddingsModelId: string | null = null;
  const embeddingsResolvedId = preset.embeddingsModel
    ? persistCatalog.find((model) => model.id === preset.embeddingsModel || matchCurated(model.id) === preset.embeddingsModel)?.id ?? null
    : null;
  if (options?.bindEmbeddings !== false && embeddingsResolvedId && !assignmentPresent(embedAssignmentRaw)) {
    assignedEmbeddingsModelId = embeddingsResolvedId;
    nextAssignments[AiTask.EMBED] = modelSelectionKey(saved.id, embeddingsResolvedId);
  }
  if (decisionRows.length > 0 && options?.bindDecision !== false && preset.decisionDefault) {
    const savedDecisionRows = (saved.availableModels ?? []).filter(
      (model) => model.decisionTransport === 'systemone' || (model.caps ?? []).includes('decision')
    );
    const decisionCandidate =
      savedDecisionRows.find((model) => model.id === preset.decisionDefault)?.id ??
      decisionRows.find((model) => model.id === preset.decisionDefault)?.id ??
      null;
    if (decisionCandidate) {
      // ADR-0036 §3: setup binds the `decision` default slot only — one
      // assignment, one review row; kind slots inherit.
      const current = liveConfig.taskAssignments?.[DECISION_DEFAULT_SLOT] ?? null;
      if (!assignmentAlive(current)) {
        assignedDecisionSlots[DECISION_DEFAULT_SLOT] = decisionCandidate;
        nextAssignments[DECISION_DEFAULT_SLOT] = decisionCandidate;
      }
    }
  }
  if (
    assignedModelId ||
    assignedVisionModelId ||
    assignedSttModelId ||
    assignedEmbeddingsModelId ||
    Object.keys(assignedDecisionSlots).length > 0
  ) {
    updates.taskAssignments = nextAssignments;
  }
  if (!liveConfig.defaultProviderId) {
    updates.defaultProviderId = saved.id;
  }
  if (Object.keys(updates).length > 0) {
    await store.updateConfig(updates);
  }

  return {
    ok: true,
    provider: saved,
    assignedModelId,
    assignedVisionModelId,
    assignedSttModelId,
    assignedEmbeddingsModel: assignedEmbeddingsModelId,
    ...(Object.keys(assignedDecisionSlots).length > 0 ? { assignedDecisionSlots } : {}),
    catalogCount: persistCatalog.length + decisionRows.length,
    curatedMissed,
  };
}

export async function setDefaultModel(
  store: ProviderSetupStore,
  providerId: string,
  modelId: string,
  task: AiTask | (string & {}) = AiTask.CHAT
): Promise<void> {
  const config = store.getConfig();
  const provider = (config.providers ?? []).find((p) => p.id === providerId);
  if (!provider) {
    throw new Error(`Provider with ID ${providerId} not found.`);
  }

  const registeredModel =
    [...(provider.availableModels ?? []), ...(provider.customModels ?? [])].find((model) => model.id === modelId);
  if (!registeredModel) {
    const elsewhere = (config.providers ?? [])
      .filter((p) => p.id !== providerId)
      .some((p) => [...(p.availableModels ?? []), ...(p.customModels ?? [])].some((model) => model.id === modelId));
    if (elsewhere) {
      throw new Error(`Model ${modelId} belongs to another provider.`);
    }
    const customModel: Model = {
      id: modelId,
      name: modelId,
      providerType: provider.type,
      providerId,
      caps: provider.type === LLMProviderType.DECISION ? ['decision'] : inferModelCaps(modelId),
      ...(provider.type === LLMProviderType.DECISION ? { decisionTransport: 'systemone' as const } : {}),
    };
    await store.updateLLMProvider({
      ...provider,
      customModels: [...(provider.customModels ?? []), customModel],
    });
  }

  // ADR-0036 §1: `decision` (the default slots) and `decision:<kind>`
  // both accept only decision-capable models; `open-args` stays reserved.
  const isDecisionSlot = task === DECISION_DEFAULT_SLOT || task.startsWith('decision:');
  const caps = registeredModel?.caps ?? (provider.type === LLMProviderType.DECISION ? ['decision'] : inferModelCaps(modelId));
  const decisionCapable =
    provider.type === LLMProviderType.DECISION ||
    registeredModel?.decisionTransport === 'systemone' ||
    caps.includes('decision');
  if (isDecisionSlot) {
    if (task === 'decision:open-args' || !decisionCapable) {
      throw new Error(`Model ${modelId} does not serve ${task}.`);
    }
  } else if (decisionCapable) {
    throw new Error(`Model ${modelId} is a decision model — assign it to a decision slot.`);
  } else if (task === AiTask.VISION || task === AiTask.OCR) {
    if (!hasCap({ id: modelId, name: modelId, providerType: provider.type, providerId, caps }, 'vision')) {
      throw new Error(`Model ${modelId} does not support vision.`);
    }
  }
  if (task === AiTask.STT) {
    if (!hasCap({ id: modelId, name: modelId, providerType: provider.type, providerId, caps }, 'stt')) {
      throw new Error(`Model ${modelId} does not support transcription.`);
    }
  }
  if (task === AiTask.EMBED) {
    if (!hasCap({ id: modelId, name: modelId, providerType: provider.type, providerId, caps }, 'embeddings')) {
      throw new Error(`Model ${modelId} does not support embeddings.`);
    }
  }
  // Non-chat kinds are slot-exclusive: an embeddings model may carry
  // text/vision input modalities, but it serves only the embeddings task.
  const declaredKind = (caps ?? []).find(
    (cap) => cap === 'embeddings' || cap === 'stt' || cap === 'tts',
  );
  if (declaredKind) {
    const expectedTask =
      declaredKind === 'embeddings'
        ? AiTask.EMBED
        : declaredKind === 'stt'
          ? AiTask.STT
          : AiTask.TTS;
    if (task !== expectedTask) {
      throw new Error(
        `${declaredKind} models are assigned to ${declaredKind} tasks only.`,
      );
    }
  }

  const updates: Partial<AppConfig> = {
    taskAssignments: { ...config.taskAssignments, [task]: isDecisionSlot ? modelId : modelSelectionKey(providerId, modelId) },
  };
  await store.updateConfig(updates);

  if (config.defaultProviderId !== providerId) {
    await store.setDefaultLLMProvider(providerId);
  }
}
