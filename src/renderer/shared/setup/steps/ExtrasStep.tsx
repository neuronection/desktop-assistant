import type { JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { AppConfig } from '@shared/config/AppConfig';
import type { SettingsOpenTarget } from '@shared/types';
import { TEXT } from '@shared/constants/text';

export interface ExtrasStatus {
  calendarAccounts: number | null;
  miniAppsEnabled: number | null;
}

export interface ExtrasStepProps {
  config: AppConfig;
  status: ExtrasStatus;
  onOpenSettings: (target: SettingsOpenTarget) => void;
}

interface ExtraCard {
  id: string;
  title: string;
  hint: string;
  configured: boolean;
  value: string;
  target: SettingsOpenTarget;
}

export function ExtrasStep({ config, status, onOpenSettings }: ExtrasStepProps): JSX.Element {
  const searchCount = config.search?.providers?.length ?? 0;
  const translationCount = config.translation?.providers?.length ?? 0;
  const appsCount = config.toolApps?.apps?.length ?? 0;
  const calendarCount = status.calendarAccounts;
  const miniAppsCount = status.miniAppsEnabled;
  const personasEnabled = config.personas?.enabled === true;
  const cards: ExtraCard[] = [
    {
      id: 'search',
      title: TEXT.SETUP_WIZARD_EXTRAS_SEARCH,
      hint: TEXT.SETUP_WIZARD_EXTRAS_SEARCH_HINT,
      configured: searchCount > 0,
      value: searchCount > 0 ? String(searchCount) : TEXT.SETUP_WIZARD_EXTRAS_NOT_SET,
      target: { tab: 'tools', section: 'search' },
    },
    {
      id: 'translation',
      title: TEXT.SETUP_WIZARD_EXTRAS_TRANSLATION,
      hint: TEXT.SETUP_WIZARD_EXTRAS_TRANSLATION_HINT,
      configured: translationCount > 0,
      value: translationCount > 0 ? String(translationCount) : TEXT.SETUP_WIZARD_EXTRAS_NOT_SET,
      target: { tab: 'tools', section: 'translation' },
    },
    {
      id: 'calendar',
      title: TEXT.SETUP_WIZARD_EXTRAS_CALENDAR,
      hint: TEXT.SETUP_WIZARD_EXTRAS_CALENDAR_HINT,
      configured: (calendarCount ?? 0) > 0,
      value: calendarCount !== null && calendarCount > 0 ? String(calendarCount) : TEXT.SETUP_WIZARD_EXTRAS_NOT_SET,
      target: { tab: 'calendar' },
    },
    {
      id: 'apps',
      title: TEXT.SETUP_WIZARD_EXTRAS_APPS,
      hint: TEXT.SETUP_WIZARD_EXTRAS_APPS_HINT,
      configured: appsCount > 0,
      value: appsCount > 0 ? String(appsCount) : TEXT.SETUP_WIZARD_EXTRAS_NOT_SET,
      target: { tab: 'apps' },
    },
    {
      id: 'miniApps',
      title: TEXT.SETUP_WIZARD_EXTRAS_MINI_APPS,
      hint: TEXT.SETUP_WIZARD_EXTRAS_MINI_APPS_HINT,
      configured: (miniAppsCount ?? 0) > 0,
      value: miniAppsCount !== null && miniAppsCount > 0 ? String(miniAppsCount) : TEXT.SETUP_WIZARD_EXTRAS_NOT_SET,
      target: { tab: 'apps' },
    },
    {
      id: 'personas',
      title: TEXT.SETUP_WIZARD_EXTRAS_PERSONAS,
      hint: TEXT.SETUP_WIZARD_EXTRAS_PERSONAS_HINT,
      configured: personasEnabled,
      value: personasEnabled ? TEXT.SETUP_WIZARD_EXTRAS_CONFIGURED : TEXT.SETUP_WIZARD_EXTRAS_NOT_SET,
      target: { tab: 'personas' },
    },
  ];

  return (
    <div className="space-y-3" data-setup-step="extras">
      <div>
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_EXTRAS_TITLE}</h3>
        <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_EXTRAS_HINT}</p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {cards.map((card) => (
          <li key={card.id}>
            <div className="flex h-full flex-col gap-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold">{card.title}</h3>
                  <p className="text-xs text-[var(--as-muted-fg)]">{card.hint}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    card.configured
                      ? 'border-[var(--as-success)] text-[var(--as-success)]'
                      : 'border-[var(--as-border)] text-[var(--as-muted-fg)]'
                  }`}
                >
                  {card.configured ? TEXT.SETUP_WIZARD_EXTRAS_CONFIGURED : TEXT.SETUP_WIZARD_EXTRAS_NOT_SET}
                </span>
              </div>
              <div className="mt-auto flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--as-muted-fg)]">{card.value}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => onOpenSettings(card.target)}>
                  {TEXT.SETUP_WIZARD_EXTRAS_OPEN_SETTINGS}
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
