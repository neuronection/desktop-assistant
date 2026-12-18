import { useEffect, useState, type JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { SetupFirstRunCard as SetupFirstRunCardSurface } from '@neuronection/assistant-ui/setup-first-run-card';
import type { ProviderSetupTileChip } from '@neuronection/assistant-ui/provider-setup-tiles';
import { PROVIDER_SETUP_PRESETS, ALL_PROVIDER_PRESETS, type AnyPresetKey, type ProviderPresetKey } from '@shared/ai/providerPresets';
import { findModel, inferModelCaps, parseModelSelection } from '@shared/ai/tasks';
import { formatModelLabel, providerDisplayNames } from '@shared/ai/modelLabel';
import { LLMProvider, LLMProviderType, Model } from '@shared/types';
import { TEXT, interpolate } from '@shared/constants/text';

/** Decision-capable rows the setup created (plan 26 S3): sparse `decision` cap rows. */
export const decisionCapable = (model: Model): boolean => {
  const caps = model.caps && model.caps.length > 0 ? model.caps : inferModelCaps(model.id);
  return caps.includes('decision');
};

export const visionCapable = (model: Model): boolean => {
  const caps = model.caps && model.caps.length > 0 ? model.caps : inferModelCaps(model.id);
  return caps.includes('vision');
};

/**
 * Capability chips for a preset tile (plan 26 §13.3 follow-up): derived
 * from the synced preset data — wire type → chat (+ vision/stt as the
 * data supports), decision_models → decision, keyless-local → local.
 * Labels ride TEXT (translated at the call site, per the family rule).
 */
export function chipsForPreset(key: ProviderPresetKey): ProviderSetupTileChip[] {
  const preset = ALL_PROVIDER_PRESETS[key];
  const chips: ProviderSetupTileChip[] = [];
  const servesChat = preset.type !== LLMProviderType.DECISION;
  if (servesChat) {
    chips.push({ key: 'chat', label: TEXT.SETUP_CHIP_CHAT });
    if (preset.preferredModel?.caps.includes('vision')) {
      chips.push({ key: 'vision', label: TEXT.SETUP_CHIP_VISION });
    }
    if (preset.sttModel) {
      chips.push({ key: 'stt', label: TEXT.SETUP_CHIP_STT });
    }
  }
  if (preset.decisionModels && preset.decisionModels.length > 0) {
    chips.push({ key: 'decision', label: TEXT.SETUP_CHIP_DECISION });
  }
  if (preset.local) {
    chips.push({ key: 'local', label: TEXT.SETUP_CHIP_LOCAL });
  }
  return chips;
}

export function errorCopy(): Record<string, string> {
  return {
    invalid_key: TEXT.SETUP_ERROR_INVALID_KEY,
    insufficient_credit: TEXT.SETUP_ERROR_INSUFFICIENT_CREDIT,
    new_user_quota: TEXT.SETUP_ERROR_NEW_USER_QUOTA,
    region_unavailable: TEXT.SETUP_ERROR_REGION,
    timeout: TEXT.SETUP_ERROR_TIMEOUT,
    local_not_running: TEXT.SETUP_ERROR_LOCAL_NOT_RUNNING,
  };
}

export function setupErrorText(code: string | undefined, vendorMessage: string | null | undefined): string {
  if (code && code !== 'unknown' && errorCopy()[code]) {
    return errorCopy()[code];
  }
  return interpolate(TEXT.SETUP_ERROR_UNKNOWN, { message: vendorMessage ?? '' });
}

export const ollamaProbeProvider = (): LLMProvider => ({
  id: 'setup-ollama-probe',
  name: 'Ollama probe',
  type: LLMProviderType.OLLAMA,
  apiKey: '',
  apiBase: PROVIDER_SETUP_PRESETS.ollama.apiBase,
  timeout: 4000,
  maxTokens: 4096,
  systemPrompt: '',
});

export interface SetupFirstRunCardProps {
  onOpenWizard: (preset?: AnyPresetKey) => void;
}

export function SetupFirstRunCard({ onOpenWizard }: SetupFirstRunCardProps): JSX.Element {
  const [probing, setProbing] = useState(true);
  const [ollamaDetected, setOllamaDetected] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const probe = await window.electronAPI.testProvider(ollamaProbeProvider());
        if (!cancelled) {
          setOllamaDetected(Boolean(probe?.ok));
        }
      } catch {
        if (!cancelled) {
          setOllamaDetected(false);
        }
      } finally {
        if (!cancelled) {
          setProbing(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <SetupFirstRunCardSurface
      title={TEXT.SETUP_CARD_TITLE}
      body={TEXT.SETUP_CARD_SUBTITLE}
      localProbing={probing}
      setupLabel={TEXT.SETUP_GET_STARTED}
      onSetup={() => onOpenWizard()}
    >
      {ollamaDetected && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-md border border-[var(--as-border)] bg-[var(--as-muted)] px-3 py-2">
          <span className="text-sm">{TEXT.SETUP_OLLAMA_DETECTED}</span>
          <Button size="sm" variant="outline" onClick={() => onOpenWizard('ollama')}>{TEXT.SETUP_OLLAMA_CONNECT}</Button>
        </div>
      )}
    </SetupFirstRunCardSurface>
  );
}

export function setupModelLabel(providers: LLMProvider[], selection: string | null | undefined): string {
  if (!selection) {
    return TEXT.API_DEFAULT_MODEL_UNSET;
  }
  const found = findModel({ providers }, selection);
  if (found) {
    return formatModelLabel(providerDisplayNames(providers).get(found.provider.id) ?? found.provider.name, found.model.name);
  }
  return parseModelSelection(selection)?.modelId ?? selection;
}
