import type { JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { Combobox } from '@neuronection/assistant-ui/combobox';
import { SwitchRow } from '@neuronection/assistant-ui/switch-row';
import { AppConfig } from '@shared/config/AppConfig';
import { AiTask } from '@shared/types';
import { resolveTaskModel } from '@shared/ai/tasks';
import type { OnboardingPermissionKind, OnboardingStatus } from '@shared/onboarding';
import { TEXT, interpolate } from '@shared/constants/text';
import { languageComboboxLabels, sttLanguageOptions } from '@renderer/shared/languageOptions';
import type { SetupDraft } from '../useSetupWizardState';

function permissionStatusLabel(status: string): string {
  switch (status) {
    case 'granted':
      return TEXT.ONBOARDING_PERMISSION_GRANTED;
    case 'denied':
      return TEXT.ONBOARDING_PERMISSION_DENIED;
    case 'restricted':
      return TEXT.ONBOARDING_PERMISSION_RESTRICTED;
    case 'not-applicable':
      return TEXT.ONBOARDING_PERMISSION_NA;
    default:
      return TEXT.ONBOARDING_PERMISSION_UNKNOWN;
  }
}

export interface VoiceStepProps {
  config: AppConfig;
  draft: SetupDraft;
  onVoiceChange: (patch: Partial<SetupDraft['voice']>) => void;
  onboarding: OnboardingStatus | null;
  onRequestPermission: (kind: OnboardingPermissionKind) => void;
  onOpenPermissionSettings: (kind: OnboardingPermissionKind) => void;
  onOpenVoiceSettings: () => void;
  onChooseModel: () => void;
}

export function VoiceStep({
  config,
  draft,
  onVoiceChange,
  onboarding,
  onRequestPermission,
  onOpenPermissionSettings,
  onOpenVoiceSettings,
  onChooseModel,
}: VoiceStepProps): JSX.Element {
  const stt = resolveTaskModel(config, AiTask.STT);
  const tts = resolveTaskModel(config, AiTask.TTS);
  const sttReady = stt !== null;
  const ttsReady = tts !== null;
  const sttLabel = stt ? `${stt.provider.name} · ${stt.model.name}` : null;
  const ttsLabel = tts ? `${tts.provider.name} · ${tts.model.name}` : null;
  const mic = onboarding?.permissions.find((permission) => permission.kind === 'microphone') ?? null;
  const micApplicable = mic !== null && mic.status !== 'not-applicable';
  const languageOptions = sttLanguageOptions(TEXT.SETUP_WIZARD_VOICE_LANGUAGE_AUTO);

  return (
    <div className="space-y-4" data-setup-step="voice">
      <div>
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_VOICE_TITLE}</h3>
        <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_VOICE_LIVE_HINT}</p>
      </div>

      <div className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
        <SwitchRow
          label={TEXT.SETUP_WIZARD_VOICE_INPUT_LABEL}
          checked={draft.voice.enabled}
          onCheckedChange={(checked) => onVoiceChange({ enabled: checked })}
          currentValue={sttReady ? interpolate(TEXT.SETUP_WIZARD_VOICE_STT_READY, { model: sttLabel ?? '' }) : TEXT.SETUP_WIZARD_VOICE_STT_MISSING}
        />
        {draft.voice.enabled && !sttReady && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--as-radius)] border border-[var(--as-warning)] bg-[var(--as-muted)] px-2.5 py-2 text-xs">
            <span>{TEXT.SETUP_WIZARD_VOICE_WARN_STT}</span>
            <Button type="button" variant="outline" size="sm" onClick={onChooseModel}>
              {TEXT.SETUP_WIZARD_VOICE_CHOOSE_MODEL}
            </Button>
          </div>
        )}
        <div className="space-y-1 pt-1">
          <label htmlFor="setup-wizard-voice-language" className="block text-sm font-medium">
            {TEXT.SETUP_WIZARD_VOICE_LANGUAGE_LABEL}
          </label>
          <Combobox
            id="setup-wizard-voice-language"
            hideLabel
            label={TEXT.SETUP_WIZARD_VOICE_LANGUAGE_LABEL}
            options={languageOptions}
            value={draft.voice.language}
            disabled={!draft.voice.enabled}
            onChange={(value) => onVoiceChange({ language: value })}
            {...languageComboboxLabels()}
          />
        </div>
      </div>

      <div className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
        <SwitchRow
          label={TEXT.SETUP_WIZARD_VOICE_SPEAK_LABEL}
          checked={draft.voice.speakReplies}
          onCheckedChange={(checked) => onVoiceChange({ speakReplies: checked })}
          currentValue={ttsReady ? interpolate(TEXT.SETUP_WIZARD_VOICE_TTS_READY, { model: ttsLabel ?? '' }) : TEXT.SETUP_WIZARD_VOICE_TTS_MISSING}
        />
        {draft.voice.speakReplies && !ttsReady && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--as-radius)] border border-[var(--as-warning)] bg-[var(--as-muted)] px-2.5 py-2 text-xs">
            <span>{TEXT.SETUP_WIZARD_VOICE_WARN_TTS}</span>
            <Button type="button" variant="outline" size="sm" onClick={onChooseModel}>
              {TEXT.SETUP_WIZARD_VOICE_CHOOSE_MODEL}
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_VOICE_MIC_LABEL}</h3>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--as-muted-fg)]">
            {mic ? permissionStatusLabel(mic.status) : TEXT.ONBOARDING_PERMISSION_UNKNOWN}
          </span>
          {micApplicable && mic && mic.status !== 'granted' && (
            <span className="flex items-center gap-1.5">
              {mic.status === 'unknown' && (
                <Button type="button" variant="outline" size="sm" onClick={() => onRequestPermission('microphone')}>
                  {TEXT.ONBOARDING_REQUEST}
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" onClick={() => onOpenPermissionSettings('microphone')}>
                {TEXT.ONBOARDING_OPEN_SETTINGS}
              </Button>
            </span>
          )}
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" onClick={onOpenVoiceSettings}>
          {TEXT.SETUP_WIZARD_VOICE_OPEN_SETTINGS}
        </Button>
      </div>
    </div>
  );
}
