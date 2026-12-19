// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import de from '@shared/i18n/dictionaries/de.json';
import { resetLocaleForTests, setLocale } from '@shared/i18n';
import { HotkeyAction } from '@shared/types';
import { mergeWithDefaults } from '@shared/config/AppConfig';
import { defaultHotkeyLabel, localizeHotkeys } from '@shared/shortcuts';
import { SPONSOR_CHANNELS } from '@renderer/shared/funding';
import { commandSourceLabel } from '@renderer/settings-react/tabs/CommandsTab';

afterEach(() => {
  resetLocaleForTests();
});

describe('remaining i18n gaps close under locale switches', () => {
  it('localizes every built-in hotkey label and re-derives merged config labels', async () => {
    await setLocale('de');
    expect(defaultHotkeyLabel(HotkeyAction.ToggleWindow)).toBe(de.HOTKEY_ACTION_TOGGLE_WINDOW);
    expect(defaultHotkeyLabel(HotkeyAction.OpenSettings)).toBe(de.HOTKEY_ACTION_OPEN_SETTINGS);
    expect(defaultHotkeyLabel(HotkeyAction.StartLiveConversation)).toBe(de.HOTKEY_ACTION_START_LIVE_CONVERSATION);
    const localized = localizeHotkeys({
      [HotkeyAction.ToggleWindow]: {
        action: HotkeyAction.ToggleWindow,
        accelerator: 'Control+Space',
        label: 'stale label',
        isEditable: true,
      },
    });
    expect(localized[HotkeyAction.ToggleWindow]).toMatchObject({
      accelerator: 'Control+Space',
      label: de.HOTKEY_ACTION_TOGGLE_WINDOW,
    });
    const merged = mergeWithDefaults({
      hotkeys: {
        [HotkeyAction.ToggleWindow]: {
          action: HotkeyAction.ToggleWindow,
          accelerator: 'Alt+J',
          label: 'stale label',
          isEditable: true,
        },
      },
    } as never);
    expect(merged.hotkeys[HotkeyAction.ToggleWindow]).toMatchObject({
      accelerator: 'Alt+J',
      label: de.HOTKEY_ACTION_TOGGLE_WINDOW,
    });
  });

  it('localizes sponsor descriptions and command source badges', async () => {
    await setLocale('de');
    expect(SPONSOR_CHANNELS.find((channel) => channel.id === 'buymeacoffee')?.description).toBe(
      de.FUNDING_CHANNEL_BUY_ME_A_COFFEE_DESCRIPTION
    );
    expect(SPONSOR_CHANNELS.find((channel) => channel.id === 'github-star')?.description).toBe(
      de.FUNDING_CHANNEL_GITHUB_STAR_DESCRIPTION
    );
    expect(commandSourceLabel('native')).toBe(de.COMMANDS_SOURCE_NATIVE);
    expect(commandSourceLabel('mcp')).toBe(de.COMMANDS_SOURCE_MCP);
    expect(commandSourceLabel('integration')).toBe(de.COMMANDS_SOURCE_INTEGRATION);
    expect(commandSourceLabel('unknown-source')).toBe('unknown-source');
  });
});
