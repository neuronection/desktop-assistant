// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { GeneralTab } from '@renderer/settings-react/tabs/GeneralTab';
import { ApiTab } from '@renderer/settings-react/tabs/ApiTab';
import { VoiceTab } from '@renderer/settings-react/tabs/VoiceTab';
import { HotkeysTab } from '@renderer/settings-react/tabs/HotkeysTab';
import { SettingsApp } from '@renderer/settings-react/SettingsApp';
import { AppConfig, DEFAULT_CONFIG } from '@shared/config/AppConfig';
import { ThemeType } from '@shared/constants/themes';
import { LLMProviderType } from '@shared/types';
import { TEXT, interpolate } from '@shared/constants/text';
import { chooseOption } from './combobox';

/** Opens a provider row's `⋯` actions menu — the trigger opens on
 * pointerdown (Radix), so a plain click event would not open it. */
function openProviderActions(name: string): void {
  fireEvent.pointerDown(
    screen.getByRole('button', { name: interpolate(TEXT.API_PROVIDERS_ACTIONS_ARIA, { name }) })
  );
}

afterEach(cleanup);

const config = (overrides: Partial<AppConfig> = {}): AppConfig => ({
  ...DEFAULT_CONFIG,
  ...overrides,
});

describe('GeneralTab', () => {
  it('renders themes and reports theme changes', () => {
    const onChange = vi.fn();
    const onThemeChange = vi.fn();
    render(
      <GeneralTab config={config({ theme: ThemeType.DARK })} onChange={onChange} onThemeChange={onThemeChange} />
    );
    expect(screen.getByLabelText('Theme').textContent).toContain('Dark');
    chooseOption('Theme', 'Rose');
    expect(onChange).toHaveBeenCalledWith({ theme: ThemeType.ROSE });
    expect(onThemeChange).toHaveBeenCalledWith(ThemeType.ROSE);
  });

  it('labels the interface language with the shared flag + native line and English description', () => {
    render(<GeneralTab config={config({ language: 'el' })} onChange={vi.fn()} onThemeChange={vi.fn()} />);
    const trigger = screen.getByRole('combobox', { name: /Ελληνικά/ });
    expect(trigger.textContent).toContain('🇬🇷');
    expect(trigger.textContent).toContain('Ελληνικά');
    fireEvent.click(trigger);
    const greek = screen.getByRole('option', { name: 'Greek — Ελληνικά' });
    expect(greek.textContent).toContain('Greek');
    expect(greek.textContent).toContain('Ελληνικά');
  });

  it('marks an explicit language choice so detection never overrides it', () => {
    const onChange = vi.fn();
    render(<GeneralTab config={config({ language: 'el' })} onChange={onChange} onThemeChange={vi.fn()} />);
    chooseOption(/Ελληνικά/, 'English');
    expect(onChange).toHaveBeenCalledWith({ language: 'en', languageExplicit: true });
  });

  it('toggles autostart', () => {
    const onChange = vi.fn();
    const { getByLabelText } = render(
      <GeneralTab config={config()} onChange={onChange} onThemeChange={vi.fn()} />
    );
    fireEvent.click(getByLabelText(/Launch Desktop Assistant on system startup/));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ preferences: expect.objectContaining({ autostart: true }) })
    );
  });

  it('shows the tray hint and toggles when the OS supports autostart', async () => {
    window.electronAPI = {
      autostartStatus: vi.fn(async () => ({ supported: true, enabled: false })),
    } as unknown as typeof window.electronAPI;
    const onChange = vi.fn();
    render(<GeneralTab config={config()} onChange={onChange} onThemeChange={vi.fn()} />);
    const toggle = await screen.findByLabelText(/Launch Desktop Assistant on system startup/);
    await waitFor(() => expect((toggle as HTMLInputElement).disabled).toBe(false));
    expect(screen.getByText(/hidden in the tray/)).toBeTruthy();
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ preferences: expect.objectContaining({ autostart: true }) })
    );
  });

  it('disables the autostart toggle with a dev hint when unsupported', async () => {
    window.electronAPI = {
      autostartStatus: vi.fn(async () => ({ supported: false, enabled: false })),
    } as unknown as typeof window.electronAPI;
    const onChange = vi.fn();
    render(<GeneralTab config={config()} onChange={onChange} onThemeChange={vi.fn()} />);
    const toggle = await screen.findByLabelText(/Launch Desktop Assistant on system startup/);
    await waitFor(() => expect((toggle as HTMLInputElement).disabled).toBe(true));
    expect((toggle as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/development build/)).toBeTruthy();
  });

  it('keeps an already-enabled autostart toggle clickable so it can be turned off', async () => {
    window.electronAPI = {
      autostartStatus: vi.fn(async () => ({ supported: false, enabled: true })),
    } as unknown as typeof window.electronAPI;
    const onChange = vi.fn();
    render(
      <GeneralTab
        config={config({ preferences: { ...DEFAULT_CONFIG.preferences, autostart: true } })}
        onChange={onChange}
        onThemeChange={vi.fn()}
      />
    );
    const toggle = await screen.findByLabelText(/Launch Desktop Assistant on system startup/);
    await waitFor(() => expect((toggle as HTMLInputElement).disabled).toBe(false));
  });

  it('toggles turn trace details', () => {
    const onChange = vi.fn();
    const detailsOff = {
      ...DEFAULT_CONFIG,
      behavior: { ...DEFAULT_CONFIG.behavior, traceDetails: false },
    };
    const { getByLabelText } = render(
      <GeneralTab config={detailsOff} onChange={onChange} onThemeChange={vi.fn()} />
    );
    fireEvent.click(getByLabelText(/Show turn trace details/));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: expect.objectContaining({ traceDetails: true }) })
    );
  });

  it('toggles auto-scroll (default off)', () => {
    expect(DEFAULT_CONFIG.behavior.autoScroll).toBe(false);
    const onChange = vi.fn();
    const { getByLabelText } = render(
      <GeneralTab config={config()} onChange={onChange} onThemeChange={vi.fn()} />
    );
    fireEvent.click(getByLabelText(/Auto-scroll to the latest message/));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: expect.objectContaining({ autoScroll: true }) })
    );
  });

  it('toggles window transparency', () => {
    const onChange = vi.fn();
    const opaque = { ...DEFAULT_CONFIG.window, transparent: false };
    const { getByLabelText } = render(
      <GeneralTab config={{ ...DEFAULT_CONFIG, window: opaque }} onChange={onChange} onThemeChange={vi.fn()} />
    );
    fireEvent.click(getByLabelText(/Transparent window/));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ window: expect.objectContaining({ transparent: true }) })
    );
  });
});

describe('ApiTab', () => {
  const provider = {
    ...DEFAULT_CONFIG.providers[0],
    availableModels: [{ id: 'gpt-x', name: 'gpt-x', providerType: LLMProviderType.OPENAI, providerId: DEFAULT_CONFIG.providers[0].id }],
  };

  it('edits the voice input section', () => {
    const onChange = vi.fn();
    const cfg = config({ providers: [provider] });
    render(<VoiceTab config={cfg} onChange={onChange} onOpenTasks={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Voice' })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Enable voice input'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ enabled: false }) })
    );

    chooseOption('Transcription language', '🇩🇪 Deutsch (de)');
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ language: 'de' }) })
    );

    chooseOption('Phrase pause', '1 s');
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ phraseGapMs: 1000 }) })
    );

    fireEvent.click(screen.getByLabelText('Live interim transcript'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ liveTranscript: false }) })
    );

    fireEvent.click(screen.getByLabelText('Auto-send completed phrases'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ autoSend: true }) })
    );

    chooseOption('Send every', '10 s');
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ maxSegmentMs: 10000 }) })
    );

    fireEvent.change(screen.getByLabelText('Mic gain'), { target: { value: '1.5' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ gain: 1.5 }) })
    );

    fireEvent.click(screen.getByLabelText('Fix text'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ autoFix: true }) })
    );

    fireEvent.click(screen.getByLabelText('Formatting'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ formatting: true }) })
    );

    fireEvent.change(screen.getByLabelText('Custom instructions'), { target: { value: 'Always write K8s.' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ customPrompt: 'Always write K8s.' }) })
    );

    fireEvent.click(screen.getByLabelText('Attach recent context'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ attachContext: true }) })
    );
  });

  it('splits voice into input and replies sub-tabs', () => {
    const onChange = vi.fn();
    const cfg = config({ providers: [provider] });
    render(<VoiceTab config={cfg} onChange={onChange} onOpenTasks={vi.fn()} />);

    expect(screen.getByRole('tab', { name: 'Input', selected: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Replies' }));

    expect(screen.getByText('Speech')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Speak replies'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ speakReplies: true }) })
    );
    fireEvent.click(screen.getByLabelText('Speak when I ask in my message'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ voice: expect.objectContaining({ speakOnRequest: false }) })
    );
  });

  it('lists providers and disables delete for the last one', () => {
    render(<ApiTab config={config({ providers: [provider] })} onChange={vi.fn()} />);
    expect(screen.getAllByText(provider.name).length).toBeGreaterThan(0);
    openProviderActions(provider.name);
    const deleteItem = screen.getByRole('menuitem', { name: TEXT.DELETE_BUTTON });
    expect(deleteItem.getAttribute('aria-disabled')).toBe('true');
  });

  it('opens the edit modal and keeps the stored-key hint', async () => {
    const withHint = { ...provider, apiKeyHint: '••••9999' };
    render(
      <ApiTab config={config({ providers: [withHint, { ...provider, id: 'p2', name: 'Second' }] })} onChange={vi.fn()} />
    );
    fireEvent.pointerDown(
      screen.getAllByRole('button', { name: interpolate(TEXT.API_PROVIDERS_ACTIONS_ARIA, { name: withHint.name }) })[0]
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: TEXT.EDIT_BUTTON }));
    expect(await screen.findByText(/leave empty to keep/)).toBeTruthy();
  });
});

describe('SettingsApp', () => {
  function mockApi(): void {
    window.electronAPI = {
      getAppVersion: vi.fn(async () => '0.0.0-test'),
      loadConfig: vi.fn(async () => DEFAULT_CONFIG),
      getHotkeySettings: vi.fn(async () => ({})),
    } as unknown as typeof window.electronAPI;
  }

  it('gives the nav and the content column independent scroll areas', () => {
    const css = readFileSync(resolve(__dirname, '../src/renderer/styles/settings.css'), 'utf8');
    expect(css).toMatch(/\.da-settings-nav-scroll\s*\{[^}]*overflow-y:\s*auto/s);
    expect(css).toMatch(/\.da-settings-content\s*\{[^}]*overflow-y:\s*auto/s);
    expect(css).not.toMatch(/position:\s*sticky/);
  });

  it('uses a native desktop-style title bar with window controls', async () => {
    mockApi();
    render(<SettingsApp onThemeChange={vi.fn()} />);
    const nav = await screen.findByRole('navigation', { name: /Settings sections/ });
    expect(within(nav).getAllByRole('button').length).toBeGreaterThanOrEqual(12);
    expect(screen.getByRole('button', { name: TEXT.DESKTOP_MINIMIZE })).toBeTruthy();
    expect(screen.getByRole('button', { name: TEXT.DESKTOP_MAXIMIZE })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: TEXT.CLOSE_BUTTON })).toHaveLength(2);
    const css = readFileSync(resolve(__dirname, '../src/renderer/styles/settings.css'), 'utf8');
    expect(css).toMatch(/\.da-settings-shell \.da-settings-topbar\s*\{[^}]*-webkit-app-region:\s*drag/s);
    expect(css).toMatch(/\.da-settings-shell \.da-settings-topbar button[^{]*\{[^}]*-webkit-app-region:\s*no-drag/s);
    expect(css).toMatch(/\.da-settings-topbar-heading\s*\{[^}]*align-items:\s*center[^}]*\}/s);
    expect(css).not.toMatch(/\.da-settings-topbar-description\s*\{[^}]*padding-inline-start:\s*38px/s);
  });

  it('keeps settings notifications clear of the footer actions', () => {
    const html = readFileSync(resolve(__dirname, '../src/renderer/settings.html'), 'utf8');
    const css = readFileSync(resolve(__dirname, '../src/renderer/styles/settings.css'), 'utf8');
    expect(html).toMatch(/id="notification-container"[^>]*da-settings-notifications/);
    expect(css).toMatch(/#notification-container\.da-settings-notifications\s*\{[^}]*top:\s*64px[^}]*bottom:\s*auto/s);
    expect(css).toMatch(/#notification-container\.da-settings-notifications\s*\{[^}]*right:\s*20px/s);
  });

  it('renders the nav and switches sections', async () => {
    mockApi();
    render(<SettingsApp onThemeChange={vi.fn()} />);
    const shell = await screen.findByRole('navigation', { name: /Settings sections/ });
    expect(shell).toBeTruthy();
    fireEvent.click(await within(shell).findByRole('button', { name: /Hotkeys/ }));
    await waitFor(() => expect(screen.getByText('Editable Hotkeys')).toBeTruthy());
  });

  it('deep-links the api tab section from settings:navigate', async () => {
    mockApi();
    let navigate: ((target: { tab?: string; section?: string }) => void) | null = null;
    window.electronAPI.onSettingsNavigate = vi.fn((callback: (target: { tab?: string; section?: string }) => void) => {
      navigate = callback;
      return () => {};
    }) as unknown as typeof window.electronAPI.onSettingsNavigate;
    render(<SettingsApp onThemeChange={vi.fn()} />);
    await screen.findByRole('navigation', { name: /Settings sections/ });
    navigate?.({ tab: 'api', section: 'tasks' });
    expect(await screen.findByRole('tab', { name: 'Task Assignments', selected: true })).toBeTruthy();
    navigate?.({ tab: 'api', section: 'bogus' });
    expect(screen.getByRole('tab', { name: 'Task Assignments', selected: true })).toBeTruthy();
    navigate?.({ tab: 'api', section: 'providers' });
    expect(await screen.findByRole('tab', { name: 'Providers', selected: true })).toBeTruthy();
  });

  it('renders the transcription task inside the API tab without a STT nav entry', async () => {
    mockApi();
    render(<SettingsApp onThemeChange={vi.fn()} />);
    const shell = await screen.findByRole('navigation', { name: /Settings sections/ });
    expect(within(shell).queryByRole('button', { name: /STT/ })).toBeNull();
    fireEvent.click(within(shell).getByRole('button', { name: /API Settings/ }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Task Assignments' }));
    expect(await screen.findByText('Transcription')).toBeTruthy();
    expect(within(shell).getByRole('button', { name: /Voice/ })).toBeTruthy();
  });

  it('includes persona media in Export Config and restores it on Import Config', async () => {
    const bundle = {
      version: 1 as const,
      assets: [
        {
          sha256: 'a'.repeat(64),
          kind: 'avatar' as const,
          contentType: 'image/png',
          width: 4,
          height: 4,
          bytes: 4,
          thumbWidth: 4,
          thumbHeight: 4,
          thumbBytes: 4,
          thumbContentType: 'image/png',
          dataBase64: 'AAAA',
          thumbBase64: 'AAAA',
        },
      ],
    };
    const saveFile = vi.fn(async () => '/tmp/backup.json');
    const importPersonaMediaBundle = vi.fn(async () => ({ ok: true as const, imported: 1 }));
    const saveConfig = vi.fn(async () => true);
    window.electronAPI = {
      getAppVersion: vi.fn(async () => '0.0.0-test'),
      loadConfig: vi.fn(async () => DEFAULT_CONFIG),
      getHotkeySettings: vi.fn(async () => ({})),
      exportPersonaMediaBundle: vi.fn(async () => bundle),
      importPersonaMediaBundle,
      saveFile,
      openFile: vi.fn(async () => ({
        content: JSON.stringify({
          kind: 'desktop-assistant-backup',
          version: 1,
          config: DEFAULT_CONFIG,
          personaMedia: bundle,
        }),
      })),
      saveConfig,
    } as unknown as typeof window.electronAPI;
    render(<SettingsApp onThemeChange={vi.fn()} />);
    await screen.findByRole('navigation', { name: /Settings sections/ });
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETTINGS_EXPORT_CONFIG }));
    await waitFor(() => expect(saveFile).toHaveBeenCalled());
    const exported = JSON.parse(
      (saveFile.mock.calls[0] as unknown as [{ content: string }])[0].content
    ) as { kind: string; personaMedia: typeof bundle };
    expect(exported.kind).toBe('desktop-assistant-backup');
    expect(exported.personaMedia).toEqual(bundle);

    fireEvent.click(screen.getByRole('button', { name: TEXT.SETTINGS_IMPORT_CONFIG }));
    await screen.findByText(TEXT.SETTINGS_IMPORT_TITLE);
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETTINGS_IMPORT_CONFIRM }));
    await waitFor(() =>
      expect(importPersonaMediaBundle).toHaveBeenCalledWith(bundle)
    );
    expect(saveConfig).toHaveBeenCalled();
  });
});

describe('HotkeysTab', () => {
  it('splits editable and fixed hotkeys', () => {
    const hotkeys = {
      'toggle-window': { action: 'toggle-window' as never, label: 'Toggle Window', accelerator: 'Alt+X', isEditable: true },
      'open-settings': { action: 'open-settings' as never, label: 'Open Settings', accelerator: 'Ctrl+S', isEditable: false },
    };
    const { getByText } = render(<HotkeysTab hotkeys={hotkeys} onHotkeysChange={vi.fn()} />);
    expect(getByText('Editable Hotkeys')).toBeTruthy();
    expect(getByText('Fixed Hotkeys')).toBeTruthy();
    expect(getByText('Alt+X')).toBeTruthy();
  });
});
