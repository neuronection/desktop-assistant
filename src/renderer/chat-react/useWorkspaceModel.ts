import { useMemo } from 'react';
import { resolveTaskModel, modelSelectionKey } from '@shared/ai/tasks';
import { formatModelLabel, providerDisplayNames } from '@shared/ai/modelLabel';
import { hasConfiguredProvider } from '@shared/ai/providerPresets';
import { AiTask } from '@shared/types';
import type { AppConfig } from '@shared/config/AppConfig';
import type { ConversationManager } from '@renderer/managers/ConversationManager';
import { buildPickerProviders } from './modelOptions';

export function useWorkspaceModel(config: AppConfig | null | undefined, manager: ConversationManager) {
  const activeMetadata = manager.getActiveConversation()?.metadata;
  const selectedModel = activeMetadata?.modelId
    ? activeMetadata.modelProviderId
      ? modelSelectionKey(activeMetadata.modelProviderId, activeMetadata.modelId)
      : activeMetadata.modelId
    : null;
  const resolvedModel = config ? resolveTaskModel(config, AiTask.CHAT, selectedModel) : null;
  const activeModel = resolvedModel ? modelSelectionKey(resolvedModel.provider.id, resolvedModel.model.id) : null;
  const providerNames = useMemo(() => providerDisplayNames(config?.providers ?? []), [config]);
  const activeModelLabel = resolvedModel
    ? formatModelLabel(
        providerNames.get(resolvedModel.provider.id) ?? resolvedModel.provider.name,
        resolvedModel.model.name
      )
    : null;
  const staleModel = Boolean(activeMetadata?.modelId) && activeModel === null;
  const pickerProviders = useMemo(() => buildPickerProviders(config), [config]);
  const hasProvider = hasConfiguredProvider(config?.providers);
  return {
    activeMetadata,
    selectedModel,
    resolvedModel,
    activeModel,
    activeModelLabel,
    staleModel,
    pickerProviders,
    hasProvider,
  };
}
