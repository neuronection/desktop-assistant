/**
 * Optional bundled OAuth client ids — reserved for a future family
 * registration; **this release ships none** (calendar is BYO by design).
 *
 * Users register their own desktop OAuth client and supply its public
 * values through `DESKTOP_<PROVIDER>_CLIENT_ID` (and
 * `DESKTOP_GOOGLE_CLIENT_SECRET` for Google) in `.env` — the repo root for
 * development or `<userData>/.env` for a packaged build — or the real
 * environment. See `docs/user/calendar.md` and `.env.example`.
 *
 * The maps stay empty until an owner registers and publishes apps for the
 * family. A non-empty entry would act as a fallback after the environment
 * (see `ProviderCatalog.clientIdFor`); resolution order is env → bundled →
 * `null` (`needs-config`, surfaced honestly in Settings → Calendar).
 */

/** Provider id → optional bundled public client id. Empty = none bundled. */
export const BUNDLED_CLIENT_IDS: Readonly<Record<string, string>> = {
  google: '',
  microsoft: '',
};

/**
 * Provider id → optional bundled public client value for providers that
 * demand one at the token endpoint (Google desktop clients). Empty = none.
 */
export const BUNDLED_CLIENT_SECRETS: Readonly<Record<string, string>> = {
  google: '',
};

/** The bundled client id, or null when this build carries none. */
export function bundledClientId(providerId: string): string | null {
  const value = BUNDLED_CLIENT_IDS[providerId]?.trim();
  return value ? value : null;
}

/** The bundled public client value, or null (most providers need none). */
export function bundledClientSecret(providerId: string): string | null {
  const value = BUNDLED_CLIENT_SECRETS[providerId]?.trim();
  return value ? value : null;
}
