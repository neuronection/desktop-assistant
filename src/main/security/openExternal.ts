import { shell } from 'electron';

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

export function isAllowedExternalUrl(raw: string): boolean {
  try {
    return ALLOWED_EXTERNAL_PROTOCOLS.has(new URL(raw).protocol);
  } catch {
    return false;
  }
}

/** Single validated outbound-link seam: only http(s)/mailto reach the OS browser. */
export async function openExternalSafely(raw: string): Promise<boolean> {
  if (!isAllowedExternalUrl(raw)) {
    return false;
  }
  try {
    await shell.openExternal(raw);
    return true;
  } catch (error) {
    console.error('Failed to open external URL:', error);
    return false;
  }
}

/** Release-page links may leave the app only on the project's GitHub release origin. */
export function isTrustedReleaseUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      url.pathname.startsWith('/neuronection/desktop-assistant/releases/')
    );
  } catch {
    return false;
  }
}

const TRUSTED_SYSTEM_SETTINGS_URLS = new Set([
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  'ms-settings:privacy-microphone',
  'ms-settings:privacy',
]);

/** Onboarding opens only these fixed OS permission panes. */
export async function openSystemSettingsUrl(raw: string): Promise<boolean> {
  if (!TRUSTED_SYSTEM_SETTINGS_URLS.has(raw)) {
    return false;
  }
  try {
    await shell.openExternal(raw);
    return true;
  } catch (error) {
    console.error('Failed to open system settings URL:', error);
    return false;
  }
}
