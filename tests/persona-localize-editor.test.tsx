// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { PersonasTab } from '@renderer/settings-react/tabs/PersonasTab';
import { DEFAULT_CONFIG, type AppConfig } from '@shared/config/AppConfig';
import { TEXT, interpolate } from '@shared/constants/text';
import { AiTask, LLMProviderType } from '@shared/types';
import {
  MINE,
  installSettingsApi,
  makeDetailMap,
} from './helpers/persona-settings-harness';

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
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

function localizeConfig(options: { enabled?: boolean; assigned?: boolean } = {}): Partial<AppConfig> {
  const provider = {
    ...DEFAULT_CONFIG.providers[0],
    id: 'p1',
    type: LLMProviderType.OPENAI,
    apiBase: 'https://api.example.test/v1',
    availableModels: [
      {
        id: 'm-localize',
        name: 'Localize',
        providerType: LLMProviderType.OPENAI,
        providerId: 'p1',
      },
    ],
  };
  return {
    providers: [provider],
    taskAssignments: {
      ...DEFAULT_CONFIG.taskAssignments,
      [AiTask.PERSONA_LOCALIZE]: options.assigned === false ? null : 'm-localize',
    },
    personas: {
      ...DEFAULT_CONFIG.personas,
      enabled: true,
      localizeEnabled: options.enabled !== false,
    },
  };
}

async function openEditor(name = 'My analyst'): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('link', { name: 'Edit General assistant' });
  fireEvent.click(screen.getByRole('link', { name: `Edit ${name}` }));
  await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
}

function openLanguages(): void {
  const button = screen.getByRole('button', { name: new RegExp(TEXT.PERSONA_SECTION_LANGUAGES) });
  if (button.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(button);
  }
}

function localeEditor(): HTMLElement {
  return document.querySelector('[data-as="persona-locales-editor"]') as HTMLElement;
}

function localeField(label: string): HTMLInputElement | HTMLTextAreaElement {
  return within(localeEditor()).getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement;
}

function generateButton(): HTMLButtonElement {
  return within(localeEditor()).getByRole('button', { name: /Generate .* with AI/ }) as HTMLButtonElement;
}

function saveButton(): HTMLButtonElement {
  return screen.getAllByRole('button', {
    name: new RegExp(`^(${TEXT.PERSONA_EDITOR_SAVE}|${TEXT.PERSONA_EDITOR_SAVE_CREATE})$`),
  })[0] as HTMLButtonElement;
}

const GREEK = {
  locale: 'el',
  name: 'Αναλυτής',
  description: 'Σύντομες απαντήσεις',
  languageNotes: 'Να απαντά στα ελληνικά.',
  source: 'machine' as const,
};

describe('persona editor AI localization UX', () => {
  it('shows a disabled action with an explanation when the flag is off or no model is assigned', async () => {
    const harness = installSettingsApi();
    await openEditor();
    openLanguages();
    const button = generateButton();
    expect(button.disabled).toBe(true);
    expect(within(localeEditor()).getByText(TEXT.PERSONA_LOCALES_GENERATE_DISABLED)).toBeTruthy();
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(harness.api.localizePersonaLocale).not.toHaveBeenCalled();

    cleanup();
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');

    const unassigned = installSettingsApi({
      config: localizeConfig({ assigned: false }),
    });
    await openEditor();
    openLanguages();
    expect(generateButton().disabled).toBe(true);
    expect(within(localeEditor()).getByText(TEXT.PERSONA_LOCALES_GENERATE_UNASSIGNED)).toBeTruthy();
    expect(unassigned.api.localizePersonaLocale).not.toHaveBeenCalled();
  });

  it('opens a target selector, generates draft rows only, and requires explicit overwrite acknowledgement', async () => {
    let resolveGenerate: ((value: unknown) => void) | null = null;
    const harness = installSettingsApi({
      config: localizeConfig(),
      localizePersonaLocale: () =>
        new Promise((resolve) => {
          resolveGenerate = resolve;
        }),
    });
    await openEditor();
    openLanguages();

    fireEvent.click(generateButton());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(TEXT.PERSONA_LOCALES_TARGET_TITLE)).toBeTruthy();
    expect(within(dialog).queryByRole('checkbox', { name: /English/ })).toBeNull();
    const greekCheckbox = within(dialog).getByRole('checkbox', { name: /Ελληνικά/ });
    fireEvent.click(greekCheckbox);
    fireEvent.click(
      within(dialog).getByRole('button', { name: TEXT.PERSONA_LOCALES_GENERATE_CONFIRM })
    );

    await waitFor(() =>
      expect(harness.api.localizePersonaLocale).toHaveBeenCalledWith({
        sourceLocale: 'en',
        source: {
          name: 'My analyst',
          description: 'Short answers',
          languageNotes: '',
        },
        targetLocales: ['el'],
      })
    );
    expect(
      await screen.findByText(interpolate(TEXT.PERSONA_LOCALES_GENERATE_PROGRESS, { locale: 'el' }))
    ).toBeTruthy();
    expect(harness.api.updatePersona).not.toHaveBeenCalled();
    expect(harness.api.createPersona).not.toHaveBeenCalled();

    resolveGenerate?.({ ok: true, localizations: [GREEK] });
    await waitFor(() =>
      expect((localeField(TEXT.PERSONA_FIELD_NAME) as HTMLInputElement).value).toBe(
        GREEK.name
      )
    );
    expect((localeField(TEXT.PERSONA_FIELD_DESCRIPTION) as HTMLInputElement).value).toBe(
      GREEK.description
    );
    expect(screen.getByText(interpolate(TEXT.PERSONA_LOCALES_GENERATE_DONE, { count: 1 }))).toBeTruthy();
    expect(within(localeEditor()).getAllByText(TEXT.PERSONA_LOCALES_MACHINE).length).toBeGreaterThan(0);
    expect(harness.api.updatePersona).not.toHaveBeenCalled();
    expect(harness.api.createPersona).not.toHaveBeenCalled();
    // Source row is untouched.
    expect((document.querySelector('#persona-name') as HTMLInputElement).value).toBe('My analyst');

    // Saving an unreviewed machine locale requires explicit acknowledgement.
    fireEvent.click(saveButton());
    expect(await screen.findByText(TEXT.PERSONA_MACHINE_REVIEW_TITLE)).toBeTruthy();
    expect(harness.api.updatePersona).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_MACHINE_REVIEW_CONFIRM }));
    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({
          locales: [
            {
              locale: 'el',
              name: GREEK.name,
              description: GREEK.description,
              languageNotes: GREEK.languageNotes,
              source: 'machine',
            },
          ],
        })
      )
    );
  });

  it('shows per-locale errors and lets the author retry the failed locale', async () => {
    let attempt = 0;
    const harness = installSettingsApi({
      config: localizeConfig(),
      localizePersonaLocale: async () => {
        attempt += 1;
        if (attempt === 1) {
          return { ok: false, error: 'localize_provider_error' };
        }
        return { ok: true, localizations: [GREEK] };
      },
    });
    await openEditor();
    openLanguages();

    fireEvent.click(generateButton());
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Ελληνικά/ }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: TEXT.PERSONA_LOCALES_GENERATE_CONFIRM })
    );

    expect(await within(localeEditor()).findByText(TEXT.PERSONA_LOCALES_ERROR_PROVIDER)).toBeTruthy();
    expect(
      screen.getByText(
        interpolate(TEXT.PERSONA_LOCALES_GENERATE_PARTIAL, { ok: 0, total: 1 })
      )
    ).toBeTruthy();
    expect(harness.api.localizePersonaLocale).toHaveBeenCalledTimes(1);
    expect((localeField(TEXT.PERSONA_FIELD_NAME) as HTMLInputElement).value).toBe('');

    fireEvent.click(generateButton());
    const retryDialog = await screen.findByRole('dialog');
    expect(
      (within(retryDialog).getByRole('checkbox', { name: /Ελληνικά/ }) as HTMLInputElement).checked
    ).toBe(true);
    fireEvent.click(
      within(retryDialog).getByRole('button', { name: TEXT.PERSONA_LOCALES_GENERATE_CONFIRM })
    );

    await waitFor(() =>
      expect((localeField(TEXT.PERSONA_FIELD_NAME) as HTMLInputElement).value).toBe(GREEK.name)
    );
    expect(within(localeEditor()).queryByText(TEXT.PERSONA_LOCALES_ERROR_PROVIDER)).toBeNull();
    expect(harness.api.localizePersonaLocale).toHaveBeenCalledTimes(2);
  });

  it('requires overwrite confirmation for an existing non-empty localized row', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      locales: [
        {
          id: 'locale-el',
          locale: 'el',
          revision: 1,
          name: 'Αναλυτής',
          description: 'Παλιό',
          languageNotes: '',
          status: 'published',
          source: 'authored',
          sourceHash: 'a'.repeat(64),
          reviewedBy: null,
          reviewedAt: null,
          needsReview: false,
          contentHash: 'b'.repeat(64),
        },
      ],
    };
    const harness = installSettingsApi({
      config: localizeConfig(),
      details,
      localizePersonaLocale: async () => ({ ok: true, localizations: [GREEK] }),
    });
    await openEditor();
    openLanguages();

    fireEvent.click(generateButton());
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', {
      name: TEXT.PERSONA_LOCALES_GENERATE_CONFIRM,
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(within(dialog).getByText(TEXT.PERSONA_LOCALES_OVERWRITE_CONFIRM)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: TEXT.PERSONA_LOCALES_OVERWRITE_CONFIRM }));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() =>
      expect((localeField(TEXT.PERSONA_FIELD_DESCRIPTION) as HTMLInputElement).value).toBe(
        GREEK.description
      )
    );
    expect(harness.api.updatePersona).not.toHaveBeenCalled();
    expect(harness.api.localizePersonaLocale).toHaveBeenCalledTimes(1);
  });

  it('has no axe violations with the target selector dialog open', async () => {
    installSettingsApi({ config: localizeConfig() });
    render(
      <main aria-label="Settings">
        <PersonasTab enabled />
      </main>
    );
    await screen.findByRole('link', { name: 'Edit General assistant' });
    fireEvent.click(screen.getByRole('link', { name: 'Edit My analyst' }));
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
    openLanguages();
    fireEvent.click(generateButton());
    await screen.findByRole('dialog');
    const results = await axe.run(document.body);
    const summary = results.violations
      .map(
        (violation) =>
          `${violation.id} (${violation.impact}): ${violation.nodes
            .map((node) => node.target.join(' '))
            .join(' | ')}`
      )
      .join('\n');
    expect(summary).toBe('');
  });
});
