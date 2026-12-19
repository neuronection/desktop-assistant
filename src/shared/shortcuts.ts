import { HotkeyAction, type HotkeySettings } from '@shared/types';
import { TEXT } from '@shared/constants/text';

/** The sheet's fixed sections (plan 59 D6); an empty section is never rendered. */
export type ShortcutGroupId = 'general' | 'voice' | 'in-window' | 'commands';

export interface ShortcutEntry {
  /** `HotkeyAction` value for built-ins, the command id for command hotkeys. */
  action: string;
  label: string;
  /** `null` = the action exists but no chord is bound (Settings is the next step). */
  accelerator: string | null;
}

export interface ShortcutsView {
  builtIns: ShortcutEntry[];
  commands: ShortcutEntry[];
}

/**
 * Which section an action lives in. Exhaustive on purpose: a new
 * `HotkeyAction` must choose a section instead of silently landing in
 * General. Command hotkeys are the third section by construction.
 */
export const SHORTCUT_GROUPS: Record<HotkeyAction, Exclude<ShortcutGroupId, 'commands'>> = {
  [HotkeyAction.ToggleWindow]: 'general',
  [HotkeyAction.ToggleExpand]: 'general',
  [HotkeyAction.OpenDesktop]: 'general',
  [HotkeyAction.OpenSettings]: 'general',
  [HotkeyAction.OpenCommandPalette]: 'general',
  [HotkeyAction.StartRecording]: 'voice',
  [HotkeyAction.StartLiveConversation]: 'voice',
  [HotkeyAction.StopSpeaking]: 'voice',
  [HotkeyAction.SpeakSelection]: 'voice',
  [HotkeyAction.PauseSpeaking]: 'voice',
  [HotkeyAction.CaptureScreen]: 'general',
  [HotkeyAction.CaptureRegion]: 'general',
};

/** `CommandOrControl+Shift+S` → `Command+Shift+S` (macOS) / `Control+Shift+S` (elsewhere). */
export function displayAccelerator(accelerator: string, isMac: boolean): string {
  return accelerator.replace(/CommandOrControl/gi, isMac ? 'Command' : 'Control');
}

export function detectMacPlatform(platform?: string): boolean {
  const value = platform ?? (typeof navigator !== 'undefined' ? (navigator.platform ?? '') : '');
  return /mac/i.test(value);
}

export interface InWindowShortcut {
  keys: string;
  label: string;
}

/**
 * The canonical in-window chord registry (plan 25 settings note, plan 59
 * D3/D6): the Shortcuts sheet and the Settings hotkeys page read THIS one,
 * so a chord can never be documented in one place and drift in the other.
 */
/** Localized default label for a built-in global hotkey action. */
export function defaultHotkeyLabel(action: HotkeyAction): string {
  switch (action) {
    case HotkeyAction.ToggleWindow:
      return TEXT.HOTKEY_ACTION_TOGGLE_WINDOW;
    case HotkeyAction.OpenSettings:
      return TEXT.HOTKEY_ACTION_OPEN_SETTINGS;
    case HotkeyAction.StartRecording:
      return TEXT.HOTKEY_ACTION_START_RECORDING;
    case HotkeyAction.ToggleExpand:
      return TEXT.HOTKEY_ACTION_TOGGLE_EXPAND;
    case HotkeyAction.OpenDesktop:
      return TEXT.HOTKEY_ACTION_OPEN_DESKTOP;
    case HotkeyAction.OpenCommandPalette:
      return TEXT.HOTKEY_ACTION_OPEN_COMMAND_PALETTE;
    case HotkeyAction.StopSpeaking:
      return TEXT.HOTKEY_ACTION_STOP_SPEAKING;
    case HotkeyAction.SpeakSelection:
      return TEXT.SPEECH_HOTKEY_SPEAK_SELECTION;
    case HotkeyAction.PauseSpeaking:
      return TEXT.SPEECH_HOTKEY_PAUSE_SPEAKING;
    case HotkeyAction.CaptureScreen:
      return TEXT.HOTKEY_CAPTURE_SCREEN;
    case HotkeyAction.CaptureRegion:
      return TEXT.HOTKEY_CAPTURE_REGION;
    case HotkeyAction.StartLiveConversation:
      return TEXT.HOTKEY_ACTION_START_LIVE_CONVERSATION;
    default:
      return action;
  }
}

/** Refresh built-in hotkey labels from the active locale (accelerators untouched). */
export function localizeHotkeys(hotkeys: HotkeySettings): HotkeySettings {
  const next: HotkeySettings = { ...hotkeys };
  for (const action of Object.keys(next) as HotkeyAction[]) {
    const entry = next[action];
    if (entry) {
      next[action] = { ...entry, label: defaultHotkeyLabel(action) };
    }
  }
  return next;
}

/** The canonical in-window chord for a label (one registry — surfaces never hardcode chords). */
export function inWindowShortcutFor(label: string): string | null {
  return fixedInWindowShortcuts().find((entry) => entry.label === label)?.keys ?? null;
}

/** Built per call: module-scope labels would freeze before `setLocale`. */
export function fixedInWindowShortcuts(): InWindowShortcut[] {
  return [
    { keys: 'Control', label: TEXT.HOTKEYS_FIXED_PUSH_TO_TALK },
    { keys: 'Escape', label: TEXT.HOTKEYS_FIXED_ESCAPE },
    { keys: 'Ctrl+E', label: TEXT.HOTKEYS_FIXED_EXPAND },
    { keys: 'Ctrl+D', label: TEXT.HOTKEYS_FIXED_DESKTOP },
    { keys: 'Ctrl+K', label: TEXT.HOTKEYS_FIXED_PALETTE },
    { keys: 'Ctrl+/', label: TEXT.HOTKEYS_FIXED_SHORTCUTS },
    { keys: 'Ctrl+F', label: TEXT.HOTKEYS_FIXED_DESKTOP_SEARCH },
    { keys: 'Ctrl+N', label: TEXT.HOTKEYS_FIXED_DESKTOP_NEW },
    { keys: 'Ctrl+B', label: TEXT.HOTKEYS_FIXED_DESKTOP_SIDEBAR },
  ];
}
