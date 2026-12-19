import { useEffect, useState, type JSX } from 'react';
import { ThemeType } from '@shared/constants/themes';
import { AppConfig } from '@shared/config/AppConfig';
import { TEXT } from '@shared/constants/text';
import { localeOptions } from '@neuronection/assistant-ui/languages';
import { languageComboboxLabels } from '@renderer/shared/languageOptions';
import { Button } from '@neuronection/assistant-ui/button';
import { SelectField } from './fields';
import { OnboardingSection } from './OnboardingSection';
import { DEFAULT_LOCALE, SHIPPED_LOCALES, normalizeLocale } from '@shared/i18n';

export interface GeneralTabProps {
  config: AppConfig;
  onChange: (updates: Partial<AppConfig>) => void;
  onThemeChange: (theme: ThemeType) => void;
  setupCompletedAt?: string | null;
  onRunSetupGuide?: () => void;
}

export function GeneralTab({ config, onChange, onThemeChange, setupCompletedAt = null, onRunSetupGuide }: GeneralTabProps): JSX.Element {
  const theme = config.theme || ThemeType.CLASSIC;
  const autostart = config.preferences?.autostart ?? false;
  const [autostartSupported, setAutostartSupported] = useState(true);

  useEffect(() => {
    window.electronAPI
      ?.autostartStatus?.()
      .then((status) => setAutostartSupported(status.supported))
      .catch(() => undefined);
  }, []);

  const behavior = {
    defaultMode: config.behavior?.defaultMode ?? 'launcher',
    autoScroll: config.behavior?.autoScroll ?? false,
    notifyOnComplete: config.behavior?.notifyOnComplete ?? true,
    notifyPreview: config.behavior?.notifyPreview ?? false,
    hideOnBlur: config.behavior?.hideOnBlur ?? false,
    traceDetails: config.behavior?.traceDetails ?? false,
    memoryContext: config.behavior?.memoryContext ?? true,
    selectionCapture: config.behavior?.selectionCapture ?? false,
    captureStyle: config.behavior?.captureStyle ?? 'window',
    clipboardWatcher: config.behavior?.clipboardWatcher ?? false,
    appContext: config.behavior?.appContext ?? true,
    mcpResourceMaxBytes: config.behavior?.mcpResourceMaxBytes ?? 8_192,
    retention: config.behavior?.retention ?? {
      checkpointsDays: 7,
      graphNodeRunsDays: 7,
      notificationsDays: 30,
      toolResultsDays: 7,
      aiCallsDays: null,
      toolCallsDays: null,
      commandInvocationsDays: null,
    },
    notifyRate: config.behavior?.notifyRate ?? {
      windowMs: 60_000,
      maxPerWindow: 10,
      dedupeWindowMs: 300_000,
    },
  };

  const setBehavior = (patch: Partial<typeof behavior>): void => {
    onChange({ behavior: { ...behavior, ...patch } });
  };

  return (
    <div className="space-y-6">
      <section className="space-y-1">
        <h3 className="text-base font-semibold">{TEXT.GENERAL_TITLE}</h3>
        <p className="text-sm opacity-60">{TEXT.GENERAL_SUBTITLE}</p>
      </section>
      <OnboardingSection config={config} onChange={onChange} />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void window.electronAPI.openLogsFolder?.()}
        >
          {TEXT.GENERAL_OPEN_LOGS}
        </Button>
      </div>
      <section className="space-y-2 rounded-xl border border-[var(--as-border)] p-3">
        <div className="space-y-1">
          <h4 className="text-sm font-semibold">{TEXT.DESKTOP_SETUP_GUIDE}</h4>
          <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_GUIDE_CARD_BODY}</p>
          <p className="text-xs text-[var(--as-muted-fg)]">
            {setupCompletedAt
              ? TEXT.SETUP_GUIDE_LAST_COMPLETED.replace('{date}', new Date(setupCompletedAt).toLocaleDateString())
              : TEXT.SETUP_GUIDE_NEVER_COMPLETED}
          </p>
        </div>
        {onRunSetupGuide && (
          <Button type="button" variant="outline" size="sm" onClick={onRunSetupGuide}>
            {TEXT.SETUP_GUIDE_RUN}
          </Button>
        )}
      </section>
      <SelectField
        id="theme-select"
        label={TEXT.GENERAL_THEME}
        options={Object.values(ThemeType).map((t) => ({ value: t, label: t }))}
        value={theme}
        onChange={(next) => {
          const value = next as ThemeType;
          onChange({ theme: value });
          onThemeChange(value);
        }}
      />
      <SelectField
        id="language-select"
        label={TEXT.LANGUAGE_PICKER_LIST}
        options={localeOptions([...SHIPPED_LOCALES])}
        value={config.language ?? DEFAULT_LOCALE}
        onChange={(next) =>
          onChange({ language: normalizeLocale(next) ?? DEFAULT_LOCALE, languageExplicit: true })
        }
        {...languageComboboxLabels()}
      />
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={autostart}
            disabled={!autostartSupported && !autostart}
            onChange={(e) => onChange({ preferences: { ...config.preferences, autostart: e.target.checked } })}
          />
          {TEXT.GENERAL_AUTOSTART}
        </label>
        <p className="text-xs opacity-60">
          {autostartSupported ? TEXT.GENERAL_AUTOSTART_HINT : TEXT.GENERAL_AUTOSTART_DEV_HINT}
        </p>
      </div>
      <SelectField
        id="default-mode"
        label={TEXT.GENERAL_OPEN_ON_SUMMON}
        options={[
          { value: 'launcher', label: TEXT.GENERAL_MODE_LAUNCHER },
          { value: 'desktop', label: TEXT.GENERAL_MODE_DESKTOP },
        ]}
        value={behavior.defaultMode}
        onChange={(next) => setBehavior({ defaultMode: next as 'launcher' | 'desktop' })}
        hint={TEXT.GENERAL_MODE_HINT}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={behavior.notifyOnComplete}
          onChange={(e) => setBehavior({ notifyOnComplete: e.target.checked })}
        />
        {TEXT.GENERAL_NOTIFY_COMPLETE}
      </label>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={behavior.notifyPreview}
            onChange={(e) => setBehavior({ notifyPreview: e.target.checked })}
          />
          {TEXT.GENERAL_NOTIFY_PREVIEW}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_NOTIFY_PREVIEW_HINT}</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={behavior.hideOnBlur}
            onChange={(e) => setBehavior({ hideOnBlur: e.target.checked })}
          />
          {TEXT.GENERAL_HIDE_ON_BLUR}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_HIDE_ON_BLUR_HINT}</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={behavior.traceDetails}
            onChange={(e) => setBehavior({ traceDetails: e.target.checked })}
          />
          {TEXT.GENERAL_TRACE_DETAILS}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_TRACE_DETAILS_HINT}</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={behavior.autoScroll}
            onChange={(e) => setBehavior({ autoScroll: e.target.checked })}
          />
          {TEXT.GENERAL_AUTO_SCROLL}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_AUTO_SCROLL_HINT}</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={behavior.memoryContext}
            onChange={(e) => setBehavior({ memoryContext: e.target.checked })}
          />
          {TEXT.GENERAL_MEMORY_CONTEXT}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_MEMORY_CONTEXT_HINT}</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={behavior.appContext}
            onChange={(e) => setBehavior({ appContext: e.target.checked })}
          />
          {TEXT.GENERAL_APP_CONTEXT}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_APP_CONTEXT_HINT}</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={behavior.clipboardWatcher}
            onChange={(e) => setBehavior({ clipboardWatcher: e.target.checked })}
          />
          {TEXT.GENERAL_CLIPBOARD_WATCHER}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_CLIPBOARD_WATCHER_HINT}</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={behavior.selectionCapture}
            onChange={(e) => setBehavior({ selectionCapture: e.target.checked })}
          />
          {TEXT.GENERAL_SELECTION_CAPTURE}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_SELECTION_CAPTURE_HINT}</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={config.window?.transparent ?? false}
            onChange={(e) =>
              onChange({ window: { ...config.window, transparent: e.target.checked, transparentSet: true } })
            }
          />
          {TEXT.GENERAL_TRANSPARENT}
        </label>
        <p className="text-xs opacity-60">{TEXT.GENERAL_TRANSPARENT_HINT}</p>
      </div>
    </div>
  );
}
