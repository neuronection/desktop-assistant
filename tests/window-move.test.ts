import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tmpdir } from 'os';
import { join } from 'path';
import type { BrowserWindow } from 'electron';

const mockEnv = vi.hoisted(() => ({
  cursor: { x: 0, y: 0 },
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
}));

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => join(tmpdir(), 'da-window-move-unused'),
    on: vi.fn(),
  },
  BrowserWindow: class {},
  Menu: { buildFromTemplate: vi.fn(() => ({})) },
  nativeImage: { createFromPath: vi.fn(() => ({})) },
  shell: { openExternal: vi.fn(async () => {}) },
  screen: {
    getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 }, workArea: mockEnv.workArea }),
    getAllDisplays: () => [{ workArea: mockEnv.workArea }],
    getCursorScreenPoint: () => mockEnv.cursor,
    getDisplayNearestPoint: () => ({ workArea: mockEnv.workArea }),
    getDisplayMatching: () => ({ workArea: mockEnv.workArea }),
  },
}));

class FakeWindow {
  state = {
    x: 100,
    y: 100,
    width: 800,
    height: 600,
    maximized: false,
    destroyed: false,
  };
  normalBounds = { x: 100, y: 100, width: 800, height: 600 };
  setBoundsCalls: Array<{ x: number; y: number; width: number; height: number }> = [];
  setPositionCalls: Array<[number, number]> = [];
  unmaximized = 0;

  isDestroyed = (): boolean => this.state.destroyed;
  getPosition = (): [number, number] => [this.state.x, this.state.y];
  getSize = (): [number, number] => [this.state.width, this.state.height];
  isMaximized = (): boolean => this.state.maximized;
  getNormalBounds = (): { x: number; y: number; width: number; height: number } => this.normalBounds;
  unmaximize = (): void => {
    this.unmaximized += 1;
    this.state.maximized = false;
  };
  setBounds = (bounds: { x: number; y: number; width: number; height: number }): void => {
    this.setBoundsCalls.push(bounds);
    this.state.x = bounds.x;
    this.state.y = bounds.y;
    this.state.width = bounds.width;
    this.state.height = bounds.height;
  };
  setPosition = (x: number, y: number): void => {
    this.setPositionCalls.push([x, y]);
    this.state.x = x;
    this.state.y = y;
  };
}

const makeManager = async () => {
  const { WindowManager } = await import('@main/window');
  return new WindowManager() as unknown as {
    beginWindowMove(window: BrowserWindow | null): void;
    updateWindowMove(dx: number, dy: number): void;
    endWindowMove(): void;
  };
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mockEnv.cursor = { x: 0, y: 0 };
  mockEnv.workArea = { x: 0, y: 0, width: 1920, height: 1080 };
});

describe('WindowManager window move sessions', () => {
  it('moves from the captured origin, dedupes unchanged targets and stops after end', async () => {
    const manager = await makeManager();
    const win = new FakeWindow();
    manager.beginWindowMove(win as unknown as BrowserWindow);
    manager.updateWindowMove(30, 20);
    expect(win.setPositionCalls).toEqual([[130, 120]]);
    manager.updateWindowMove(30, 20);
    expect(win.setPositionCalls).toHaveLength(1);
    manager.updateWindowMove(10, 5);
    expect(win.setPositionCalls[1]).toEqual([110, 105]);

    manager.updateWindowMove(99_999, 99_999);
    expect(win.setPositionCalls).toHaveLength(3);
    expect(win.setPositionCalls[2][0]).toBeLessThanOrEqual(1920);
    expect(win.setPositionCalls[2][1]).toBeLessThanOrEqual(1080);

    manager.endWindowMove();
    manager.updateWindowMove(40, 40);
    expect(win.setPositionCalls).toHaveLength(3);
  });

  it('restores a maximized window under the cursor on the first drag frame', async () => {
    const manager = await makeManager();
    mockEnv.cursor = { x: 960, y: 300 };
    const win = new FakeWindow();
    win.state = { x: 0, y: 0, width: 1920, height: 1080, maximized: true, destroyed: false };
    win.normalBounds = { x: 100, y: 100, width: 800, height: 600 };

    manager.beginWindowMove(win as unknown as BrowserWindow);
    manager.updateWindowMove(10, 5);

    expect(win.unmaximized).toBe(1);
    expect(win.setBoundsCalls[0]).toEqual({ x: 560, y: 0, width: 800, height: 600 });
    expect(win.setPositionCalls).toEqual([[570, 5]]);
    manager.updateWindowMove(20, 10);
    expect(win.unmaximized).toBe(1);
    expect(win.setPositionCalls[1]).toEqual([580, 10]);
  });
});
