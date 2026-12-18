import type { JSX } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { localeOptions } from '@neuronection/assistant-ui/languages';
import { AppConfig } from '@shared/config/AppConfig';
import { AiTask } from '@shared/types';
import { resolveTaskModel } from '@shared/ai/tasks';
import { hasConfiguredProvider } from '@shared/ai/providerPresets';
import type { OnboardingStatus } from '@shared/onboarding';
import { SHIPPED_LOCALES, normalizeLocale } from '@shared/i18n';
import { TEXT, interpolate } from '@shared/constants/text';

export interface WelcomeStepProps {
  config: AppConfig;
  language: string;
  onLanguageChange: (language: string) => void;
  onboarding: OnboardingStatus | null;
  extrasConfigured: number;
}

interface ReadinessRow {
  id: string;
  label: string;
  value: string;
  ok: boolean;
}

function readinessRows(config: AppConfig, onboarding: OnboardingStatus | null, extrasConfigured: number): ReadinessRow[] {
  const provider = hasConfiguredProvider(config.providers);
  const chat = resolveTaskModel(config, AiTask.CHAT) !== null;
  const stt = resolveTaskModel(config, AiTask.STT) !== null;
  const tts = resolveTaskModel(config, AiTask.TTS) !== null;
  const applicable = onboarding?.permissions.filter((permission) => permission.status !== 'not-applicable') ?? [];
  const permissionsOk = applicable.length === 0 || applicable.every((permission) => permission.status === 'granted');
  return [
    {
      id: 'provider',
      label: TEXT.SETUP_WIZARD_READY_PROVIDER,
      value: provider ? TEXT.SETUP_WIZARD_READY_PROVIDER_OK : TEXT.SETUP_WIZARD_READY_PROVIDER_OFF,
      ok: provider,
    },
    {
      id: 'chat',
      label: TEXT.SETUP_WIZARD_READY_CHAT,
      value: chat ? TEXT.SETUP_WIZARD_READY_CHAT_OK : TEXT.SETUP_WIZARD_READY_CHAT_OFF,
      ok: chat,
    },
    { id: 'stt', label: TEXT.SETUP_WIZARD_READY_STT, value: stt ? TEXT.SETUP_WIZARD_READY_CHAT_OK : TEXT.SETUP_WIZARD_READY_CHAT_OFF, ok: stt },
    { id: 'tts', label: TEXT.SETUP_WIZARD_READY_TTS, value: tts ? TEXT.SETUP_WIZARD_READY_CHAT_OK : TEXT.SETUP_WIZARD_READY_CHAT_OFF, ok: tts },
    {
      id: 'permissions',
      label: TEXT.SETUP_WIZARD_READY_PERMS,
      value: permissionsOk ? TEXT.SETUP_WIZARD_READY_PERMS_OK : TEXT.SETUP_WIZARD_READY_PERMS_OFF,
      ok: permissionsOk,
    },
    {
      id: 'extras',
      label: TEXT.SETUP_WIZARD_READY_EXTRAS,
      value: extrasConfigured > 0
        ? interpolate(TEXT.SETUP_WIZARD_READY_EXTRAS_OK, { count: extrasConfigured })
        : TEXT.SETUP_WIZARD_READY_EXTRAS_OFF,
      ok: extrasConfigured > 0,
    },
  ];
}

export function WelcomeStep({ config, language, onLanguageChange, onboarding, extrasConfigured }: WelcomeStepProps): JSX.Element {
  const rows = readinessRows(config, onboarding, extrasConfigured);
  const current = normalizeLocale(language) ?? 'en';
  return (
    <div className="space-y-4" data-setup-step="welcome">
      <section className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] bg-[var(--as-muted)] p-3">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_LOCAL_TITLE}</h3>
        <ul className="space-y-1 text-sm text-[var(--as-muted-fg)]">
          <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--as-success)]" aria-hidden /><span>{TEXT.SETUP_WIZARD_LOCAL_1}</span></li>
          <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--as-success)]" aria-hidden /><span>{TEXT.SETUP_WIZARD_LOCAL_2}</span></li>
          <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--as-success)]" aria-hidden /><span>{TEXT.SETUP_WIZARD_LOCAL_3}</span></li>
        </ul>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_READINESS_TITLE}</h3>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center gap-2 rounded-[var(--as-radius)] border border-[var(--as-border)] px-2.5 py-1.5 text-xs">
              {row.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--as-success)]" aria-hidden />
              ) : (
                <Circle className="h-3.5 w-3.5 shrink-0 text-[var(--as-muted-fg)]" aria-hidden />
              )}
              <span className="min-w-0 flex-1 truncate">{row.label}</span>
              <span className="shrink-0 text-[var(--as-muted-fg)]">{row.value}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="space-y-1">
        <label htmlFor="setup-wizard-language" className="block text-sm font-medium">
          {TEXT.SETUP_WIZARD_LANGUAGE_LABEL}
        </label>
        <select
          id="setup-wizard-language"
          className="w-full rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)] px-3 py-2 text-sm"
          value={current}
          onChange={(event) => onLanguageChange(event.target.value)}
        >
          {localeOptions([...SHIPPED_LOCALES]).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_LANGUAGE_HINT}</p>
      </div>
    </div>
  );
}
