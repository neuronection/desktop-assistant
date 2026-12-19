// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { SetupWizardHost } from '@renderer/shared/setup/SetupWizardHost';
import { GeneralTab } from '@renderer/settings-react/tabs/GeneralTab';
import { DEFAULT_CONFIG, mergeWithDefaults, type AppConfig } from '@shared/config/AppConfig';
import { DEFAULT_SETUP_WIZARD_STATE, type OnboardingStatus } from '@shared/onboarding';
import { modelSelectionKey } from '@shared/ai/tasks';
import { LLMProviderType, type LLMProvider } from '@shared/types';
import { TEXT } from '@shared/constants/text';
import { chooseOption } from './combobox';

beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    Object.defineProperty(window, 'ResizeObserver', {
      writable: true,
      value: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    });
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
});

afterEach(cleanup);

const configuredProvider: LLMProvider = {
  ...DEFAULT_CONFIG.providers[0],
  id: 'provider-openai',
  name: 'OpenAI',
  type: LLMProviderType.OPENAI,
  apiKeyHint: 'sk-…1234',
  availableModels: [
    {
      id: 'gpt-4o',
      name: 'GPT-4o',
      providerId: 'provider-openai',
      providerType: LLMProviderType.OPENAI,
      caps: ['text', 'vision', 'tools'],
    },
    {
      id: 'whisper-1',
      name: 'Whisper',
      providerId: 'provider-openai',
      providerType: LLMProviderType.OPENAI,
      caps: ['stt'],
    },
    {
      id: 'tts-1',
      name: 'TTS',
      providerId: 'provider-openai',
      providerType: LLMProviderType.OPENAI,
      caps: ['tts'],
    },
  ],
  customModels: [],
};

function configuredConfig(): AppConfig {
  const chatKey = modelSelectionKey('provider-openai', 'gpt-4o');
  return mergeWithDefaults({
    ...DEFAULT_CONFIG,
    providers: [configuredProvider],
    defaultProviderId: 'provider-openai',
    defaultChatModelId: chatKey,
    taskAssignments: { ...DEFAULT_CONFIG.taskAssignments, chat: chatKey },
  });
}

function baseStatus(overrides: Partial<OnboardingStatus> = {}): OnboardingStatus {
  return {
    platform: 'linux',
    hotkey: 'Control+Space',
    permissions: [
      { kind: 'microphone', status: 'not-applicable' },
      { kind: 'screen', status: 'not-applicable' },
      { kind: 'accessibility', status: 'not-applicable' },
    ],
    clipboardEnabled: false,
    providerConfigured: false,
    completed: false,
    setupWizard: { ...DEFAULT_SETUP_WIZARD_STATE },
    ...overrides,
  };
}

function mockWizardApi(config: AppConfig, status: OnboardingStatus = baseStatus()) {
  let currentConfig = config;
  const api = {
    loadConfig: vi.fn(async () => currentConfig),
    getOnboardingStatus: vi.fn(async () => status),
    requestOnboardingPermission: vi.fn(async () => status),
    openOnboardingPermissionSettings: vi.fn(async () => true),
    listCalendarAccounts: vi.fn(async () => []),
    getMiniApps: vi.fn(async () => ({ masterEnabled: true, removedBundled: [], packs: [] })),
    pickGrantedRoot: vi.fn(async () => null),
    saveConfig: vi.fn(async (next: AppConfig) => {
      currentConfig = next;
    }),
    onSettingsOpen: vi.fn(async () => {}),
    onSetupOpen: vi.fn(() => () => {}),
    completeSetupWizard: vi.fn(async (patch?: Partial<AppConfig>) => {
      currentConfig = mergeWithDefaults({
        ...currentConfig,
        ...(patch ?? {}),
        onboarding: {
          ...currentConfig.onboarding,
          setupWizard: {
            completedAt: '2026-12-18T10:00:00.000Z',
            dismissedAt: null,
            version: 1,
          },
        },
      });
      return true;
    }),
    dismissSetupWizard: vi.fn(async () => {
      currentConfig = mergeWithDefaults({
        ...currentConfig,
        onboarding: {
          ...currentConfig.onboarding,
          setupWizard: {
            completedAt: null,
            dismissedAt: '2026-12-18T10:00:00.000Z',
            version: 1,
          },
        },
      });
      return true;
    }),
  };
  window.electronAPI = api as unknown as typeof window.electronAPI;
  return api;
}

async function nextStep(): Promise<void> {
  const next = screen.queryByRole('button', { name: TEXT.SETUP_WIZARD_NEXT });
  if (next) {
    fireEvent.click(next);
    return;
  }
  fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_WIZARD_GET_STARTED }));
}

async function openWizard(config: AppConfig, status?: OnboardingStatus) {
  const api = mockWizardApi(config, status);
  render(<SetupWizardHost config={config} autoOpen />);
  await screen.findByRole('dialog', { name: TEXT.SETUP_WIZARD_TITLE });
  return api;
}

describe('SetupWizardHost', () => {
  it('auto-opens on first run and Skip records dismissal without completing', async () => {
    const config = configuredConfig();
    const api = await openWizard(config);
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_WELCOME)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_WIZARD_SKIP }));
    await waitFor(() => expect(api.dismissSetupWizard).toHaveBeenCalledTimes(1));
    expect(api.completeSetupWizard).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('does not auto-open after dismissal or completion for the current version', async () => {
    const config = configuredConfig();
    mockWizardApi(
      config,
      baseStatus({
        setupWizard: { completedAt: '2026-12-18T10:00:00.000Z', dismissedAt: null, version: 1 },
      })
    );
    render(<SetupWizardHost config={config} autoOpen />);
    await waitFor(() => expect(window.electronAPI.getOnboardingStatus).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('walks all seven steps, stages changes and applies them once on Finish', async () => {
    const config = configuredConfig();
    const onFinished = vi.fn();
    const api = mockWizardApi(config);
    render(<SetupWizardHost config={config} autoOpen onFinished={onFinished} />);
    await screen.findByRole('dialog', { name: TEXT.SETUP_WIZARD_TITLE });

    chooseOption(/English/, /German/);
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_PROVIDER)).toBeTruthy();
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_MODELS)).toBeTruthy();
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_VOICE)).toBeTruthy();
    const speakSwitch = screen.getByRole('switch', { name: new RegExp(TEXT.SETUP_WIZARD_VOICE_SPEAK_LABEL) });
    fireEvent.click(speakSwitch);
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_SAFETY)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(TEXT.TOOLS_PRESET_TRUSTED) }));
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(TEXT.SETUP_WIZARD_CLIPBOARD_LABEL) }));
    chooseOption(TEXT.SETUP_WIZARD_EGRESS_TITLE, TEXT.EGRESS_MODE_STRICT);
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_EXTRAS)).toBeTruthy();
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_REVIEW_TITLE)).toBeTruthy();
    expect(api.completeSetupWizard).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_WIZARD_FINISH }));
    await waitFor(() => expect(api.completeSetupWizard).toHaveBeenCalledTimes(1));
    const patch = api.completeSetupWizard.mock.calls[0][0] as Partial<AppConfig>;
    expect(patch.language).toBe('de');
    expect(patch.voice?.speakReplies).toBe(true);
    expect(patch.tools?.classDefaults?.stateChanging).toBe('never');
    expect(patch.egress?.mode).toBe('strict-local');
    expect(patch.clipboard?.enabled).toBe(true);
    expect(patch.providers).toBeUndefined();
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith('completed'));
    expect(api.dismissSetupWizard).not.toHaveBeenCalled();
  });

  it('searches the interface and transcription language comboboxes', async () => {
    await openWizard(configuredConfig());
    const dialog = screen.getByRole('dialog', { name: TEXT.SETUP_WIZARD_TITLE });

    fireEvent.click(within(dialog).getByRole('combobox'));
    const languageSearch = await screen.findByRole('combobox', { name: TEXT.LANGUAGE_PICKER_SEARCH });
    fireEvent.change(languageSearch, { target: { value: 'germ' } });
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: /German/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: /German/ }));

    await nextStep();
    await nextStep();
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_VOICE)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(TEXT.SETUP_WIZARD_VOICE_LANGUAGE_LABEL));
    const transcriptionSearch = await screen.findByRole('combobox', { name: TEXT.LANGUAGE_PICKER_SEARCH });
    fireEvent.change(transcriptionSearch, { target: { value: 'deut' } });
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: /Deutsch/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: /Deutsch/ }));
    expect(screen.getByLabelText(TEXT.SETUP_WIZARD_VOICE_LANGUAGE_LABEL).textContent).toContain('Deutsch');
  });

  it('gates Next until a chat model exists and requires explicit confirmation to finish without chat', async () => {
    const config = mergeWithDefaults({ ...DEFAULT_CONFIG, providers: [{ ...DEFAULT_CONFIG.providers[0] }] });
    const api = await openWizard(config);
    await nextStep();
    const later = screen.getByRole('button', { name: TEXT.SETUP_WIZARD_PROVIDER_LATER });
    fireEvent.click(later);
    // Models step: chat unset -> Next disabled, defer action unlocks it.
    const next = screen.getByRole('button', { name: TEXT.SETUP_WIZARD_NEXT });
    expect((next as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(TEXT.SETUP_WIZARD_CHAT_WARNING)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_WIZARD_CHAT_DEFER }));
    await nextStep();
    await nextStep();
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_REVIEW_TITLE)).toBeTruthy();
    const finish = screen.getByRole('button', { name: TEXT.SETUP_WIZARD_FINISH_WITHOUT_CHAT });
    expect((finish as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(TEXT.SETUP_WIZARD_REVIEW_CHAT_CONFIRM));
    expect((finish as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(finish);
    await waitFor(() => expect(api.completeSetupWizard).toHaveBeenCalled());
  });

  it('sends Extras and Voice deep links to the parent and requests permissions', async () => {
    const config = configuredConfig();
    const onDeepLink = vi.fn();
    mockWizardApi(config, baseStatus({
      permissions: [
        { kind: 'microphone', status: 'unknown' },
        { kind: 'screen', status: 'granted' },
        { kind: 'accessibility', status: 'not-applicable' },
      ],
    }));
    render(<SetupWizardHost config={config} autoOpen onDeepLink={onDeepLink} />);
    await screen.findByRole('dialog', { name: TEXT.SETUP_WIZARD_TITLE });
    await nextStep();
    await nextStep();
    await nextStep();
    // Voice step: open settings deep link.
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_WIZARD_VOICE_OPEN_SETTINGS }));
    expect(onDeepLink).toHaveBeenCalledWith({ tab: 'voice' });
    await nextStep();
    // Safety step: request permission.
    fireEvent.click(screen.getByRole('button', { name: TEXT.ONBOARDING_REQUEST }));
    await waitFor(() => expect(window.electronAPI.requestOnboardingPermission).toHaveBeenCalledWith('microphone'));
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_WIZARD_PRIVACY_LINK }));
    expect(onDeepLink).toHaveBeenCalledWith({ tab: 'data' });
    await nextStep();
    // Extras step: card buttons deep-link.
    const cards = screen.getAllByRole('button', { name: TEXT.SETUP_WIZARD_EXTRAS_OPEN_SETTINGS });
    fireEvent.click(cards[0]);
    expect(onDeepLink).toHaveBeenCalledWith({ tab: 'tools', section: 'search' });
    fireEvent.click(cards[2]);
    expect(onDeepLink).toHaveBeenCalledWith({ tab: 'calendar' });
  });

  it('keeps every step axe-clean', async () => {
    const config = configuredConfig();
    await openWizard(config);
    for (let step = 0; step < 7; step += 1) {
      const results = await axe.run(document.body);
      expect(results.violations.map((violation) => violation.id)).toEqual([]);
      if (step < 6) {
        await nextStep();
      }
    }
  });
});

describe('GeneralTab setup guide card', () => {
  it('shows completion state and runs the wizard', () => {
    const onRun = vi.fn();
    render(
      <GeneralTab
        config={configuredConfig()}
        onChange={vi.fn()}
        onThemeChange={vi.fn()}
        setupCompletedAt="2026-12-18T10:00:00.000Z"
        onRunSetupGuide={onRun}
      />
    );
    expect(screen.getByText(TEXT.DESKTOP_SETUP_GUIDE)).toBeTruthy();
    expect(screen.getByText(/2026|18/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_GUIDE_RUN }));
    expect(onRun).toHaveBeenCalledTimes(1);
  });
});

describe('SetupWizardHost embedded provider flow', () => {
  it('connects a provider through the shared provider pane and reloads config', async () => {
    const config = configuredConfig();
    const api = mockWizardApi(config);
    let current = config;
    api.loadConfig = vi.fn(async () => current) as never;
    api.setupProviderFromPreset = vi.fn(async () => {
      const provider: LLMProvider = {
        ...configuredProvider,
        id: 'provider-new',
        name: 'OpenAI New',
        presetKey: 'openai',
        availableModels: [],
      };
      current = mergeWithDefaults({
        ...current,
        providers: [provider],
        defaultProviderId: provider.id,
        defaultChatModelId: modelSelectionKey(provider.id, 'gpt-4o'),
        taskAssignments: { ...current.taskAssignments, chat: modelSelectionKey(provider.id, 'gpt-4o') },
      });
      return {
        ok: true,
        provider: { ...provider, availableModels: configuredProvider.availableModels.map((model) => ({ ...model, providerId: provider.id })) },
        assignedModelId: 'gpt-4o',
        catalogCount: 3,
      };
    });
    api.setDefaultModel = vi.fn(async () => ({ success: true })) as never;
    api.writeToClipboard = vi.fn(async () => true) as never;
    api.openExternal = vi.fn(async () => {}) as never;
    // Start with an empty provider list so the provider step gates Next.
    const empty = mergeWithDefaults({ ...DEFAULT_CONFIG, providers: [] });
    current = empty;
    api.loadConfig = vi.fn(async () => current) as never;
    const onFinished = vi.fn();
    render(<SetupWizardHost config={empty} autoOpen onFinished={onFinished} />);
    await screen.findByRole('dialog', { name: TEXT.SETUP_WIZARD_TITLE });
    await nextStep();
    // Provider step visible: existing flow tiles render.
    const tile = screen.getAllByRole('button', { name: /OpenAI/ }).find((button) => button.closest('[data-as="provider-setup-tiles"]'));
    expect(tile).toBeTruthy();
    fireEvent.click(tile as HTMLElement);
    fireEvent.change(await screen.findByLabelText(TEXT.SETUP_KEY_LABEL), { target: { value: 'sk-new-key' } });
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_SUBMIT }));
    await waitFor(() => expect(api.setupProviderFromPreset).toHaveBeenCalled());
    expect(await screen.findByText(TEXT.SETUP_STEP_DEFAULTS)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.SETUP_APPLY }));
    expect(await screen.findByText(TEXT.SETUP_SUCCESS_TITLE)).toBeTruthy();
    await waitFor(() => expect(api.loadConfig).toHaveBeenCalled());
    // Provider connected: Wizard Next is enabled and models step sees config.
    await nextStep();
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_MODELS)).toBeTruthy();
  });
});
