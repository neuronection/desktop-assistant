import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', on: vi.fn(), whenReady: () => Promise.resolve(), quit: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false },
  BrowserWindow: { getAllWindows: () => [] },
  Menu: { buildFromTemplate: vi.fn(() => ({})) },
  nativeImage: { createFromPath: vi.fn(() => ({})) },
  screen: {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getAllDisplays: () => [{ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => ({ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getDisplayMatching: () => ({ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
  },
}));

const { WindowManager } = await import('@main/window');
const { SPEECH_INITIAL } = await import('@shared/speech');
const { LIVE_INITIAL } = await import('@shared/live');

function hudManager() {
  const manager = new WindowManager() as unknown as Record<string, any>;
  manager.configService = {
    getConfig: () => ({ voice: { speechHudStyle: 'dot', speechHudPosture: 'pinned' } }),
    updateConfig: vi.fn(async () => undefined),
  };
  manager.mainWindow = null;
  manager.desktopWindow = null;
  manager.speechOverlay = null;
  manager.speechSnapshot = SPEECH_INITIAL;
  manager.liveSnapshot = LIVE_INITIAL;
  manager.hubBusy = false;
  manager.hubResult = false;
  manager.hubHidden = false;
  manager.hubForceShow = false;
  manager.isAppQuitting = false;
  manager.hudStatusSignature = '';
  manager.ensureSpeechOverlayWindow = vi.fn(async () => null);
  return manager;
}

describe('WindowManager HUD status for the tray', () => {
  it('reports mode, posture and visibility and notifies only on change', () => {
    const manager = hudManager();
    const changed = vi.fn();
    (manager as unknown as { on: (name: string, fn: () => void) => void }).on('hud-status-changed', changed);
    expect(manager.speechHudStatus()).toEqual({
      style: 'dot',
      posture: 'pinned',
      visible: false,
      hiddenByUser: false,
      forceShown: false,
      chatSurfaceVisible: false,
    });
    manager.speechOverlay = { isDestroyed: () => false, isVisible: () => true };
    manager.notifyHudStatusChanged();
    expect(manager.speechHudStatus().visible).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
    manager.notifyHudStatusChanged();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('turns the HUD off/on for the session and clears overrides for posture changes', async () => {
    const manager = hudManager();
    manager.toggleSpeechHud();
    expect(manager.speechHudStatus().hiddenByUser).toBe(true);
    expect(manager.speechHudStatus().forceShown).toBe(false);

    manager.toggleSpeechHud();
    await Promise.resolve();
    expect(manager.speechHudStatus().hiddenByUser).toBe(false);
    expect(manager.speechHudStatus().forceShown).toBe(true);

    manager.resetSpeechHudOverrides();
    expect(manager.speechHudStatus().hiddenByUser).toBe(false);
    expect(manager.speechHudStatus().forceShown).toBe(false);
  });

  it('forces show when toggling on from the never posture', () => {
    const manager = hudManager();
    manager.configService.getConfig = () => ({ voice: { speechHudStyle: 'card', speechHudPosture: 'never' } });
    expect(manager.speechHudStatus().posture).toBe('never');
    manager.toggleSpeechHud();
    expect(manager.speechHudStatus().forceShown).toBe(true);
    expect(manager.speechHudStatus().hiddenByUser).toBe(false);
  });
});
