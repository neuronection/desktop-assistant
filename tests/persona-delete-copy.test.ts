import { describe, expect, it } from 'vitest';
import { TEXT } from '@shared/constants/text';
import { personaStatusAllowsPinned } from '@main/ai/personas/resolve';

describe('persona delete confirmation', () => {
  it('matches what a tombstoned pin actually does', () => {
    const tombstoned = { deletedAt: new Date('2026-12-14T00:00:00.000Z') } as never;
    expect(personaStatusAllowsPinned(tombstoned)).toBe(false);
    expect(TEXT.PERSONA_DELETE_DESCRIPTION).not.toMatch(/keep (working|replying)/i);
    expect(TEXT.PERSONA_DELETE_DESCRIPTION).toMatch(/pick another persona/i);
  });
});
