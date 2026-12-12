// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
});

async function renderList(): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('button', { name: 'Edit General assistant' });
}

describe('Settings → Personas list', () => {
  it('renders built-in and personal rows with scope, status and default badges', async () => {
    installSettingsApi();
    await renderList();

    expect(screen.getByRole('table', { name: TEXT.PERSONA_LIST_CAPTION })).toBeTruthy();
    expect(screen.getByText('General assistant')).toBeTruthy();
    expect(screen.getByText('My analyst')).toBeTruthy();
    expect(screen.getAllByText(TEXT.PERSONA_SCOPE_BUILTIN).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_SCOPE_USER).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_DEFAULT_BADGE).length).toBeGreaterThan(0);
    expect(screen.getAllByText(TEXT.PERSONA_IMPORTED_BADGE).length).toBeGreaterThan(0);
  });

  it('searches name, description and reply language, names the query and clears', async () => {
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
          isDefault: false,
        },
      ],
    });
    await renderList();
    const search = screen.getByLabelText(TEXT.PERSONA_SEARCH_LABEL);

    fireEvent.change(search, { target: { value: 'Source-first' } });
    expect(screen.queryByRole('button', { name: 'Edit General assistant' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit Research' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'Ελληνικά' } });
    expect(screen.queryByRole('button', { name: 'Edit Polyglot' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No personas match “zzz”')).toBeTruthy();
    const clear = screen.getAllByRole('button', { name: TEXT.PERSONA_CLEAR_SEARCH });
    fireEvent.click(clear[clear.length - 1]);
    expect(await screen.findByRole('button', { name: 'Edit General assistant' })).toBeTruthy();
  });

  it('filters by scope and status', async () => {
    installSettingsApi();
    await renderList();

    fireEvent.change(screen.getByLabelText(TEXT.PERSONA_LIST_FILTER_SCOPE), {
      target: { value: 'user' },
    });
    expect(screen.queryByRole('button', { name: 'Edit General assistant' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit My analyst' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText(TEXT.PERSONA_LIST_FILTER_SCOPE), {
      target: { value: 'all' },
    });
    fireEvent.change(screen.getByLabelText(TEXT.PERSONA_LIST_FILTER_STATUS), {
      target: { value: 'archived' },
    });
    expect(screen.queryByRole('button', { name: 'Edit General assistant' })).toBeNull();
  });

  it('shows the table loading state', async () => {
    const harness = installSettingsApi();
    (harness.api.listPersonas as ReturnType<typeof vi.fn>).mockImplementation(
      () => new Promise(() => {})
    );
    render(<PersonasTab enabled />);
    await screen.findByText(TEXT.PERSONA_LOADING);
  });

  it('recovers from a list error with Retry', async () => {
    const harness = installSettingsApi({ listError: new Error('offline') });
    render(<PersonasTab enabled />);
    await screen.findByText(TEXT.PERSONA_LOAD_FAILED);
    (harness.api.listPersonas as ReturnType<typeof vi.fn>).mockResolvedValue(PERSONA_ROWS);
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_RETRY }));
    expect(await screen.findByRole('button', { name: 'Edit General assistant' })).toBeTruthy();
  });

  it('sets the default, duplicates and deletes from row actions', async () => {
    const harness = installSettingsApi();
    await renderList();

    fireEvent.click(screen.getByRole('button', { name: 'Make Research the default' }));
    await waitFor(() =>
      expect(harness.api.setPersonaDefault).toHaveBeenCalledWith(RESEARCH.id)
    );
    expect(await screen.findByText(TEXT.PERSONA_DEFAULT_SET)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Research' }));
    await waitFor(() =>
      expect(harness.api.duplicatePersona).toHaveBeenCalledWith(RESEARCH.id)
    );
    expect(await screen.findByLabelText(TEXT.PERSONA_FIELD_NAME)).toBeTruthy();
    expect((screen.getByLabelText(TEXT.PERSONA_FIELD_NAME) as HTMLInputElement).value).toBe(
      'Research copy'
    );

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_BACK }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete My analyst' }));
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DELETE_CONFIRM }));
    await waitFor(() =>
      expect(harness.api.deletePersona).toHaveBeenCalledWith(MINE.id)
    );
    expect(await screen.findByText(TEXT.PERSONA_DELETED)).toBeTruthy();
  });

  it('opens a blank editor for New persona', async () => {
    installSettingsApi();
    await renderList();

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_CREATE }));
    const name = await screen.findByLabelText(TEXT.PERSONA_FIELD_NAME);
    expect((name as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('table', { name: TEXT.PERSONA_LIST_CAPTION })).toBeNull();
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
});
