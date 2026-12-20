import { describe, expect, it } from 'vitest';
import { consumeHudPointerMotion } from '@main/hudPointerTracker';

describe('HUD pointer tracker parser', () => {
  it('reads XI2 root motion lines and keeps the partial tail', () => {
    const chunk = [
      'EVENT type 6 (Motion)',
      '    device: 4 (4)',
      '    root: 520.00/420.00',
      '    event: 520.00/420.00',
      'EVENT type 6 (Motion)',
      '    root: 519.11/420.36',
      '    root: 700.0',
    ].join('\n');
    expect(consumeHudPointerMotion(chunk)).toEqual({
      points: [
        { x: 520, y: 420 },
        { x: 519, y: 420 },
      ],
      rest: '    root: 700.0',
    });
  });

  it('ignores unrelated xinput output', () => {
    expect(consumeHudPointerMotion('⎡ Virtual core pointer\n  event: 1.0/2.0\n')).toEqual({
      points: [],
      rest: '',
    });
    expect(consumeHudPointerMotion('')).toEqual({ points: [], rest: '' });
  });
});
