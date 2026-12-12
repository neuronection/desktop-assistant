// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { PersonasTab } from '@renderer/settings-react/tabs/PersonasTab';
import { TEXT } from '@shared/constants/text';
import {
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
});

async function openEditor(name = 'My analyst'): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('button', { name: 'Edit General assistant' });
  fireEvent.click(screen.getByRole('button', { name: `Edit ${name}` }));
  await screen.findByLabelText(TEXT.PERSONA_FIELD_NAME);
}

async function openNew(): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('button', { name: 'Edit General assistant' });
  fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_CREATE }));
  await screen.findByLabelText(TEXT.PERSONA_FIELD_NAME);
}

const greekLabel = (label: string): RegExp => new RegExp(`Ελληνικά ${label}`);

function nameInput(): HTMLInputElement {
  return screen.getByLabelText(TEXT.PERSONA_FIELD_NAME) as HTMLInputElement;
}

function instructions(): HTMLTextAreaElement {
  return screen.getByLabelText(TEXT.PERSONA_FIELD_INSTRUCTIONS) as HTMLTextAreaElement;
}

function save(): void {
  fireEvent.click(screen.getAllByRole('button', { name: TEXT.PERSONA_EDITOR_SAVE })[0]);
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
    expect(await screen.findByRole('button', { name: 'Edit General assistant' })).toBeTruthy();
  });

  it('blocks Save with inline errors for empty and duplicate names', async () => {
    const harness = installSettingsApi();
    await openNew();

    save();
    expect(screen.getByText(TEXT.PERSONA_FIELD_NAME_REQUIRED)).toBeTruthy();
    expect(harness.api.createPersona).not.toHaveBeenCalled();

    fireEvent.change(nameInput(), { target: { value: 'My analyst' } });
    save();
    expect(screen.getByText(TEXT.PERSONA_FIELD_NAME_DUPLICATE)).toBeTruthy();
    expect(harness.api.createPersona).not.toHaveBeenCalled();
  });

  it('blocks Save for an unknown variable, unsupported syntax and an over-budget template', async () => {
    const harness = installSettingsApi();
    await openNew();
    fireEvent.change(nameInput(), { target: { value: 'Strict' } });

    fireEvent.change(instructions(), { target: { value: 'Use {{tenant.name}}' } });
    expect(screen.getByText(/Unknown variables: tenant\.name/)).toBeTruthy();
    save();
    expect(harness.api.createPersona).not.toHaveBeenCalled();

    fireEvent.change(instructions(), { target: { value: 'Use {% if x %}y{% endif %}' } });
    expect(screen.getAllByText(TEXT.PERSONA_UNSUPPORTED_SYNTAX).length).toBeGreaterThan(0);
    save();
    expect(harness.api.createPersona).not.toHaveBeenCalled();

    fireEvent.change(instructions(), { target: { value: 'a'.repeat(8200) } });
    expect(screen.getByText('The limit is 8192 bytes.')).toBeTruthy();
    save();
    expect(harness.api.createPersona).not.toHaveBeenCalled();
  });

  it('falls back to Auto when a stored reply language is not shipped', async () => {
    const details = makeDetailMap();
    details[MINE.id] = { ...details[MINE.id], responseLanguage: 'xx' };
    installSettingsApi({ details });
    await openEditor('My analyst');
    const select = screen.getByLabelText(TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE) as HTMLSelectElement;
    expect(select.value).toBe('auto');
  });

  it('opens built-in personas read-only with Duplicate but no Save', async () => {
    installSettingsApi();
    await openEditor('General assistant');

    expect(nameInput().disabled).toBe(true);
    expect(screen.getByText(TEXT.PERSONA_EDITOR_BUILTIN_HINT)).toBeTruthy();
    expect(screen.queryByRole('button', { name: TEXT.PERSONA_EDITOR_SAVE })).toBeNull();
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
    expect(screen.queryByRole('button', { name: TEXT.PERSONA_EDITOR_SAVE })).toBeNull();
  });

  it('guards dirty edits on Back and on beforeunload', async () => {
    installSettingsApi();
    await openEditor('My analyst');

    fireEvent.change(screen.getByLabelText(TEXT.PERSONA_FIELD_DESCRIPTION), {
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
    expect(await screen.findByRole('button', { name: 'Edit General assistant' })).toBeTruthy();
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

  it('saves app-skill activation as always or off', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');
    expect(screen.getByText(TEXT.PERSONA_SKILLS_TITLE)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Notes activation'), { target: { value: 'always' } });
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

  it('shows six editable locale rows, marking missing translations', async () => {
    installSettingsApi();
    await openEditor('My analyst');

    expect(screen.getAllByText(TEXT.PERSONA_LOCALES_TITLE).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_LOCALES_NOT_LOCALIZED)).toHaveLength(5);
    expect(screen.getByText(TEXT.PERSONA_LOCALES_SOURCE)).toBeTruthy();
    const greekName = screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_NAME)) as HTMLInputElement;
    const greekDescription = screen.getByLabelText(
      greekLabel(TEXT.PERSONA_FIELD_DESCRIPTION)
    ) as HTMLInputElement;
    const greekNotes = screen.getByLabelText(
      greekLabel(TEXT.PERSONA_FIELD_LANGUAGE_NOTES)
    ) as HTMLTextAreaElement;
    expect(greekName.disabled).toBe(false);
    expect(greekName.value).toBe('');
    expect(greekName.placeholder).toBe('My analyst');
    expect(greekDescription.disabled).toBe(false);
    expect(greekNotes.disabled).toBe(false);
  });

  it('saves edited locale metadata and omits the empty rows', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');

    fireEvent.change(screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_NAME)), {
      target: { value: 'Αναλυτής' },
    });
    fireEvent.change(screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_DESCRIPTION)), {
      target: { value: 'Σύντομες απαντήσεις' },
    });
    fireEvent.change(screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_LANGUAGE_NOTES)), {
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
          contentHash: 'hash-el',
        },
      ],
    };
    const harness = installSettingsApi({ details });
    await openEditor('My analyst');

    expect((screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_NAME)) as HTMLInputElement).value).toBe(
      'Αναλυτής'
    );
    fireEvent.change(screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_NAME)), {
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

  it('blocks Save for a partial or over-long locale row', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');

    fireEvent.change(screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_DESCRIPTION)), {
      target: { value: 'Description without a name' },
    });
    save();
    expect(screen.getByText(TEXT.PERSONA_FIELD_NAME_REQUIRED)).toBeTruthy();
    expect(harness.api.updatePersona).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_NAME)), {
      target: { value: 'x'.repeat(41) },
    });
    save();
    expect(screen.getByText(TEXT.PERSONA_FIELD_NAME_TOO_LONG)).toBeTruthy();
    expect(harness.api.updatePersona).not.toHaveBeenCalled();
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

  it('lays out at 320 px without a fixed-width editor panel', async () => {
    installSettingsApi();
    const { container } = render(
      <div style={{ width: 320 }}>
        <PersonasTab enabled />
      </div>
    );
    await screen.findByRole('button', { name: 'Edit General assistant' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit My analyst' }));
    await screen.findByLabelText(TEXT.PERSONA_FIELD_NAME);

    const editor = container.querySelector('[data-capture="persona-editor"]') as HTMLElement;
    expect(editor).toBeTruthy();
    expect(editor.className).not.toMatch(/\bw-\[|\bmin-w-\[/);
    expect(screen.getByLabelText(greekLabel(TEXT.PERSONA_FIELD_NAME))).toBeTruthy();
    expect(container.querySelectorAll('[data-capture="persona-editor"] fieldset').length).toBeGreaterThan(1);
  });

  it('has no axe violations with the editor open', async () => {
    installSettingsApi();
    render(
      <main aria-label="Settings">
        <PersonasTab enabled />
      </main>
    );
    await screen.findByRole('button', { name: 'Edit General assistant' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit My analyst' }));
    await screen.findByLabelText(TEXT.PERSONA_FIELD_NAME);
    await expectNoViolations(document.body);
  });
});
