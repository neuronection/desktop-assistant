// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DesktopApp } from '@renderer/chat-react/DesktopApp';
import type { PersonaView } from '@shared/types';
import {
  GENERAL,
  RESEARCH,
  makeBootstrap,
  makeConversation,
  personaConfig,
  installPersonaHarness,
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
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  window.history.replaceState({}, '', '/');
});

function goOffline(): void {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
}

async function renderDesktop(options: Parameters<typeof installPersonaHarness>[0] = {}) {
  window.history.replaceState({}, '', '/?conversation=conv-1');
  const harness = installPersonaHarness(options);
  render(<DesktopApp />);
  await screen.findByRole('textbox');
  await waitFor(() => expect(screen.getByRole('button', { name: /Persona: General assistant/ })).toBeTruthy());
  return harness;
}

async function chooseResearch(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: /Persona: General assistant/ }));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', { name: 'Research — Built-in' }));
}

function send(text: string): void {
  const textarea = screen.getByRole('textbox');
  fireEvent.change(textarea, { target: { value: text } });
  fireEvent.keyDown(textarea, { key: 'Enter' });
}

const SECRET_PROMPT = 'TOP-SECRET-PERSONA-PROMPT-TEXT';
const SECRET_PERSONA = { ...RESEARCH, promptTemplate: SECRET_PROMPT } as PersonaView;

describe('desktop personas offline', () => {
  it('switches locally while offline, never shows cached prompt text, and still sends', async () => {
    goOffline();
    const harness = await renderDesktop({
      config: personaConfig(),
      bootstrap: makeBootstrap({ personas: [GENERAL, SECRET_PERSONA] }),
      conversation: makeConversation({ personaId: GENERAL.id }),
    });

    await chooseResearch();
    expect(screen.getByRole('button', { name: /Persona: Research\. Change persona — Pending/ })).toBeTruthy();
    expect(screen.queryByText(/will reply from your next message/)).toBeNull();
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(SECRET_PROMPT);

    send('still local?');
    await waitFor(() => expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-1', { personaId: RESEARCH.id, locale: null }));
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
  });

  it('attempts the send offline and lets the provider error surface instead of gating on navigator state', async () => {
    goOffline();
    const harness = await renderDesktop({
      config: personaConfig(),
      startTurn: async () => {
        throw new Error('Provider is unreachable');
      },
    });

    await chooseResearch();
    send('hello');

    await waitFor(() => expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-1', { personaId: RESEARCH.id, locale: null }));
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    // The provider failure is surfaced by the existing turn path; being offline
    // alone never blocks the send.
    expect(navigator.onLine).toBe(false);
  });
});
