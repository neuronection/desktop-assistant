// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessageBubble } from '@renderer/chat-react/MessageBubble';
import { NotificationService } from '@renderer/services/NotificationService';
import { TEXT } from '@shared/constants/text';
import type { ChatMessageView } from '@neuronection/assistant-ui/chat-core';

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
});

afterEach(() => {
  cleanup();
  NotificationService.setHandler(null);
  vi.restoreAllMocks();
});

function mockClipboard(): ReturnType<typeof vi.fn> {
  const writeToClipboard = vi.fn(async () => true);
  window.electronAPI = { writeToClipboard } as unknown as typeof window.electronAPI;
  return writeToClipboard;
}

function mockSelection(text: string): void {
  vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => text } as unknown as Selection);
}

const assistantMessage: ChatMessageView = {
  id: 'a1',
  role: 'assistant',
  content: 'Hello **world**',
  status: 'done',
  parentId: 'u1',
  createdAt: new Date(),
};

const userMessage: ChatMessageView = {
  id: 'u1',
  role: 'user',
  content: 'original question',
  status: 'done',
  createdAt: new Date(),
};

function openActionMenu(container: HTMLElement = document.body): HTMLElement {
  const scope = container === document.body ? screen : within(container);
  const trigger = scope.getByRole('button', { name: TEXT.CHAT_MESSAGE_ACTIONS });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return trigger;
}

describe('MessageBubble action menu', () => {
  it('moves assistant actions into one popup: Copy, Speak reply and Regenerate', async () => {
    const writeToClipboard = mockClipboard();
    const notices = vi.fn();
    NotificationService.setHandler(notices);
    const onRegenerate = vi.fn();
    const onSpeak = vi.fn();
    render(
      <MessageBubble
        message={assistantMessage}
        onRegenerate={onRegenerate}
        onSpeak={onSpeak}
        speechState="idle"
      />
    );

    expect(screen.queryByRole('button', { name: TEXT.CHAT_REGENERATE })).toBeNull();
    openActionMenu();
    expect(await screen.findByRole('menuitem', { name: TEXT.COPY_BUTTON })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.SPEECH_SPEAK_REPLY })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.CHAT_REGENERATE })).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitem', { name: TEXT.COPY_BUTTON }));
    await waitFor(() => expect(writeToClipboard).toHaveBeenCalledWith('Hello **world**'));
    expect(notices).toHaveBeenCalledWith(TEXT.VIEWER_COPIED, 'success');

    openActionMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: TEXT.SPEECH_SPEAK_REPLY }));
    expect(onSpeak).toHaveBeenCalledWith('Hello **world**');

    openActionMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: TEXT.CHAT_REGENERATE }));
    expect(onRegenerate).toHaveBeenCalledWith('u1');
  });

  it('marks Speak reply pending while speech is loading', async () => {
    mockClipboard();
    render(<MessageBubble message={assistantMessage} onSpeak={vi.fn()} speechState="loading" />);
    openActionMenu();
    const speak = await screen.findByRole('menuitem', { name: TEXT.SPEECH_SPEAK_REPLY });
    expect(speak.getAttribute('aria-disabled')).toBe('true');
    expect(speak.getAttribute('aria-busy')).toBe('true');
  });

  it('offers Copy and Edit for user messages and opens the inline editor', async () => {
    mockClipboard();
    const onEdit = vi.fn();
    render(<MessageBubble message={userMessage} onEdit={onEdit} />);

    openActionMenu();
    expect(await screen.findByRole('menuitem', { name: TEXT.COPY_BUTTON })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: TEXT.CHAT_EDIT_MESSAGE }));
    const editor = await screen.findByRole('textbox', { name: TEXT.CHAT_EDIT_MESSAGE });
    fireEvent.change(editor, { target: { value: 'edited question' } });
    fireEvent.click(screen.getByRole('button', { name: TEXT.CHAT_SAVE_RESEND }));
    await waitFor(() => expect(onEdit).toHaveBeenCalledWith('u1', 'edited question'));
  });

  it('opens the same actions on right-click and defers when text is selected', async () => {
    mockClipboard();
    const { container } = render(<MessageBubble message={assistantMessage} onRegenerate={vi.fn()} />);
    const bubble = container.querySelector('[data-as="chat-message-bubble"]') as HTMLElement;

    mockSelection('world');
    fireEvent.contextMenu(bubble, { clientX: 40, clientY: 50 });
    expect(screen.queryByRole('menu')).toBeNull();

    mockSelection('');
    fireEvent.contextMenu(bubble, { clientX: 40, clientY: 50 });
    expect(await screen.findByRole('menu')).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.COPY_BUTTON })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.CHAT_REGENERATE })).toBeTruthy();
  });
});
