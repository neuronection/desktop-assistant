import type { JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { ModelPicker, type ModelPickerProvider } from '@neuronection/assistant-ui/model-picker';
import { AppConfig } from '@shared/config/AppConfig';
import { AiTask } from '@shared/types';
import { findModel, inferModelCaps, isDecisionModel, modelSelectionKey } from '@shared/ai/tasks';
import { providerDisplayNames } from '@shared/ai/modelLabel';
import { TEXT } from '@shared/constants/text';
import type { SetupDraft } from '../useSetupWizardState';
import { effectiveAssignment } from '../useSetupWizardState';

type ModelTask = { task: AiTask; label: string; hint: string; caps: string[] };

function modelTasks(): ModelTask[] {
  return [
    { task: AiTask.CHAT, label: TEXT.API_TASK_CHAT, hint: TEXT.API_TASK_CHAT_DESCRIPTION, caps: ['text'] },
    { task: AiTask.VISION, label: TEXT.API_TASK_VISION, hint: TEXT.API_TASK_VISION_DESCRIPTION, caps: ['vision'] },
    { task: AiTask.STT, label: TEXT.API_TASK_STT, hint: TEXT.API_TASK_STT_DESCRIPTION, caps: ['stt'] },
    { task: AiTask.TTS, label: TEXT.API_TASK_TTS, hint: TEXT.API_TASK_TTS_DESCRIPTION, caps: ['tts'] },
    { task: AiTask.OCR, label: TEXT.API_TASK_OCR, hint: TEXT.API_TASK_OCR_DESCRIPTION, caps: ['vision'] },
    { task: AiTask.EMBED, label: TEXT.API_TASK_EMBED, hint: TEXT.API_TASK_EMBED_DESCRIPTION, caps: ['embeddings'] },
  ];
}

const DECISION_TASK_KEY = 'decision' as const;

function pickerProviders(config: AppConfig, caps: string[], decision: boolean): ModelPickerProvider[] {
  const names = providerDisplayNames(config.providers ?? []);
  return (config.providers ?? []).map((provider) => {
    const models = new Map<string, string>();
    for (const model of [...(provider.customModels ?? []), ...(provider.availableModels ?? [])]) {
      const modelCaps = model.caps && model.caps.length > 0 ? model.caps : inferModelCaps(model.id);
      const isDecision = isDecisionModel(provider, model);
      if (isDecision !== decision) {
        continue;
      }
      if (!decision && !caps.some((cap) => modelCaps.includes(cap as never))) {
        continue;
      }
      models.set(modelSelectionKey(provider.id, model.id), model.name);
    }
    return {
      id: provider.id,
      name: names.get(provider.id) ?? provider.name,
      models: [...models.entries()].map(([id, name]) => ({ id, name })),
    };
  });
}

function selectionKeyFor(config: AppConfig, value: string | null): string | undefined {
  if (!value) {
    return undefined;
  }
  const found = findModel(config, value);
  return found ? modelSelectionKey(found.provider.id, found.model.id) : undefined;
}

export interface ModelsStepProps {
  config: AppConfig;
  draft: SetupDraft;
  onAssignTask: (task: string, selection: string | null) => void;
  onContinueWithoutChat: () => void;
  onOpenAdvanced: () => void;
}

export function ModelsStep({
  config,
  draft,
  onAssignTask,
  onContinueWithoutChat,
  onOpenAdvanced,
}: ModelsStepProps): JSX.Element {
  const tasks = modelTasks();
  const chatValue = effectiveAssignment(config, draft, AiTask.CHAT);
  const chatMissing = !chatValue;
  return (
    <div className="space-y-4" data-setup-step="models">
      <div>
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_MODELS_TITLE}</h3>
        <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_MODELS_HINT}</p>
      </div>

      {chatMissing && (
        <div className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-warning)] bg-[var(--as-muted)] p-3">
          <p role="status" className="text-sm">{TEXT.SETUP_WIZARD_CHAT_WARNING}</p>
          <Button type="button" variant="outline" size="sm" onClick={onContinueWithoutChat}>
            {TEXT.SETUP_WIZARD_CHAT_DEFER}
          </Button>
          <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_CHAT_DEFER_HINT}</p>
        </div>
      )}

      <div className="space-y-3">
        {tasks.map((row) => {
          const value = effectiveAssignment(config, draft, row.task);
          const providers = pickerProviders(config, row.caps, false);
          const hasModels = providers.some((provider) => provider.models.length > 0);
          return (
            <div key={row.task} className="grid gap-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:items-center sm:gap-3">
              <div>
                <p className="text-sm font-medium">{row.label}</p>
                <p className="text-xs text-[var(--as-muted-fg)]">{row.hint}</p>
              </div>
              <ModelPicker
                providers={providers}
                value={selectionKeyFor(config, value)}
                onChange={(selection: string | null) => onAssignTask(row.task, selection || null)}
                nullOption={{ label: TEXT.SETUP_WIZARD_NOT_SET }}
                clearable={true}
                clearLabel={TEXT.SETUP_WIZARD_NOT_SET}
                label={row.label}
                hideLabel={true}
                placeholder={hasModels ? TEXT.SETUP_WIZARD_NOT_SET : TEXT.SETUP_WIZARD_NOT_SET}
                disabled={!hasModels}
                className="h-8 w-full text-xs"
              />
            </div>
          );
        })}
        <div className="grid gap-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:items-center sm:gap-3">
          <div>
            <p className="text-sm font-medium">{TEXT.API_DECISION_DEFAULT_ROW_LABEL}</p>
            <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_DECISION_HINT}</p>
          </div>
          <ModelPicker
            providers={pickerProviders(config, ['decision'], true)}
            value={selectionKeyFor(config, effectiveAssignment(config, draft, DECISION_TASK_KEY as AiTask))}
            onChange={(selection: string | null) => {
              if (!selection) {
                onAssignTask(DECISION_TASK_KEY, null);
                return;
              }
              const found = findModel(config, selection);
              onAssignTask(DECISION_TASK_KEY, found ? found.model.id : selection);
            }}
            nullOption={{ label: TEXT.SETUP_WIZARD_NOT_SET }}
            clearable={true}
            clearLabel={TEXT.SETUP_WIZARD_NOT_SET}
            label={TEXT.API_DECISION_DEFAULT_ROW_LABEL}
            hideLabel={true}
            placeholder={TEXT.SETUP_WIZARD_NOT_SET}
            className="h-8 w-full text-xs"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--as-border)] pt-3">
        <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_MODELS_ADVANCED_HINT}</p>
        <Button type="button" variant="outline" size="sm" onClick={onOpenAdvanced}>
          {TEXT.SETUP_WIZARD_ADVANCED_TASKS}
        </Button>
      </div>
    </div>
  );
}
