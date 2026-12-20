import { describe, expect, it, vi } from 'vitest';
import { SPEECH_INITIAL, type SpeechSnapshot } from '@shared/speech';
import { LIVE_INITIAL } from '@shared/live';

const buildFromTemplate = vi.fn((template: { label?: string; enabled?: boolean; click?: () => void }[]) => ({
  template,
}));

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp' },
  safeStorage: { isEncryptionAvailable: () => false },
  Tray: class {},
  Menu: { buildFromTemplate: (template: unknown) => buildFromTemplate(template as []) },
  nativeImage: { createFromPath: vi.fn(() => ({ resize: () => ({}) })) },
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

function labels(): (string | undefined)[] {
  const template = buildFromTemplate.mock.calls.at(-1)?.[0] ?? [];
  return (template as { label?: string }[]).map((item) => item.label);
}

describe('tray speech items (plan 58 S3b)', () => {
  it('offers Speak clipboard always, pause/stop only while the bus is active', () => {
    const { manager } = managerWithTray();
    manager.setSpeechState(SPEECH_INITIAL);
    expect(labels()).toContain(TEXT.TRAY_SPEAK_CLIPBOARD);
    const idlePause = (buildFromTemplate.mock.calls.at(-1)?.[0] as { label?: string; enabled?: boolean }[]).find(
      (item) => item.label === TEXT.TRAY_PAUSE_SPEAKING
    );
    const idleStop = (buildFromTemplate.mock.calls.at(-1)?.[0] as { label?: string; enabled?: boolean }[]).find(
      (item) => item.label === TEXT.TRAY_STOP_SPEAKING
    );
    expect(idlePause?.enabled).toBe(false);
    expect(idleStop?.enabled).toBe(false);

    manager.setSpeechState(speaking());
    const activePause = (buildFromTemplate.mock.calls.at(-1)?.[0] as { label?: string; enabled?: boolean }[]).find(
      (item) => item.label === TEXT.TRAY_PAUSE_SPEAKING
    );
    const activeStop = (buildFromTemplate.mock.calls.at(-1)?.[0] as { label?: string; enabled?: boolean }[]).find(
      (item) => item.label === TEXT.TRAY_STOP_SPEAKING
    );
    expect(activePause?.enabled).toBe(true);
    expect(activeStop?.enabled).toBe(true);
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

  it('flips the pause item to resume while paused', () => {
    const { manager } = managerWithTray();
    manager.setSpeechState(speaking({ state: 'paused' }));
    expect(labels()).toContain(TEXT.TRAY_RESUME_SPEAKING);
    expect(labels()).not.toContain(TEXT.TRAY_PAUSE_SPEAKING);
  });

  it('offers the three HUD styles as a radio submenu', () => {
    const { manager } = managerWithTray();
    manager.setSpeechState(SPEECH_INITIAL);
    type Entry = { label?: string; type?: string; checked?: boolean; click?: () => void; submenu?: Entry[] };
    const styleItem = (buildFromTemplate.mock.calls.at(-1)?.[0] as Entry[]).find(
      (item) => item.label === TEXT.VOICE_SPEECH_HUD_STYLE
    );
    expect(styleItem?.submenu?.map((item) => item.label)).toEqual([
      TEXT.VOICE_SPEECH_HUD_STYLE_CARD,
      TEXT.VOICE_SPEECH_HUD_STYLE_EDGE,
      TEXT.VOICE_SPEECH_HUD_STYLE_DOT,
    ]);
    expect(styleItem?.submenu?.every((item) => item.type === 'radio')).toBe(true);
    expect(styleItem?.submenu?.find((item) => item.checked)?.label).toBe(TEXT.VOICE_SPEECH_HUD_STYLE_CARD);

    const handler = vi.fn();
    manager.on('set-hud-style', handler);
    styleItem?.submenu?.find((item) => item.label === TEXT.VOICE_SPEECH_HUD_STYLE_DOT)?.click?.();
    expect(handler).toHaveBeenCalledWith('dot');
  });

  it('starts and ends live from the tray, disabling the impossible action', () => {
    const { manager } = managerWithTray();
    type Entry = { label?: string; enabled?: boolean; click?: () => void };
    const item = (label: string): Entry | undefined =>
      (buildFromTemplate.mock.calls.at(-1)?.[0] as Entry[]).find((candidate) => candidate.label === label);

    manager.setSpeechState(SPEECH_INITIAL);
    expect(item(TEXT.TRAY_START_LIVE)?.enabled).toBe(true);
    expect(item(TEXT.TRAY_END_LIVE)?.enabled).toBe(false);

    const start = vi.fn();
    const end = vi.fn();
    manager.on('start-live', start);
    manager.on('end-live', end);
    item(TEXT.TRAY_START_LIVE)?.click?.();
    expect(start).toHaveBeenCalledTimes(1);

    manager.setLiveState({ ...LIVE_INITIAL, state: 'listening', capture: 'open' });
    expect(item(TEXT.TRAY_START_LIVE)?.enabled).toBe(false);
    expect(item(TEXT.TRAY_END_LIVE)?.enabled).toBe(true);
    item(TEXT.TRAY_END_LIVE)?.click?.();
    expect(end).toHaveBeenCalledTimes(1);

    manager.setLiveState({ ...LIVE_INITIAL, state: 'error', reason: 'mic_denied' });
    expect(item(TEXT.TRAY_START_LIVE)?.enabled).toBe(true);
    expect(item(TEXT.TRAY_END_LIVE)?.enabled).toBe(true);

    manager.setLiveState({ ...LIVE_INITIAL, state: 'idle' });
    expect(item(TEXT.TRAY_START_LIVE)?.enabled).toBe(true);
    expect(item(TEXT.TRAY_END_LIVE)?.enabled).toBe(false);
  });

  it('enables Replay last only after something was spoken', () => {
    const { manager } = managerWithTray();
    const replayItem = () =>
      (buildFromTemplate.mock.calls.at(-1)?.[0] as { label?: string; enabled?: boolean }[]).find(
        (item) => item.label === TEXT.TRAY_REPLAY_LAST
      );
    manager.setSpeechState(SPEECH_INITIAL);
    expect(replayItem()?.enabled).toBe(false);
    manager.setSpeechReplayAvailable(true);
    expect(replayItem()?.enabled).toBe(true);
  });

  it('emits replay-speaking from the tray item', () => {
    const { manager } = managerWithTray();
    manager.setSpeechReplayAvailable(true);
    const handler = vi.fn();
    manager.on('replay-speaking', handler);
    const item = (buildFromTemplate.mock.calls.at(-1)?.[0] as { label?: string; click?: () => void }[]).find(
      (candidate) => candidate.label === TEXT.TRAY_REPLAY_LAST
    );
    item?.click?.();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('shows the HUD mode and state, and toggles the HUD off and on from the tray', () => {
    const { manager } = managerWithTray();
    type Entry = { label?: string; enabled?: boolean; click?: () => void };
    const item = (label: string): Entry | undefined =>
      (buildFromTemplate.mock.calls.at(-1)?.[0] as Entry[]).find((candidate) => candidate.label === label);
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
    expect(
      item(interpolate(TEXT.TRAY_HUD_STATUS, { style: TEXT.VOICE_SPEECH_HUD_STYLE_CARD, state: TEXT.TRAY_HUD_STATE_READY }))?.enabled
    ).toBe(false);
    item(TEXT.TRAY_HUD_HIDE)?.click?.();
    expect(hidden).toHaveBeenCalledTimes(1);

    status = { ...status, visible: true };
    manager.refreshMenu();
    expect(
      item(interpolate(TEXT.TRAY_HUD_STATUS, { style: TEXT.VOICE_SPEECH_HUD_STYLE_CARD, state: TEXT.TRAY_HUD_STATE_VISIBLE }))
    ).toBeTruthy();

    status = { ...status, hiddenByUser: true, visible: false };
    manager.refreshMenu();
    expect(
      item(interpolate(TEXT.TRAY_HUD_STATUS, { style: TEXT.VOICE_SPEECH_HUD_STYLE_CARD, state: TEXT.TRAY_HUD_STATE_OFF }))
    ).toBeTruthy();
    item(TEXT.HUB_TRAY_SHOW_HUB)?.click?.();
    expect(shown).toHaveBeenCalledTimes(1);

    status = { ...status, hiddenByUser: false, posture: 'never' };
    manager.refreshMenu();
    expect(
      item(interpolate(TEXT.TRAY_HUD_STATUS, { style: TEXT.VOICE_SPEECH_HUD_STYLE_CARD, state: TEXT.TRAY_HUD_STATE_OFF }))
    ).toBeTruthy();
    item(TEXT.HUB_TRAY_SHOW_HUB)?.click?.();
    expect(shown).toHaveBeenCalledTimes(2);

    status = { ...status, hiddenByUser: false, posture: 'pinned', chatSurfaceVisible: true, style: 'dot' };
    manager.refreshMenu();
    expect(
      item(
        interpolate(TEXT.TRAY_HUD_STATUS, {
          style: TEXT.VOICE_SPEECH_HUD_STYLE_DOT,
          state: TEXT.TRAY_HUD_STATE_CHAT_OPEN,
        })
      )
    ).toBeTruthy();
    item(TEXT.TRAY_HUD_HIDE)?.click?.();
    expect(hidden).toHaveBeenCalledTimes(2);
  });

  it('offers the HUD posture modes as radios and emits changes', () => {
    const { manager } = managerWithTray();
    type Entry = { label?: string; checked?: boolean; click?: () => void; submenu?: Entry[] };
    manager.setHudStatusProvider(() => ({
      style: 'edge',
      posture: 'pinned',
      visible: true,
      hiddenByUser: false,
      forceShown: false,
      chatSurfaceVisible: false,
    }));
    const postureItem = (buildFromTemplate.mock.calls.at(-1)?.[0] as Entry[]).find(
      (item) => item.label === TEXT.VOICE_SPEECH_HUD_POSTURE
    );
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

    const styleItem = (buildFromTemplate.mock.calls.at(-1)?.[0] as Entry[]).find(
      (item) => item.label === TEXT.VOICE_SPEECH_HUD_STYLE
    );
    expect(styleItem?.submenu?.find((item) => item.checked)?.label).toBe(TEXT.VOICE_SPEECH_HUD_STYLE_EDGE);
  });

  it('shows the live conversation state and duplex mode, and mirrors it in the tooltip', () => {
    const { manager, tray } = managerWithTray();
    type Entry = { label?: string; enabled?: boolean };
    const statusLabels = () =>
      (buildFromTemplate.mock.calls.at(-1)?.[0] as Entry[])
        .filter((item) => item.enabled === false)
        .map((item) => item.label);
    manager.setLiveState({ ...LIVE_INITIAL, state: 'listening', capture: 'open' });
    expect(statusLabels()).toContain(
      interpolate(TEXT.TRAY_LIVE_STATUS, {
        state: TEXT.LIVE_STATE_LISTENING,
        mode: TEXT.TRAY_LIVE_MODE_FULL,
      })
    );
    expect(tray.setToolTip).toHaveBeenLastCalledWith(
      interpolate(TEXT.TRAY_LIVE_STATUS, { state: TEXT.LIVE_STATE_LISTENING, mode: TEXT.TRAY_LIVE_MODE_FULL })
    );

    manager.setLiveState({ ...LIVE_INITIAL, state: 'speaking', capture: 'closed', downgraded: true });
    expect(statusLabels()).toContain(
      interpolate(TEXT.TRAY_LIVE_STATUS, { state: TEXT.LIVE_STATE_SPEAKING, mode: TEXT.TRAY_LIVE_MODE_HALF })
    );

    manager.setLiveState({ ...LIVE_INITIAL, state: 'paused', reason: 'approval' });
    expect(statusLabels()).toContain(
      interpolate(TEXT.TRAY_LIVE_STATUS, { state: TEXT.LIVE_STATE_PAUSED, mode: TEXT.TRAY_LIVE_MODE_FULL })
    );

    manager.setLiveState({ ...LIVE_INITIAL, state: 'error', reason: 'mic_denied' });
    expect(statusLabels()).toContain(TEXT.TRAY_LIVE_STATUS_ERROR);

    manager.setSpeechState(speaking());
    manager.setUnreadBadge(2);
    manager.setLiveState({ ...LIVE_INITIAL, state: 'listening', capture: 'open' });
    expect(tray.setToolTip).toHaveBeenLastCalledWith(
      `${interpolate(TEXT.TRAY_LIVE_STATUS, { state: TEXT.LIVE_STATE_LISTENING, mode: TEXT.TRAY_LIVE_MODE_FULL })} ${interpolate(TEXT.TRAY_UNREAD, { count: 2 })}`
    );

    manager.setLiveState({ ...LIVE_INITIAL, state: 'idle' });
    expect(statusLabels()).toContain(TEXT.TRAY_LIVE_OFF);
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
});
