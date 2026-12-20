import { describe, expect, it, vi } from 'vitest';
import { screen } from 'electron';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', on: vi.fn(), whenReady: () => Promise.resolve(), quit: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false },
  BrowserWindow: { getAllWindows: () => [] },
  Menu: { buildFromTemplate: vi.fn(() => ({})) },
  nativeImage: { createFromPath: vi.fn(() => ({})) },
  screen: {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getAllDisplays: () => [{ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getCursorScreenPoint: vi.fn(() => ({ x: 0, y: 0 })),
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

  it('lets transparent glow/shadow pixels fall through and keeps the visible HUD interactive', () => {
    const manager = hudManager();
    const overlay = {
      isDestroyed: () => false,
      isVisible: () => true,
      getBounds: () => ({ x: 100, y: 200, width: 300, height: 100 }),
      setIgnoreMouseEvents: vi.fn(),
    };
    manager.speechOverlay = overlay;
    const cursor = vi.mocked(screen.getCursorScreenPoint);
    cursor.mockReturnValue({ x: 150, y: 220 });
    manager.setSpeechHudHitRegions([{ x: 10, y: 10, width: 100, height: 50 }]);
    expect(overlay.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);

    cursor.mockReturnValue({ x: 105, y: 220 });
    manager.setSpeechHudHitRegions([{ x: 10, y: 10, width: 100, height: 50 }]);
    expect(overlay.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);

    manager.speechHudDrag = { lastCursor: { x: 105, y: 220 } };
    manager.setSpeechHudHitRegions([{ x: 10, y: 10, width: 100, height: 50 }]);
    expect(overlay.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);

    manager.speechHudDrag = null;
    cursor.mockReturnValue({ x: 5, y: 5 });
    manager.speechHudCursorPoint = { x: 150, y: 220 };
    manager.setSpeechHudHitRegions([{ x: 10, y: 10, width: 100, height: 50 }]);
    expect(overlay.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
  });

  it('forces show when toggling on from the never posture', () => {
    const manager = hudManager();
    manager.configService.getConfig = () => ({ voice: { speechHudStyle: 'card', speechHudPosture: 'never' } });
    expect(manager.speechHudStatus().posture).toBe('never');
    manager.toggleSpeechHud();
    expect(manager.speechHudStatus().forceShown).toBe(true);
    expect(manager.speechHudStatus().hiddenByUser).toBe(false);
  });

  function edgeManager(voice: Record<string, unknown>, initialBounds: { x: number; y: number; width: number; height: number }) {
    const manager = hudManager();
    manager.configService.getConfig = () => ({
      voice: {
        speechHudStyle: 'edge',
        speechHudEdgeSide: 'right',
        speechHudEdgeRatio: 0.5,
        hubDockText: 'latest',
        hudSizePreset: 'comfort',
        ...voice,
      },
    });
    const state = { bounds: { ...initialBounds }, visible: true };
    const overlay = {
      isDestroyed: () => false,
      isVisible: () => state.visible,
      getBounds: () => ({ ...state.bounds }),
      setBounds: vi.fn((bounds: typeof state.bounds) => {
        state.bounds = { ...bounds };
      }),
      setResizable: vi.fn(),
      setIgnoreMouseEvents: vi.fn(),
    };
    manager.speechOverlay = overlay;
    return { manager, overlay, state };
  }

  it('fits the edge window to the reported face and skips identical bounds', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1080 };
    const maxRight = { x: 1920 - 230, y: Math.round((1080 - 97) * 0.5), width: 230, height: 97 };
    const { manager, overlay } = edgeManager({}, maxRight);
    vi.mocked(screen.getCursorScreenPoint).mockReturnValue({ x: 1700, y: 520 });

    manager.setSpeechHudHitRegions([{ x: 10, y: 10, width: 220, height: 48 }]);
    expect(overlay.setBounds).toHaveBeenCalledTimes(1);
    expect(overlay.setBounds).toHaveBeenLastCalledWith({
      x: 1920 - 230,
      y: Math.round((workArea.height - 68) * 0.5),
      width: 230,
      height: 68,
    });
    expect(overlay.setResizable.mock.calls).toEqual([[true], [false]]);
    expect(overlay.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);

    manager.setSpeechHudHitRegions([{ x: 10, y: 10, width: 220, height: 48 }]);
    expect(overlay.setBounds).toHaveBeenCalledTimes(1);
    expect(overlay.setResizable).toHaveBeenCalledTimes(2);
  });

  it('recomputes top-edge docking from the reported face and skips resizing during a drag', () => {
    const maxTop = { x: Math.round((1920 - 240) * 0.5), y: 0, width: 240, height: 89 };
    const { manager, overlay } = edgeManager(
      { speechHudEdgeSide: 'top' },
      maxTop
    );
    vi.mocked(screen.getCursorScreenPoint).mockReturnValue({ x: 0, y: 0 });
    manager.speechHudDrag = { lastCursor: { x: 0, y: 0 } };
    manager.setSpeechHudHitRegions([{ x: 10, y: 2, width: 220, height: 48 }]);
    expect(overlay.setBounds).not.toHaveBeenCalled();

    manager.speechHudDrag = null;
    manager.resizeSpeechHudToFace();
    expect(overlay.setBounds).toHaveBeenLastCalledWith({
      x: Math.round((1920 - 240) * 0.5),
      y: 0,
      width: 240,
      height: 60,
    });

    manager.setSpeechHudHitRegions([{ x: 10, y: 2, width: 220, height: 25 }]);
    expect(overlay.setBounds).toHaveBeenLastCalledWith({
      x: Math.round((1920 - 240) * 0.5),
      y: 0,
      width: 240,
      height: 37,
    });
  });

  it('keeps the fixed card/dot envelopes when hit regions report their face', () => {
    const manager = hudManager();
    manager.configService.getConfig = () => ({
      voice: { speechHudStyle: 'dot', speechHudPosture: 'pinned' },
    });
    const overlay = {
      isDestroyed: () => false,
      isVisible: () => true,
      getBounds: () => ({ x: 100, y: 200, width: 132, height: 48 }),
      setBounds: vi.fn(),
      setResizable: vi.fn(),
      setIgnoreMouseEvents: vi.fn(),
    };
    manager.speechOverlay = overlay;
    vi.mocked(screen.getCursorScreenPoint).mockReturnValue({ x: 150, y: 220 });
    manager.setSpeechHudHitRegions([{ x: 10, y: 10, width: 28, height: 28 }]);
    expect(overlay.setBounds).not.toHaveBeenCalled();
  });
});
