import type { JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { CircleAlert, Undo2 } from 'lucide-react';
import { TEXT, interpolate } from '@shared/constants/text';

export interface PersonaSwitchStripProps {
  /** The chosen persona waiting for the next message. */
  pendingName?: string | null;
  /** A turn is streaming: offer the explicit stop-and-switch path. */
  sending?: boolean;
  onUndo?: () => void;
  onStopAndSwitch?: () => void;
  /** A blocked/transient explanation (deleted pin, pending approval, failure). */
  notice?: string | null;
  onDismissNotice?: () => void;
  className?: string;
}

/**
 * The composer's suggestion strip. Exactly one `role=status` announces the
 * pending persona or the blocking explanation; nothing steals focus.
 */
export function PersonaSwitchStrip(props: PersonaSwitchStripProps): JSX.Element | null {
  if (props.pendingName) {
    return (
      <div
        role="status"
        data-as="persona-switch-strip"
        className={[
          'mb-1 flex items-center gap-2 rounded-md border border-[var(--as-border)] bg-[var(--as-secondary)] px-2 py-1 text-xs text-[var(--as-fg)]',
          props.className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <span className="min-w-0 flex-1">
          <bdi>{interpolate(TEXT.PERSONA_PENDING_STRIP, { name: props.pendingName })}</bdi>
        </span>
        {props.sending && props.onStopAndSwitch ? (
          <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={props.onStopAndSwitch}>
            {TEXT.PERSONA_STOP_AND_SWITCH}
          </Button>
        ) : null}
        {props.onUndo ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 gap-1 px-2 text-[11px]"
            onClick={props.onUndo}
          >
            <Undo2 className="size-3" aria-hidden />
            {TEXT.PERSONA_PENDING_UNDO}
          </Button>
        ) : null}
      </div>
    );
  }
  if (!props.notice) {
    return null;
  }
  return (
    <div
      role="status"
      data-as="persona-switch-strip"
      data-kind="notice"
      className={[
        'mb-1 flex items-center gap-2 rounded-md border border-[var(--as-warning)] bg-[color-mix(in_srgb,var(--as-warning)_12%,transparent)] px-2 py-1 text-xs text-[var(--as-fg)]',
        props.className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <CircleAlert className="size-3.5 shrink-0 text-[var(--as-warning)]" aria-hidden />
      <span className="min-w-0 flex-1">{props.notice}</span>
      {props.onDismissNotice ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-[11px]"
          onClick={props.onDismissNotice}
        >
          {TEXT.CLOSE_BUTTON}
        </Button>
      ) : null}
    </div>
  );
}
