// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { PersonasTab } from '@renderer/settings-react/tabs/PersonasTab';
import { TEXT } from '@shared/constants/text';
import { GENERAL, MINE, PERSONA_ROWS, RESEARCH, installSettingsApi } from './helpers/persona-settings-harness';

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

async function renderList(): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('link', { name: 'Edit General assistant' });
}

async function chooseScope(label: string): Promise<void> {
  fireEvent.click(screen.getByRole('combobox', { name: TEXT.PERSONA_LIST_FILTER_SCOPE }));
  fireEvent.click(await screen.findByRole('option', { name: label }));
}

describe('Settings → Personas list', () => {
  it('renders persona cards with scope, status, default and imported badges', async () => {
    installSettingsApi();
    await renderList();

    expect(screen.getByRole('group', { name: TEXT.PERSONA_LIST_CAPTION })).toBeTruthy();
    expect(screen.getByText('General assistant')).toBeTruthy();
    expect(screen.getByText('My analyst')).toBeTruthy();
    expect(screen.getAllByText(TEXT.PERSONA_SCOPE_BUILTIN).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_SCOPE_USER).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_DEFAULT_BADGE).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_IMPORTED_BADGE).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_STATUS_PUBLISHED).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_READ_ONLY).length).toBeGreaterThan(0);
    const link = screen.getByRole('link', { name: 'Edit General assistant' });
    expect(link.getAttribute('href')).toBe(`#/settings/personas/${encodeURIComponent(GENERAL.id)}`);
  });

  it('searches name, description, reply language and tags, names the query and clears', async () => {
    installSettingsApi({
      personas: [
        ...PERSONA_ROWS,
        {
          ...GENERAL,
          id: 'persona-greek',
          key: 'user-greek',
          scope: 'user',
          name: 'Polyglot',
          description: 'Answers in Greek',
          responseLanguage: 'el',
          tags: [{ label: 'Language' }],
          isDefault: false,
        },
      ],
    });
    await renderList();
    const search = screen.getByLabelText(TEXT.PERSONA_SEARCH_LABEL);

    fireEvent.change(search, { target: { value: 'Source-first' } });
    expect(screen.queryByRole('link', { name: 'Edit General assistant' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Edit Research' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'Ελληνικά' } });
    expect(screen.queryByRole('link', { name: 'Edit Polyglot' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'Language' } });
    expect(screen.getByRole('link', { name: 'Edit Polyglot' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No personas match “zzz”')).toBeTruthy();
    const clear = screen.getAllByRole('button', { name: TEXT.PERSONA_CLEAR_SEARCH });
    fireEvent.click(clear[clear.length - 1]);
    expect(await screen.findByRole('link', { name: 'Edit General assistant' })).toBeTruthy();
  });

  it('filters by scope and tags', async () => {
    installSettingsApi({
      personas: [
        ...PERSONA_ROWS,
        { ...GENERAL, id: 'persona-tagged', key: 'user-tagged', scope: 'user', name: 'Tagged', tags: [{ label: 'Work' }], isDefault: false },
      ],
    });
    await renderList();

    await chooseScope(TEXT.PERSONA_SCOPE_USER);
    expect(screen.queryByRole('link', { name: 'Edit General assistant' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Edit My analyst' })).toBeTruthy();

    await chooseScope(TEXT.PERSONA_LIST_FILTER_ALL);
    expect(screen.getByRole('link', { name: 'Edit General assistant' })).toBeTruthy();

    const tag = screen.getByRole('button', { name: 'Work' });
    fireEvent.click(tag);
    expect(screen.queryByRole('link', { name: 'Edit General assistant' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Edit Tagged' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_LIST_CLEAR_FILTERS }));
    expect(screen.getByRole('link', { name: 'Edit General assistant' })).toBeTruthy();
  });

  it('shows the grid loading state with aria-busy', async () => {
    const harness = installSettingsApi();
    (harness.api.listPersonas as ReturnType<typeof vi.fn>).mockImplementation(
      () => new Promise(() => {})
    );
    render(<PersonasTab enabled />);
    await screen.findByText(TEXT.PERSONA_LOADING);
    const grid = screen.getByRole('group', { name: TEXT.PERSONA_LIST_CAPTION });
    expect(grid.getAttribute('aria-busy')).toBe('true');
  });

  it('recovers from a list error with Retry', async () => {
    const harness = installSettingsApi({ listError: new Error('offline') });
    render(<PersonasTab enabled />);
    await screen.findByText(TEXT.PERSONA_LOAD_FAILED);
    (harness.api.listPersonas as ReturnType<typeof vi.fn>).mockResolvedValue(PERSONA_ROWS);
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_RETRY }));
    expect(await screen.findByRole('link', { name: 'Edit General assistant' })).toBeTruthy();
  });

  it('sets the default, duplicates and deletes from card actions', async () => {
    const harness = installSettingsApi();
    await renderList();

    fireEvent.click(screen.getByRole('button', { name: 'Make Research the default' }));
    await waitFor(() =>
      expect(harness.api.setPersonaDefault).toHaveBeenCalledWith({ personaId: RESEARCH.id })
    );
    expect(await screen.findByText(TEXT.PERSONA_DEFAULT_SET)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Research' }));
    await waitFor(() =>
      expect(harness.api.duplicatePersona).toHaveBeenCalledWith(RESEARCH.id)
    );
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
    expect((document.querySelector('#persona-name') as HTMLInputElement).value).toBe('Research copy');

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_BACK }));
    await screen.findByRole('link', { name: 'Edit General assistant' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete My analyst' }));
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DELETE_CONFIRM }));
    await waitFor(() =>
      expect(harness.api.deletePersona).toHaveBeenCalledWith(MINE.id)
    );
    expect(await screen.findByText(TEXT.PERSONA_DELETED)).toBeTruthy();
  });

  it('opens the full-page create route for New persona', async () => {
    installSettingsApi();
    await renderList();

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_CREATE }));
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
    const name = document.querySelector('#persona-name') as HTMLInputElement;
    expect(name.value).toBe('');
    expect(screen.queryByRole('group', { name: TEXT.PERSONA_LIST_CAPTION })).toBeNull();
  });

  it('does not mount or read when the flag is off', async () => {
    const harness = installSettingsApi();
    const { container } = render(<PersonasTab enabled={false} />);
    expect(container.innerHTML).toBe('');
    expect(harness.api.listPersonas).not.toHaveBeenCalled();
  });

  it('keeps names as data, not translated keys', async () => {
    installSettingsApi();
    await renderList();
    expect(screen.queryByText('PERSONA_GENERAL')).toBeNull();
    expect(screen.getByText(GENERAL.name)).toBeTruthy();
  });

  it('has no axe violations with the card grid rendered', async () => {
    installSettingsApi();
    render(
      <main aria-label="Settings">
        <PersonasTab enabled />
      </main>
    );
    await screen.findByRole('link', { name: 'Edit General assistant' });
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
