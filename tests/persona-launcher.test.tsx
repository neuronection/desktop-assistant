// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChatApp } from '@renderer/chat-react/ChatApp';
import { TEXT, interpolate } from '@shared/constants/text';
import {
  GENERAL,
  RESEARCH,
  installPersonaHarness,
  makeBootstrap,
  makeConversation,
  personaConfig,
} from './helpers/persona-harness';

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
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
});

async function renderLauncher() {
  window.history.replaceState({}, '', '/?conversation=conv-1');
  const harness = installPersonaHarness({
    config: personaConfig(),
    bootstrap: makeBootstrap({
      personas: [GENERAL, RESEARCH],
      pinned: { personaId: GENERAL.id, locale: null },
    }),
    conversation: makeConversation({ personaId: GENERAL.id }),
  });
  (window.electronAPI as unknown as { resizeWindow: ReturnType<typeof vi.fn> }).resizeWindow = vi.fn();
  render(<ChatApp onThemeChange={vi.fn()} />);
  await screen.findByRole('textbox');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Persona: General assistant/ })).toBeTruthy()
  );
  return harness;
}

function sendDraft(text: string): void {
  const textarea = screen.getByRole('textbox');
  fireEvent.change(textarea, { target: { value: text } });
  fireEvent.keyDown(textarea, { key: 'Enter' });
}

describe('launcher persona selector', () => {
  it('shows the persona button in the compact bottom toolbar, switches via the inline picker, and applies on send', async () => {
    const harness = await renderLauncher();
    const button = screen.getByRole('button', { name: /Persona: General assistant/ });
    expect(button.getAttribute('data-testid')).toBe('launcher-persona-button');

    fireEvent.click(button);
    const region = await screen.findByRole('region', { name: TEXT.PERSONA_PANEL_TITLE });
    expect(region).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: `${RESEARCH.name} — ${TEXT.PERSONA_SCOPE_BUILTIN}` })
    );

    expect(screen.queryByText(/Research will reply from your next message/)).toBeNull();
    expect(screen.queryByRole('region', { name: TEXT.PERSONA_PANEL_TITLE })).toBeNull();
    const pendingLabel = interpolate(TEXT.PERSONA_PENDING_TRIGGER, { name: RESEARCH.name });
    const pendingButton = screen.getByRole('button', { name: pendingLabel });
    expect(pendingButton).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(pendingButton));
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();

    sendDraft('hello');
    await waitFor(() =>
      expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith(expect.any(String), {
        personaId: RESEARCH.id,
        locale: null,
      })
    );
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: interpolate(TEXT.PERSONA_TRIGGER_NAME, { name: RESEARCH.name }),
        })
      ).toBeTruthy()
    );
  });

  it('opens the compact inline picker from /persona without a clipped modal', async () => {
    const harness = await renderLauncher();
    sendDraft('/persona');
    await screen.findByRole('region', { name: TEXT.PERSONA_PANEL_TITLE });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(harness.startTurn).not.toHaveBeenCalled();
  });

  it('closes the inline picker, hides the launcher and opens persona settings from Manage', async () => {
    const harness = await renderLauncher();
    fireEvent.click(screen.getByRole('button', { name: /Persona: General assistant/ }));
    const panel = await screen.findByRole('region', { name: TEXT.PERSONA_PANEL_TITLE });
    expect(panel.className).toContain('max-h-[460px]');
    expect(screen.queryByRole('button', { name: TEXT.PERSONA_CREATE })).toBeNull();
    expect(screen.queryByRole('button', { name: /Duplicate/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_MANAGE }));
    await waitFor(() =>
      expect(harness.api.onSettingsOpen).toHaveBeenCalledWith({ tab: 'personas' })
    );
    expect(screen.queryByRole('region', { name: TEXT.PERSONA_PANEL_TITLE })).toBeNull();
    expect(harness.api.hideWindow).toHaveBeenCalled();
  });
});
