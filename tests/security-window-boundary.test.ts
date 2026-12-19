import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { IpcDescriptor } from '@shared/ipc/registry';

const mocks = vi.hoisted(() => ({
  openExternal: vi.fn(async () => undefined),
  safeStorageState: { available: true, backend: 'gnome_libsecret' },
}));
const openExternal = mocks.openExternal;
const safeStorageState = mocks.safeStorageState;

vi.mock('electron', () => ({
  shell: { openExternal: mocks.openExternal },
  safeStorage: {
    isEncryptionAvailable: () => mocks.safeStorageState.available,
    getSelectedStorageBackend: () => mocks.safeStorageState.backend,
    encryptString: (value: string) => Buffer.from(`enc:${value}`),
    decryptString: (value: Buffer) => value.toString().replace(/^enc:/, ''),
  },
  app: { getPath: () => '/tmp' },
  ipcMain: { handle: vi.fn(), on: vi.fn(), removeHandler: vi.fn(), removeAllListeners: vi.fn() },
}));

import {
  clearWindowRolesForTests,
  isAllowedWindowNavigation,
  registerWindowRole,
  roleForWebContents,
  unregisterWindowRole,
} from '@main/security/windowRoles';
import { isAllowedExternalUrl, isTrustedReleaseUrl, openExternalSafely } from '@main/security/openExternal';
import { createIpcRegistrar, scopeFromEvent } from '@main/ipc/register';
import { isSecureStorageBackend, isSecureStorageAvailable } from '@main/security/storageBackend';

afterEach(() => {
  clearWindowRolesForTests();
  openExternal.mockClear();
  safeStorageState.available = true;
  safeStorageState.backend = 'gnome_libsecret';
});

describe('role-based IPC scope boundary (DA-001)', () => {
  it('maps senders by registered webContents id and denies unregistered senders', async () => {
    registerWindowRole(42, 'settings');
    expect(roleForWebContents(42)).toBe('settings');
    expect(roleForWebContents(43)).toBeNull();
    expect(scopeFromEvent({ sender: { id: 42, getURL: () => 'https://evil/?x=file:' } })).toBe('settings');
    expect(scopeFromEvent({ sender: { id: 43, getURL: () => 'http://localhost:3300/settings.html' } })).toBeNull();

    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const registrar = createIpcRegistrar({
      ipc: {
        handle: (channel, listener) => handlers.set(channel, listener),
        on: () => undefined,
        removeHandler: () => undefined,
        removeAllListeners: () => undefined,
      },
    });
    const descriptor: IpcDescriptor = {
      channel: 'test:role-boundary',
      direction: 'invoke',
      scope: ['settings'],
      group: 'test',
      request: z.tuple([]),
      response: z.unknown(),
      summary: 'test',
    };
    registrar.register(descriptor, async () => 'ok');
    const invoke = handlers.get('test:role-boundary')!;
    await expect(invoke({ sender: { id: 42 } })).resolves.toBe('ok');
    await expect(invoke({ sender: { id: 999 } })).rejects.toThrow(/scope_denied/);
    await expect(invoke({ sender: { id: 42 }, getURL: () => 'http://localhost:3300/' })).resolves.toBe('ok');

    unregisterWindowRole(42);
    await expect(invoke({ sender: { id: 42 } })).rejects.toThrow(/scope_denied/);
  });

  it('allows only the exact entry page per role in dev and packaged modes', () => {
    expect(isAllowedWindowNavigation('http://localhost:3300/settings.html?tab=api', 'settings', true, 3300)).toBe(true);
    expect(isAllowedWindowNavigation('http://localhost:3300/?mode=desktop', 'desktop', true, 3300)).toBe(true);
    expect(isAllowedWindowNavigation('http://localhost:3300/', 'launcher', true, 3300)).toBe(true);
    expect(isAllowedWindowNavigation('file:///app/dist/renderer/settings.html', 'settings', false)).toBe(true);
    expect(isAllowedWindowNavigation('http://localhost:3300/evil.html', 'settings', true, 3300)).toBe(false);
    expect(isAllowedWindowNavigation('http://localhost:3300/settings.html', 'settings', true, 9999)).toBe(false);
    expect(isAllowedWindowNavigation('https://evil.example/?x=file:///settings.html', 'settings', true, 3300)).toBe(false);
    expect(isAllowedWindowNavigation('file:///tmp/evil.html', 'settings', false)).toBe(false);
    expect(isAllowedWindowNavigation('http://localhost:3300/settings.html', 'settings', false)).toBe(false);
  });
});

describe('outbound link allowlist (DA-013)', () => {
  it('opts only http(s) and mailto through shell.openExternal', async () => {
    expect(isAllowedExternalUrl('https://example.com')).toBe(true);
    expect(isAllowedExternalUrl('http://example.com')).toBe(true);
    expect(isAllowedExternalUrl('mailto:someone@example.com')).toBe(true);
    expect(isAllowedExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedExternalUrl('not a url')).toBe(false);
    await expect(openExternalSafely('https://example.com')).resolves.toBe(true);
    await expect(openExternalSafely('file:///etc/passwd')).resolves.toBe(false);
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith('https://example.com');
  });

  it('trusts only project GitHub release URLs for update pages', () => {
    expect(isTrustedReleaseUrl('https://github.com/neuronection/desktop-assistant/releases/tag/v0.14.0')).toBe(true);
    expect(isTrustedReleaseUrl('https://github.com/other/repo/releases/tag/v1')).toBe(false);
    expect(isTrustedReleaseUrl('https://evil.example/neuronection/desktop-assistant/releases/')).toBe(false);
    expect(isTrustedReleaseUrl('http://github.com/neuronection/desktop-assistant/releases/tag/v1')).toBe(false);
  });
});

describe('secure storage backend law on Linux (DA-011)', () => {
  it('treats basic_text/unknown as unavailable while accepting real keyrings', () => {
    expect(isSecureStorageBackend('linux', true, 'basic_text')).toBe(false);
    expect(isSecureStorageBackend('linux', true, 'unknown')).toBe(false);
    expect(isSecureStorageBackend('linux', true, 'gnome_libsecret')).toBe(true);
    expect(isSecureStorageBackend('linux', false, 'gnome_libsecret')).toBe(false);
    expect(isSecureStorageBackend('darwin', true, undefined)).toBe(true);
  });

  it('uses the selected backend through safeStorage', () => {
    safeStorageState.backend = 'basic_text';
    expect(isSecureStorageAvailable()).toBe(false);
    safeStorageState.backend = 'gnome_libsecret';
    expect(isSecureStorageAvailable()).toBe(true);
    safeStorageState.available = false;
    expect(isSecureStorageAvailable()).toBe(false);
  });
});
