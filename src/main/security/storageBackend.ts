import { safeStorage } from 'electron';

export function isSecureStorageBackend(
  platform: NodeJS.Platform,
  available: boolean,
  selectedBackend?: string | null
): boolean {
  if (!available) {
    return false;
  }
  if (platform === 'linux' && (selectedBackend === 'basic_text' || selectedBackend === 'unknown')) {
    return false;
  }
  return true;
}

/** Electron's safeStorage can pick basic_text on keyring-less Linux; that is not OS-protected. */
export function isSecureStorageAvailable(): boolean {
  const storage = safeStorage as typeof safeStorage & {
    getSelectedStorageBackend?: () => string;
  };
  const selected =
    process.platform === 'linux' && typeof storage.getSelectedStorageBackend === 'function'
      ? storage.getSelectedStorageBackend()
      : null;
  return isSecureStorageBackend(process.platform, storage.isEncryptionAvailable(), selected);
}
