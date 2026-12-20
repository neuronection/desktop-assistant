// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SelectionContextMenu } from '@renderer/shared/SelectionContextMenu';
import { NotificationService } from '@renderer/services/NotificationService';
import { TEXT } from '@shared/constants/text';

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
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
});

afterEach(() => {
  cleanup();
  NotificationService.setHandler(null);
  vi.restoreAllMocks();
});

function mockSelection(text: string): void {
  vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => text } as unknown as Selection);
}

function setupApi() {
  const writeToClipboard = vi.fn(async () => true);
  const translateText = vi.fn(async () => ({
    text: 'Γεια σου κόσμε',
    engine: 'deepl',
    target: 'el',
  }));
  const speakText = vi.fn(async () => ({ status: 'started' }));
  const showContextMenu = vi.fn(async () => {});
  window.electronAPI = {
    writeToClipboard,
    translateText,
    speakText,
    showContextMenu,
  } as unknown as typeof window.electronAPI;
  return { writeToClipboard, translateText, speakText, showContextMenu };
}

describe('SelectionContextMenu', () => {
  it('offers copy, translate, insert and speak on a selected-text context menu', async () => {
    const api = setupApi();
    const notices = vi.fn();
    NotificationService.setHandler(notices);
    mockSelection('  Hello world  ');
    const onInsertText = vi.fn();
    render(<SelectionContextMenu translationTarget="el" onInsertText={onInsertText} />);

    fireEvent.contextMenu(document.body, { clientX: 120, clientY: 80 });
    expect(await screen.findByRole('menu')).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.COPY_BUTTON })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.VIEWER_TRANSLATE })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.VIEWER_INSERT })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.SPEECH_SPEAK_SELECTION })).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitem', { name: TEXT.COPY_BUTTON }));
    await waitFor(() => expect(api.writeToClipboard).toHaveBeenCalledWith('Hello world'));
    expect(notices).toHaveBeenCalledWith(TEXT.VIEWER_COPIED, 'success');

    fireEvent.contextMenu(document.body, { clientX: 120, clientY: 80 });
    fireEvent.click(await screen.findByRole('menuitem', { name: TEXT.VIEWER_INSERT }));
    expect(onInsertText).toHaveBeenCalledWith('Hello world');

    fireEvent.contextMenu(document.body, { clientX: 120, clientY: 80 });
    fireEvent.click(await screen.findByRole('menuitem', { name: TEXT.SPEECH_SPEAK_SELECTION }));
    await waitFor(() => expect(api.speakText).toHaveBeenCalledWith({ text: 'Hello world', source: 'selection' }));
  });

  it('translates the selected text into a copyable result panel', async () => {
    const api = setupApi();
    mockSelection('Hello world');
    render(<SelectionContextMenu translationTarget="el" />);

    fireEvent.contextMenu(document.body, { clientX: 120, clientY: 80 });
    fireEvent.click(await screen.findByRole('menuitem', { name: TEXT.VIEWER_TRANSLATE }));
    await waitFor(() => expect(api.translateText).toHaveBeenCalledWith({ text: 'Hello world', target: 'el' }));
    const panel = await screen.findByRole('dialog', { name: TEXT.TRANSLATION_TITLE });
    expect(panel.textContent).toContain('Γεια σου κόσμε');
    expect(panel.textContent).toContain('deepl');

    fireEvent.click(screen.getByRole('button', { name: TEXT.COPY_BUTTON }));
    await waitFor(() => expect(api.writeToClipboard).toHaveBeenCalledWith('Γεια σου κόσμε'));

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: TEXT.TRANSLATION_TITLE })).toBeNull();
  });

  it('falls back to English as the translation target when none is configured', async () => {
    const api = setupApi();
    mockSelection('Γεια σου');
    render(<SelectionContextMenu translationTarget={null} />);

    fireEvent.contextMenu(document.body, { clientX: 40, clientY: 40 });
    fireEvent.click(await screen.findByRole('menuitem', { name: TEXT.VIEWER_TRANSLATE }));
    await waitFor(() => expect(api.translateText).toHaveBeenCalledWith({ text: 'Γεια σου', target: 'en' }));
  });

  it('uses the native edit menu for editable fields and ignores empty selections', async () => {
    const api = setupApi();
    mockSelection('');
    render(
      <>
        <SelectionContextMenu />
        <input aria-label="Field" />
      </>
    );
    fireEvent.contextMenu(document.body, { clientX: 10, clientY: 10 });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(api.showContextMenu).not.toHaveBeenCalled();

    fireEvent.contextMenu(screen.getByLabelText('Field'));
    expect(api.showContextMenu).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
