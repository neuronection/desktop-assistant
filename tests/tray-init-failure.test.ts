import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp' },
  safeStorage: { isEncryptionAvailable: () => false },
  Tray: class {
    constructor() {
      throw new Error('tray host unavailable');
    }
  },
  Menu: { buildFromTemplate: vi.fn(() => ({})) },
  nativeImage: {
    createFromPath: vi.fn(() => ({ isEmpty: () => false, resize: () => ({ setTemplateImage: vi.fn() }) })),
  },
}));

const { TrayManager } = await import('@main/tray');

describe('tray initialization failure (plan 86 W5)', () => {
  it('records the initialization error instead of swallowing it', () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const manager = new TrayManager();
    expect(() => manager.initialize()).not.toThrow();
    expect(manager.getInitializationError()).toContain('tray host unavailable');
    expect(errorLog).toHaveBeenCalled();
    errorLog.mockRestore();
  });
});
