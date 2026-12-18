import type { ModelPickerProvider } from '@neuronection/assistant-ui/model-picker';
import { searchScore } from '@neuronection/assistant-ui/fuzzy';
import type { AppConfig } from '@shared/config/AppConfig';
import { isDecisionModel, modelSelectionKey } from '@shared/ai/tasks';
import { providerDisplayNames } from '@shared/ai/modelLabel';
import { TEXT } from '@shared/constants/text';

/** Project configured providers/models into the library ModelPicker shape. */
export function buildPickerProviders(config: AppConfig | null | undefined): ModelPickerProvider[] {
  const names = providerDisplayNames(config?.providers ?? []);
  return (config?.providers ?? []).map((provider) => ({
    id: provider.id,
    name: names.get(provider.id) ?? provider.name,
    models: [
      ...new Map(
        [...(provider.customModels ?? []), ...(provider.availableModels ?? [])]
          .filter((model) => !isDecisionModel(provider, model))
          .map((model) => [model.id, model])
      ).values(),
    ].map((model) => ({
      id: modelSelectionKey(provider.id, model.id),
      name: model.name,
    })),
  }));
}

/** Shared localized copy for every model picker surface (desktop, expanded, compact). */
export function modelPickerLabels(): {
  label: string;
  placeholder: string;
  clearLabel: string;
  searchLabel: string;
  searchPlaceholder: string;
  emptyLabel: string;
  emptyListLabel: string;
} {
  return {
    label: TEXT.INSPECTOR_MODEL_LABEL,
    placeholder: TEXT.INSPECTOR_CLEAR_MODEL_LABEL,
    clearLabel: TEXT.INSPECTOR_CLEAR_MODEL_LABEL,
    searchLabel: TEXT.LAUNCHER_MODEL_SEARCH_LABEL,
    searchPlaceholder: TEXT.LAUNCHER_MODEL_SEARCH_PLACEHOLDER,
    emptyLabel: TEXT.LAUNCHER_MODEL_NO_MATCHES,
    emptyListLabel: TEXT.LAUNCHER_MODEL_EMPTY,
  };
}

/** Filter projected providers/models with the library fuzzy scorer (provider match keeps its models). */
export function filterModelProviders(
  providers: ModelPickerProvider[],
  query: string
): ModelPickerProvider[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return providers;
  }
  return providers
    .map((provider) => {
      const providerScore = searchScore(trimmed, provider.name);
      const models = provider.models
        .map((model) => ({
          model,
          score: searchScore(trimmed, model.name) ?? (providerScore !== null ? providerScore - 1 : null),
        }))
        .filter((row): row is { model: ModelPickerProvider['models'][number]; score: number } => row.score !== null)
        .sort((a, b) => b.score - a.score || a.model.name.localeCompare(b.model.name))
        .map((row) => row.model);
      return { ...provider, models };
    })
    .filter((provider) => provider.models.length > 0);
}
