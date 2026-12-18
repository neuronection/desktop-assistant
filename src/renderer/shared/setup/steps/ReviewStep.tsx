import { useState, type JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { AppConfig } from '@shared/config/AppConfig';
import { AiTask } from '@shared/types';
import { resolveTaskModel } from '@shared/ai/tasks';
import { hasConfiguredProvider } from '@shared/ai/providerPresets';
import type { OnboardingStatus } from '@shared/onboarding';
import { findLanguage } from '@shared/languages';
import { TEXT, interpolate } from '@shared/constants/text';
import { setupModelLabel } from '../providerSetup/helpers';
import { effectiveAssignment, presetFromDefaults, type SetupDraft } from '../useSetupWizardState';

const DECISION_TASK_KEY = 'decision' as const;

function egressLabel(mode: string): string {
  if (mode === 'local-network') {
    return TEXT.EGRESS_MODE_LOCAL;
  }
  if (mode === 'strict-local') {
    return TEXT.EGRESS_MODE_STRICT;
  }
  return TEXT.EGRESS_MODE_OFF;
}

function toolPresetLabel(preset: ReturnType<typeof presetFromDefaults>): string {
  if (preset === 'trusted') {
    return TEXT.TOOLS_PRESET_TRUSTED;
  }
  if (preset === 'manual') {
    return TEXT.TOOLS_PRESET_MANUAL;
  }
  if (preset === 'cautious') {
    return TEXT.TOOLS_PRESET_CAUTIOUS;
  }
  return TEXT.TOOLS_PRESET_CUSTOM;
}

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

export interface ReviewStepProps {
  config: AppConfig;
  draft: SetupDraft;
  onboarding: OnboardingStatus | null;
  extrasConfigured: number;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onFinish: () => void;
}

export function ReviewStep({
  config,
  draft,
  onboarding,
  extrasConfigured,
  busy,
  error,
  onBack,
  onFinish,
}: ReviewStepProps): JSX.Element {
  const [chatlessConfirmed, setChatlessConfirmed] = useState(false);
  const providerNames = (config.providers ?? [])
    .filter((provider) => provider.apiKeyHint || provider.presetKey || provider.type === 'ollama')
    .map((provider) => provider.name);
  const hasProvider = hasConfiguredProvider(config.providers);
  const taskRows: { key: string; label: string; value: string | null }[] = [
    { key: AiTask.CHAT, label: TEXT.API_TASK_CHAT, value: effectiveAssignment(config, draft, AiTask.CHAT) },
    { key: AiTask.VISION, label: TEXT.API_TASK_VISION, value: effectiveAssignment(config, draft, AiTask.VISION) },
    { key: AiTask.STT, label: TEXT.API_TASK_STT, value: effectiveAssignment(config, draft, AiTask.STT) },
    { key: AiTask.TTS, label: TEXT.API_TASK_TTS, value: effectiveAssignment(config, draft, AiTask.TTS) },
    { key: AiTask.OCR, label: TEXT.API_TASK_OCR, value: effectiveAssignment(config, draft, AiTask.OCR) },
    { key: AiTask.EMBED, label: TEXT.API_TASK_EMBED, value: effectiveAssignment(config, draft, AiTask.EMBED) },
    { key: DECISION_TASK_KEY, label: TEXT.API_DECISION_DEFAULT_ROW_LABEL, value: effectiveAssignment(config, draft, DECISION_TASK_KEY as AiTask) },
  ];
  const chatValue = taskRows[0]?.value ?? null;
  const chatMissing = !chatValue;
  const stt = resolveTaskModel(config, AiTask.STT);
  const tts = resolveTaskModel(config, AiTask.TTS);
  const warnings: string[] = [];
  if (!hasProvider && !draft.providerDeferred) {
    warnings.push(TEXT.SETUP_WIZARD_REVIEW_WARN_NO_PROVIDER);
  }
  if (chatMissing) {
    warnings.push(TEXT.SETUP_WIZARD_REVIEW_WARN_NO_CHAT);
  }
  if (draft.voice.enabled && !stt) {
    warnings.push(TEXT.SETUP_WIZARD_REVIEW_WARN_NO_STT);
  }
  if (draft.voice.speakReplies && !tts) {
    warnings.push(TEXT.SETUP_WIZARD_REVIEW_WARN_NO_TTS);
  }
  const languageLabel = draft.voice.language === 'auto'
    ? TEXT.SETUP_WIZARD_VOICE_LANGUAGE_AUTO
    : findLanguage(draft.voice.language)?.nativeName ?? draft.voice.language;
  const finishDisabled = busy || (chatMissing && !chatlessConfirmed);

  return (
    <div className="space-y-4" data-setup-step="review">
      <div>
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_REVIEW_TITLE}</h3>
      </div>

      {warnings.length > 0 && (
        <section className="space-y-1 rounded-[var(--as-radius-lg)] border border-[var(--as-warning)] bg-[var(--as-muted)] p-3">
          <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_REVIEW_WARNINGS_TITLE}</h3>
          <ul className="list-inside list-disc space-y-0.5 text-xs">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_REVIEW_AI}</h3>
        <p className="text-xs">{interpolate(TEXT.SETUP_WIZARD_REVIEW_PROVIDERS, { value: providerNames.length > 0 ? providerNames.join(', ') : TEXT.SETUP_WIZARD_EXTRAS_NOT_SET })}</p>
        <p className="text-xs">
          {interpolate(TEXT.SETUP_WIZARD_REVIEW_CHAT, {
            value: chatValue ? setupModelLabel(config.providers, chatValue) : TEXT.SETUP_WIZARD_NOT_SET,
          })}
        </p>
        <ul className="grid gap-1 sm:grid-cols-2">
          {taskRows.slice(1).map((row) => (
            <li key={row.key} className="text-xs text-[var(--as-muted-fg)]">
              {interpolate(TEXT.SETUP_WIZARD_REVIEW_TASK, {
                task: row.label,
                model: row.value ? setupModelLabel(config.providers, row.value) : TEXT.SETUP_WIZARD_NOT_SET,
              })}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-1 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3 text-xs">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_REVIEW_VOICE}</h3>
        <p>{interpolate(TEXT.SETUP_WIZARD_REVIEW_VOICE_INPUT, { value: draft.voice.enabled ? TEXT.SETUP_WIZARD_ON : TEXT.SETUP_WIZARD_OFF })}</p>
        <p>{interpolate(TEXT.SETUP_WIZARD_REVIEW_SPEAK, { value: draft.voice.speakReplies ? TEXT.SETUP_WIZARD_ON : TEXT.SETUP_WIZARD_OFF })}</p>
        <p>{interpolate(TEXT.SETUP_WIZARD_REVIEW_LANGUAGE, { value: languageLabel })}</p>
      </section>

      <section className="space-y-1 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3 text-xs">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_REVIEW_SAFETY}</h3>
        <p>{interpolate(TEXT.SETUP_WIZARD_REVIEW_TOOLS, { value: toolPresetLabel(presetFromDefaults(draft.classDefaults)) })}</p>
        <p>{interpolate(TEXT.SETUP_WIZARD_REVIEW_EGRESS, { value: egressLabel(draft.egressMode) })}</p>
        <p>{interpolate(TEXT.SETUP_WIZARD_REVIEW_CLIPBOARD, { value: draft.clipboardEnabled ? TEXT.SETUP_WIZARD_ON : TEXT.SETUP_WIZARD_OFF })}</p>
        <p>{interpolate(TEXT.SETUP_WIZARD_REVIEW_FOLDERS, { value: String(draft.grantedRoots.length) })}</p>
      </section>

      <section className="space-y-1 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3 text-xs">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_REVIEW_PERMISSIONS}</h3>
        {onboarding && onboarding.permissions.filter((permission) => permission.status !== 'not-applicable').length > 0 ? (
          <ul className="space-y-0.5">
            {onboarding.permissions
              .filter((permission) => permission.status !== 'not-applicable')
              .map((permission) => (
                <li key={permission.kind} className="flex justify-between gap-2">
                  <span>
                    {permission.kind === 'microphone'
                      ? TEXT.ONBOARDING_PERMISSION_MICROPHONE
                      : permission.kind === 'screen'
                        ? TEXT.ONBOARDING_PERMISSION_SCREEN
                        : TEXT.ONBOARDING_PERMISSION_ACCESSIBILITY}
                  </span>
                  <span className="text-[var(--as-muted-fg)]">{permissionStatusLabel(permission.status)}</span>
                </li>
              ))}
          </ul>
        ) : (
          <p className="text-[var(--as-muted-fg)]">{TEXT.ONBOARDING_NO_PERMISSIONS}</p>
        )}
      </section>

      <section className="space-y-1 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3 text-xs">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_REVIEW_EXTRAS}</h3>
        <p>{interpolate(TEXT.SETUP_WIZARD_READY_EXTRAS_OK, { count: extrasConfigured })}</p>
      </section>

      {chatMissing && (
        <label className="flex items-start gap-2 rounded-[var(--as-radius)] border border-[var(--as-warning)] px-2.5 py-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={chatlessConfirmed}
            onChange={(event) => setChatlessConfirmed(event.target.checked)}
          />
          <span>{TEXT.SETUP_WIZARD_REVIEW_CHAT_CONFIRM}</span>
        </label>
      )}

      {error && (
        <p role="alert" className="text-sm text-[var(--as-danger)]">
          {interpolate(TEXT.SETUP_WIZARD_ERROR, { error })}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-[var(--as-border)] pt-3">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onBack}>
          {TEXT.SETUP_WIZARD_BACK}
        </Button>
        <Button
          type="button"
          size="sm"
          loading={busy}
          disabled={finishDisabled}
          onClick={onFinish}
        >
          {chatMissing ? TEXT.SETUP_WIZARD_FINISH_WITHOUT_CHAT : TEXT.SETUP_WIZARD_FINISH}
        </Button>
      </div>
    </div>
  );
}
