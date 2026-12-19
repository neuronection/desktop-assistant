import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@neuronection/assistant-ui/button';
import { ContextMenu, type ContextMenuEntry } from '@neuronection/assistant-ui/context-menu';
import { Copy, Languages, TextCursorInput, Volume2, X } from 'lucide-react';
import { NotificationService } from '@renderer/services/NotificationService';
import { TEXT, interpolate } from '@shared/constants/text';

export interface SelectionContextMenuProps {
  translationTarget?: string | null;
  onInsertText?: (text: string) => void;
}

interface MenuState {
  x: number;
  y: number;
  text: string;
}

interface TranslationState {
  x: number;
  y: number;
  sourceText: string;
  loading: boolean;
  result?: { text: string; engine: string; target: string };
  error?: string;
}

function clampPosition(x: number, y: number): { x: number; y: number } {
  const width = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const height = typeof window !== 'undefined' ? window.innerHeight : 768;
  return {
    x: Math.max(8, Math.min(x, Math.max(8, width - 336))),
    y: Math.max(8, Math.min(y, Math.max(8, height - 180))),
  };
}

export function SelectionContextMenu({
  translationTarget,
  onInsertText,
}: SelectionContextMenuProps): JSX.Element {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [translation, setTranslation] = useState<TranslationState | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const insertRef = useRef(onInsertText);
  insertRef.current = onInsertText;

  useEffect(() => {
    const handler = (event: MouseEvent): void => {
      if (event.defaultPrevented) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const editable = target?.closest('input, textarea, [contenteditable="true"]');
      if (editable) {
        event.preventDefault();
        if (typeof window.electronAPI?.showContextMenu === 'function') {
          void window.electronAPI.showContextMenu();
        }
        return;
      }
      const text = window.getSelection?.()?.toString().trim() ?? '';
      if (text.length === 0) {
        return;
      }
      event.preventDefault();
      setTranslation(null);
      setMenu({ x: event.clientX, y: event.clientY, text });
    };
    document.addEventListener('contextmenu', handler);
    return () => document.removeEventListener('contextmenu', handler);
  }, []);

  useEffect(() => {
    if (!translation) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent): void => {
      const panel = panelRef.current;
      if (panel && event.target instanceof Node && panel.contains(event.target)) {
        return;
      }
      setTranslation(null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setTranslation(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [translation]);

  const copyText = useCallback(async (text: string): Promise<void> => {
    try {
      if (typeof window.electronAPI?.writeToClipboard === 'function') {
        const ok = await window.electronAPI.writeToClipboard(text);
        if (!ok) {
          throw new Error(TEXT.VIEWER_ACTION_FAILED);
        }
      } else {
        await navigator.clipboard.writeText(text);
      }
      NotificationService.showSuccess(TEXT.VIEWER_COPIED);
    } catch (error) {
      NotificationService.showError(error instanceof Error && error.message ? error.message : TEXT.VIEWER_ACTION_FAILED);
    }
  }, []);

  const speakSelection = useCallback(async (text: string): Promise<void> => {
    try {
      await window.electronAPI.speakText({ text, source: 'selection' });
    } catch (error) {
      NotificationService.showError(error instanceof Error && error.message ? error.message : TEXT.VIEWER_ACTION_FAILED);
    }
  }, []);

  const translateSelection = useCallback(
    async (state: MenuState): Promise<void> => {
      const position = clampPosition(state.x, state.y);
      setMenu(null);
      setTranslation({ ...position, sourceText: state.text, loading: true });
      const target = translationTarget ?? 'en';
      try {
        const result = await window.electronAPI.translateText({ text: state.text, target });
        setTranslation((current) =>
          current && current.sourceText === state.text
            ? { ...current, loading: false, result }
            : current
        );
      } catch (error) {
        const message = error instanceof Error && error.message ? error.message : TEXT.VIEWER_ACTION_FAILED;
        setTranslation((current) =>
          current && current.sourceText === state.text
            ? { ...current, loading: false, error: message }
            : current
        );
      }
    },
    [translationTarget]
  );

  const items: ContextMenuEntry[] = [];
  if (menu) {
    items.push(
      {
        key: 'copy',
        label: TEXT.COPY_BUTTON,
        icon: Copy,
        onSelect: () => {
          const text = menu.text;
          setMenu(null);
          void copyText(text);
        },
      },
      {
        key: 'translate',
        label: TEXT.VIEWER_TRANSLATE,
        icon: Languages,
        onSelect: () => {
          void translateSelection(menu);
        },
      },
      { key: 'separator-1', separator: true }
    );
    if (insertRef.current) {
      items.push({
        key: 'insert',
        label: TEXT.VIEWER_INSERT,
        icon: TextCursorInput,
        onSelect: () => {
          const text = menu.text;
          setMenu(null);
          insertRef.current?.(text);
        },
      });
    }
    items.push({
      key: 'speak',
      label: TEXT.SPEECH_SPEAK_SELECTION,
      icon: Volume2,
      onSelect: () => {
        const text = menu.text;
        setMenu(null);
        void speakSelection(text);
      },
    });
  }

  return (
    <>
      <ContextMenu x={menu?.x ?? 0} y={menu?.y ?? 0} items={items} onClose={() => setMenu(null)} />
      {translation &&
        createPortal(
          <div
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-label={TEXT.TRANSLATION_TITLE}
            data-as="selection-translation"
            data-no-drag
            className="fixed z-[var(--as-z-popover)] w-80 max-w-[calc(100vw-1rem)] rounded-xl border border-[var(--as-border)] bg-[var(--as-surface-raised)] p-3 text-[var(--as-fg)] shadow-[var(--as-shadow-3)] outline-none"
            style={{ left: translation.x, top: translation.y }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">{TEXT.TRANSLATION_TITLE}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                title={TEXT.CLOSE_BUTTON}
                aria-label={TEXT.CLOSE_BUTTON}
                onClick={() => setTranslation(null)}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </Button>
            </div>
            {translation.loading ? (
              <p role="status" className="mt-2 text-xs text-[var(--as-muted-fg)]">
                {TEXT.HUB_BUSY_TRANSLATING}
              </p>
            ) : translation.error ? (
              <p role="alert" className="mt-2 text-xs text-[var(--as-danger)]">
                {interpolate(TEXT.HUB_RESULT_TRANSLATION_FAILED, { error: translation.error })}
              </p>
            ) : translation.result ? (
              <>
                <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-sm select-text">
                  {translation.result.text}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="truncate text-[10px] text-[var(--as-muted-fg)]">
                    {translation.result.engine} · {translation.result.target}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 px-2 text-[11px]"
                    onClick={() => void copyText(translation.result?.text ?? '')}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                    {TEXT.COPY_BUTTON}
                  </Button>
                </div>
              </>
            ) : null}
          </div>,
          document.body
        )}
    </>
  );
}
