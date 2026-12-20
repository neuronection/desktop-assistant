import { describe, expect, it } from 'vitest';
import {
  HUD_DEFAULT_SIZE_PRESET,
  HUD_SIZE_TOKENS,
  clampHudCustomSize,
  hudSizeTokens,
  speechEdgeFaceSize,
  speechHudBox,
  speechHudEnvelopeForFace,
} from '@shared/speechHud';

describe('HUD size presets', () => {
  it('ships coherent Compact, Comfort and Large tokens', () => {
    expect(HUD_DEFAULT_SIZE_PRESET).toBe('comfort');
    expect(HUD_SIZE_TOKENS.comfort).toMatchObject({
      faceWidth: 220,
      controlSize: 22,
      textSize: 12,
      window: { width: 240, height: 97 },
    });
    expect(HUD_SIZE_TOKENS.compact).toMatchObject({
      faceWidth: 204,
      controlSize: 22,
      textSize: 11,
    });
    expect(HUD_SIZE_TOKENS.large).toMatchObject({
      faceWidth: 240,
      controlSize: 26,
      textSize: 13,
    });
  });

  it('collapses the empty face to the control strip', () => {
    for (const preset of ['compact', 'comfort', 'large'] as const) {
      const size = HUD_SIZE_TOKENS[preset];
      expect(size.faceHeights.empty).toBe(size.controlSize + 3);
    }
  });

  it('derives the face and envelope from the selected token set', () => {
    const comfort = hudSizeTokens('comfort');
    expect(comfort.faceHeights.single).toBe(48);
    expect(comfort.faceHeights.multi).toBe(77);
    expect(speechEdgeFaceSize('multi', comfort)).toEqual({ width: 220, height: 77 });
    expect(speechHudBox('edge', 'top', { text: true, size: comfort })).toMatchObject({
      width: 240,
      height: 89,
    });
    expect(speechHudBox('edge', 'right', { text: true, size: comfort })).toMatchObject({
      width: 230,
      height: 97,
    });
  });

  it('fits the edge envelope to the actual face plus per-side glow padding', () => {
    const comfort = hudSizeTokens('comfort');
    const faces = {
      empty: speechEdgeFaceSize('empty', comfort),
      single: speechEdgeFaceSize('single', comfort),
      multi: speechEdgeFaceSize('multi', comfort),
    };
    expect(faces).toEqual({
      empty: { width: 220, height: 25 },
      single: { width: 220, height: 48 },
      multi: { width: 220, height: 77 },
    });

    for (const content of ['empty', 'single', 'multi'] as const) {
      const face = faces[content];
      expect(speechHudEnvelopeForFace('edge', 'right', face, { text: true, size: comfort })).toEqual({
        width: 230,
        height: face.height + 20,
        pad: { top: 10, right: 0, bottom: 10, left: 10 },
      });
      expect(speechHudEnvelopeForFace('edge', 'left', face, { text: true, size: comfort })).toEqual({
        width: 230,
        height: face.height + 20,
        pad: { top: 10, right: 10, bottom: 10, left: 0 },
      });
      expect(speechHudEnvelopeForFace('edge', 'top', face, { text: true, size: comfort })).toEqual({
        width: 240,
        height: face.height + 12,
        pad: { top: 2, right: 10, bottom: 10, left: 10 },
      });
      expect(speechHudEnvelopeForFace('edge', 'bottom', face, { text: true, size: comfort })).toEqual({
        width: 240,
        height: face.height + 12,
        pad: { top: 10, right: 10, bottom: 2, left: 10 },
      });
    }

    expect(speechHudEnvelopeForFace('edge', 'right', { width: 30, height: 68 })).toMatchObject({
      width: 40,
      height: 88,
    });
    expect(speechHudEnvelopeForFace('edge', 'top', { width: 68, height: 30 })).toMatchObject({
      width: 88,
      height: 42,
    });
    expect(speechHudEnvelopeForFace('card', 'right', faces.single)).toEqual(speechHudBox('card'));
    expect(speechHudEnvelopeForFace('dot', 'right', faces.single)).toEqual(speechHudBox('dot'));
  });

  it('clamps Custom to a seven-control face and safe text/control ranges', () => {
    expect(clampHudCustomSize({ faceWidth: 10, controlSize: 30, textSize: 99 })).toEqual({
      faceWidth: 260,
      controlSize: 30,
      textSize: 14,
    });
    expect(hudSizeTokens('custom', { faceWidth: 240, controlSize: 26, textSize: 13 })).toMatchObject({
      mode: 'custom',
      faceWidth: 240,
      controlSize: 26,
      textSize: 13,
      window: { width: 260, height: 104 },
    });
  });
});
