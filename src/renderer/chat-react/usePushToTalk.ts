import { useLayoutEffect, useRef } from 'react';

export const PUSH_TO_TALK_ARM_MS = 200;

function isPushToTalkKey(event: { key: string }): boolean {
  return event.key === 'Alt';
}

export interface UsePushToTalkOptions {
  enabled: boolean;
  onStart: () => Promise<unknown> | unknown;
  onStop: () => void;
  armDelayMs?: number;
}

export function usePushToTalk({
  enabled,
  onStart,
  onStop,
  armDelayMs = PUSH_TO_TALK_ARM_MS,
}: UsePushToTalkOptions): void {
  const onStartRef = useRef(onStart);
  const onStopRef = useRef(onStop);
  onStartRef.current = onStart;
  onStopRef.current = onStop;

  const altHeldRef = useRef(false);
  const activeRef = useRef(false);
  const armTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const clearArm = (): void => {
      if (armTimerRef.current !== null) {
        window.clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
    };

    const stop = (): void => {
      clearArm();
      if (activeRef.current) {
        activeRef.current = false;
        onStopRef.current();
      }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (isPushToTalkKey(event)) {
        if (event.repeat || altHeldRef.current) {
          return;
        }
        altHeldRef.current = true;
        clearArm();
        armTimerRef.current = window.setTimeout(() => {
          armTimerRef.current = null;
          if (altHeldRef.current && !activeRef.current) {
            activeRef.current = true;
            void onStartRef.current();
          }
        }, armDelayMs);
        return;
      }
      if (altHeldRef.current) {
        stop();
      }
    };

    const onKeyUp = (event: KeyboardEvent): void => {
      if (!isPushToTalkKey(event)) {
        return;
      }
      altHeldRef.current = false;
      stop();
    };

    const onBlur = (): void => {
      altHeldRef.current = false;
      stop();
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      clearArm();
      stop();
      altHeldRef.current = false;
    };
  }, [enabled, armDelayMs]);
}
