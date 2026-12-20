import type { JSX } from 'react';
import { AppConfig } from '@shared/config/AppConfig';
import { TEXT } from '@shared/constants/text';

export function hudStyleOptions(): { value: AppConfig['voice']['speechHudStyle']; label: string; preview: JSX.Element }[] {
  return [
    {
      value: 'card',
      label: TEXT.VOICE_SPEECH_HUD_STYLE_CARD,
      preview: <span className="block h-4 w-9 rounded-[4px] border border-[var(--as-primary)] bg-[var(--as-primary)]/25" />,
    },
    {
      value: 'edge',
      label: TEXT.VOICE_SPEECH_HUD_STYLE_EDGE,
      preview: <span className="block h-6 w-1.5 rounded-full border border-[var(--as-primary)] bg-[var(--as-primary)]/25" />,
    },
    {
      value: 'dot',
      label: TEXT.VOICE_SPEECH_HUD_STYLE_DOT,
      preview: <span className="block h-2.5 w-2.5 rounded-full border border-[var(--as-primary)] bg-[var(--as-primary)]/25" />,
    },
  ];
}

export function hudDocks(): { value: AppConfig['voice']['speechHudEdgeSide']; label: string; preview: JSX.Element }[] {
  return [
    { value: 'left', label: TEXT.VOICE_SPEECH_HUD_DOCK_LEFT, preview: <HudPositionGlyph marker={HUD_DOCK_MARKERS.left} /> },
    { value: 'right', label: TEXT.VOICE_SPEECH_HUD_DOCK_RIGHT, preview: <HudPositionGlyph marker={HUD_DOCK_MARKERS.right} /> },
    { value: 'top', label: TEXT.VOICE_SPEECH_HUD_DOCK_TOP, preview: <HudPositionGlyph marker={HUD_DOCK_MARKERS.top} /> },
    { value: 'bottom', label: TEXT.VOICE_SPEECH_HUD_DOCK_BOTTOM, preview: <HudPositionGlyph marker={HUD_DOCK_MARKERS.bottom} /> },
  ];
}

export function hudCorners(): { value: AppConfig['voice']['speechHudCorner']; label: string; preview: JSX.Element }[] {
  return [
    { value: 'top-left', label: TEXT.VOICE_SPEECH_HUD_TOP_LEFT, preview: <HudPositionGlyph marker={HUD_CORNER_MARKERS['top-left']} /> },
    { value: 'top-right', label: TEXT.VOICE_SPEECH_HUD_TOP_RIGHT, preview: <HudPositionGlyph marker={HUD_CORNER_MARKERS['top-right']} /> },
    { value: 'bottom-left', label: TEXT.VOICE_SPEECH_HUD_BOTTOM_LEFT, preview: <HudPositionGlyph marker={HUD_CORNER_MARKERS['bottom-left']} /> },
    { value: 'bottom-right', label: TEXT.VOICE_SPEECH_HUD_BOTTOM_RIGHT, preview: <HudPositionGlyph marker={HUD_CORNER_MARKERS['bottom-right']} /> },
  ];
}

export const HUD_CORNER_MARKERS: Record<AppConfig['voice']['speechHudCorner'], string> = {
  'top-left': 'left-1 top-1 h-1.5 w-1.5',
  'top-right': 'right-1 top-1 h-1.5 w-1.5',
  'bottom-left': 'left-1 bottom-1 h-1.5 w-1.5',
  'bottom-right': 'right-1 bottom-1 h-1.5 w-1.5',
};

export const HUD_DOCK_MARKERS: Record<AppConfig['voice']['speechHudEdgeSide'], string> = {
  right: 'right-0 top-1/2 h-3 w-0.5 -translate-y-1/2',
  left: 'left-0 top-1/2 h-3 w-0.5 -translate-y-1/2',
  top: 'top-0 left-1/2 h-0.5 w-3 -translate-x-1/2',
  bottom: 'bottom-0 left-1/2 h-0.5 w-3 -translate-x-1/2',
};

export function HudPositionGlyph({ marker }: { marker: string }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="relative h-7 w-10 shrink-0 rounded-[4px] border border-[var(--as-border)] bg-[var(--as-secondary)]"
    >
      <span className={`absolute rounded-[1px] bg-[var(--as-primary)] ${marker}`} />
    </span>
  );
}

export function hudPostures(): { value: AppConfig['voice']['speechHudPosture']; label: string }[] {
  return [
    { value: 'auto', label: TEXT.VOICE_SPEECH_HUD_POSTURE_AUTO },
    { value: 'pinned', label: TEXT.VOICE_SPEECH_HUD_POSTURE_PINNED },
    { value: 'never', label: TEXT.VOICE_SPEECH_HUD_POSTURE_NEVER },
  ];
}
