import { describe, expect, it } from 'vitest';
import {
  parsePersonaHash,
  personaRouteHash,
  routeForOpenTarget,
} from '@renderer/settings-react/personas/route';

describe('persona deep-link routes', () => {
  it('round-trips list, create and edit routes', () => {
    for (const route of [
      { kind: 'list' as const },
      { kind: 'create' as const },
      { kind: 'edit' as const, id: 'persona-1' },
      { kind: 'edit' as const, id: 'persona with/slash' },
    ]) {
      expect(parsePersonaHash(personaRouteHash(route))).toEqual(route);
    }
  });

  it('parses only persona hash routes', () => {
    expect(parsePersonaHash('')).toBeNull();
    expect(parsePersonaHash('#/settings/apps')).toBeNull();
    expect(parsePersonaHash('#/settings/personas')).toEqual({ kind: 'list' });
    expect(parsePersonaHash('#/settings/personas/new')).toEqual({ kind: 'create' });
    expect(parsePersonaHash('#/settings/personas/abc')).toEqual({ kind: 'edit', id: 'abc' });
  });

  it('maps settings:open targets to persona routes', () => {
    expect(routeForOpenTarget({ personaNew: true })).toEqual({ kind: 'create' });
    expect(routeForOpenTarget({ personaId: 'persona-1' })).toEqual({ kind: 'edit', id: 'persona-1' });
    expect(routeForOpenTarget({ tab: 'personas' })).toBeNull();
    expect(routeForOpenTarget(null)).toBeNull();
  });
});
