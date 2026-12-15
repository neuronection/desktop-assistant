/**
 * Deep-linkable persona routes inside the settings window (plan 248).
 *
 * The settings renderer is a single document without a router; hash routes
 * keep `/settings/personas` links shareable and survive reloads while the
 * `settings:open` target carries the same intent across windows.
 */
export type PersonaRoute =
  | { kind: 'list' }
  | { kind: 'create' }
  | { kind: 'edit'; id: string };

export const PERSONA_ROUTE_PREFIX = '#/settings/personas';

export function samePersonaRoute(a: PersonaRoute, b: PersonaRoute): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  return a.kind !== 'edit' || b.kind !== 'edit' || a.id === b.id;
}

export function parsePersonaHash(hash: string): PersonaRoute | null {
  const trimmed = hash.trim();
  if (!trimmed.startsWith(PERSONA_ROUTE_PREFIX)) {
    return null;
  }
  const rest = trimmed.slice(PERSONA_ROUTE_PREFIX.length);
  if (!rest || rest === '/') {
    return { kind: 'list' };
  }
  if (!rest.startsWith('/')) {
    return null;
  }
  const segment = rest.slice(1).split('?')[0].split('/')[0];
  if (!segment) {
    return { kind: 'list' };
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null;
  }
  if (!decoded) {
    return { kind: 'list' };
  }
  return decoded === 'new' ? { kind: 'create' } : { kind: 'edit', id: decoded };
}

export function personaRouteHash(route: PersonaRoute): string {
  if (route.kind === 'list') {
    return PERSONA_ROUTE_PREFIX;
  }
  if (route.kind === 'create') {
    return `${PERSONA_ROUTE_PREFIX}/new`;
  }
  return `${PERSONA_ROUTE_PREFIX}/${encodeURIComponent(route.id)}`;
}

export function routeForOpenTarget(
  target: { personaId?: string; personaNew?: boolean } | null | undefined
): PersonaRoute | null {
  if (!target) {
    return null;
  }
  if (target.personaNew) {
    return { kind: 'create' };
  }
  if (typeof target.personaId === 'string' && target.personaId.trim()) {
    return { kind: 'edit', id: target.personaId.trim() };
  }
  return null;
}
