import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetLocaleForTests } from '@shared/i18n';

const windows: Array<{
  isDestroyed: () => boolean;
  webContents: { send: ReturnType<typeof vi.fn>; reload: ReturnType<typeof vi.fn> };
}> = [];

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', isPackaged: false },
  BrowserWindow: { getAllWindows: () => windows },
  ipcMain: {
    handle: vi.fn(),
    on: vi.fn(),
    removeHandler: vi.fn(),
    removeAllListeners: vi.fn(),
  },
}));

const { applyConfigPatch } = await import('@main/ipc/config');

function setup(overrides: { updateConfig?: ReturnType<typeof vi.fn> } = {}) {
  let config: Record<string, unknown> = {
    language: 'en',
    window: { transparent: true },
    preferences: { autostart: false },
    onboarding: { completed: false },
  };
  windows.length = 0;
  windows.push(
    { isDestroyed: () => false, webContents: { send: vi.fn(), reload: vi.fn() } },
    { isDestroyed: () => false, webContents: { send: vi.fn(), reload: vi.fn() } }
  );
  const configService = {
    getConfig: () => config,
    updateConfig: overrides.updateConfig ?? vi.fn(async (patch: Record<string, unknown>) => {
      config = { ...config, ...patch };
    }),
    localizeHotkeyLabels: vi.fn(),
  };
  const windowManager = { recreateMainWindow: vi.fn() };
  const hotkeyService = { registerAll: vi.fn(), refreshLabels: vi.fn() };
  const trayManager = { refreshMenu: vi.fn() };
  return { configService, windowManager, hotkeyService, trayManager };
}

afterEach(() => {
  resetLocaleForTests();
  vi.useRealTimers();
  windows.length = 0;
});

describe('config:save language-switch side effects', () => {
  it('reloads every window, localizes hotkey labels, refreshes the tray and re-registers hotkeys', async () => {
    const deps = setup();
    await applyConfigPatch(deps as never, { language: 'de' });
    expect(deps.configService.updateConfig).toHaveBeenCalledWith(expect.objectContaining({ language: 'de' }));
    for (const window of windows) {
      expect(window.webContents.send).toHaveBeenCalledWith('config-updated', expect.objectContaining({ language: 'de' }));
    }
    expect(deps.configService.localizeHotkeyLabels).toHaveBeenCalledTimes(1);
    expect(deps.hotkeyService.refreshLabels).toHaveBeenCalledTimes(1);
    expect(deps.trayManager.refreshMenu).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      for (const window of windows) {
        expect(window.webContents.reload).toHaveBeenCalledTimes(1);
      }
    });
    expect(deps.hotkeyService.registerAll).toHaveBeenCalledTimes(1);
  });

  it('does not reload windows when the language did not change', async () => {
    const deps = setup();
    await applyConfigPatch(deps as never, { language: 'en' });
    expect(deps.trayManager.refreshMenu).not.toHaveBeenCalled();
    await new Promise((resolve) => setImmediate(resolve));
    for (const window of windows) {
      expect(window.webContents.reload).not.toHaveBeenCalled();
    }
  });

  it('aborts the rest of applyConfigPatch when persisting the config throws', async () => {
    const updateConfig = vi.fn(async () => {
      throw new Error('disk full');
    });
    const deps = setup({ updateConfig });
    await expect(applyConfigPatch(deps as never, { language: 'de' })).rejects.toThrow('disk full');
    expect(deps.trayManager.refreshMenu).not.toHaveBeenCalled();
    expect(deps.hotkeyService.registerAll).not.toHaveBeenCalled();
    for (const window of windows) {
      expect(window.webContents.send).not.toHaveBeenCalled();
      expect(window.webContents.reload).not.toHaveBeenCalled();
    }
  });
});
