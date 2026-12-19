// @vitest-environment jsdom
import { useEffect, type JSX } from 'react';
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { DesktopApp } from '@renderer/chat-react/DesktopApp';
import { useChatSession } from '@renderer/chat-react/useChatSession';
import { PERSONA_ICON_COMPONENTS, toPersonaItem } from '@renderer/chat-react/PersonaSwitcher';
import { PERSONA_ACCENTS, PERSONA_ICONS } from '@renderer/settings-react/personas/persona-options';
import { modelSelectionKey } from '@shared/ai/tasks';
import { TEXT } from '@shared/constants/text';
import { PERSONA_ACCENT_TOKENS, PERSONA_ICON_TOKENS } from '@shared/personas';
import { BUILTIN_PERSONAS } from '@main/ai/personas/seed';
import type { TurnEvent } from '@shared/turns';
import type { TurnPersonaAttribution } from '@shared/schema/turnMetadata';
import {
  GENERAL,
  RESEARCH,
  makeBootstrap,
  makeConversation,
  makePersona,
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

async function openPicker(name: RegExp | string = /Persona: General assistant/): Promise<void> {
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

function SessionProbe({
  onSession,
  onSessionChanged,
}: {
  onSession: (session: ReturnType<typeof useChatSession>) => void;
  onSessionChanged?: () => void;
}): JSX.Element {
  const session = useChatSession({ onSessionChanged });
  useEffect(() => {
    onSession(session);
  }, [onSession, session]);
  return null;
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

function pendingName(name: string): string {
  return TEXT.PERSONA_PENDING_TRIGGER.replace('{name}', name);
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
  it('keeps the active persona pending until the next send, preserves the transcript and draft, and re-selecting the current clears it', async () => {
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

    expect(screen.queryByText(/will reply from your next message/)).toBeNull();
    expect(screen.getByRole('button', { name: pendingName('Research') })).toBeTruthy();
    expect(screen.getByText('Hello!').outerHTML).toBe(transcriptBefore);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('draft kept');
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();

    await openPicker(pendingName('Research'));
    chooseRow('General assistant');
    expect(screen.getByRole('button', { name: /Persona: General assistant\. Change persona/ })).toBeTruthy();
  });

  it('commits the pending persona before the next turn and flips the trigger after send', async () => {
    const harness = await renderDesktop();
    await openPicker();
    chooseRow('Research');
    sendDraft('next question');

    await waitFor(() => expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-1', { personaId: RESEARCH.id, locale: null }));
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    const pinOrder = (harness.api.setConversationPersonaId as unknown as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];
    const turnOrder = harness.startTurn.mock.invocationCallOrder[0];
    expect(pinOrder).toBeLessThan(turnOrder);
    await waitFor(() => expect(screen.getByRole('button', { name: /Persona: Research\. Change persona/ })).toBeTruthy());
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
    expect(screen.queryByText(/will reply from your next message/)).toBeNull();
    expect(screen.getByRole('button', { name: pendingName('Research') })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_STOP_AND_SWITCH }));
    await waitFor(() => expect(harness.api.cancelTurn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-1', { personaId: RESEARCH.id, locale: null }));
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
    expect(screen.getByRole('button', { name: pendingName('Research') })).toBeTruthy();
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
    await waitFor(() => expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-1', { personaId: RESEARCH.id, locale: null }));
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
    await screen.findByRole('button', { name: /Persona: General assistant/ });
    await openPicker();
    chooseRow('Research');

    const assistantMessage = screen.getByText('Hello!').closest('[data-as="chat-message"]') as HTMLElement;
    fireEvent.pointerDown(within(assistantMessage).getByRole('button', { name: TEXT.CHAT_MESSAGE_ACTIONS }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: TEXT.CHAT_REGENERATE }));
    await waitFor(() => expect(harness.api.regenerateMessage).toHaveBeenCalled());
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: pendingName('Research') })).toBeTruthy();
  });

  it('opens the picker from /persona without starting a turn', async () => {
    const harness = await renderDesktop();
    sendDraft('/persona');
    await screen.findByRole('dialog');
    expect(screen.getAllByText(TEXT.PERSONA_PANEL_TITLE).length).toBeGreaterThan(0);
    expect(harness.startTurn).not.toHaveBeenCalled();
    expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
  });

  it('ignores an unrelated persona deletion without showing the unavailable notice', async () => {
    const OTHER = makePersona({
      id: 'persona-other',
      key: 'user-other',
      scope: 'user',
      name: 'Other persona',
      isDefault: false,
    });
    window.history.replaceState({}, '', '/?conversation=conv-1');
    const harness = installPersonaHarness({
      config: personaConfig(),
      bootstrap: makeBootstrap({
        personas: [GENERAL, RESEARCH, OTHER],
        pinned: { personaId: GENERAL.id, locale: null },
      }),
      conversation: makeConversation({ personaId: GENERAL.id }),
    });
    render(<DesktopApp />);
    await screen.findByRole('textbox');
    await waitFor(() => expect(screen.getByRole('button', { name: /Persona: General assistant/ })).toBeTruthy());
    await openPicker();
    chooseRow('Research');
    expect(screen.getByRole('button', { name: pendingName('Research') })).toBeTruthy();

    harness.setBootstrap(
      makeBootstrap({
        personas: [GENERAL, RESEARCH],
        pinned: { personaId: GENERAL.id, locale: null },
      })
    );
    act(() => harness.emitPersonaDeleted(OTHER.id));

    await waitFor(() => expect(harness.api.getPersonaBootstrap).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: pendingName('Research') })).toBeTruthy();
    expect(screen.queryByText(TEXT.PERSONA_PERSONA_UNAVAILABLE)).toBeNull();
  });

  it('clears a pending switch and refreshes when the persona is deleted in another window', async () => {
    window.history.replaceState({}, '', '/?conversation=conv-1');
    const harness = installPersonaHarness({
      config: personaConfig(),
      bootstrap: makeBootstrap({ personas: [GENERAL, RESEARCH], pinned: { personaId: GENERAL.id, locale: null } }),
      conversation: makeConversation({ personaId: GENERAL.id }),
    });
    render(<DesktopApp />);
    await screen.findByRole('textbox');
    await waitFor(() => expect(screen.getByRole('button', { name: /Persona: General assistant/ })).toBeTruthy());
    await openPicker();
    chooseRow('Research');
    expect(screen.getByRole('button', { name: pendingName('Research') })).toBeTruthy();

    harness.setBootstrap(makeBootstrap({ personas: [GENERAL], pinned: { personaId: GENERAL.id, locale: null } }));
    act(() => harness.emitPersonaDeleted(RESEARCH.id));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Persona: General assistant/ })).toBeTruthy()
    );
    expect(screen.queryByRole('button', { name: pendingName('Research') })).toBeNull();
    expect(await screen.findByText(TEXT.PERSONA_PERSONA_UNAVAILABLE)).toBeTruthy();
  });

});

describe('persona temp-conversation commit and pending-state scoping', () => {
  async function renderSession(options: Parameters<typeof installPersonaHarness>[0] = {}) {
    const harness = installPersonaHarness({
      config: personaConfig(),
      bootstrap: makeBootstrap(),
      conversation: makeConversation(),
      ...options,
    });
    const onSessionChanged = vi.fn();
    let session: ReturnType<typeof useChatSession> | null = null;
    render(
      <SessionProbe
        onSession={(next) => {
          session = next;
        }}
        onSessionChanged={onSessionChanged}
      />
    );
    await waitFor(() => expect(session).not.toBeNull());
    await waitFor(() => expect(session!.personaBootstrap?.enabled).toBe(true));
    await waitFor(() => expect(session!.activeId?.startsWith('temp-')).toBe(true));
    return { harness, session: () => session!, onSessionChanged };
  }

  it('commits a pending persona on a new temp chat, carries metadata and updates the active state', async () => {
    const { harness, session, onSessionChanged } = await renderSession();
    await act(async () => {
      await session().setConversationModel(modelSelectionKey('p1', 'test-model'));
    });
    const tempId = session().activeId!;
    expect(tempId.startsWith('temp-')).toBe(true);

    act(() => {
      session().switchPersona(RESEARCH);
    });
    await waitFor(() => expect(session().personaPendingId).toBe(RESEARCH.id));

    await act(async () => {
      await session().submit('hello from temp');
    });

    await waitFor(() => expect(harness.api.createConversation).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(harness.api.setConversationPersonaId).toHaveBeenCalledWith('conv-created-1', {
        personaId: RESEARCH.id,
        locale: null,
      })
    );
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(session().activeId).toBe('conv-created-1'));
    expect(harness.api.setConversationMetadata).toHaveBeenCalledWith(
      'conv-created-1',
      expect.objectContaining({ modelId: 'test-model', modelProviderId: 'p1' })
    );
    const created = await harness.api.getConversationById('conv-created-1');
    expect(created).toMatchObject({
      id: 'conv-created-1',
      personaId: RESEARCH.id,
      metadata: expect.objectContaining({ modelId: 'test-model', modelProviderId: 'p1' }),
    });
    expect(harness.startTurn.mock.calls[0][0]).toMatchObject({
      conversationId: 'conv-created-1',
      content: 'hello from temp',
      modelId: 'test-model',
      providerId: 'p1',
    });
    expect(onSessionChanged).toHaveBeenCalled();
    expect(session().personaPendingId).toBeNull();
  });

  it('removes the created conversation when the pin commit fails and keeps the temp conversation active', async () => {
    const { harness, session } = await renderSession();
    (harness.api.setConversationPersonaId as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      error: 'persona_unavailable',
    });
    await act(async () => {
      await session().setConversationModel(modelSelectionKey('p1', 'test-model'));
    });
    const tempId = session().activeId!;

    act(() => {
      session().switchPersona(RESEARCH);
    });
    await waitFor(() => expect(session().personaPendingId).toBe(RESEARCH.id));
    await act(async () => {
      await session().submit('should not send');
    });

    await waitFor(() => expect(harness.api.deleteConversation).toHaveBeenCalledWith('conv-created-1'));
    expect(harness.startTurn).not.toHaveBeenCalled();
    expect(session().activeId).toBe(tempId);
    expect(session().personaNotice).toBe(TEXT.PERSONA_PERSONA_UNAVAILABLE);
    const all = await harness.api.getAllConversations();
    expect(all.some((conversation) => conversation.id === 'conv-created-1')).toBe(false);
  });

  it('clears a pending persona when switching to another conversation and uses that conversation default', async () => {
    const conversationB = makeConversation({
      id: 'conv-b',
      title: 'Conversation B',
      personaId: null,
      messages: [],
    });
    const { harness, session } = await renderSession({
      conversation: makeConversation({ id: 'conv-1', personaId: GENERAL.id }),
      extraConversations: [conversationB],
    });
    await act(async () => {
      await session().selectSession('conv-1');
    });
    await waitFor(() => expect(session().activeId).toBe('conv-1'));
    await waitFor(() => expect(session().personaBootstrap?.enabled).toBe(true));

    act(() => {
      session().switchPersona(RESEARCH);
    });
    await waitFor(() => expect(session().personaPendingId).toBe(RESEARCH.id));

    await act(async () => {
      await session().selectSession('conv-b');
    });
    await waitFor(() => expect(session().activeId).toBe('conv-b'));
    expect(session().personaPendingId).toBeNull();
    expect(session().personaNotice).toBeNull();

    await act(async () => {
      await session().submit('hello b');
    });
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();
    expect(harness.startTurn.mock.calls[0][0]).toMatchObject({
      conversationId: 'conv-b',
      content: 'hello b',
    });
  });

  it('clears a pending persona when starting a new conversation', async () => {
    const { harness, session } = await renderSession({
      conversation: makeConversation({ id: 'conv-1', personaId: GENERAL.id }),
    });
    await act(async () => {
      await session().selectSession('conv-1');
    });
    await waitFor(() => expect(session().activeId).toBe('conv-1'));
    await waitFor(() => expect(session().personaBootstrap?.enabled).toBe(true));

    act(() => {
      session().switchPersona(RESEARCH);
    });
    await waitFor(() => expect(session().personaPendingId).toBe(RESEARCH.id));

    await act(async () => {
      await session().newConversation();
    });
    await waitFor(() => expect(session().activeId?.startsWith('temp-')).toBe(true));
    expect(session().personaPendingId).toBeNull();
    expect(session().personaNotice).toBeNull();

    await act(async () => {
      await session().submit('hello new');
    });
    await waitFor(() => expect(harness.startTurn).toHaveBeenCalledTimes(1));
    expect(harness.api.setConversationPersonaId).not.toHaveBeenCalled();
    expect(harness.startTurn.mock.calls[0][0]).toMatchObject({ content: 'hello new' });
    expect(String((harness.startTurn.mock.calls[0][0] as { conversationId: string }).conversationId)).toMatch(/^temp-/);
  });
});

describe('persona icon and accent vocabulary', () => {
  it('renders every seeded built-in with its own contract icon and accent', () => {
    for (const seed of BUILTIN_PERSONAS) {
      expect(PERSONA_ICON_TOKENS).toContain(seed.icon);
      expect(PERSONA_ACCENT_TOKENS).toContain(seed.accent);
      const item = toPersonaItem(
        makePersona({
          id: `persona-${seed.seedKey}`,
          key: seed.key,
          name: seed.name,
          icon: seed.icon,
          accent: seed.accent,
        })
      );
      expect(item.icon).toBe(
        PERSONA_ICON_COMPONENTS[seed.icon as keyof typeof PERSONA_ICON_COMPONENTS]
      );
      expect(item.accent).toBe(seed.accent);
    }
  });

  it('offers the full contract vocabulary in both the switcher and the editor', () => {
    for (const token of PERSONA_ICON_TOKENS) {
      expect(PERSONA_ICON_COMPONENTS[token]).toBeDefined();
      expect(PERSONA_ICONS[token]).toBeDefined();
    }
    expect([...PERSONA_ACCENTS]).toEqual([...PERSONA_ACCENT_TOKENS]);
  });
});
