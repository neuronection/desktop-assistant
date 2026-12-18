import type { JSX, ReactNode } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { ModelPicker, type ModelPickerProvider } from '@neuronection/assistant-ui/model-picker';
import { Volume2 } from 'lucide-react';
import { TEXT } from '@shared/constants/text';
import { modelPickerLabels } from '../modelOptions';

export interface DesktopContextBarProps {
  modelProviders: ModelPickerProvider[];
  activeModel: string | null;
  activeModelLabel?: string | null;
  hasProvider: boolean;
  staleModel: boolean;
  onModelChange: (modelId: string | null) => void;
  onOpenSetup: () => void;
  personaControl?: ReactNode;
  speak?: boolean;
  onSpeakChange: (speak: boolean | null) => void;
}

export function DesktopContextBar({
  modelProviders,
  activeModel,
  activeModelLabel,
  hasProvider,
  staleModel,
  onModelChange,
  onOpenSetup,
  personaControl,
  speak,
  onSpeakChange,
}: DesktopContextBarProps): JSX.Element {
  const pickerLabels = modelPickerLabels();
  return (
    <div
      className="da-desktop-context-bar"
      role="group"
      aria-label={TEXT.DESKTOP_CONTEXT_BAR_LABEL}
      data-no-drag
    >
      {hasProvider ? (
        <div
          className="da-context-model"
          data-context-model
          title={activeModelLabel ? `${TEXT.INSPECTOR_MODEL_LABEL}: ${activeModelLabel}` : undefined}
        >
          <ModelPicker
            providers={modelProviders}
            value={activeModel ?? undefined}
            onChange={(selection: string | null) => onModelChange(selection || null)}
            clearable={false}
            nullOption={{ label: pickerLabels.placeholder }}
            clearLabel={pickerLabels.clearLabel}
            label={pickerLabels.label}
            hideLabel={true}
            placeholder={pickerLabels.placeholder}
            searchLabel={pickerLabels.searchLabel}
            searchPlaceholder={pickerLabels.searchPlaceholder}
            emptyLabel={pickerLabels.emptyLabel}
            className="h-8 w-full text-xs"
          />
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={onOpenSetup}>
          {TEXT.SETUP_CARD_TITLE}
        </Button>
      )}
      {staleModel && (
        <span role="status" className="da-context-stale" data-testid="context-stale-model">
          {TEXT.INSPECTOR_MODEL_STALE}
        </span>
      )}
      {personaControl ? <div data-context-persona>{personaControl}</div> : null}
      <div className="da-context-speak flex shrink-0 items-center gap-1">
        <Button
          type="button"
          variant={speak === true ? 'secondary' : 'ghost'}
          size="icon"
          className="da-desktop-icon-button h-8 w-8"
          aria-pressed={speak === true}
          aria-label={TEXT.INSPECTOR_SPEAK}
          title={TEXT.INSPECTOR_SPEAK_HINT}
          onClick={() => onSpeakChange(speak === true ? null : true)}
        >
          <Volume2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
