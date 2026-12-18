import { BrowserWindow } from 'electron';
import { isResizeCorner, type ResizeCorner } from '@shared/types';
import type { WindowManager } from '@main/window';
import { MainConfigService } from '@main/services/ConfigService';
import { register } from './register';
import { IPC } from '@shared/ipc/registry';

/** Every channel this module registers (the teardown list consumes this). */

export interface WindowIpcDeps {
  windowManager: WindowManager;
}

export function registerWindowIpc(deps: WindowIpcDeps): void {
  const { windowManager } = deps;

  register(IPC['settings:take-pending-nav'], async () => windowManager.takePendingSettingsNav());

  register(IPC['launcher:ready'], async (event) => {
    windowManager.markLauncherReady(event.sender.id);
    return true;
  });

  register(IPC['window:resize'], async (event, width: number|null, height: number|null) => {
    windowManager.resizeMainWindow(width, height);
  });

  register(IPC['window:resize-corner-start'], async (_event, corner: ResizeCorner) => {
    if (!isResizeCorner(corner)) {
      throw new Error(`Invalid resize corner: ${String(corner)}`);
    }
    windowManager.beginCornerResize(corner);
  });

  register(IPC['window:resize-corner-update'], async (_event, dx: number, dy: number) => {
    windowManager.updateCornerResize(dx, dy);
  });

  register(IPC['window:resize-corner-end'], async () => {
    windowManager.endCornerResize();
  });

  register(IPC['window:move-start'], async (event) => {
    windowManager.beginWindowMove(BrowserWindow.fromWebContents(event.sender));
  });

  register(IPC['window:move-update'], async (_event, dx: number, dy: number) => {
    windowManager.updateWindowMove(Math.trunc(dx), Math.trunc(dy));
  });

  register(IPC['window:move-end'], async () => {
    windowManager.endWindowMove();
  });

  register(IPC['window:hide'], async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) {
      window.hide();
    }
  });

  register(IPC['window:show'], async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) {
      window.show();
      window.focus();
    }
  });

  register(IPC['window:minimize'], async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) {
      window.minimize();
    }
  });

  register(IPC['window:close'], async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) {
      window.close();
    }
  });

  register(IPC['window:maximize'], async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) {
      if (window.isMaximized()) {
        window.unmaximize();
      } else {
        window.maximize();
      }
    }
  });

  register(IPC['window:ui-state'], async () => {
    return MainConfigService.getInstance().uiState();
  });

  register(IPC['window:ui-state-save'], async (_event, patch: import('@shared/types').UiState) => {
    const tab = patch.inspectorTab === 'session' || patch.inspectorTab === 'activity' || patch.inspectorTab === 'tools'
      ? patch.inspectorTab
      : undefined;
    const clean = {
      ...(typeof patch.launcherHistoryVisible === 'boolean' ? { launcherHistoryVisible: patch.launcherHistoryVisible } : {}),
      ...(typeof patch.desktopHistoryVisible === 'boolean' ? { desktopHistoryVisible: patch.desktopHistoryVisible } : {}),
      ...(typeof patch.desktopSidebarCollapsed === 'boolean' ? { desktopSidebarCollapsed: patch.desktopSidebarCollapsed } : {}),
      ...(typeof patch.inspectorVisible === 'boolean' ? { inspectorVisible: patch.inspectorVisible } : {}),
      ...(tab !== undefined ? { inspectorTab: tab } : {}),
    };
    if (Object.keys(clean).length > 0) {
      await MainConfigService.getInstance().updateWindowSettings(clean);
    }
  });

  register(IPC['window:fullscreen'], async (event): Promise<boolean> => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) {
      return false;
    }
    const next = !window.isFullScreen();
    window.setFullScreen(next);
    return next;
  });

  register(IPC['desktop:open'], async (event, conversationId?: string) => {
    windowManager.hideMainWindow();
    await windowManager.showDesktopWindow(conversationId);
  });

  register(IPC['desktop:open-launcher'], (event, mode?: 'compact' | 'expanded', conversationId?: string) => {
    windowManager.hideDesktopWindow();
    windowManager.showMainWindow();
    const main = windowManager.getMainWindow();
    if (!main || main.isDestroyed()) return;
    if (conversationId) {
      main.webContents.send('session-sync', conversationId);
    }
    main.webContents.send('launcher:set-mode', mode ?? 'compact');
  });
}
