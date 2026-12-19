import { describe, expect, it, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  loaded: [] as string[],
  executed: new Set<string>(),
  options: [] as Array<Record<string, unknown>>,
  window: null as null | { handlers: Map<string, Array<(...args: unknown[]) => void>> },
}));

class FakeWindow {
  readonly webContents: Record<string, unknown>;
  private handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  private destroyed = false;
  constructor(options: Record<string, unknown>) {
    state.options.push(options);
    state.window = this;
    this.webContents = {
      once: (name: string, handler: (...args: unknown[]) => void) => {
        const list = this.handlers.get(name) ?? [];
        list.push(handler);
        this.handlers.set(name, list);
      },
      removeListener: (name: string, handler: (...args: unknown[]) => void) => {
        const list = this.handlers.get(name) ?? [];
        this.handlers.set(name, list.filter((item) => item !== handler));
      },
      executeJavaScript: async (code: string) => {
        const match = /daRenderer === "([^"]+)"/.exec(code);
        return match ? state.executed.has(match[1]) : false;
      },
    };
  }
  loadFile = async (path: string) => {
    const entry = path.split('/').pop() ?? path;
    state.loaded.push(entry);
    for (const handler of this.handlers.get('did-finish-load') ?? []) {
      handler();
    }
  };
  isDestroyed = (): boolean => this.destroyed;
  destroy = (): void => {
    this.destroyed = true;
  };
}

vi.mock('electron', () => ({
  app: { getAppPath: () => '/tmp/app' },
  BrowserWindow: FakeWindow,
}));

const { verifyRendererPages, RENDERER_ENTRIES } = await import('@main/smoke');

beforeEach(() => {
  state.loaded = [];
  state.executed = new Set(RENDERER_ENTRIES);
  state.options = [];
  state.window = null;
});

describe('packaged smoke proves renderers execute (plan 86 W5)', () => {
  it('loads every entry with the real preload and waits for its execution marker', async () => {
    await expect(verifyRendererPages(1000)).resolves.toBe('ok');
    expect(state.loaded).toEqual([...RENDERER_ENTRIES]);
    const webPreferences = (state.options[0]?.webPreferences ?? {}) as Record<string, unknown>;
    expect(webPreferences.sandbox).toBe(true);
    expect(webPreferences.contextIsolation).toBe(true);
    expect(String(webPreferences.preload)).toContain('preload.generated.js');
  });

  it('fails when an entry loads without executing its bootstrap', async () => {
    state.executed.delete('speech-overlay.html');
    await expect(verifyRendererPages(80)).resolves.toBe('speech-overlay.html loaded but did not execute');
  });
});
