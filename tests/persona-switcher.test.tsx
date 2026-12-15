// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PersonaHeaderIdentity } from '@renderer/chat-react/PersonaHeaderIdentity';
import { PersonaPickerDialog } from '@renderer/chat-react/PersonaSwitcher';
import { TEXT } from '@shared/constants/text';
import type { PersonaView } from '@shared/types';
import { GENERAL, RESEARCH, FOCUS, MINE, makePersona } from './helpers/persona-harness';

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

afterEach(() => cleanup());

const LANG = makePersona({
  id: 'persona-lang',
  key: 'user-lang',
  scope: 'user',
  name: 'Polyglot',
  description: 'Speaks Greek',
  icon: 'bot',
  accent: 'success',
  responseLanguage: 'el',
  isDefault: false,
});

interface HarnessProps {
  personas?: PersonaView[];
  currentId?: string | null;
  pendingId?: string | null;
}

function Harness({ personas = [GENERAL, RESEARCH, FOCUS, MINE, LANG], currentId = GENERAL.id, pendingId = null }: HarnessProps) {
  return (
    <PersonaHeaderIdentity
      personas={personas}
      currentId={currentId}
      pendingId={pendingId}
      onSelect={vi.fn()}
      onSetDefault={vi.fn()}
      onManage={vi.fn()}
      onCreate={vi.fn()}
      onDuplicate={vi.fn()}
      size="sm"
    />
  );
}

async function openHarness(): Promise<HTMLElement> {
  render(<Harness />);
  const trigger = screen.getByRole('button', { name: /Persona: General assistant/ });
  fireEvent.click(trigger);
  await screen.findByRole('dialog');
  return trigger;
}

function search(value: string): void {
  fireEvent.change(screen.getByRole('textbox', { name: TEXT.PERSONA_SEARCH_LABEL }), { target: { value } });
}

describe('persona switcher', () => {
  it('matches name, description and reply language, names the query when empty, and Clear restores the list', async () => {
    await openHarness();
    expect(screen.getByRole('button', { name: 'Research — Built-in' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Search personas' }));

    search('Source');
    expect(screen.getByRole('button', { name: 'Research — Built-in' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Focus — Built-in' })).toBeNull();

    search('Ελλην');
    expect(screen.getByRole('button', { name: 'Polyglot — Yours' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Research — Built-in' })).toBeNull();

    search('zzz');
    expect(screen.getByText('No personas match “zzz”')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: TEXT.PERSONA_CLEAR_SEARCH })[0]);
    expect(screen.getByRole('button', { name: 'Research — Built-in' })).toBeTruthy();
  });

  it('supports keyboard focus movement and returns focus to the trigger on Escape', async () => {
    const trigger = await openHarness();
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Search personas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Search personas' }));
    const searchInput = screen.getByRole('textbox', { name: TEXT.PERSONA_SEARCH_LABEL });
    expect(document.activeElement).toBe(searchInput);

    fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
    await waitFor(() => expect(document.activeElement?.getAttribute('data-persona-row')).toBe('true'));
    fireEvent.keyDown(searchInput, { key: 'End' });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-persona-id')).toBe(RESEARCH.id)
    );

    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps the trigger readable and the picker inside the viewport at 320 px', async () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: /Persona: General assistant/ });
    expect(trigger.textContent).toContain('General assistant');
    expect(trigger.querySelector('bdi')?.className).toContain('max-w-40');
    expect(trigger.className).not.toContain('text-white');
    expect(trigger.className).not.toContain('bg-white');

    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.className).toContain('calc(100vw_-_2rem)');
    expect(dialog.className).toContain('max-h-[min(78vh,560px)]');
    expect(dialog.querySelector('.overflow-y-auto')).not.toBeNull();

    const scopeBadge = document.querySelector('[data-as="persona-scope-badge"]');
    expect(scopeBadge).not.toBeNull();
    expect(scopeBadge?.className).not.toContain('text-white');
  });

  it('renders scope badges and row descriptions from tokens, not hard-coded colours', async () => {
    await openHarness();
    const badges = document.querySelectorAll('[data-as="persona-scope-badge"]');
    expect(badges.length).toBeGreaterThan(0);
    for (const badge of badges) {
      expect(badge.textContent === TEXT.PERSONA_SCOPE_BUILTIN || badge.textContent === TEXT.PERSONA_SCOPE_USER).toBe(true);
    }
    expect(document.body.innerHTML).not.toContain('text-white');
    expect(document.body.innerHTML).not.toContain('bg-white');
  });

  it('opens the controlled dialog and selects a row for Inspector Change', async () => {
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <PersonaPickerDialog
        open={true}
        onOpenChange={onOpenChange}
        personas={[GENERAL, RESEARCH]}
        currentId={GENERAL.id}
        onSelect={onSelect}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Research — Built-in' }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: RESEARCH.id }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('does not expose per-row duplicate actions in the picker (duplicate lives in Manage personas)', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /Persona: General assistant/ }));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: /Duplicate/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Manage personas' })).toBeTruthy();
  });
});
