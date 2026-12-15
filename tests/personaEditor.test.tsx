// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { PersonasTab } from '@renderer/settings-react/tabs/PersonasTab';
import { PersonaEditor } from '@renderer/settings-react/personas/PersonaEditor';
import { SettingsApp } from '@renderer/settings-react/SettingsApp';
import { DEFAULT_CONFIG } from '@shared/config/AppConfig';
import { TEXT, interpolate } from '@shared/constants/text';
import {
  GENERAL,
  IMPORTED,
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
});

async function waitForEditor(): Promise<void> {
  await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
}

async function openEditor(name = 'My analyst'): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('link', { name: 'Edit General assistant' });
  fireEvent.click(screen.getByRole('link', { name: `Edit ${name}` }));
  await waitForEditor();
}

async function openNew(): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('link', { name: 'Edit General assistant' });
  fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_CREATE }));
  await waitForEditor();
}

function nameInput(): HTMLInputElement {
  return document.querySelector('#persona-name') as HTMLInputElement;
}

function instructions(): HTMLTextAreaElement {
  return screen.getByLabelText(TEXT.PERSONA_FIELD_INSTRUCTIONS) as HTMLTextAreaElement;
}

function localeEditor(): HTMLElement {
  return document.querySelector('[data-as="persona-locales-editor"]') as HTMLElement;
}

function localeField(label: string): HTMLInputElement | HTMLTextAreaElement {
  return within(localeEditor()).getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement;
}

async function addLocale(endonym: string): Promise<void> {
  fireEvent.click(screen.getByRole('combobox', { name: TEXT.PERSONA_LOCALES_ADD_LABEL }));
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(endonym) }));
  fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_LOCALES_ADD }));
}

function saveButton(): HTMLButtonElement {
  const buttons = screen.getAllByRole('button', {
    name: new RegExp(`^(${TEXT.PERSONA_EDITOR_SAVE}|${TEXT.PERSONA_EDITOR_SAVE_CREATE})$`),
  });
  return buttons[0] as HTMLButtonElement;
}

function save(): void {
  fireEvent.click(saveButton());
}

function openSection(label: RegExp | string): void {
  const button = screen.getByRole('button', { name: label });
  if (button.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(button);
  }
}

function openLanguages(): void {
  openSection(new RegExp(TEXT.PERSONA_SECTION_LANGUAGES));
}

function openToolRules(): void {
  openSection(new RegExp(TEXT.PERSONA_SECTION_TOOL_RULES));
}

function openSkills(): void {
  openSection(new RegExp(`^${TEXT.PERSONA_SECTION_SKILLS}`));
}

async function expectNoViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container);
  const summary = results.violations
    .map(
      (violation) =>
        `${violation.id} (${violation.impact}): ${violation.nodes
          .map((node) => node.target.join(' '))
          .join(' | ')}`
    )
    .join('\n');
  expect(summary).toBe('');
}

describe('Persona editor', () => {
  it('creates a personal persona and returns to the list', async () => {
    const harness = installSettingsApi();
    await openNew();

    fireEvent.change(nameInput(), { target: { value: 'Interview coach' } });
    fireEvent.change(instructions(), { target: { value: 'Be blunt and ask follow-ups.' } });
    save();

    await waitFor(() =>
      expect(harness.api.createPersona).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Interview coach',
          promptTemplate: 'Be blunt and ask follow-ups.',
        })
      )
    );
    expect(await screen.findByRole('link', { name: 'Edit General assistant' })).toBeTruthy();
  });

  it('disables Save with an explanation for empty and duplicate names', async () => {
    const harness = installSettingsApi();
    await openNew();

    expect(saveButton().disabled).toBe(true);
    expect(screen.getByText(TEXT.PERSONA_FIELD_NAME_REQUIRED)).toBeTruthy();
    fireEvent.click(saveButton());
    expect(harness.api.createPersona).not.toHaveBeenCalled();

    fireEvent.change(nameInput(), { target: { value: 'My analyst' } });
    expect(saveButton().disabled).toBe(true);
    expect(screen.getByText(TEXT.PERSONA_FIELD_NAME_DUPLICATE)).toBeTruthy();
    fireEvent.click(saveButton());
    expect(harness.api.createPersona).not.toHaveBeenCalled();
  });

  it('disables Save for an unknown variable, unsupported syntax and an over-budget template', async () => {
    const harness = installSettingsApi();
    await openNew();
    fireEvent.change(nameInput(), { target: { value: 'Strict' } });

    fireEvent.change(instructions(), { target: { value: 'Use {{tenant.name}}' } });
    expect(screen.getByText(/Unknown variables: tenant\.name/)).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(harness.api.createPersona).not.toHaveBeenCalled();

    fireEvent.change(instructions(), { target: { value: 'Use {% if x %}y{% endif %}' } });
    expect(screen.getAllByText(TEXT.PERSONA_UNSUPPORTED_SYNTAX).length).toBeGreaterThan(0);
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(harness.api.createPersona).not.toHaveBeenCalled();

    fireEvent.change(instructions(), { target: { value: 'a'.repeat(8200) } });
    expect(screen.getByText('The limit is 8192 bytes.')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(harness.api.createPersona).not.toHaveBeenCalled();
  });

  it('falls back to Auto when a stored reply language is not shipped', async () => {
    const details = makeDetailMap();
    details[MINE.id] = { ...details[MINE.id], responseLanguage: 'xx' };
    installSettingsApi({ details });
    await openEditor('My analyst');
    openLanguages();
    const trigger = screen.getByRole('combobox', { name: TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE });
    expect(trigger.textContent).toContain(TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE_AUTO);
  });

  it('opens built-in personas read-only with Duplicate but no Save', async () => {
    installSettingsApi();
    await openEditor('General assistant');

    expect(nameInput().disabled).toBe(true);
    expect(screen.getByText(TEXT.PERSONA_EDITOR_BUILTIN_HINT)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: new RegExp(TEXT.PERSONA_EDITOR_SAVE) })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Duplicate General assistant' })
    ).toBeTruthy();
  });

  it('opens imported personas read-only with no Delete', async () => {
    installSettingsApi();
    await openEditor(IMPORTED.name);
    expect(screen.getByText(TEXT.PERSONA_EDITOR_IMPORTED_HINT)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: TEXT.PERSONA_DELETE_CONFIRM })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: new RegExp(TEXT.PERSONA_EDITOR_SAVE) })
    ).toBeNull();
  });

  it('opens archived user personas read-only with no Delete but keeps Duplicate', async () => {
    const details = makeDetailMap();
    details[MINE.id] = { ...details[MINE.id], status: 'archived' };
    installSettingsApi({ details });
    await openEditor('My analyst');
    expect(document.querySelector('#persona-name')?.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(TEXT.PERSONA_EDITOR_ARCHIVED_HINT)).toBeTruthy();
    expect(screen.queryByRole('button', { name: TEXT.PERSONA_DELETE_CONFIRM })).toBeNull();
    expect(
      screen.queryByRole('button', { name: new RegExp(TEXT.PERSONA_EDITOR_SAVE) })
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'Duplicate My analyst' })).toBeTruthy();
  });

  it('includes the source locale row, shows inherited fallbacks, and does not offer the source locale to add', async () => {
    installSettingsApi();
    await openEditor('My analyst');
    openLanguages();

    // No localized rows: the source row itself keeps the editor populated
    // instead of rendering the empty state.
    expect(within(localeEditor()).queryByText(TEXT.PERSONA_LOCALES_EMPTY)).toBeNull();
    expect(within(localeEditor()).getByText(TEXT.PERSONA_LOCALES_SOURCE)).toBeTruthy();
    expect((localeField(TEXT.PERSONA_FIELD_NAME) as HTMLInputElement).value).toBe('My analyst');
    expect((localeField(TEXT.PERSONA_FIELD_DESCRIPTION) as HTMLInputElement).value).toBe(
      'Short answers'
    );

    // Editing source fields edits the persona draft.
    fireEvent.change(localeField(TEXT.PERSONA_FIELD_NAME), {
      target: { value: 'Analyst source' },
    });
    expect(nameInput().value).toBe('Analyst source');

    await addLocale('Ελληνικά');
    await waitFor(() =>
      expect(localeField(TEXT.PERSONA_FIELD_NAME).getAttribute('placeholder')).toBe(
        interpolate(TEXT.PERSONA_LOCALES_SOURCE_FALLBACK, { value: 'Analyst source' })
      )
    );
    expect(localeField(TEXT.PERSONA_FIELD_DESCRIPTION).getAttribute('placeholder')).toBe(
      interpolate(TEXT.PERSONA_LOCALES_SOURCE_FALLBACK, { value: 'Short answers' })
    );
  });

  it('does not offer the source locale in the add-locale combobox', async () => {
    installSettingsApi();
    await openEditor('My analyst');
    openLanguages();
    fireEvent.click(screen.getByRole('combobox', { name: TEXT.PERSONA_LOCALES_ADD_LABEL }));
    expect(screen.queryByRole('option', { name: /English/ })).toBeNull();
  });

  it('normalizes a legacy icon/accent token to the contract fallback when saving', async () => {
    const details = makeDetailMap();
    details[MINE.id] = { ...details[MINE.id], icon: 'target', accent: 'amber' };
    const harness = installSettingsApi({ details });
    await openEditor('My analyst');
    save();
    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({ icon: 'sparkles', accent: 'neutral' })
      )
    );
  });

  it('shows a readable duplicate-tag fallback message without empty label quotes', async () => {
    installSettingsApi({
      updateResult: { ok: false, error: 'invalid_input', reason: 'duplicate_tag' },
    });
    await openEditor('My analyst');
    save();
    expect(await screen.findByText(TEXT.PERSONA_TAG_ERROR_DUPLICATE_FALLBACK)).toBeTruthy();
    expect(screen.queryByText('“” is already used.')).toBeNull();
  });

  it('guards dirty edits on Back and on beforeunload', async () => {
    installSettingsApi();
    await openEditor('My analyst');

    fireEvent.change(document.querySelector('#persona-description') as HTMLInputElement, {
      target: { value: 'Edited description' },
    });
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_BACK }));
    expect(screen.getByText(TEXT.PERSONA_DISCARD_TITLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CANCEL }));
    await waitFor(() => expect(screen.queryByText(TEXT.PERSONA_DISCARD_TITLE)).toBeNull());
    expect(nameInput().value).toBe('My analyst');

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_BACK }));
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CONFIRM }));
    expect(await screen.findByRole('link', { name: 'Edit General assistant' })).toBeTruthy();
  });

  it('saves with Ctrl+S', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');

    fireEvent.change(nameInput(), { target: { value: 'Analyst prime' } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({ name: 'Analyst prime' })
      )
    );
  });

  it('keeps the draft when the save fails', async () => {
    installSettingsApi({ updateResult: { ok: false, error: 'duplicate_name' } });
    await openEditor('My analyst');
    fireEvent.change(nameInput(), { target: { value: 'Taken' } });
    save();

    expect(await screen.findByText(TEXT.PERSONA_FIELD_NAME_DUPLICATE)).toBeTruthy();
    expect(nameInput().value).toBe('Taken');
  });

  it('narrows tools with the native matrix and names destructive rows', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');
    openToolRules();

    fireEvent.click(
      screen.getByRole('switch', { name: new RegExp(TEXT.PERSONA_TOOLS_RESTRICT) })
    );
    expect((await screen.findAllByText('read_file')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('run_shell').length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_RISK_DESTRUCTIVE).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_TOOLS_NOT_AVAILABLE).length).toBeGreaterThan(0);

    save();
    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({
          toolRules: expect.arrayContaining([
            { toolKey: 'read_file', mode: 'allow' },
            { toolKey: 'run_shell', mode: 'allow' },
          ]),
        })
      )
    );
  });

  it('saves app-skill activation as always or off with a Combobox', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');
    expect(screen.getByText(TEXT.PERSONA_SKILLS_TITLE)).toBeTruthy();
    openSkills();

    fireEvent.click(screen.getByRole('combobox', { name: 'Notes activation' }));
    fireEvent.click(await screen.findByRole('option', { name: TEXT.PERSONA_SKILLS_ALWAYS }));
    save();
    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({
          skillDefaults: expect.arrayContaining([
            { skillKey: 'app-notes', activation: 'always', priority: 0 },
          ]),
        })
      )
    );
  });

  it('edits avatar, tags, icon and accent through shared pickers', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      avatar: { dataUrl: 'data:image/png;base64,AAAA' },
    };
    const harness = installSettingsApi({ details });
    await openEditor('My analyst');

    expect(document.querySelector('[data-as="persona-avatar-picker"]')).not.toBeNull();
    expect(document.querySelector('[data-as="persona-icon-picker"]')).not.toBeNull();
    expect(document.querySelector('[data-as="persona-accent-picker"]')).not.toBeNull();
    expect(document.querySelector('[data-as="persona-tag-editor"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_TAGS_ADD }));
    fireEvent.change(screen.getByLabelText(`${TEXT.PERSONA_TAG_LABEL_FIELD} 1`), {
      target: { value: 'Work' },
    });
    fireEvent.change(screen.getByLabelText(`${TEXT.PERSONA_TAG_ICON_FIELD} 1`), {
      target: { value: '💼' },
    });
    save();

    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({
          tags: [{ label: 'Work', icon: '💼' }],
          avatar: { dataUrl: 'data:image/png;base64,AAAA' },
        })
      )
    );
  });

  it('adds and removes localized rows with the shared locale editor', async () => {
    installSettingsApi();
    await openEditor('My analyst');
    openLanguages();

    expect(within(localeEditor()).queryByText(TEXT.PERSONA_LOCALES_EMPTY)).toBeNull();
    expect(within(localeEditor()).getByText(TEXT.PERSONA_LOCALES_SOURCE)).toBeTruthy();
    await addLocale('Ελληνικά');
    expect(localeField(TEXT.PERSONA_FIELD_NAME)).toBeTruthy();
    expect(localeField(TEXT.PERSONA_FIELD_DESCRIPTION)).toBeTruthy();
    expect(localeField(TEXT.PERSONA_FIELD_LANGUAGE_NOTES)).toBeTruthy();

    fireEvent.click(
      within(localeEditor()).getByRole('button', { name: /Remove Ελληνικά/ })
    );
    expect(within(localeEditor()).getByText(TEXT.PERSONA_LOCALES_SOURCE)).toBeTruthy();
    expect(within(localeEditor()).queryByRole('button', { name: /Remove/ })).toBeNull();
  });

  it('saves edited locale metadata and omits the empty rows', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');
    openLanguages();
    await addLocale('Ελληνικά');

    fireEvent.change(localeField(TEXT.PERSONA_FIELD_NAME), {
      target: { value: 'Αναλυτής' },
    });
    fireEvent.change(localeField(TEXT.PERSONA_FIELD_DESCRIPTION), {
      target: { value: 'Σύντομες απαντήσεις' },
    });
    fireEvent.change(localeField(TEXT.PERSONA_FIELD_LANGUAGE_NOTES), {
      target: { value: 'Να απαντά στα ελληνικά.' },
    });
    save();

    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({
          locales: [
            {
              locale: 'el',
              name: 'Αναλυτής',
              description: 'Σύντομες απαντήσεις',
              languageNotes: 'Να απαντά στα ελληνικά.',
            },
          ],
        })
      )
    );
  });

  it('edits the source language and persists defaultLocale', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');
    openLanguages();

    fireEvent.click(within(localeEditor()).getByRole('combobox', { name: /English|en/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Ελληνικά/ }));
    save();

    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({ defaultLocale: 'el' })
      )
    );
  });

  it('treats an empty locale row as inherited and can clear a variant', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      locales: [
        {
          id: 'locale-el',
          locale: 'el',
          revision: 1,
          name: 'Αναλυτής',
          description: '',
          languageNotes: '',
          status: 'published',
          source: 'authored',
          sourceHash: 'hash-el',
          reviewedBy: null,
          reviewedAt: null,
          needsReview: false,
          contentHash: 'hash-el',
        },
      ],
    };
    const harness = installSettingsApi({ details });
    await openEditor('My analyst');
    openLanguages();

    await waitFor(() =>
      expect((localeField(TEXT.PERSONA_FIELD_NAME) as HTMLInputElement).value).toBe('Αναλυτής')
    );
    fireEvent.change(localeField(TEXT.PERSONA_FIELD_NAME), {
      target: { value: '' },
    });
    save();
    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({ locales: [] })
      )
    );
  });

  it('disables Save for a partial or over-long locale row', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');
    openLanguages();
    await addLocale('Ελληνικά');

    fireEvent.change(localeField(TEXT.PERSONA_FIELD_DESCRIPTION), {
      target: { value: 'Description without a name' },
    });
    expect(saveButton().disabled).toBe(true);
    expect(screen.getAllByText(TEXT.PERSONA_FIELD_NAME_REQUIRED).length).toBeGreaterThan(0);
    fireEvent.click(saveButton());
    expect(harness.api.updatePersona).not.toHaveBeenCalled();

    fireEvent.change(localeField(TEXT.PERSONA_FIELD_NAME), {
      target: { value: 'x'.repeat(41) },
    });
    save();
    expect(screen.getAllByText(TEXT.PERSONA_FIELD_NAME_TOO_LONG).length).toBeGreaterThan(0);
    expect(harness.api.updatePersona).not.toHaveBeenCalled();
  });

  it('forwards machine provenance on save so unrelated edits preserve the locale row', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      locales: [
        {
          id: 'locale-el',
          locale: 'el',
          revision: 1,
          name: 'Αναλυτής',
          description: '',
          languageNotes: '',
          status: 'published',
          source: 'machine',
          sourceHash: 'b'.repeat(64),
          reviewedBy: 'local',
          reviewedAt: '2026-12-14T10:00:00.000Z',
          needsReview: false,
          contentHash: 'a'.repeat(64),
        },
      ],
    };
    const harness = installSettingsApi({ details });
    await openEditor('My analyst');
    fireEvent.change(instructions(), { target: { value: 'Updated instructions.' } });
    save();
    await waitFor(() =>
      expect(harness.api.updatePersona).toHaveBeenCalledWith(
        MINE.id,
        expect.objectContaining({
          locales: [
            {
              locale: 'el',
              name: 'Αναλυτής',
              description: '',
              languageNotes: '',
              source: 'machine',
            },
          ],
        })
      )
    );
  });

  it('reviews a machine-generated locale with its content hash', async () => {
    const details = makeDetailMap();
    const contentHash = 'a'.repeat(64);
    details[MINE.id] = {
      ...details[MINE.id],
      locales: [
        {
          id: 'locale-el',
          locale: 'el',
          revision: 1,
          name: 'Αναλυτής',
          description: '',
          languageNotes: '',
          status: 'published',
          source: 'machine',
          sourceHash: 'b'.repeat(64),
          reviewedBy: null,
          reviewedAt: null,
          needsReview: true,
          contentHash,
        },
      ],
    };
    const harness = installSettingsApi({ details });
    await openEditor('My analyst');
    openLanguages();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: TEXT.PERSONA_LOCALES_REVIEW_ACTION })).toBeTruthy()
    );
    expect(screen.getByText(TEXT.PERSONA_LOCALES_NEEDS_REVIEW_HINT)).toBeTruthy();
    expect(screen.getAllByText(TEXT.PERSONA_LOCALES_NEEDS_REVIEW).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_LOCALES_REVIEW_ACTION }));
    await waitFor(() =>
      expect(harness.api.reviewPersonaLocale).toHaveBeenCalledWith(MINE.id, {
        locale: 'el',
        contentHash,
      })
    );
    expect(await screen.findByText(TEXT.PERSONA_LOCALES_REVIEW_DONE)).toBeTruthy();
  });

  it('shows read-only version history with compare and no restore action', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      versions: [
        ...details[MINE.id].versions,
        {
          id: `${MINE.id}-v2`,
          version: 2,
          promptTemplate: 'New prompt text.',
          variablesSchema: {},
          defaultLocale: 'en',
          templateEngine: 'restricted',
          responseLanguage: 'auto',
          languageNotes: '',
          contentHash: 'hash-v2',
          publishedAt: new Date('2026-12-12T10:00:00.000Z').toISOString(),
          createdAt: new Date('2026-12-12T10:00:00.000Z').toISOString(),
        },
      ],
      currentVersionId: `${MINE.id}-v2`,
    };
    installSettingsApi({ details });
    await openEditor('My analyst');

    expect(screen.getByText(TEXT.PERSONA_HISTORY_TITLE)).toBeTruthy();
    expect(screen.getByText(TEXT.PERSONA_HISTORY_READ_ONLY_NOTE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Restore/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Compare version 1/ }));
    expect(await screen.findByText(TEXT.PERSONA_DIFF_ORIGINAL)).toBeTruthy();
  });

  it('sends empty rows when creating, so inherited locales stay unset', async () => {
    const harness = installSettingsApi();
    await openNew();

    fireEvent.change(nameInput(), { target: { value: 'New localized' } });
    fireEvent.change(instructions(), { target: { value: 'Be helpful.' } });
    save();

    await waitFor(() =>
      expect(harness.api.createPersona).toHaveBeenCalledWith(
        expect.objectContaining({ locales: [] })
      )
    );
  });

  it('guards dirty hash route changes and restores the hash on cancel', async () => {
    installSettingsApi();
    await openEditor('My analyst');
    fireEvent.change(document.querySelector('#persona-description') as HTMLInputElement, {
      target: { value: 'Unsaved route edit' },
    });
    window.history.replaceState(null, '', '#/settings/personas/persona-general');
    window.dispatchEvent(new HashChangeEvent('hashchange'));

    expect(await screen.findByText(TEXT.PERSONA_DISCARD_TITLE)).toBeTruthy();
    expect(nameInput().value).toBe('My analyst');
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CANCEL }));
    await waitFor(() => expect(screen.queryByText(TEXT.PERSONA_DISCARD_TITLE)).toBeNull());
    expect(window.location.hash).toBe('#/settings/personas/persona-mine');
    expect(nameInput().value).toBe('My analyst');

    window.history.replaceState(null, '', '#/settings/personas/persona-general');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(await screen.findByText(TEXT.PERSONA_DISCARD_TITLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CONFIRM }));
    await waitFor(() => expect(nameInput().value).toBe('General assistant'));
  });

  it('guards dirty controlled route changes (personaId change) with discard confirm', async () => {
    installSettingsApi();
    const onRouteChange = vi.fn();
    const { rerender } = render(
      <PersonasTab
        enabled
        route={{ kind: 'edit', id: MINE.id }}
        onRouteChange={onRouteChange}
      />
    );
    await waitForEditor();
    fireEvent.change(document.querySelector('#persona-description') as HTMLInputElement, {
      target: { value: 'Unsaved controlled edit' },
    });
    rerender(
      <PersonasTab
        enabled
        route={{ kind: 'edit', id: GENERAL.id }}
        onRouteChange={onRouteChange}
      />
    );
    expect(await screen.findByText(TEXT.PERSONA_DISCARD_TITLE)).toBeTruthy();
    expect(nameInput().value).toBe('My analyst');
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CANCEL }));
    await waitFor(() => expect(screen.queryByText(TEXT.PERSONA_DISCARD_TITLE)).toBeNull());
    expect(onRouteChange).toHaveBeenCalledWith({ kind: 'edit', id: MINE.id });
    expect(nameInput().value).toBe('My analyst');
  });

  it('guards a direct PersonaEditor personaId prop change and loads on confirm', async () => {
    installSettingsApi();
    const props = {
      personas: [MINE, GENERAL],
      toolCatalog: [],
      toolRows: [],
      apps: [],
      onBack: vi.fn(),
      onSaved: vi.fn(),
      onOpenPersona: vi.fn(),
      onDeleted: vi.fn(),
      onRefresh: vi.fn(),
    };
    const { rerender } = render(<PersonaEditor personaId={MINE.id} {...props} />);
    await waitForEditor();
    fireEvent.change(document.querySelector('#persona-description') as HTMLInputElement, {
      target: { value: 'Unsaved direct edit' },
    });
    rerender(<PersonaEditor personaId={GENERAL.id} {...props} />);
    expect(await screen.findByText(TEXT.PERSONA_DISCARD_TITLE)).toBeTruthy();
    expect(nameInput().value).toBe('My analyst');
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CONFIRM }));
    await waitFor(() => expect(nameInput().value).toBe('General assistant'));
  });

  it('does not guard a route change for a clean or read-only editor', async () => {
    installSettingsApi();
    await openEditor('General assistant');
    window.history.replaceState(null, '', '#/settings/personas/persona-mine');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await waitFor(() => expect(nameInput().value).toBe('My analyst'));
    expect(screen.queryByText(TEXT.PERSONA_DISCARD_TITLE)).toBeNull();
  });

  it('marks the editor loading state aria-busy', async () => {
    const harness = installSettingsApi();
    (harness.api.getPersona as ReturnType<typeof vi.fn>).mockImplementation(
      () => new Promise(() => {})
    );
    window.history.replaceState(null, '', '#/settings/personas/persona-mine');
    render(<PersonasTab enabled />);
    await waitFor(() =>
      expect(
        document.querySelector('[data-capture="persona-editor"]')?.getAttribute('aria-busy')
      ).toBe('true')
    );
  });

  it('guards dirty persona edits on a settings tab switch', async () => {
    const harness = installSettingsApi();
    const api = harness.api as unknown as Record<string, unknown>;
    api.loadConfig = async () => ({
      ...DEFAULT_CONFIG,
      personas: { enabled: true, defaultPersonaId: null },
    });
    api.getHotkeySettings = async () => ({});
    api.getAppVersion = async () => '0.0.0-test';
    api.onSettingsNavigate = () => () => {};
    api.takePendingSettingsNav = async () => null;
    api.getUpdateStatus = async () => ({ release: null });
    window.history.replaceState(null, '', '#/settings/personas/persona-mine');
    render(<SettingsApp onThemeChange={vi.fn()} />);
    await waitForEditor();
    fireEvent.change(document.querySelector('#persona-description') as HTMLInputElement, {
      target: { value: 'Unsaved tab edit' },
    });
    const nav = await screen.findByRole('navigation', { name: /Settings sections/ });
    fireEvent.click(within(nav).getByRole('button', { name: /Hotkeys/ }));
    expect(await screen.findByText(TEXT.PERSONA_DISCARD_TITLE)).toBeTruthy();
    expect(nameInput().value).toBe('My analyst');
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CANCEL }));
    await waitFor(() => expect(screen.queryByText(TEXT.PERSONA_DISCARD_TITLE)).toBeNull());
    expect(nameInput().value).toBe('My analyst');

    fireEvent.click(within(nav).getByRole('button', { name: /Hotkeys/ }));
    expect(await screen.findByText(TEXT.PERSONA_DISCARD_TITLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CONFIRM }));
    await waitFor(() => expect(screen.getByText('Editable Hotkeys')).toBeTruthy());
  });

  it('lays out at 320 px without a fixed-width editor panel', async () => {
    installSettingsApi();
    const { container } = render(
      <div style={{ width: 320 }}>
        <PersonasTab enabled />
      </div>
    );
    await screen.findByRole('link', { name: 'Edit General assistant' });
    fireEvent.click(screen.getByRole('link', { name: 'Edit My analyst' }));
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());

    const editor = container.querySelector('[data-capture="persona-editor"]') as HTMLElement;
    expect(editor).toBeTruthy();
    expect(editor.className).not.toMatch(/\bw-\[|\bmin-w-\[/);
    expect(container.querySelector('[data-as="persona-locales-editor"]')).not.toBeNull();
    expect(container.querySelector('[data-as="persona-icon-picker"]')).not.toBeNull();
  });

  it('has no axe violations with the editor open', async () => {
    installSettingsApi();
    render(
      <main aria-label="Settings">
        <PersonasTab enabled />
      </main>
    );
    await screen.findByRole('link', { name: 'Edit General assistant' });
    fireEvent.click(screen.getByRole('link', { name: 'Edit My analyst' }));
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
    await expectNoViolations(document.body);
  });
});
