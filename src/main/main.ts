import { app, BrowserWindow } from 'electron';
import { loadEnvFile } from '@main/loadEnv';
import { DesktopAssistant } from '@main/DesktopAssistant';
import { verifyRendererBridge, verifyRendererFiles, verifyRendererPages, verifyProviderCatalog, reportSmoke } from '@main/smoke';
import { registerSpeechCacheScheme } from '@main/services/SpeechCacheProtocol';
import { registerPersonaMediaScheme } from '@main/services/PersonaMediaProtocol';
import { applyDemoDataDir, isDemoLaunch } from '@main/demo';
import { installCrashHandlers } from '@main/crash';
import { initLogger, logLine } from '@main/log';
import { resolvePermissionRequest } from '@main/security/permissions';
import { openExternalSafely } from '@main/security/openExternal';
import { isAllowedWindowNavigation, roleForWebContents } from '@main/security/windowRoles';
import { getAppDataPath } from '@main/utils/config';

// CI packaged-bundle smoke mode: boot, prove readiness, exit 0.
const SMOKE = process.argv.includes('--smoke');
// Demo mode (family identity-auth §13, Class L content-only): must run
// before any service or logger resolves paths, so the whole workspace
// (config, database, secrets, logs, tool results) lands in the isolated demo
// data dir — even when DESKTOP_ASSISTANT_DATA_DIR is set.
const DEMO = isDemoLaunch(process.argv);
if (DEMO) {
  applyDemoDataDir(process.argv);
}
// The packaged smoke may run on a maintainer's own machine. Isolate the whole
// workspace, not just `getAppDataPath()`, so logs, the speech cache, tool
// results, snapshots and pack work dirs never touch the real profile.
if (SMOKE) {
  const smokeDir = process.env.DESKTOP_ASSISTANT_DATA_DIR;
  if (smokeDir) {
    app.setPath('userData', smokeDir);
  }
}

initLogger(getAppDataPath());
logLine(
  'info',
  `startup v${app.getVersion()} packaged=${app.isPackaged} platform=${process.platform}-${process.arch} dataDir=${getAppDataPath()}`
);
installCrashHandlers({
  error: (...args: unknown[]) => {
    console.error(...args);
    logLine(
      'error',
      args.map((arg) => (arg instanceof Error ? (arg.stack ?? arg.message) : String(arg))).join(' ')
    );
  },
});

// `.env` must reach `process.env` before anything reads it (the calendar
// client ids live there). An already-set env var always wins.
loadEnvFile();

// Privileged custom schemes must be declared before the ready event; the
// handlers themselves are bound during initialization.
registerSpeechCacheScheme();
registerPersonaMediaScheme();

if (process.env.DESKTOP_ASSISTANT_DISABLE_GPU === '1') {
  app.disableHardwareAcceleration();
}

// Initialize the application
const desktopAssistant = new DesktopAssistant();

// Handle app ready event
app.whenReady().then(async () => {
  await desktopAssistant.initialize();
  if (SMOKE) {
    const initError = desktopAssistant.getInitializationError();
    if (initError) {
      const message = initError instanceof Error ? initError.message : String(initError);
      await reportSmoke(`SMOKE_INIT_FAILED: ${message}`, process.stderr);
      app.exit(1);
      return;
    }
    // Initialization completed: config, database, windows, tray and
    // hotkeys are up. A packaged renderer must ALSO carry the preload
    // bridge — a sandboxed preload that requires anything but electron
    // leaves window.electronAPI undefined. Dev runs use sandbox: false,
    // so the probe is meaningful only in the frozen bundle.
    await reportSmoke('SMOKE_OK');
    const catalog = verifyProviderCatalog();
    if (catalog !== 'ok') {
      await reportSmoke(`SMOKE_CATALOG_FAILED: ${catalog}`, process.stderr);
      app.exit(1);
      return;
    }
    await reportSmoke('SMOKE_CATALOG_OK');
    const trayError = desktopAssistant.getTrayError();
    if (trayError) {
      await reportSmoke(`SMOKE_TRAY_FAILED: ${trayError}`, process.stderr);
      app.exit(1);
      return;
    }
    await reportSmoke('SMOKE_TRAY_OK');
    if (app.isPackaged) {
      const bridge = await verifyRendererBridge();
      if (bridge !== 'ok') {
        await reportSmoke(`SMOKE_BRIDGE_FAILED: ${bridge}`, process.stderr);
        app.exit(1);
        return;
      }
      await reportSmoke('SMOKE_BRIDGE_OK');
      const files = verifyRendererFiles();
      if (files !== 'ok') {
        await reportSmoke(`SMOKE_RENDERERS_FAILED: ${files}`, process.stderr);
        app.exit(1);
        return;
      }
      const pages = await verifyRendererPages();
      if (pages !== 'ok') {
        await reportSmoke(`SMOKE_RENDERERS_FAILED: ${pages}`, process.stderr);
        app.exit(1);
        return;
      }
      await reportSmoke('SMOKE_RENDERERS_OK');
    }
    app.exit(0);
  }
});

// Handle second instance (single instance lock)
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Someone tried to run a second instance, focus our window instead
    const mainWindow = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes('index.html'));
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });
}
  
// Security: Control window creation and navigation
app.on('web-contents-created', (_, contents) => {
  // Modern way to handle window opening (replaces the older 'new-window' event)
  contents.setWindowOpenHandler(({ url }) => {
    void openExternalSafely(url);
    return { action: 'deny' };
  });

  // Exact-entry navigation guard keyed by the role registered at window creation.
  const guardNavigation = (event: { preventDefault(): void }, navigationUrl: string | undefined): void => {
    const role = roleForWebContents((contents as unknown as { id?: number }).id);
    if (!role || !navigationUrl || !isAllowedWindowNavigation(navigationUrl, role, process.env.NODE_ENV === 'development')) {
      event.preventDefault();
      console.warn(`Blocked navigation to: ${navigationUrl ?? '(unknown)'}`);
    }
  };
  contents.on('will-navigate', (event, navigationUrl) => guardNavigation(event, navigationUrl));
  contents.on('will-redirect', (event, navigationUrl) => guardNavigation(event, navigationUrl));
  contents.on('will-frame-navigate', ((event: { preventDefault(): void; url?: string }, navigationUrl?: string) => {
    guardNavigation(event, navigationUrl ?? event.url);
  }) as never);

  // Permission matrix (plan 46 S1): microphone only, on the app origin —
  // camera-carrying media requests and every other permission are denied.
  contents.session.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const decision = resolvePermissionRequest({
      url: contents.getURL(),
      permission,
      mediaTypes: 'mediaTypes' in details ? (details.mediaTypes as readonly string[]) : undefined,
      isDev: process.env.NODE_ENV === 'development',
    });
    callback(decision === 'granted');
  });
  contents.session.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return resolvePermissionRequest({
      url: requestingOrigin,
      permission,
      isDev: process.env.NODE_ENV === 'development',
    }) === 'granted';
  });

  // Additional security headers and CSP
  contents.on('did-finish-load', () => {
    if (process.env.NODE_ENV === 'development') {
      // In development, allow some flexibility
      contents.executeJavaScript(`
        if (!window.process) {
          console.log('Security: Node integration properly disabled');
        }
      `);
    }
  });
});

// Handle certificate errors in development
app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
  if (process.env.NODE_ENV === 'development') {
    // In development, ignore certificate errors for localhost
    if (url.startsWith('https://localhost') || url.startsWith('https://127.0.0.1')) {
      event.preventDefault();
      callback(true);
      return;
    }
  }
  
  // In production, always validate certificates
  callback(false);
});

// Disable experimental features that could pose security risks
app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors');

export default desktopAssistant;