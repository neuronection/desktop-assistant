import type { JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { CircleAlert } from 'lucide-react';
import { TEXT } from '@shared/constants/text';

export interface PersonaSwitchStripProps {
  /**
   * Kept for call-site compatibility; the pending identity lives on the
   * trigger/badge and the picker row now, so no pending message is rendered.
   */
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
 * Composer notices for actionable persona problems only. Pending persona
 * identity is rendered by the trigger badge, not duplicated here; a running
 * turn may still offer the explicit stop-and-switch action.
 */
export function PersonaSwitchStrip(props: PersonaSwitchStripProps): JSX.Element | null {
  const notice = props.notice?.trim();
  if (notice) {
    return (
      <div
        role="alert"
        data-as="persona-switch-strip"
        data-kind="notice"
        className={[
          'mb-1 flex min-w-0 items-center gap-2 rounded-md border border-[var(--as-warning)] bg-[color-mix(in_srgb,var(--as-warning)_12%,transparent)] px-2 py-1 text-xs text-[var(--as-fg)]',
          props.className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <CircleAlert className="size-3.5 shrink-0 text-[var(--as-warning)]" aria-hidden />
        <span className="min-w-0 flex-1">
          <bdi>{notice}</bdi>
        </span>
        {props.onDismissNotice ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[11px] max-sm:min-h-11"
            onClick={props.onDismissNotice}
          >
            {TEXT.CLOSE_BUTTON}
          </Button>
        ) : null}
      </div>
    );
  }
  if (props.pendingName && props.sending && props.onStopAndSwitch) {
    return (
      <div
        data-as="persona-switch-action"
        className={['mb-1 flex justify-end', props.className].filter(Boolean).join(' ')}
      >
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-[11px] max-sm:min-h-11"
          onClick={props.onStopAndSwitch}
        >
          {TEXT.PERSONA_STOP_AND_SWITCH}
        </Button>
      </div>
    );
  }
  return null;
}
