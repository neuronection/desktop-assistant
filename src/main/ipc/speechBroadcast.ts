import type { SpeechSnapshot } from '@shared/speech';
import { roleForWebContents } from '@main/security/windowRoles';

export interface SpeechWindowLike {
  isDestroyed(): boolean;
  webContents: {
    id?: number;
    send(channel: string, payload?: unknown): void;
    getURL?(): string;
  };
}

/**
 * `speech:state` reaches EVERY window — including a hidden overlay (plan 58
 * §4.6 reachability): a hidden renderer still owns its audio element, so
 * visibility can never gate the broadcast.
 */
export function broadcastSpeechState(targets: readonly SpeechWindowLike[], snapshot: SpeechSnapshot): void {
  for (const target of targets) {
    if (!target.isDestroyed()) {
      target.webContents.send('speech:state', snapshot);
    }
  }
}

export function speechOverlays(
  targets: readonly SpeechWindowLike[],
  isOverlay: (webContentsId: number | undefined) => boolean = (id) => roleForWebContents(id) === 'overlay'
): SpeechWindowLike[] {
  return targets.filter((target) => !target.isDestroyed() && isOverlay(target.webContents.id));
}

export function sendToSpeechOverlays(
  targets: readonly SpeechWindowLike[],
  channel: 'speech:play' | 'speech:stop',
  payload?: unknown,
  isOverlay: (webContentsId: number | undefined) => boolean = (id) => roleForWebContents(id) === 'overlay'
): void {
  for (const target of speechOverlays(targets, isOverlay)) {
    target.webContents.send(channel, payload);
  }
}
