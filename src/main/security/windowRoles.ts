import type { IpcWindowScope } from '@shared/ipc/registry';

export type AppWindowRole = Exclude<IpcWindowScope, 'all'>;

export const ENTRY_BY_ROLE: Record<AppWindowRole, string> = {
  launcher: 'index.html',
  desktop: 'index.html',
  settings: 'settings.html',
  pack: 'pack-window.html',
  result: 'result-viewer.html',
  overlay: 'speech-overlay.html',
  'live-host': 'live-host.html',
  hub: 'hub-popover.html',
  transport: 'transport-popover.html',
};

export function roleForEntry(entry: string): AppWindowRole | null {
  const role = (Object.keys(ENTRY_BY_ROLE) as AppWindowRole[]).find(
    (candidate) => ENTRY_BY_ROLE[candidate] === entry
  );
  return role ?? null;
}

interface RoleRecord {
  role: AppWindowRole;
  entry: string;
}

const ROLES = new Map<number, RoleRecord>();

export function registerWindowRole(webContentsId: number, role: AppWindowRole): void {
  ROLES.set(webContentsId, { role, entry: ENTRY_BY_ROLE[role] });
}

export function unregisterWindowRole(webContentsId: number): void {
  ROLES.delete(webContentsId);
}

export function roleForWebContents(webContentsId: number | undefined): AppWindowRole | null {
  if (typeof webContentsId !== 'number') {
    return null;
  }
  return ROLES.get(webContentsId)?.role ?? null;
}

export function entryForWebContents(webContentsId: number | undefined): string | null {
  if (typeof webContentsId !== 'number') {
    return null;
  }
  return ROLES.get(webContentsId)?.entry ?? null;
}

export function bindWindowRole(window: unknown, role: AppWindowRole): void {
  const candidate = window as
    | { webContents?: { id?: number }; on?: (event: 'closed', listener: () => void) => unknown }
    | null
    | undefined;
  const id = candidate?.webContents?.id;
  if (typeof id !== 'number') {
    return;
  }
  registerWindowRole(id, role);
  candidate?.on?.('closed', () => unregisterWindowRole(id));
}

export function clearWindowRolesForTests(): void {
  ROLES.clear();
}

const DEV_SERVER_PORT = Number(process.env.VITE_PORT) || 3300;

/** Exact-entry navigation allowlist: only the role's own bundled/dev entry may load. */
export function isAllowedWindowNavigation(
  rawUrl: string,
  role: AppWindowRole,
  dev: boolean,
  port: number = DEV_SERVER_PORT
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (dev) {
    if (parsed.protocol !== 'http:' || parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return false;
    }
    if (Number(parsed.port || '80') !== port) {
      return false;
    }
  } else if (parsed.protocol !== 'file:') {
    return false;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return false;
  }
  const entry = ENTRY_BY_ROLE[role];
  if (entry === 'index.html') {
    return pathname === '/' || pathname.endsWith('/index.html');
  }
  return pathname.endsWith(`/${entry}`);
}

export { DEV_SERVER_PORT };
