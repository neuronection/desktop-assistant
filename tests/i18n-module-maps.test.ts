import { afterEach, describe, expect, it } from 'vitest';
import de from '@shared/i18n/dictionaries/de.json';
import { resetLocaleForTests, setLocale } from '@shared/i18n';
import { settingsNavItems } from '@renderer/settings-react/SettingsApp';
import { riskFilters, statusCountKeys, toolPresets } from '@renderer/settings-react/tabs/ToolsTab';
import { listLabels, wizardLabels } from '@renderer/settings-react/tabs/SearchSection';
import { autoRow } from '@renderer/shared/LanguagePicker';
import { fixedInWindowShortcuts } from '@shared/shortcuts';
import { decisionTransportNames } from '@shared/ai/decisions';
import { surfaceCommandBindings } from '@packs';
import { hubActions } from '@shared/hub';
import { sttLanguageLabel } from '@renderer/settings-react/tabs/VoiceTab';
import { decisionTransportDisplayName } from '@main/ai/decide/registry';

afterEach(() => resetLocaleForTests());

describe('module-scope maps resolve the active locale at call time (plan 73 I7)', () => {
  it('rebuilds settings navigation, filters and picker labels after setLocale', async () => {
    await setLocale('de');
    expect(settingsNavItems().find((item) => item.id === 'general')?.label).toBe(de.SETTINGS_NAV_GENERAL);
    expect(settingsNavItems().find((item) => item.id === 'tools')?.description).toBe(de.SETTINGS_NAV_TOOLS_DESCRIPTION);
    expect(riskFilters().find((filter) => filter.value === 'destructive')?.label).toBe(de.TOOLS_FILTER_DESTRUCTIVE);
    expect(statusCountKeys().all).toBe(de.TOOLS_TOTAL_COUNT);
    expect(toolPresets().cautious.label).toBe(de.TOOLS_PRESET_CAUTIOUS);
    expect(wizardLabels().chooseStepLabel).toBe(de.SEARCH_STEP_CHOOSE);
    expect(listLabels().emptyLabel).toBe(de.SEARCH_NO_PROVIDERS);
    expect(autoRow().label).toBe(de.LANGUAGE_PICKER_AUTO);
    expect(fixedInWindowShortcuts()[0]?.label).toBe(de.HOTKEYS_FIXED_PUSH_TO_TALK);
  });

  it('rebuilds the command palette calculator entry, HUD actions and decision transport name', async () => {
    await setLocale('de');
    expect(surfaceCommandBindings()['calc:evaluate']?.title).toBe(de.COMMAND_CALCULATOR);
    expect(surfaceCommandBindings()['calc:evaluate']?.subtitle).toBe(de.COMMAND_CALCULATOR_SUBTITLE);
    expect(hubActions()['live-toggle'].label).toBe(de.HUB_ACTION_LIVE);
    expect(hubActions().dictate.hint).toBe(de.HUB_ACTION_DICTATE_HINT);
    expect(decisionTransportNames().systemone).toBe(de.DECISION_TRANSPORT_NAME_SYSTEMONE);
    expect(decisionTransportDisplayName('systemone')).toBe(de.DECISION_TRANSPORT_NAME_SYSTEMONE);
  });

  it('renders STT language options with the catalog native names', () => {
    expect(sttLanguageLabel({ code: 'de', nativeName: 'Deutsch', flag: '🇩🇪' })).toBe('🇩🇪 Deutsch (de)');
    expect(sttLanguageLabel({ code: 'zh', nativeName: '中文' })).toBe('中文 (zh)');
  });
});
