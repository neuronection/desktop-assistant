import { describe, expect, it, vi } from 'vitest';
import { SPEECH_INITIAL, type SpeechSnapshot } from '@shared/speech';
import { LIVE_INITIAL } from '@shared/live';

type Entry = {
  label?: string;
  type?: string;
  enabled?: boolean;
  checked?: boolean;
  click?: () => void;
  submenu?: Entry[];
};

const buildFromTemplate = vi.fn((template: Entry[]) => ({ template }));

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp' },
  safeStorage: { isEncryptionAvailable: () => false },
  Tray: class {},
  Menu: { buildFromTemplate: (template: unknown) => buildFromTemplate(template as Entry[]) },
  nativeImage: {
    createFromPath: vi.fn(() => ({
      isEmpty: () => false,
      addRepresentation: vi.fn(),
      toPNG: () => Buffer.from(''),
      resize: () => ({}),
    })),
  },
}));

const { TrayManager } = await import('@main/tray');
const { TEXT, interpolate } = await import('@shared/constants/text');

function speaking(patch: Partial<SpeechSnapshot> = {}): SpeechSnapshot {
  return { ...SPEECH_INITIAL, state: 'speaking', source: 'selection', chunkIndex: 2, chunkCount: 12, ...patch };
}

function managerWithTray(): { manager: InstanceType<typeof TrayManager>; tray: Record<string, ReturnType<typeof vi.fn>> } {
  const manager = new TrayManager();
  const tray = { setToolTip: vi.fn(), setTitle: vi.fn(), setContextMenu: vi.fn(), destroy: vi.fn() };
  (manager as unknown as { tray: unknown }).tray = tray;
  return { manager, tray };
}

function topEntries(): Entry[] {
  return buildFromTemplate.mock.calls.at(-1)?.[0] ?? [];
}

function labels(): (string | undefined)[] {
  return topEntries().map((item) => item.label);
}

function submenuForEntry(label: string | undefined): Entry[] {
  return topEntries().find((item) => item.label === label)?.submenu ?? [];
}

function submenuContaining(label: string): Entry[] {
  return topEntries().find((item) => item.submenu?.some((child) => child.label === label))?.submenu ?? [];
}

function voiceMenu(): Entry[] {
  return submenuContaining(TEXT.TRAY_SPEAK_CLIPBOARD);
}

function voiceParentLabel(): string | undefined {
  return topEntries().find((item) => item.submenu?.some((child) => child.label === TEXT.TRAY_SPEAK_CLIPBOARD))?.label;
}

function hudMenu(): Entry[] {
  return submenuContaining(TEXT.VOICE_SPEECH_HUD_STYLE);
}

function hudParentLabel(): string | undefined {
  return topEntries().find((item) => item.submenu?.some((child) => child.label === TEXT.VOICE_SPEECH_HUD_STYLE))?.label;
}

function setupMenu(): Entry[] {
  return submenuForEntry(TEXT.TRAY_SETUP_UPDATES);
}

function find(items: Entry[], label: string | undefined): Entry | undefined {
  return items.find((item) => item.label === label);
}

describe('tray speech items (plan 58 S3b)', () => {
  it('groups one dynamic live item, speech controls and HUD controls into submenus', () => {
    const { manager } = managerWithTray();
    manager.setSpeechState(SPEECH_INITIAL);
    expect(topEntries().map((item) => item.label ?? item.type)).toEqual([
      TEXT.TRAY_SHOW_WINDOW,
      TEXT.TRAY_DESKTOP,
      TEXT.TRAY_SETTINGS,
      'separator',
      TEXT.TRAY_VOICE,
      hudParentLabel(),
      'separator',
      TEXT.TRAY_SETUP_UPDATES,
      'separator',
      TEXT.TRAY_QUIT,
    ]);
  });

  it('offers Speak clipboard always, pause/stop only while the bus is active', () => {
    const { manager } = managerWithTray();
    manager.setSpeechState(SPEECH_INITIAL);
    expect(voiceMenu().map((item) => item.label)).toContain(TEXT.TRAY_SPEAK_CLIPBOARD);
    expect(find(voiceMenu(), TEXT.TRAY_PAUSE_SPEAKING)?.enabled).toBe(false);
    expect(find(voiceMenu(), TEXT.TRAY_STOP_SPEAKING)?.enabled).toBe(false);

    manager.setSpeechState(speaking());
    expect(find(voiceMenu(), TEXT.TRAY_PAUSE_SPEAKING)?.enabled).toBe(true);
    expect(find(voiceMenu(), TEXT.TRAY_STOP_SPEAKING)?.enabled).toBe(true);
  });

  it('rebuilds tray labels in the active locale (plan 73)', async () => {
    const { resetLocaleForTests, setLocale } = await import('@shared/i18n');
    const de = (await import('@shared/i18n/dictionaries/de.json')).default;
    try {
      await setLocale('de');
      const { manager } = managerWithTray();
      manager.setSpeechState(SPEECH_INITIAL);
      expect(labels()).toContain(de.TRAY_SETTINGS);
      expect(labels()).toContain(de.TRAY_QUIT);
      expect(labels()).toContain(de.TRAY_VOICE);
    } finally {
      resetLocaleForTests();
    }
  });

  it('localizes the unread tooltip suffix (plan 73 I7)', async () => {
    const { resetLocaleForTests, setLocale } = await import('@shared/i18n');
    const de = (await import('@shared/i18n/dictionaries/de.json')).default;
    try {
      await setLocale('de');
      const { manager, tray } = managerWithTray();
      manager.setUnreadBadge(2);
      expect(tray.setToolTip).toHaveBeenLastCalledWith(`${de.TRAY_TOOLTIP} ${interpolate(de.TRAY_UNREAD, { count: 2 })}`);
    } finally {
      resetLocaleForTests();
    }
  });

  it('flips the single pause item to resume and shows speech progress on the Voice parent', () => {
    const { manager } = managerWithTray();
    manager.setSpeechState(speaking({ state: 'paused' }));
    expect(voiceMenu().map((item) => item.label)).toContain(TEXT.TRAY_RESUME_SPEAKING);
    expect(voiceMenu().map((item) => item.label)).not.toContain(TEXT.TRAY_PAUSE_SPEAKING);
    expect(voiceParentLabel()).toBe(
      interpolate(TEXT.TRAY_VOICE_STATUS, {
        status: interpolate(TEXT.TRAY_SPEECH_PAUSED, { current: 3, total: 12 }),
      })
    );
  });

  it('offers the three HUD styles as a nested radio submenu', () => {
    const { manager } = managerWithTray();
    manager.setSpeechState(SPEECH_INITIAL);
    const styleItem = find(hudMenu(), TEXT.VOICE_SPEECH_HUD_STYLE);
    expect(styleItem?.submenu?.map((item) => item.label)).toEqual([
      TEXT.VOICE_SPEECH_HUD_STYLE_CARD,
      TEXT.VOICE_SPEECH_HUD_STYLE_EDGE,
      TEXT.VOICE_SPEECH_HUD_STYLE_DOT,
    ]);
    expect(styleItem?.submenu?.every((item) => item.type === 'radio')).toBe(true);
    expect(styleItem?.submenu?.every((item) => item.icon !== undefined)).toBe(true);
    expect(styleItem?.submenu?.find((item) => item.checked)?.label).toBe(TEXT.VOICE_SPEECH_HUD_STYLE_CARD);

    const handler = vi.fn();
    manager.on('set-hud-style', handler);
    styleItem?.submenu?.find((item) => item.label === TEXT.VOICE_SPEECH_HUD_STYLE_DOT)?.click?.();
    expect(handler).toHaveBeenCalledWith('dot');
  });

  it('uses one dynamic live item and shows the live state/mode on the Voice parent', () => {
    const { manager } = managerWithTray();
    const start = vi.fn();
    const end = vi.fn();
    manager.on('start-live', start);
    manager.on('end-live', end);

    manager.setSpeechState(SPEECH_INITIAL);
    expect(find(voiceMenu(), TEXT.TRAY_START_LIVE)).toBeTruthy();
    expect(find(voiceMenu(), TEXT.TRAY_END_LIVE)).toBeUndefined();
    find(voiceMenu(), TEXT.TRAY_START_LIVE)?.click?.();
    expect(start).toHaveBeenCalledTimes(1);

    manager.setLiveState({ ...LIVE_INITIAL, state: 'listening', capture: 'open' });
    const activeLabel = interpolate(TEXT.TRAY_END_LIVE_STATE, {
      state: TEXT.LIVE_STATE_LISTENING,
      mode: TEXT.TRAY_LIVE_MODE_FULL,
    });
    expect(find(voiceMenu(), activeLabel)).toBeTruthy();
    expect(find(voiceMenu(), TEXT.TRAY_START_LIVE)).toBeUndefined();
    expect(voiceParentLabel()).toBe(
      interpolate(TEXT.TRAY_VOICE_STATUS, {
        status: interpolate(TEXT.TRAY_LIVE_STATUS, {
          state: TEXT.LIVE_STATE_LISTENING,
          mode: TEXT.TRAY_LIVE_MODE_FULL,
        }),
      })
    );
    find(voiceMenu(), activeLabel)?.click?.();
    expect(end).toHaveBeenCalledTimes(1);

    manager.setLiveState({ ...LIVE_INITIAL, state: 'error', reason: 'mic_denied' });
    expect(find(voiceMenu(), TEXT.TRAY_END_LIVE)).toBeTruthy();
    expect(voiceParentLabel()).toBe(
      interpolate(TEXT.TRAY_VOICE_STATUS, { status: TEXT.TRAY_LIVE_STATUS_ERROR })
    );
    find(voiceMenu(), TEXT.TRAY_END_LIVE)?.click?.();
    expect(end).toHaveBeenCalledTimes(2);

    manager.setLiveState({ ...LIVE_INITIAL, state: 'idle' });
    expect(find(voiceMenu(), TEXT.TRAY_START_LIVE)).toBeTruthy();
    expect(voiceParentLabel()).toBe(TEXT.TRAY_VOICE);
  });

  it('enables Replay last only after something was spoken and emits the event', () => {
    const { manager } = managerWithTray();
    manager.setSpeechState(SPEECH_INITIAL);
    expect(find(voiceMenu(), TEXT.TRAY_REPLAY_LAST)?.enabled).toBe(false);
    manager.setSpeechReplayAvailable(true);
    expect(find(voiceMenu(), TEXT.TRAY_REPLAY_LAST)?.enabled).toBe(true);
    const handler = vi.fn();
    manager.on('replay-speaking', handler);
    find(voiceMenu(), TEXT.TRAY_REPLAY_LAST)?.click?.();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('shows the HUD mode/state on the parent and toggles the HUD from its submenu', () => {
    const { manager } = managerWithTray();
    const hidden = vi.fn();
    const shown = vi.fn();
    manager.on('hide-hud', hidden);
    manager.on('show-hud', shown);

    let status = {
      style: 'card' as const,
      posture: 'auto' as const,
      visible: false,
      hiddenByUser: false,
      forceShown: false,
      chatSurfaceVisible: false,
    };
    manager.setHudStatusProvider(() => status);
    expect(hudParentLabel()).toBe(
      interpolate(TEXT.TRAY_HUD_STATUS, { style: TEXT.VOICE_SPEECH_HUD_STYLE_CARD, state: TEXT.TRAY_HUD_STATE_READY })
    );
    find(hudMenu(), TEXT.TRAY_HUD_HIDE)?.click?.();
    expect(hidden).toHaveBeenCalledTimes(1);

    status = { ...status, visible: true };
    manager.refreshMenu();
    expect(hudParentLabel()).toBe(
      interpolate(TEXT.TRAY_HUD_STATUS, { style: TEXT.VOICE_SPEECH_HUD_STYLE_CARD, state: TEXT.TRAY_HUD_STATE_VISIBLE })
    );

    status = { ...status, hiddenByUser: true, visible: false };
    manager.refreshMenu();
    expect(hudParentLabel()).toBe(
      interpolate(TEXT.TRAY_HUD_STATUS, { style: TEXT.VOICE_SPEECH_HUD_STYLE_CARD, state: TEXT.TRAY_HUD_STATE_OFF })
    );
    find(hudMenu(), TEXT.HUB_TRAY_SHOW_HUB)?.click?.();
    expect(shown).toHaveBeenCalledTimes(1);

    status = { ...status, hiddenByUser: false, posture: 'never' };
    manager.refreshMenu();
    expect(hudParentLabel()).toBe(
      interpolate(TEXT.TRAY_HUD_STATUS, { style: TEXT.VOICE_SPEECH_HUD_STYLE_CARD, state: TEXT.TRAY_HUD_STATE_OFF })
    );
    find(hudMenu(), TEXT.HUB_TRAY_SHOW_HUB)?.click?.();
    expect(shown).toHaveBeenCalledTimes(2);

    status = { ...status, hiddenByUser: false, posture: 'pinned', chatSurfaceVisible: true, style: 'dot' };
    manager.refreshMenu();
    expect(hudParentLabel()).toBe(
      interpolate(TEXT.TRAY_HUD_STATUS, {
        style: TEXT.VOICE_SPEECH_HUD_STYLE_DOT,
        state: TEXT.TRAY_HUD_STATE_CHAT_OPEN,
      })
    );
    find(hudMenu(), TEXT.TRAY_HUD_HIDE)?.click?.();
    expect(hidden).toHaveBeenCalledTimes(2);
  });

  it('offers the HUD posture modes as radios and emits changes', () => {
    const { manager } = managerWithTray();
    manager.setHudStatusProvider(() => ({
      style: 'edge',
      posture: 'pinned',
      visible: true,
      hiddenByUser: false,
      forceShown: false,
      chatSurfaceVisible: false,
    }));
    const postureItem = find(hudMenu(), TEXT.VOICE_SPEECH_HUD_POSTURE);
    expect(postureItem?.submenu?.map((item) => item.label)).toEqual([
      TEXT.VOICE_SPEECH_HUD_POSTURE_AUTO,
      TEXT.VOICE_SPEECH_HUD_POSTURE_PINNED,
      TEXT.VOICE_SPEECH_HUD_POSTURE_NEVER,
    ]);
    expect(postureItem?.submenu?.find((item) => item.checked)?.label).toBe(TEXT.VOICE_SPEECH_HUD_POSTURE_PINNED);
    const handler = vi.fn();
    manager.on('set-hud-posture', handler);
    postureItem?.submenu?.find((item) => item.label === TEXT.VOICE_SPEECH_HUD_POSTURE_NEVER)?.click?.();
    expect(handler).toHaveBeenCalledWith('never');
    expect(find(hudMenu(), TEXT.VOICE_SPEECH_HUD_STYLE)?.submenu?.find((item) => item.checked)?.label).toBe(
      TEXT.VOICE_SPEECH_HUD_STYLE_EDGE
    );
  });

  it('tracks the popup voice status in the tooltip and the Voice submenu label', () => {
    const { manager, tray } = managerWithTray();
    manager.setLiveState({ ...LIVE_INITIAL, state: 'listening', capture: 'open' });
    expect(voiceParentLabel()).toBe(
      interpolate(TEXT.TRAY_VOICE_STATUS, {
        status: interpolate(TEXT.TRAY_LIVE_STATUS, { state: TEXT.LIVE_STATE_LISTENING, mode: TEXT.TRAY_LIVE_MODE_FULL }),
      })
    );
    expect(tray.setToolTip).toHaveBeenLastCalledWith(
      interpolate(TEXT.TRAY_LIVE_STATUS, { state: TEXT.LIVE_STATE_LISTENING, mode: TEXT.TRAY_LIVE_MODE_FULL })
    );

    manager.setLiveState({ ...LIVE_INITIAL, state: 'speaking', capture: 'closed', downgraded: true });
    expect(voiceParentLabel()).toContain(TEXT.TRAY_LIVE_MODE_HALF);

    manager.setLiveState({ ...LIVE_INITIAL, state: 'paused', reason: 'approval' });
    expect(voiceParentLabel()).toContain(TEXT.LIVE_STATE_PAUSED);

    manager.setLiveState({ ...LIVE_INITIAL, state: 'error', reason: 'mic_denied' });
    expect(voiceParentLabel()).toBe(interpolate(TEXT.TRAY_VOICE_STATUS, { status: TEXT.TRAY_LIVE_STATUS_ERROR }));

    manager.setSpeechState(speaking());
    manager.setUnreadBadge(2);
    manager.setLiveState({ ...LIVE_INITIAL, state: 'listening', capture: 'open' });
    expect(tray.setToolTip).toHaveBeenLastCalledWith(
      `${interpolate(TEXT.TRAY_LIVE_STATUS, { state: TEXT.LIVE_STATE_LISTENING, mode: TEXT.TRAY_LIVE_MODE_FULL })} ${interpolate(TEXT.TRAY_UNREAD, { count: 2 })}`
    );

    manager.setLiveState({ ...LIVE_INITIAL, state: 'idle' });
    expect(voiceParentLabel()).toBe(
      interpolate(TEXT.TRAY_VOICE_STATUS, {
        status: interpolate(TEXT.TRAY_SPEECH_SPEAKING, { current: 3, total: 12 }),
      })
    );
    expect(tray.setToolTip).toHaveBeenLastCalledWith(
      `${interpolate(TEXT.TRAY_SPEECH_SPEAKING, { current: 3, total: 12 })} ${interpolate(TEXT.TRAY_UNREAD, { count: 2 })}`
    );
  });

  it('rides the progress in the tooltip and resets it when idle', () => {
    const { manager, tray } = managerWithTray();
    manager.setSpeechState(speaking());
    expect(tray.setToolTip).toHaveBeenLastCalledWith('Speaking 3 of 12');
    manager.setSpeechState(speaking({ state: 'paused' }));
    expect(tray.setToolTip).toHaveBeenLastCalledWith('Paused at 3 of 12');
    manager.setSpeechState(SPEECH_INITIAL);
    expect(tray.setToolTip).toHaveBeenLastCalledWith(TEXT.TRAY_TOOLTIP);
  });

  it('flips the single window item between show and hide', () => {
    const { manager } = managerWithTray();
    let visible = false;
    manager.setWindowVisibilityProvider(() => visible);
    const show = vi.fn();
    const hide = vi.fn();
    manager.on('show-window', show);
    manager.on('hide-window', hide);

    expect(topEntries()[0]?.label).toBe(TEXT.TRAY_SHOW_WINDOW);
    topEntries()[0]?.click?.();
    expect(show).toHaveBeenCalledTimes(1);

    visible = true;
    manager.refreshMenu();
    expect(topEntries()[0]?.label).toBe(TEXT.TRAY_HIDE_WINDOW);
    topEntries()[0]?.click?.();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('groups setup, the single update item and About in Setup & updates', async () => {
    const { MainConfigService } = await import('@main/services/ConfigService');
    const configService = MainConfigService.getInstance();
    const previousProviders = configService.getConfig().providers;
    const { manager } = managerWithTray();
    manager.setSpeechState(SPEECH_INITIAL);
    const setup = vi.fn();
    const setupGuide = vi.fn();
    const checkUpdates = vi.fn();
    const about = vi.fn();
    manager.on('open-setup', setup);
    manager.on('open-setup-guide', setupGuide);
    manager.on('check-updates', checkUpdates);
    manager.on('open-about', about);

    try {
      expect(setupMenu().map((item) => item.label)).toEqual([
        TEXT.SETUP_TRAY_ITEM,
        TEXT.TRAY_CHECK_UPDATES,
        undefined,
        TEXT.TRAY_ABOUT,
      ]);
      find(setupMenu(), TEXT.SETUP_TRAY_ITEM)?.click?.();
      expect(setup).toHaveBeenCalledTimes(1);
      find(setupMenu(), TEXT.TRAY_CHECK_UPDATES)?.click?.();
      expect(checkUpdates).toHaveBeenCalledTimes(1);
      find(setupMenu(), TEXT.TRAY_ABOUT)?.click?.();
      expect(about).toHaveBeenCalledTimes(1);

      manager.setUpdateVersion('v9.9.9');
      const updateLabel = interpolate(TEXT.TRAY_UPDATE_AVAILABLE, { version: 'v9.9.9' });
      expect(find(setupMenu(), updateLabel)).toBeTruthy();
      expect(find(setupMenu(), TEXT.TRAY_CHECK_UPDATES)).toBeUndefined();
      find(setupMenu(), updateLabel)?.click?.();
      expect(about).toHaveBeenCalledTimes(2);

      (configService as unknown as { config: { providers: unknown[] } }).config.providers = [
        { id: 'p1', apiKeyHint: '••••1234' },
      ];
      manager.setUpdateVersion(null);
      manager.refreshMenu();
      expect(find(setupMenu(), TEXT.TRAY_SETUP_GUIDE)).toBeTruthy();
      find(setupMenu(), TEXT.TRAY_SETUP_GUIDE)?.click?.();
      expect(setupGuide).toHaveBeenCalledTimes(1);
    } finally {
      (configService as unknown as { config: { providers: unknown[] } }).config.providers = previousProviders;
    }
  });
});
