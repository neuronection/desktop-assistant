// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { DesktopApp } from '@renderer/chat-react/DesktopApp';
import { TEXT } from '@shared/constants/text';
import type { TurnEvent } from '@shared/turns';
import type { TurnPersonaAttribution } from '@shared/schema/turnMetadata';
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
  window.history.replaceState({}, '', '/');
});

async function renderDesktop() {
  window.history.replaceState({}, '', '/?conversation=conv-1');
  const harness = installPersonaHarness();
  render(<DesktopApp />);
  await screen.findByRole('textbox');
  await waitFor(() => expect(screen.getByRole('button', { name: /Persona: General assistant/ })).toBeTruthy());
  return harness;
}

async function openPicker(name: RegExp = /Persona: General assistant/): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name }));
  await screen.findByRole('dialog');
}

function chooseRow(name: string): void {
  fireEvent.click(screen.getByRole('button', { name: `${name} — Built-in` }));
}

function sendDraft(text: string): void {
  const textarea = screen.getByRole('textbox');
  fireEvent.change(textarea, { target: { value: text } });
  fireEvent.keyDown(textarea, { key: 'Enter' });
}

function emitTurn(emit: (event: TurnEvent) => void, phase: TurnEvent['phase'], seq: number, extra: Partial<TurnEvent> = {}): void {
  act(() => {
    emit({
      tempMessageId: 'turn_1',
      conversationId: 'conv-1',
      model: 'test-model',
      seq,
      phase,
      ...extra,
    } as TurnEvent);
  });
}

const OLD_ATTRIBUTION: TurnPersonaAttribution = {
  personaId: 'persona-old',
  personaVersionId: 'version-old',
  personaLocale: 'en',
  personaName: 'Old coach',
  promptHash: 'a'.repeat(64),
  boundToolKeys: [],
  toolPolicyHash: 'b'.repeat(64),
};

describe('persona switch semantics', () => {
  it('keeps the active persona pending until the next send, preserves the transcript and draft, and Undo clears it', async () => {
    window.history.replaceState({}, '', '/?conversation=conv-1');
    const harness = installPersonaHarness({
      conversation: makeConversation({
        personaId: GENERAL.id,
        messages: [
          { id: 'u1', role: 'user', content: 'hello', conversationId: 'conv-1', createdAt: new Date() },
          {
            id: 'a1',
            role: 'assistant',
            content: 'Hello!',
            conversationId: 'conv-1',
            createdAt: new Date(),
            metadata: { outcome: 'ok', model: 'test-model', persona: OLD_ATTRIBUTION },
          },
        ],
      }),
    });
    render(<DesktopApp />);
    await screen.findByRole('textbox');
    await waitFor(() => expect(screen.getByRole('button', { name: /Persona: General assistant/ })).toBeTruthy());

    await waitFor(() => expect(screen.getByText('Hello!')).toBeTruthy());
    const transcriptBefore = screen.getByText('Hello!').outerHTML;
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'draft kept' } });

    expect(screen.getByLabelText(TEXT.PERSONA_TURN_CHIP.replace('{name}', 'Old coach'))).toBeTruthy();
    await openPicker();
    chooseRow('Research');

    expect(screen.getByText(/Research will reply from your next message/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Persona: General assistant.*Pending: Research/ })).toBeTruthy();
    expect(screen.getByText('Hello!').outerHTML).toBe(transcriptBefore);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('draft kept');
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_PENDING_UNDO }));
    expect(screen.queryByText(/Research will reply from your next message/)).toBeNull();
    expect(screen.getByRole('button', { name: /Persona: General assistant/ })).toBeTruthy();
  });

  it('commits the pending persona before the next turn and flips the trigger after send', async () => {
    const harness = await renderDesktop();
    await openPicker();
    chooseRow('Research');
    sendDraft('next question');

    await waitFor(() => expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-1', RESEARCH.id, null));
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    const pinOrder = (harness.api.setConversationPersonaId as unknown as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];
    const turnOrder = harness.startTurn.mock.invocationCallOrder[0];
    expect(pinOrder).toBeLessThan(turnOrder);
    await waitFor(() => expect(screen.getByRole('button', { name: /Persona: Research/ })).toBeTruthy());
    expect(screen.queryByText(/Research will reply from your next message/)).toBeNull();
  });

  it('queues a switch while streaming without aborting, and Stop and switch commits it', async () => {
    const harness = await renderDesktop();
    sendDraft('first question');
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    emitTurn(harness.emit, 'queued', 1);
    emitTurn(harness.emit, 'streaming', 2, { delta: 'partial' });

    await openPicker();
    chooseRow('Research');

    expect(harness.api.cancelTurn).not.toHaveBeenCalled();
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();
    expect(screen.getByText(/Research will reply from your next message/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Persona: General assistant.*Pending: Research/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_STOP_AND_SWITCH }));
    await waitFor(() => expect(harness.api.cancelTurn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-1', RESEARCH.id, null));
    await waitFor(() => expect(screen.getByRole('button', { name: /Persona: Research/ })).toBeTruthy());
  });

  it('blocks a switch while an approval is pending, then allows it after resolution', async () => {
    const harness = await renderDesktop();
    sendDraft('run a tool');
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    emitTurn(harness.emit, 'queued', 1);
    emitTurn(harness.emit, 'interrupt', 2, {
      interrupt: {
        requests: [
          {
            id: 'appr_0',
            toolName: 'web_fetch',
            args: { url: 'https://example.com' },
            summary: 'Fetched https://example.com',
            risk: 'read-only',
            allowedDecisions: ['approve', 'reject'],
          },
        ],
        deadline: Date.now() + 60_000,
      },
    } as Partial<TurnEvent>);

    await screen.findByRole('button', { name: /Allow once/ });
    await openPicker();
    chooseRow('Research');

    expect(screen.getByText(TEXT.PERSONA_SWITCH_BLOCKED_APPROVAL)).toBeTruthy();
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Allow once/ }));
    await openPicker();
    chooseRow('Research');
    expect(screen.getByText(/Research will reply from your next message/)).toBeTruthy();
  });

  it('blocks sending on a deleted pinned persona until another one is chosen', async () => {
    window.history.replaceState({}, '', '/?conversation=conv-1');
    const harness = installPersonaHarness({
      config: personaConfig(),
      bootstrap: {
        ...makeBootstrap({ personas: [GENERAL, RESEARCH] }),
        pinned: { personaId: 'persona-deleted', locale: null },
      },
      conversation: makeConversation({ personaId: 'persona-deleted' }),
    });
    render(<DesktopApp />);
    await screen.findByRole('textbox');
    await waitFor(() => expect(harness.api.getPersonaBootstrap).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Choose a persona/ })).toBeTruthy()
    );
    expect(screen.getAllByText(TEXT.PERSONA_SEND_BLOCKED_DELETED).length).toBeGreaterThan(0);

    sendDraft('hello?');
    await waitFor(() => expect(screen.getByText(TEXT.PERSONA_SEND_BLOCKED_DELETED)).toBeTruthy());
    expect(harness.startTurn).not.toHaveBeenCalled();

    await openPicker(/Choose a persona/);
    chooseRow('Research');
    sendDraft('hello?');
    await waitFor(() => expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-1', RESEARCH.id, null));
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
  });

  it('does not apply a pending switch on regenerate (the turn keeps its persona)', async () => {
    window.history.replaceState({}, '', '/?conversation=conv-1');
    const harness = installPersonaHarness({
      conversation: makeConversation({
        personaId: GENERAL.id,
        messages: [
          { id: 'u1', role: 'user', content: 'hello', conversationId: 'conv-1', createdAt: new Date() },
          {
            id: 'a1',
            role: 'assistant',
            content: 'Hello!',
            conversationId: 'conv-1',
            createdAt: new Date(),
            parentId: 'u1',
            metadata: { outcome: 'ok', model: 'test-model', persona: OLD_ATTRIBUTION },
          },
        ],
      }),
    });
    render(<DesktopApp />);
    await screen.findByRole('textbox');
    await openPicker();
    chooseRow('Research');

    fireEvent.click(screen.getByRole('button', { name: TEXT.CHAT_REGENERATE }));
    await waitFor(() => expect(harness.api.regenerateMessage).toHaveBeenCalled());
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();
    expect(screen.getByText(/Research will reply from your next message/)).toBeTruthy();
  });

  it('opens the picker from /persona without starting a turn', async () => {
    const harness = await renderDesktop();
    sendDraft('/persona');
    await screen.findByRole('dialog');
    expect(screen.getAllByText(TEXT.PERSONA_PANEL_TITLE).length).toBeGreaterThan(0);
    expect(harness.startTurn).not.toHaveBeenCalled();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('');
  });
});
