import { app, BrowserWindow, Menu, screen, nativeImage } from 'electron';
import { join } from 'path';
import { EventEmitter } from 'events';
import {
  WINDOW_SIZE,
  getWindowSize,
  validateDimensions,
  computeCornerResizeBounds,
  computeMovedPosition,
  computeSpeechHudBoundsForStyle,
  chooseSpeechHudDisplay,
  decideSpeechHudVisibility,
  speechHudTransparentFor,
  dragHudBounds,
  dropHudPlacement,
  edgeSwitchTarget,
  EDGE_SWITCH_DWELL_MS,
  EDGE_SWITCH_COOLDOWN_MS,
  EDGE_SWITCH_MIN_DRAG_PX,
  buildSpeechOverlayWindowOptions,
  buildLiveHostWindowOptions,
  buildHubPopoverWindowOptions,
  buildTransportPopoverWindowOptions,
  HUB_POPOVER_SIZE,
  getCenterPosition,
  getWebPreferences,
  SPEECH_OVERLAY_ALWAYS_ON_TOP_LEVEL
} from '@shared/constants/index';
import { getAssetsPath, isDev } from '@main/utils/config';
import { MainConfigService } from '@main/services/ConfigService';
import { TIMING } from '@shared/constants/timing.js';
import { WindowState, type ResizeCorner, type SettingsOpenTarget } from '@shared/types';
import { bindWindowRole, roleForWebContents } from '@main/security/windowRoles';
import { SPEECH_INITIAL, type SpeechHudPosture, type SpeechSnapshot } from '@shared/speech';
import { LIVE_INITIAL, LIVE_SPOKEN_MAX_CHARS, type LiveSnapshot } from '@shared/live';
import {
  hudSizeTokens,
  isVerticalEdge,
  type SpeechHudDock,
  type SpeechHudEdgeSide,
  type HudHitRegion,
  type SpeechHudStatus,
  type SpeechHudStyle,
} from '@shared/speechHud';
import type { AppConfig } from '@shared/config/AppConfig';
import type { SetupWizardStepId } from '@shared/onboarding';
import { buildSpeechHudMenuTemplate } from '@main/speechHudMenu';
import { resizeTargetChanged } from '@main/windowResize';
import { attachRenderCrashRecovery } from '@main/windowCrash';
import { HudPointerTracker, type HudPointerPoint } from '@main/hudPointerTracker';

const SETTINGS_WINDOW_SIZE = {
  WIDTH: 1120,
  HEIGHT: 800,
  MIN_WIDTH: 800,
  MIN_HEIGHT: 560,
};

const DESKTOP_WINDOW_SIZE = {
  WIDTH: 1080,
  HEIGHT: 720,
  MIN_WIDTH: 980,
  MIN_HEIGHT: 640,
};

const RESULT_WINDOW_SIZE = {
  WIDTH: 920,
  HEIGHT: 700,
  MIN_WIDTH: 520,
  MIN_HEIGHT: 400,
};

/** Brand icon used by the launcher and every content window (taskbar/dock/alt-tab). */
function appWindowIcon(): Electron.NativeImage {
  return nativeImage.createFromPath(join(getAssetsPath(), 'icons', 'icon.png'));
}

// Transparency is a progressive enhancement (family window-look contract):
// Cinnamon/Mint auto-minimizes always-on-top transparent frameless windows
// (they render as nothing at all), so Linux+Cinnamon defaults to a solid,
// shadowed window unless the user opts into glass via Settings.
// DESKTOP_ASSISTANT_OPAQUE=1 forces opaque everywhere;
// DESKTOP_ASSISTANT_OPAQUE=0 forces glass even on Cinnamon.
const OPAQUE_ENV = process.env.DESKTOP_ASSISTANT_OPAQUE ?? '';
const CINNAMON_LINUX =
  process.platform === 'linux' &&
  /cinnamon/i.test(process.env.XDG_CURRENT_DESKTOP ?? process.env.DESKTOP_SESSION ?? '');

// Dev renderer URL (family dev-port bands, the family dev-ports.md standard):
// desktop is slot 3 → vite :3300. VITE_PORT is the same override the vite
// config consumes; run-dev.sh exports it so main and renderer always agree.
const DEV_SERVER_PORT = Number(process.env.VITE_PORT) || 3300;
const DEV_SERVER_URL = `http://localhost:${DEV_SERVER_PORT}`;

export function resolveTransparent(configTransparent: boolean | undefined): { transparent: boolean; source: string } {
  if (OPAQUE_ENV) {
    const forcedOpaque = ['1', 'true'].includes(OPAQUE_ENV);
    return { transparent: !forcedOpaque, source: 'env' };
  }
  if (typeof configTransparent === 'boolean') {
    return { transparent: configTransparent, source: 'config' };
  }
  return { transparent: !CINNAMON_LINUX, source: CINNAMON_LINUX ? 'cinnamon-default' : 'auto' };
}

/** What was on screen before a capture; restoring it is exact, not guessed. */
export interface CaptureSurfaceState {
  launcher: boolean;
  desktop: boolean;
  hud: boolean;
  popover: boolean;
}

export class WindowManager extends EventEmitter {
  private pendingCaptureOutcome: unknown = null;
  private pendingLauncherChat: { id?: string } | null = null;
  private pendingComposeText: { text: string; mode: 'append' | 'replace' } | null = null;
  /**
   * Launcher payloads wait for the renderer to say it is listening. A
   * `did-finish-load` send races the first React paint, so a hand-off queued
   * while the launcher is cold could be dropped (plan 80 follow-up).
   */
  private launcherReady = false;
  private pendingLauncherEvents: Array<{ channel: string; args: unknown[] }> = [];
  private mainWindow: BrowserWindow | null = null;
  private settingsWindow: BrowserWindow | null = null;
  private desktopWindow: BrowserWindow | null = null;
  private resultWindow: BrowserWindow | null = null;
  private speechOverlay: BrowserWindow | null = null;
  private speechHideTimer: NodeJS.Timeout | null = null;
  private speechHudDrag: {
    origin: { x: number; y: number; width: number; height: number };
    startCursor: { x: number; y: number };
    lastCursor: { x: number; y: number };
    side: SpeechHudEdgeSide;
    grabOffset: number;
    candidate: { side: SpeechHudEdgeSide; since: number } | null;
    blockedSide: SpeechHudEdgeSide | null;
    lastSwitchAt: number;
    moved: number;
  } | null = null;
  private edgeSwitchTimer: ReturnType<typeof setTimeout> | null = null;
  private speechOverlayPending: Promise<BrowserWindow | null> | null = null;
  private speechSnapshot: SpeechSnapshot = SPEECH_INITIAL;
  private liveSnapshot: LiveSnapshot = LIVE_INITIAL;
  private hudBusy = false;
  /** A hub result is on the dock for its configured lifetime. */
  private hubResult = false;
  private hubResultTimer: NodeJS.Timeout | null = null;
  private speechHudSyncSeq = 0;
  private hudStatusSignature = '';
  private speechHudHitRegions: HudHitRegion[] = [];
  private speechHudHitTimer: ReturnType<typeof setInterval> | null = null;
  private speechHudIgnoreMouse: boolean | null = null;
  private speechHudPointer = new HudPointerTracker();
  private speechHudCursorPoint: HudPointerPoint | null = null;
  private speechHudFaceSize: { width: number; height: number } | null = null;
  private speechHudFaceKey = '';
  private hubPopover: BrowserWindow | null = null;
  private hubPopoverPending: Promise<BrowserWindow | null> | null = null;
  private transportPopover: BrowserWindow | null = null;
  private transportPopoverPending: Promise<BrowserWindow | null> | null = null;
  private hubHidden = false;
  private hubForceShow = false;
  private hudMenuControls: {
    togglePause: () => void;
    stopSpeech: () => void;
    endLive: () => void;
  } | null = null;
  private liveHost: BrowserWindow | null = null;
  private liveHostPending: Promise<BrowserWindow | null> | null = null;
  private liveHostReady = false;
  private liveHostSpeakSeq = 0;
  private pendingLiveHostStart: {
    bargeInOnSpeakers: boolean;
    spokenMaxChars: number;
    failure?: 'mic_denied';
  } | null = null;
  private pendingLiveHostSpeak: { session: number; generation: number; text: string } | null = null;
  private speechMetricsBound = false;
  private isHidden = false;
  private isAppQuitting = false;
  private configService = MainConfigService.getInstance();
  private savePositionDebounce: NodeJS.Timeout | null = null;
  private saveBoundsDebounce: NodeJS.Timeout | null = null;
  private saveDesktopBoundsDebounce: NodeJS.Timeout | null = null;
  private cornerResize: ({ corner: ResizeCorner } & { x: number; y: number; width: number; height: number }) | null = null;
  private windowMove: {
    window: BrowserWindow;
    x: number;
    y: number;
    width: number;
    height: number;
    lastX: number;
    lastY: number;
    startCursor: { x: number; y: number };
    restore: { grabX: number; grabY: number; width: number; height: number } | null;
  } | null = null;

  constructor() {
    super();
    app.on('before-quit', () => {
      this.isAppQuitting = true;
    });
    app.on('browser-window-focus', (_event, window) => {
      if (this.hubPopover && !this.hubPopover.isDestroyed() && window !== this.hubPopover) {
        this.hideHubPopover();
      }
    });
  }

  async createMainWindow(startHidden = false): Promise<BrowserWindow> {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.focus();
      return this.mainWindow;
    }

    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

    const windowConfig = this.configService.getWindowSettings();

    let width, height, x, y;

    if (windowConfig.rememberedBounds) {
      width = windowConfig.rememberedBounds.width;
      height = windowConfig.rememberedBounds.height;
      x = windowConfig.rememberedBounds.x;
      y = windowConfig.rememberedBounds.y;
    } else {
      const defaultSize = getWindowSize(WindowState.COMPACT, null, null);
      width = defaultSize.width;
      height = defaultSize.height;
      // Use saved position or calculate center position
      const defaultPosition = getCenterPosition(width, height, screenWidth, screenHeight);
      x = windowConfig.position?.x ?? defaultPosition.x;
      y = windowConfig.position?.y ?? defaultPosition.y;
    }

    // Clamp the restored position onto the visible displays — a saved
    // position from a detached monitor must never open off-screen.
    const look = resolveTransparent(windowConfig.transparent);
    console.log('[window] displays:', screen.getAllDisplays().map((d) => JSON.stringify(d.workArea)).join(' '));
    console.log(`[window] restore geometry: ${x},${y} ${width}x${height} (opaque: ${!look.transparent} via ${look.source})`);
    const clampedRestore = this.clampToWorkArea(x, y, width, height);
    if (clampedRestore.x !== x || clampedRestore.y !== y) {
      console.log(`Window position outside visible displays; clamped to ${clampedRestore.x},${clampedRestore.y}.`);
      x = clampedRestore.x;
      y = clampedRestore.y;
    }

    const icon = appWindowIcon();
    const preloadMainPath = join(__dirname, '../preload/preload.generated.js');

    this.mainWindow = new BrowserWindow({
      width: width,
      height: height,
      minWidth: WINDOW_SIZE.MIN_WIDTH,
      minHeight: WINDOW_SIZE.MIN_HEIGHT,
      x: x,
      y: y,
      show: false,
      frame: false,
      transparent: look.transparent,
      backgroundColor: look.transparent ? '#00000000' : '#1a1d29',
      alwaysOnTop: windowConfig.alwaysOnTop ?? true,
      skipTaskbar: false,
      resizable: false,
      maximizable: false,
      minimizable: true,
      icon: icon,
      webPreferences: getWebPreferences(isDev, preloadMainPath),
      hasShadow: false,
    });

    bindWindowRole(this.mainWindow, 'launcher');

    // Set window properties
    this.mainWindow.setMenuBarVisibility(false);
    this.mainWindow.setAutoHideMenuBar(true);

    // Bind window events
    this.bindWindowEvents(this.mainWindow, 'main');

    attachRenderCrashRecovery(this.mainWindow, {
      role: 'launcher',
      recreate: async () => {
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.destroy();
        }
        this.mainWindow = null;
        await this.createMainWindow(false);
        await this.loadApp();
      },
    });

    this.mainWindow.webContents.on('did-start-loading', () => {
      this.launcherReady = false;
    });

    this.mainWindow.webContents.on('did-finish-load', () => {
      this.flushCaptureHandOff();
      this.flushComposeText();
      this.flushLauncherChat();
      this.flushLauncherEvents();
    });

    this.mainWindow.once('ready-to-show', () => {
      if (startHidden) {
        this.isHidden = true;
        console.log('Main window starting hidden in the tray (--hidden).');
        return;
      }
      this.mainWindow?.show();
      this.mainWindow?.focus();
    });

    return this.mainWindow;
  }
  async loadApp(){
    if (!this.mainWindow) return;

    if (isDev) {
      await this.mainWindow.loadURL(DEV_SERVER_URL);
    } else {
      const mainHtmlPath = join(__dirname, '../renderer/index.html');
      await this.mainWindow.loadFile(mainHtmlPath);
    }
  }

  async createSettingsWindow(): Promise<BrowserWindow> {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.focus();
      return this.settingsWindow;
    }

    // Find the display where the cursor is currently located (Active Screen)
    const cursorPoint = screen.getCursorScreenPoint();
    const activeDisplay = screen.getDisplayNearestPoint(cursorPoint);
    const { width: screenWidth, height: screenHeight, x: screenX, y: screenY } = activeDisplay.workArea;

    const width = Math.min(SETTINGS_WINDOW_SIZE.WIDTH, screenWidth);
    const height = Math.min(SETTINGS_WINDOW_SIZE.HEIGHT, screenHeight);

    const centerPos = getCenterPosition(
      width,
      height,
      screenWidth,
      screenHeight
    );

    // Add offset to position correctly on the active monitor
    const x = screenX + centerPos.x;
    const y = screenY + centerPos.y;

    const preloadSettingsPath = join(__dirname, '../preload/preload.generated.js');
    const settingsLook = resolveTransparent(this.configService.getConfig().window?.transparent);

    this.settingsWindow = new BrowserWindow({
      width: width,
      height: height,
      minWidth: SETTINGS_WINDOW_SIZE.MIN_WIDTH,
      minHeight: SETTINGS_WINDOW_SIZE.MIN_HEIGHT,
      x: x,
      y: y,
      show: false,
      frame: false,
      transparent: settingsLook.transparent,
      backgroundColor: settingsLook.transparent ? '#00000000' : '#1a1d29',
      alwaysOnTop: false,
      skipTaskbar: false,
      resizable: true,
      maximizable: true,
      minimizable: true,
      modal: false,
      hasShadow: !settingsLook.transparent,
      icon: appWindowIcon(),
      webPreferences: getWebPreferences(isDev, preloadSettingsPath),
      title: 'Desktop Assistant Settings',
    });

    bindWindowRole(this.settingsWindow, 'settings');
    this.settingsWindow.setMenuBarVisibility(false);

    this.settingsWindow.once('ready-to-show', () => {
      this.settingsWindow?.show();
      this.settingsWindow?.focus();
      // Keep the pending target until the renderer pulls it on mount: the
      // ready-to-show event can fire before the settings React tree exists.
      this.flushSettingsNav(true);
    });

    const settingsHtmlPath = join(__dirname, '../renderer/settings.html');
    if (isDev) {
      try {
        await this.settingsWindow.loadURL(`${DEV_SERVER_URL}/settings.html`);
      } catch {
        console.warn('Failed to load settings.html from dev server, trying file path...');
        await this.settingsWindow.loadFile(settingsHtmlPath);
      }
    } else {
      await this.settingsWindow.loadFile(settingsHtmlPath);
    }

    this.bindWindowEvents(this.settingsWindow, 'settings');

    attachRenderCrashRecovery(this.settingsWindow, {
      role: 'settings',
      recreate: () => {
        if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
          this.settingsWindow.destroy();
        }
        this.settingsWindow = null;
        void this.showSettingsWindow();
      },
    });

    this.settingsWindow.on('closed', () => {
      this.settingsWindow = null;
    });

    return this.settingsWindow;
  }

  /**
   * Mirrors the bus onto the HUD (plan 58 §4.2 + plan 62): the snapshots are
   * remembered and one sync decides visibility. The HUD and a visible chat
   * surface never share the screen; the hidden overlay stays alive as the
   * speech-bus audio endpoint.
   */
  async applySpeechSnapshot(snapshot: SpeechSnapshot): Promise<void> {
    this.speechSnapshot = snapshot;
    await this.syncSpeechHudVisibility();
  }

  /** Live presence feeds the same decision; idle is the only hidden live state. */
  async applyLiveSnapshot(snapshot: LiveSnapshot): Promise<void> {
    this.liveSnapshot = snapshot;
    await this.syncSpeechHudVisibility();
  }

  /**
   * Keep the dock up while a result is readable (`voice.hubResultAutoHideMs`),
   * so the result timer in the overlay and the window's fade agree.
   */
  public holdHubResult(durationMs: number): void {
    this.hubResult = true;
    if (this.hubResultTimer) {
      clearTimeout(this.hubResultTimer);
      this.hubResultTimer = null;
    }
    this.hubResultTimer = setTimeout(() => {
      this.hubResultTimer = null;
      this.hubResult = false;
      this.refreshSpeechHud();
    }, Math.max(0, durationMs));
    this.refreshSpeechHud();
  }

  public setHudBusy(active: boolean): void {
    if (this.hudBusy === active) {
      return;
    }
    this.hudBusy = active;
    this.refreshSpeechHud();
  }

  /** Re-evaluate the HUD after boot/config/window/style changes. */
  public refreshSpeechHud(): void {
    void this.syncSpeechHudVisibility();
  }

  private speechHudDecision(): {
    action: 'show' | 'hide' | 'fade';
    style: SpeechHudStyle;
    posture: SpeechHudPosture;
    chatSurfaceVisible: boolean;
  } {
    const voice = this.configService.getConfig().voice;
    const posture = voice?.speechHudPosture ?? 'auto';
    const style = voice?.speechHudStyle ?? 'card';
    const chatSurfaceVisible = this.areChatWindowsVisible();
    const action = this.hubHidden
      ? 'hide'
      : this.hubForceShow && !chatSurfaceVisible
        ? 'show'
        : decideSpeechHudVisibility({
            posture,
            style,
            chatSurfaceVisible,
            speechState: this.speechSnapshot.state,
            speechDismissed: this.speechSnapshot.dismissed === true,
            liveState: this.liveSnapshot.state,
            hudBusy: this.hudBusy,
            hubResult: this.hubResult,
          });
    return { action, style, posture, chatSurfaceVisible };
  }

  /** Mode + current visibility for the tray's HUD status line and toggle. */
  public speechHudStatus(): SpeechHudStatus {
    const { style, posture, chatSurfaceVisible } = this.speechHudDecision();
    const overlay = this.speechOverlay && !this.speechOverlay.isDestroyed() ? this.speechOverlay : null;
    return {
      style,
      posture,
      visible: !!overlay && overlay.isVisible(),
      hiddenByUser: this.hubHidden,
      forceShown: this.hubForceShow,
      chatSurfaceVisible,
    };
  }

  private notifyHudStatusChanged(): void {
    const status = this.speechHudStatus();
    const signature = [
      status.style,
      status.posture,
      status.visible ? '1' : '0',
      status.hiddenByUser ? '1' : '0',
      status.forceShown ? '1' : '0',
      status.chatSurfaceVisible ? '1' : '0',
    ].join('|');
    if (signature === this.hudStatusSignature) {
      return;
    }
    this.hudStatusSignature = signature;
    this.emit('hud-status-changed');
  }

  private async syncSpeechHudVisibility(): Promise<void> {
    if (this.isAppQuitting) {
      return;
    }
    const seq = (this.speechHudSyncSeq += 1);
    const { action } = this.speechHudDecision();
    const audioActive = this.speechSnapshot.state !== 'idle' || this.liveSnapshot.state !== 'idle';
    const existing = this.speechOverlay && !this.speechOverlay.isDestroyed();
    if (action !== 'show' && !audioActive && !existing) {
      this.cancelSpeechOverlayHide();
      this.hideTransportPopover();
      this.notifyHudStatusChanged();
      return;
    }
    const window = await this.ensureSpeechOverlayWindow();
    if (!window || window.isDestroyed() || seq !== this.speechHudSyncSeq) {
      this.notifyHudStatusChanged();
      return;
    }
    if (action === 'show') {
      this.cancelSpeechOverlayHide();
      if (!window.isVisible()) {
        this.positionSpeechOverlay(window);
        window.showInactive();
        window.setIgnoreMouseEvents(true);
        this.speechHudIgnoreMouse = true;
      }
      this.startSpeechHudHitPolling();
      this.updateSpeechHudMousePassthrough();
      this.syncTransportPopover(window);
      this.notifyHudStatusChanged();
      return;
    }
    this.hideTransportPopover();
    if (action === 'fade') {
      this.hideHubPopover();
      if (window.isVisible()) {
        this.startSpeechHudHitPolling();
        this.updateSpeechHudMousePassthrough();
        this.scheduleSpeechOverlayHide();
      } else {
        this.cancelSpeechOverlayHide();
        this.stopSpeechHudHitPolling();
      }
      this.notifyHudStatusChanged();
      return;
    }
    this.cancelSpeechOverlayHide();
    if (window.isVisible()) {
      window.hide();
    }
    this.stopSpeechHudHitPolling();
    this.hideHubPopover();
    this.hideTransportPopover();
    this.notifyHudStatusChanged();
  }

  public setSpeechHudHitRegions(regions: HudHitRegion[]): void {
    this.speechHudHitRegions = regions;
    if (this.currentSpeechHudStyle() === 'edge') {
      const face = regions.find((region) => region.width > 0 && region.height > 0);
      if (face) {
        const next = { width: face.width, height: face.height };
        const key = this.speechHudShapeKey();
        const changed =
          !this.speechHudFaceSize ||
          this.speechHudFaceKey !== key ||
          this.speechHudFaceSize.width !== next.width ||
          this.speechHudFaceSize.height !== next.height;
        this.speechHudFaceSize = next;
        this.speechHudFaceKey = key;
        if (changed) {
          this.resizeSpeechHudToFace();
        }
      }
    } else {
      this.speechHudFaceSize = null;
      this.speechHudFaceKey = '';
    }
    this.updateSpeechHudMousePassthrough();
  }

  private speechHudShapeKey(): string {
    const voice = this.configService.getConfig().voice;
    const style = voice?.speechHudStyle ?? 'card';
    const side = voice?.speechHudEdgeSide ?? 'right';
    const dock = this.speechHudDock();
    const size = dock.size;
    return [
      style,
      side,
      dock.text ? '1' : '0',
      size?.mode ?? '',
      size?.faceWidth ?? '',
      size?.controlSize ?? '',
      size?.textSize ?? '',
      size?.gap ?? '',
    ].join('|');
  }

  private resizeSpeechHudToFace(): void {
    const window = this.speechOverlay;
    if (!window || window.isDestroyed() || !window.isVisible() || this.speechHudDrag) {
      return;
    }
    if (this.currentSpeechHudStyle() !== 'edge' || !this.speechHudFaceSize) {
      return;
    }
    const display = this.speechHudDisplay(window);
    const bounds = this.speechHudBounds(display.workArea);
    const current = window.getBounds();
    if (
      current.x === bounds.x &&
      current.y === bounds.y &&
      current.width === bounds.width &&
      current.height === bounds.height
    ) {
      return;
    }
    this.applySpeechHudBounds(window, bounds);
  }

  private startSpeechHudHitPolling(): void {
    if (this.speechHudHitTimer) {
      return;
    }
    this.speechHudPointer.start((point) => {
      this.speechHudCursorPoint = point;
      this.updateSpeechHudMousePassthrough();
    });
    this.speechHudHitTimer = setInterval(() => this.updateSpeechHudMousePassthrough(), 20);
    this.speechHudHitTimer.unref?.();
  }

  private stopSpeechHudHitPolling(): void {
    if (this.speechHudHitTimer) {
      clearInterval(this.speechHudHitTimer);
      this.speechHudHitTimer = null;
    }
    this.speechHudPointer.stop();
    this.speechHudCursorPoint = null;
    this.speechHudIgnoreMouse = null;
  }

  /** Transparent glow/shadow pixels must fall through to the window behind.
   * X11 has no renderer-side hover detection for an ignored window, so main
   * polls the cursor against the overlay's reported interactive rectangles. */
  private updateSpeechHudMousePassthrough(): void {
    const window = this.speechOverlay;
    if (!window || window.isDestroyed() || !window.isVisible()) {
      return;
    }
    if (this.speechHudDrag) {
      if (this.speechHudIgnoreMouse !== false) {
        window.setIgnoreMouseEvents(false);
        this.speechHudIgnoreMouse = false;
      }
      return;
    }
    const cursor = this.speechHudCursorPoint ?? screen.getCursorScreenPoint();
    const bounds = window.getBounds();
    const x = cursor.x - bounds.x;
    const y = cursor.y - bounds.y;
    const inside = this.speechHudHitRegions.some(
      (region) =>
        x >= region.x &&
        x < region.x + region.width &&
        y >= region.y &&
        y < region.y + region.height
    );
    const ignore = !inside;
    if (ignore === this.speechHudIgnoreMouse) {
      return;
    }
    window.setIgnoreMouseEvents(ignore);
    this.speechHudIgnoreMouse = ignore;
  }

  private scheduleSpeechOverlayHide(): void {
    if (!this.speechOverlay || this.speechOverlay.isDestroyed()) {
      return;
    }
    this.cancelSpeechOverlayHide();
    this.speechHideTimer = setTimeout(() => {
      this.speechHideTimer = null;
      this.hideHubPopover();
      if (this.speechOverlay && !this.speechOverlay.isDestroyed()) {
        this.speechOverlay.hide();
      }
      this.stopSpeechHudHitPolling();
      this.notifyHudStatusChanged();
    }, 1500);
  }

  private cancelSpeechOverlayHide(): void {
    if (this.speechHideTimer) {
      clearTimeout(this.speechHideTimer);
      this.speechHideTimer = null;
    }
  }

  private speechHudDisplay(window?: BrowserWindow | null): Electron.Display {
    const savedId = this.configService.getConfig().voice?.speechHudDisplayId ?? null;
    const fallback =
      window && !window.isDestroyed() && window.isVisible()
        ? screen.getDisplayMatching(window.getBounds())
        : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    return chooseSpeechHudDisplay(savedId, screen.getAllDisplays(), fallback);
  }

  private positionSpeechOverlay(window: BrowserWindow): void {
    this.applySpeechHudBounds(window, this.speechHudBounds(this.speechHudDisplay(window).workArea));
  }

  /**
   * Applies HUD bounds to the frameless window. A `resizable: false` window
   * carries min=max size hints, so X11 WMs ignore a resize; the size hint is
   * lifted for the single `setBounds` call and restored immediately (one
   * call, the X11 law).
   */
  private applySpeechHudBounds(
    window: BrowserWindow,
    bounds: { x: number; y: number; width: number; height: number }
  ): void {
    const current = window.getBounds();
    const sizeChanged = current.width !== bounds.width || current.height !== bounds.height;
    if (sizeChanged) {
      window.setResizable(true);
    }
    window.setBounds(bounds);
    if (sizeChanged) {
      window.setResizable(false);
    }
  }

  private speechHudBounds(workArea: { x: number; y: number; width: number; height: number }) {
    const voice = this.configService.getConfig().voice;
    const style = voice?.speechHudStyle ?? 'card';
    return computeSpeechHudBoundsForStyle({
      placement: {
        style,
        corner: voice?.speechHudCorner ?? 'bottom-right',
        edge: {
          side: voice?.speechHudEdgeSide ?? 'right',
          ratio: voice?.speechHudEdgeRatio ?? 0.5,
        },
        dot: {
          xRatio: voice?.speechHudDotXRatio ?? 1,
          yRatio: voice?.speechHudDotYRatio ?? 1,
        },
      },
      workArea,
      dock: this.speechHudDock(),
      ...(style === 'edge' && this.speechHudFaceSize ? { face: this.speechHudFaceSize } : {}),
    });
  }

  /**
   * One window, re-bounded on style switch (plan 58 addendum): the overlay is
   * never recreated for a style change — a single `setBounds` per change (the
   * X11 law for a frameless `resizable: false` window).
   */
  public applyHudContentProtection(): void {
    const protectedNow = this.configService.getConfig().voice?.hudContentProtection === true;
    if (this.speechOverlay && !this.speechOverlay.isDestroyed()) {
      this.speechOverlay.setContentProtection(protectedNow);
    }
    if (this.hubPopover && !this.hubPopover.isDestroyed()) {
      this.hubPopover.setContentProtection(protectedNow);
    }
  }

  /**
   * One presence surface, re-shaped on a style change. X11 WMs ignore size
   * changes for a `resizable: false` frameless window (the min=max size
   * hints win even with the hint lifted around `setBounds`), so a size
   * change recreates the window at the new style while a same-size change
   * only repositions. Audio continuity is kept by the overlay's mount
   * resync (`speech:current-chunk`), which resumes the current chunk.
   */
  public applySpeechHudStyle(): void {
    if (!this.speechHudDrag) {
      this.sendEdgePreview(null);
    }
    this.applyHudContentProtection();
    const style = this.currentSpeechHudStyle();
    if (
      style !== 'edge' ||
      (this.speechHudFaceSize && this.speechHudFaceKey !== this.speechHudShapeKey())
    ) {
      this.speechHudFaceSize = null;
      this.speechHudFaceKey = '';
    }
    if (!this.speechOverlay || this.speechOverlay.isDestroyed()) {
      return;
    }
    const display = this.speechHudDisplay(this.speechOverlay);
    const bounds = this.speechHudBounds(display.workArea);
    const current = this.speechOverlay.getBounds();
    if (current.width === bounds.width && current.height === bounds.height) {
      this.applySpeechHudBounds(this.speechOverlay, bounds);
      this.refreshSpeechHud();
      return;
    }
    this.destroySpeechOverlay();
    void this.ensureSpeechOverlayWindow().then((window) => {
      if (!window) {
        return;
      }
      this.applySpeechHudBounds(window, this.speechHudBounds(display.workArea));
      this.refreshSpeechHud();
    });
  }

  public beginSpeechHudDrag(x: number, y: number): void {
    if (!this.speechOverlay || this.speechOverlay.isDestroyed()) {
      return;
    }
    const origin = this.speechOverlay.getBounds();
    const voice = this.configService.getConfig().voice;
    const side = voice?.speechHudEdgeSide ?? 'right';
    const vertical = isVerticalEdge(side);
    this.clearEdgeSwitchTimer();
    this.hideTransportPopover();
    this.sendEdgePreview(side);
    if (this.speechHudIgnoreMouse !== false) {
      this.speechOverlay.setIgnoreMouseEvents(false);
      this.speechHudIgnoreMouse = false;
    }
    this.speechHudDrag = {
      origin,
      startCursor: { x, y },
      lastCursor: { x, y },
      side,
      grabOffset: vertical ? y - origin.y : x - origin.x,
      candidate: null,
      blockedSide: null,
      lastSwitchAt: 0,
      moved: 0,
    };
  }

  private clearEdgeSwitchTimer(): void {
    if (this.edgeSwitchTimer) {
      clearTimeout(this.edgeSwitchTimer);
      this.edgeSwitchTimer = null;
    }
  }

  private sendEdgePreview(side: SpeechHudEdgeSide | null): void {
    BrowserWindow.getAllWindows().forEach((window) => {
      if (!window.isDestroyed() && roleForWebContents(window.webContents.id) === 'overlay') {
        window.webContents.send('hud:edge-preview', { side });
      }
    });
  }

  private positionEdgeDrag(
    drag: NonNullable<WindowManager['speechHudDrag']>,
    cursor: { x: number; y: number },
    workArea: { x: number; y: number; width: number; height: number }
  ): void {
    if (!this.speechOverlay || this.speechOverlay.isDestroyed()) {
      return;
    }
    const width = drag.origin.width;
    const height = drag.origin.height;
    const clamp = (value: number, min: number, max: number): number =>
      Math.min(Math.max(value, min), max);
    if (isVerticalEdge(drag.side)) {
      const y = clamp(cursor.y - drag.grabOffset, workArea.y, workArea.y + workArea.height - height);
      const x = drag.side === 'left' ? workArea.x : workArea.x + workArea.width - width;
      this.applySpeechHudBounds(this.speechOverlay, {
        x: Math.round(x),
        y: Math.round(y),
        width,
        height,
      });
      return;
    }
    const x = clamp(cursor.x - drag.grabOffset, workArea.x, workArea.x + workArea.width - width);
    const y = drag.side === 'top' ? workArea.y : workArea.y + workArea.height - height;
    this.applySpeechHudBounds(this.speechOverlay, {
      x: Math.round(x),
      y: Math.round(y),
      width,
      height,
    });
  }

  private switchSpeechHudEdge(
    drag: NonNullable<WindowManager['speechHudDrag']>,
    side: SpeechHudEdgeSide,
    cursor: { x: number; y: number },
    workArea: { x: number; y: number; width: number; height: number }
  ): void {
    if (side === drag.side) {
      return;
    }
    const previous = drag.side;
    const sameOrientation = isVerticalEdge(previous) === isVerticalEdge(side);
    if (!sameOrientation) {
      drag.grabOffset = isVerticalEdge(side) ? drag.origin.height / 2 : drag.origin.width / 2;
    }
    drag.side = side;
    drag.blockedSide = previous;
    drag.lastSwitchAt = Date.now();
    drag.candidate = null;
    this.clearEdgeSwitchTimer();
    this.sendEdgePreview(side);
    this.positionEdgeDrag(drag, cursor, workArea);
  }

  private maybeSwitchSpeechHudEdge(
    drag: NonNullable<WindowManager['speechHudDrag']>,
    cursor: { x: number; y: number },
    workArea: { x: number; y: number; width: number; height: number }
  ): void {
    if (drag.moved < EDGE_SWITCH_MIN_DRAG_PX) {
      return;
    }
    if (Date.now() - drag.lastSwitchAt < EDGE_SWITCH_COOLDOWN_MS) {
      return;
    }
    const target = edgeSwitchTarget({
      cursor,
      workArea,
      currentSide: drag.side,
      blockedSide: drag.blockedSide,
    });
    if (target && !this.speechHudDock().text && isVerticalEdge(target.side) !== isVerticalEdge(drag.side)) {
      drag.candidate = null;
      this.clearEdgeSwitchTimer();
      return;
    }
    if (!target) {
      drag.candidate = null;
      this.clearEdgeSwitchTimer();
      return;
    }
    if (drag.candidate?.side !== target.side) {
      drag.candidate = { side: target.side, since: Date.now() };
      this.clearEdgeSwitchTimer();
      this.edgeSwitchTimer = setTimeout(() => {
        this.edgeSwitchTimer = null;
        const active = this.speechHudDrag;
        if (!active?.candidate) {
          return;
        }
        const display = screen.getDisplayNearestPoint(active.lastCursor);
        const next = edgeSwitchTarget({
          cursor: active.lastCursor,
          workArea: display.workArea,
          currentSide: active.side,
          blockedSide: active.blockedSide,
        });
        if (next?.side === active.candidate.side && active.moved >= EDGE_SWITCH_MIN_DRAG_PX) {
          this.switchSpeechHudEdge(active, next.side, active.lastCursor, display.workArea);
        }
      }, EDGE_SWITCH_DWELL_MS);
    }
    if (drag.candidate && Date.now() - drag.candidate.since >= EDGE_SWITCH_DWELL_MS) {
      this.switchSpeechHudEdge(drag, target.side, cursor, workArea);
    }
  }

  public moveSpeechHudDrag(x: number, y: number): void {
    const drag = this.speechHudDrag;
    if (!drag || !this.speechOverlay || this.speechOverlay.isDestroyed()) {
      return;
    }
    const style = this.configService.getConfig().voice?.speechHudStyle ?? 'card';
    const display = screen.getDisplayNearestPoint({ x, y });
    drag.lastCursor = { x, y };
    drag.moved = Math.max(drag.moved, Math.hypot(x - drag.startCursor.x, y - drag.startCursor.y));
    if (style !== 'edge') {
      this.applySpeechHudBounds(
        this.speechOverlay,
        dragHudBounds({
          style,
          origin: drag.origin,
          dx: x - drag.startCursor.x,
          dy: y - drag.startCursor.y,
          workArea: display.workArea,
        })
      );
      return;
    }
    this.maybeSwitchSpeechHudEdge(drag, { x, y }, display.workArea);
    this.positionEdgeDrag(drag, { x, y }, display.workArea);
  }

  public endSpeechHudDrag(): void {
    const drag = this.speechHudDrag;
    this.speechHudDrag = null;
    this.clearEdgeSwitchTimer();
    if (!drag || !this.speechOverlay || this.speechOverlay.isDestroyed()) {
      return;
    }
    const display = screen.getDisplayNearestPoint(drag.lastCursor);
    const voice = this.configService.getConfig().voice;
    const style: SpeechHudStyle = voice?.speechHudStyle ?? 'card';
    const side = drag.side;
    const placement = dropHudPlacement({
      style,
      bounds: this.speechOverlay.getBounds(),
      workArea: display.workArea,
      edgeSide: side,
    });
    this.applySpeechHudBounds(
      this.speechOverlay,
      computeSpeechHudBoundsForStyle({
        placement: {
          style,
          corner: placement.corner ?? voice?.speechHudCorner ?? 'bottom-right',
          edge: placement.edge,
          dot: placement.dot,
        },
        workArea: display.workArea,
        dock: this.speechHudDock(),
        ...(style === 'edge' && this.speechHudFaceSize ? { face: this.speechHudFaceSize } : {}),
      })
    );
    void this.persistSpeechHudPlacement({ ...placement, displayId: display.id }).finally(() => {
      this.sendEdgePreview(side);
      this.refreshSpeechHud();
    });
  }

  public cancelSpeechHudDrag(): void {
    const drag = this.speechHudDrag;
    this.speechHudDrag = null;
    this.clearEdgeSwitchTimer();
    const side = this.configService.getConfig().voice?.speechHudEdgeSide ?? 'right';
    this.sendEdgePreview(side);
    if (!drag || !this.speechOverlay || this.speechOverlay.isDestroyed()) {
      return;
    }
    this.applySpeechHudBounds(this.speechOverlay, drag.origin);
    this.resizeSpeechHudToFace();
    this.refreshSpeechHud();
  }

  private async persistSpeechHudPlacement(placement: {
    corner?: string;
    edge?: { side: SpeechHudEdgeSide; ratio: number };
    dot?: { xRatio: number; yRatio: number };
    displayId?: number;
  }): Promise<void> {
    const current = this.configService.getConfig();
    const voice = { ...current.voice };
    if (placement.corner) {
      voice.speechHudCorner = placement.corner as typeof voice.speechHudCorner;
    }
    if (placement.edge) {
      voice.speechHudEdgeSide = placement.edge.side;
      voice.speechHudEdgeRatio = placement.edge.ratio;
    }
    if (placement.dot) {
      voice.speechHudDotXRatio = placement.dot.xRatio;
      voice.speechHudDotYRatio = placement.dot.yRatio;
    }
    if (typeof placement.displayId === 'number') {
      voice.speechHudDisplayId = placement.displayId;
    }
    try {
      await this.configService.updateConfig({ ...current, voice });
      if (this.speechHudFaceSize) {
        this.speechHudFaceKey = this.speechHudShapeKey();
      }
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
          window.webContents.send('config-updated', {
            voice: {
              speechHudCorner: voice.speechHudCorner,
              speechHudEdgeSide: voice.speechHudEdgeSide,
              speechHudEdgeRatio: voice.speechHudEdgeRatio,
              speechHudDotXRatio: voice.speechHudDotXRatio,
              speechHudDotYRatio: voice.speechHudDotYRatio,
              speechHudDisplayId: voice.speechHudDisplayId,
            },
          });
        }
      }
    } catch (error) {
      console.warn('Failed to persist speech HUD position:', error);
    }
  }

  /** The style the overlay window is currently shaped for (tests + drag math). */
  public currentSpeechHudStyle(): SpeechHudStyle {
    return this.configService.getConfig().voice?.speechHudStyle ?? 'card';
  }

  /**
   * The HUD's right-click menu (plan 58 addendum): the tiny textless
   * surfaces gain navigation and style switching without another control.
   * Popup hangs off the overlay so the menu is owned by its window while
   * still being able to extend past the orb.
   */
  public setHudMenuControls(controls: {
    togglePause: () => void;
    stopSpeech: () => void;
    endLive: () => void;
  }): void {
    this.hudMenuControls = controls;
  }

  public showSpeechHudMenu(): void {
    const voice = this.configService.getConfig().voice;
    const style = voice?.speechHudStyle ?? 'card';
    const keepOnScreen = voice?.speechHudPosture === 'pinned';
    const menu = Menu.buildFromTemplate(
      buildSpeechHudMenuTemplate({
        style,
        captureStyle: this.configService.getConfig().behavior?.captureStyle ?? 'window',
        sizePreset: voice?.hudSizePreset ?? 'comfort',
        keepOnScreen,
        speechActive: this.speechSnapshot.state !== 'idle' && this.hudMenuControls !== null,
        speechPaused: this.speechSnapshot.state === 'paused',
        liveActive: this.liveSnapshot.state !== 'idle' && this.hudMenuControls !== null,
        actions: {
          togglePause: () => this.hudMenuControls?.togglePause(),
          stopSpeech: () => this.hudMenuControls?.stopSpeech(),
          endLive: () => this.hudMenuControls?.endLive(),
          openAssistant: () => this.showMainWindow(),
          openHudSettings: () => this.showSettingsWindow({ tab: 'hub' }),
          openSpeechSettings: () => this.showSettingsWindow({ tab: 'voice' }),
          selectSize: (preset) => void this.updateSpeechHudVoice({ hudSizePreset: preset }),
          openQuickActions: () => void this.showHubPopover(),
          hideHub: () => this.hideSpeechHudForSession(),
          selectStyle: (next) => void this.updateSpeechHudVoice({ speechHudStyle: next }),
          selectCaptureStyle: (next) => void this.updateBehaviorCaptureStyle(next),
          toggleKeepOnScreen: () =>
            void this.updateSpeechHudVoice({
              speechHudPosture: this.configService.getConfig().voice?.speechHudPosture === 'pinned' ? 'auto' : 'pinned',
            }),
        },
      })
    );
    const overlay = this.speechOverlay && !this.speechOverlay.isDestroyed() ? this.speechOverlay : null;
    if (overlay) {
      menu.popup({ window: overlay });
    } else {
      menu.popup();
    }
  }

  /** The HUD menu's capture style: persisted like any other setting. */
  private async updateBehaviorCaptureStyle(style: 'window' | 'region' | 'display'): Promise<void> {
    const current = this.configService.getConfig();
    try {
      await this.configService.updateConfig({
        ...current,
        behavior: { ...current.behavior, captureStyle: style },
      });
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
          window.webContents.send('config-updated', { behavior: { captureStyle: style } });
        }
      }
    } catch (error) {
      console.warn('Failed to update the capture style from the HUD:', error);
    }
  }

  /**
   * HUD-originated voice changes (style / posture) go through the same
   * config write as Settings: persist, tell every renderer, then re-shape
   * the overlay when the style changes its window size. The tray label is
   * refreshed by `hud-style-changed`.
   */
  /** Clear the session-only hide/force-show bits so posture drives visibility. */
  public resetSpeechHudOverrides(): void {
    this.hubHidden = false;
    this.hubForceShow = false;
    this.notifyHudStatusChanged();
  }

  private async updateSpeechHudVoice(patch: Partial<AppConfig['voice']>): Promise<void> {
    const current = this.configService.getConfig();
    try {
      await this.configService.updateConfig({ ...current, voice: { ...current.voice, ...patch } });
      if (patch.speechHudPosture !== undefined) {
        this.hubHidden = false;
        this.hubForceShow = false;
      }
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
          window.webContents.send('config-updated', { voice: patch });
        }
      }
      if (patch.speechHudStyle || patch.hudSizePreset || patch.hudCustomSize) {
        this.applySpeechHudStyle();
      }
      if (patch.speechHudStyle) {
        this.emit('hud-style-changed');
      }
      this.refreshSpeechHud();
      this.notifyHudStatusChanged();
    } catch (error) {
      console.warn('Failed to update the HUD from its menu:', error);
    }
  }

  private ensureSpeechOverlayWindow(): Promise<BrowserWindow | null> {
    if (this.speechOverlay && !this.speechOverlay.isDestroyed()) {
      return Promise.resolve(this.speechOverlay);
    }
    if (!this.speechOverlayPending) {
      this.speechOverlayPending = this.createSpeechOverlayWindow().finally(() => {
        this.speechOverlayPending = null;
      });
    }
    return this.speechOverlayPending;
  }

  private async createSpeechOverlayWindow(): Promise<BrowserWindow | null> {
    const style = this.currentSpeechHudStyle();
    const edgeSide = this.configService.getConfig().voice?.speechHudEdgeSide ?? 'right';
    const windowConfig = this.configService.getConfig().window;
    const look = resolveTransparent(windowConfig?.transparent);
    const transparent = speechHudTransparentFor({
      style,
      look,
      explicitlySet: windowConfig?.transparentSet === true,
    });
    const preloadPath = join(__dirname, '../preload/preload.generated.js');
    const window = new BrowserWindow(
      buildSpeechOverlayWindowOptions({
        isDev,
        preloadPath,
        transparent,
        style,
        edgeSide,
        dock: this.speechHudDock(),
      })
    );
    bindWindowRole(window, 'overlay');
    window.setAlwaysOnTop(true, SPEECH_OVERLAY_ALWAYS_ON_TOP_LEVEL);
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (this.configService.getConfig().voice?.hudContentProtection === true) {
      window.setContentProtection(true);
    }
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    attachRenderCrashRecovery(window, {
      role: 'overlay',
      recreate: () => {
        if (this.speechOverlay && !this.speechOverlay.isDestroyed()) {
          this.speechOverlay.destroy();
        }
        this.speechOverlay = null;
        this.speechHudFaceSize = null;
        this.speechHudFaceKey = '';
        void this.ensureSpeechOverlayWindow();
      },
    });
    window.on('closed', () => {
      if (this.speechOverlay === window) {
        this.stopSpeechHudHitPolling();
        this.speechHudFaceSize = null;
        this.speechHudFaceKey = '';
        this.speechOverlay = null;
      }
    });
    const overlayHtmlPath = join(__dirname, '../renderer/speech-overlay.html');
    const query = transparent ? '' : '?opaque=1';
    try {
      if (isDev) {
        await window.loadURL(`${DEV_SERVER_URL}/speech-overlay.html${query}`);
      } else {
        await window.loadFile(overlayHtmlPath, transparent ? undefined : { query: { opaque: '1' } });
      }
    } catch (error) {
      console.warn('Failed to load speech-overlay.html:', error);
    }
    this.speechOverlay = window;
    if (!this.speechMetricsBound) {
      this.speechMetricsBound = true;
      screen.on('display-metrics-changed', this.handleDisplayMetricsChanged);
    }
    return window;
  }

  private readonly handleDisplayMetricsChanged = (): void => {
    if (this.speechOverlay && !this.speechOverlay.isDestroyed() && this.speechOverlay.isVisible()) {
      this.positionSpeechOverlay(this.speechOverlay);
    }
    this.refreshSpeechHud();
  };

  private async ensureTransportPopover(): Promise<BrowserWindow | null> {
    if (this.transportPopover && !this.transportPopover.isDestroyed()) {
      return this.transportPopover;
    }
    if (!this.transportPopoverPending) {
      this.transportPopoverPending = this.createTransportPopoverWindow().finally(() => {
        this.transportPopoverPending = null;
      });
    }
    return this.transportPopoverPending;
  }

  private async createTransportPopoverWindow(): Promise<BrowserWindow | null> {
    const preloadPath = join(__dirname, '../preload/preload.generated.js');
    const window = new BrowserWindow(
      buildTransportPopoverWindowOptions({ isDev, preloadPath })
    );
    bindWindowRole(window, 'transport');
    window.setAlwaysOnTop(true, SPEECH_OVERLAY_ALWAYS_ON_TOP_LEVEL);
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (this.configService.getConfig().voice?.hudContentProtection === true) {
      window.setContentProtection(true);
    }
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.on('closed', () => {
      if (this.transportPopover === window) {
        this.transportPopover = null;
      }
    });
    try {
      if (isDev) {
        await window.loadURL(`${DEV_SERVER_URL}/transport-popover.html`);
      } else {
        await window.loadFile(join(__dirname, '../renderer/transport-popover.html'));
      }
    } catch (error) {
      console.warn('Failed to load transport-popover.html:', error);
    }
    this.transportPopover = window;
    return window;
  }

  private hideTransportPopover(): void {
    if (this.transportPopover && !this.transportPopover.isDestroyed() && this.transportPopover.isVisible()) {
      this.transportPopover.hide();
    }
  }

  private syncTransportPopover(_overlay: BrowserWindow): void {
    // Built-in playback is a dock state, not a transport popup. The reserved
    // transport surface stays dormant for future mini-app action surfaces.
    this.hideTransportPopover();
  }

  /** The hub popover (plan 65): a separate window anchored to the dock. */
  public async ensureHubPopover(): Promise<BrowserWindow | null> {
    if (this.hubPopover && !this.hubPopover.isDestroyed()) {
      return this.hubPopover;
    }
    if (!this.hubPopoverPending) {
      this.hubPopoverPending = this.createHubPopoverWindow().finally(() => {
        this.hubPopoverPending = null;
      });
    }
    return this.hubPopoverPending;
  }

  private async createHubPopoverWindow(): Promise<BrowserWindow | null> {
    const preloadPath = join(__dirname, '../preload/preload.generated.js');
    const window = new BrowserWindow(buildHubPopoverWindowOptions({ isDev, preloadPath }));
    this.hubPopover = window;
    bindWindowRole(window, 'hub');
    window.setAlwaysOnTop(true, SPEECH_OVERLAY_ALWAYS_ON_TOP_LEVEL);
    if (this.configService.getConfig().voice?.hudContentProtection === true) {
      window.setContentProtection(true);
    }
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.on('closed', () => {
      if (this.hubPopover === window) {
        this.hubPopover = null;
      }
    });
    const htmlPath = join(__dirname, '../renderer/hub-popover.html');
    try {
      if (isDev) {
        await window.loadURL(`${DEV_SERVER_URL}/hub-popover.html`);
      } else {
        await window.loadFile(htmlPath);
      }
    } catch (error) {
      console.warn('Failed to load hub-popover.html:', error);
    }
    return window;
  }

  public async showHubPopover(): Promise<void> {
    const window = await this.ensureHubPopover();
    if (!window || window.isDestroyed()) {
      return;
    }
    this.hideTransportPopover();
    this.positionHubPopover(window);
    if (!window.isVisible()) {
      window.showInactive();
    }
  }

  public hideHubPopover(): void {
    if (this.hubPopover && !this.hubPopover.isDestroyed() && this.hubPopover.isVisible()) {
      this.hubPopover.hide();
    }
  }

  public toggleHubPopover(): void {
    if (this.hubPopover && !this.hubPopover.isDestroyed() && this.hubPopover.isVisible()) {
      this.hideHubPopover();
      return;
    }
    void this.showHubPopover();
  }

  private positionHubPopover(window: BrowserWindow): void {
    const overlay = this.speechOverlay && !this.speechOverlay.isDestroyed() ? this.speechOverlay : null;
    const display = overlay ? screen.getDisplayMatching(overlay.getBounds()) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const area = display.workArea;
    const size = HUB_POPOVER_SIZE;
    const anchor = overlay
      ? overlay.getBounds()
      : { x: area.x + area.width - size.width - 18, y: area.y + area.height - size.height - 18, width: size.width, height: size.height };
    const voice = this.configService.getConfig().voice;
    const style = voice?.speechHudStyle ?? 'card';
    const side = voice?.speechHudEdgeSide ?? 'right';
    let x = anchor.x + anchor.width - size.width;
    let y = anchor.y + anchor.height - size.height;
    if (style === 'edge') {
      if (side === 'right') {
        x = anchor.x - size.width - 8;
        y = anchor.y + Math.round((anchor.height - size.height) / 2);
      } else if (side === 'left') {
        x = anchor.x + anchor.width + 8;
        y = anchor.y + Math.round((anchor.height - size.height) / 2);
      } else if (side === 'top') {
        x = anchor.x + anchor.width - size.width;
        y = anchor.y + anchor.height + 8;
      } else {
        x = anchor.x + anchor.width - size.width;
        y = anchor.y - size.height - 8;
      }
    } else if (anchor.y - size.height - 8 >= area.y) {
      x = anchor.x + anchor.width - size.width;
      y = anchor.y - size.height - 8;
    } else {
      x = anchor.x + anchor.width - size.width;
      y = anchor.y + anchor.height + 8;
    }
    const clampX = Math.min(Math.max(x, area.x + 8), area.x + area.width - size.width - 8);
    const clampY = Math.min(Math.max(y, area.y + 8), area.y + area.height - size.height - 8);
    window.setBounds({ x: Math.round(clampX), y: Math.round(clampY), width: size.width, height: size.height });
  }

  /** Hide the hub until the user summons it again (tray Show the HUD). */
  public hideSpeechHudForSession(): void {
    this.hubHidden = true;
    this.hubForceShow = false;
    this.hideHubPopover();
    this.refreshSpeechHud();
    this.notifyHudStatusChanged();
  }

  public showSpeechHud(): void {
    this.hubHidden = false;
    this.hubForceShow = true;
    this.hideHubPopover();
    this.refreshSpeechHud();
    this.notifyHudStatusChanged();
  }

  public toggleSpeechHud(): void {
    const { hiddenByUser, posture, forceShown } = this.speechHudStatus();
    if (hiddenByUser || (posture === 'never' && !forceShown)) {
      this.showSpeechHud();
    } else {
      this.hideSpeechHudForSession();
    }
  }

  public setSpeechHudPosture(posture: SpeechHudPosture): void {
    void this.updateSpeechHudVoice({ speechHudPosture: posture });
  }

  /** Wide-dock config: text mode plus the resolved size preset. */
  private speechHudDock(): SpeechHudDock {
    const voice = this.configService.getConfig().voice;
    const size = hudSizeTokens(voice?.hudSizePreset ?? 'comfort', voice?.hudCustomSize);
    const text = voice?.hubDockText === 'latest';
    return { text, width: text ? size.faceWidth : 30, size };
  }

  private sendLauncherEvent(channel: string, ...args: unknown[]): void {
    this.pendingLauncherEvents.push({ channel, args });
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      void this.createMainWindow(false)
        .then(() => this.loadApp())
        .then(() => this.flushLauncherEvents());
      return;
    }
    this.showMainWindow();
    this.flushLauncherEvents();
  }

  private flushLauncherEvents(): void {
    const window = this.mainWindow;
    if (!window || window.isDestroyed() || !this.launcherReady || this.pendingLauncherEvents.length === 0) {
      return;
    }
    if (window.webContents.isLoading()) {
      return;
    }
    const events = this.pendingLauncherEvents;
    this.pendingLauncherEvents = [];
    for (const event of events) {
      window.webContents.send(event.channel, ...event.args);
    }
  }

  /** Tell the HUD what is waiting in its draft (badge + dictation attachment). */
  public sendHudDraft(summary: { count: number; hasImage: boolean; label: string | null }): void {
    const overlay = this.speechOverlay;
    if (overlay && !overlay.isDestroyed()) {
      overlay.webContents.send('hud:draft', summary);
    }
  }

  /** The HUD owns dictation while it is up; the launcher is only the no-HUD fallback. */
  public startDictation(): void {
    const overlay = this.speechOverlay;
    const style = this.currentSpeechHudStyle();
    if (
      overlay &&
      !overlay.isDestroyed() &&
      overlay.isVisible() &&
      (style === 'edge' || style === 'dot')
    ) {
      overlay.webContents.send('hud:start-dictation');
      return;
    }
    this.sendLauncherEvent('launcher:start-dictation');
  }

  /** Open the launcher with a hub translation result in the composer. */
  public openLauncherWithText(text: string): void {
    this.sendLauncherEvent('launcher:open-with-text', text);
  }

  /**
   * The hidden live host (plan 61): owns the mic/VAD and live reply playback
   * so no visible window is the engine. Created lazily, kept for the app
   * session, never shown; a crash ends the live session instead of silently
   * resurrecting audio.
   */
  public async ensureLiveHost(): Promise<BrowserWindow | null> {
    if (this.liveHost && !this.liveHost.isDestroyed()) {
      return this.liveHost;
    }
    if (!this.liveHostPending) {
      this.liveHostPending = this.createLiveHostWindow().finally(() => {
        this.liveHostPending = null;
      });
    }
    return this.liveHostPending;
  }

  private async createLiveHostWindow(): Promise<BrowserWindow | null> {
    const preloadPath = join(__dirname, '../preload/preload.generated.js');
    const window = new BrowserWindow(buildLiveHostWindowOptions({ isDev, preloadPath }));
    // Assign before loading: the host's `live-host:ready` can arrive while
    // `loadURL` is still pending, and the ready flush needs the reference.
    this.liveHost = window;
    bindWindowRole(window, 'live-host');
    window.webContents.setBackgroundThrottling(false);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('render-process-gone', () => {
      if (this.isAppQuitting) {
        return;
      }
      this.liveHostReady = false;
      this.pendingLiveHostStart = null;
      this.pendingLiveHostSpeak = null;
      if (this.liveHost === window) {
        this.liveHost = null;
      }
      if (!window.isDestroyed()) {
        window.destroy();
      }
      this.emit('live-host-gone');
    });
    window.on('closed', () => {
      if (this.liveHost === window) {
        this.liveHost = null;
        this.liveHostReady = false;
      }
    });
    const htmlPath = join(__dirname, '../renderer/live-host.html');
    try {
      if (isDev) {
        await window.loadURL(`${DEV_SERVER_URL}/live-host.html`);
      } else {
        await window.loadFile(htmlPath);
      }
    } catch (error) {
      console.warn('Failed to load live-host.html:', error);
    }
    return window;
  }

  /** The host mounted and can receive commands; flush the pending start/speak. */
  public markLiveHostReady(): void {
    this.liveHostReady = true;
    this.flushLiveHost();
  }

  public startLiveHost(): void {
    const voice = this.configService.getConfig().voice;
    this.pendingLiveHostSpeak = null;
    this.pendingLiveHostStart = {
      bargeInOnSpeakers: voice?.bargeInOnSpeakers === true,
      spokenMaxChars: voice?.liveSpokenMaxChars ?? LIVE_SPOKEN_MAX_CHARS,
      ...(process.env.DESKTOP_ASSISTANT_LIVE_HOST_FAIL === 'mic_denied' ? { failure: 'mic_denied' as const } : {}),
    };
    if (!this.liveHostReady) {
      void this.ensureLiveHost();
    }
    this.flushLiveHost();
  }

  public stopLiveHost(): void {
    this.pendingLiveHostStart = null;
    this.pendingLiveHostSpeak = null;
    this.sendToLiveHost('live-host:stop');
  }

  public speakInLiveHost(text: string, session: number): void {
    this.pendingLiveHostSpeak = { session, generation: (this.liveHostSpeakSeq += 1), text };
    this.flushLiveHost();
  }

  public destroyLiveHost(): void {
    this.liveHostReady = false;
    this.pendingLiveHostStart = null;
    this.pendingLiveHostSpeak = null;
    if (this.liveHost && !this.liveHost.isDestroyed()) {
      this.liveHost.destroy();
    }
    this.liveHost = null;
  }

  private flushLiveHost(): void {
    if (!this.liveHostReady) {
      return;
    }
    const start = this.pendingLiveHostStart;
    if (start) {
      this.pendingLiveHostStart = null;
      this.sendToLiveHost('live-host:start', start);
    }
    const speak = this.pendingLiveHostSpeak;
    if (speak) {
      this.pendingLiveHostSpeak = null;
      this.sendToLiveHost('live-host:speak', speak);
    }
  }

  private sendToLiveHost(channel: string, payload?: unknown): void {
    if (!this.liveHost || this.liveHost.isDestroyed() || !this.liveHostReady) {
      return;
    }
    this.liveHost.webContents.send(channel, payload);
  }

  public destroySpeechOverlay(): void {
    this.cancelSpeechOverlayHide();
    this.stopSpeechHudHitPolling();
    this.speechHudHitRegions = [];
    this.speechHudFaceSize = null;
    this.speechHudFaceKey = '';
    this.hideHubPopover();
    this.hideTransportPopover();
    if (this.speechOverlay && !this.speechOverlay.isDestroyed()) {
      this.speechOverlay.destroy();
    }
    this.speechOverlay = null;
  }

  private bindWindowEvents(window: BrowserWindow, windowType: 'main' | 'settings' | 'desktop' | 'result'): void {
    if (!window) return;

    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    window.on('closed', () => {
      if (this.windowMove?.window === window) {
        this.windowMove = null;
      }
      if (windowType === 'main') {
        this.debouncedSaveWindowPosition();
        this.mainWindow = null;
        this.emit('window-closed');
        } else if (windowType === 'desktop') {
        this.desktopWindow = null;
      } else if (windowType === 'result') {
        this.resultWindow = null;
      }
    });

    if (windowType === 'main' || windowType === 'desktop') {
      const refresh = (): void => this.refreshSpeechHud();
      window.on('show', refresh);
      window.on('hide', refresh);
      window.on('minimize', refresh);
      window.on('restore', refresh);
    }

    if (windowType === 'main') {
      window.on('minimize', () => {
        // The launcher has one dismissal verb — hide to tray. Leave the
        // WM minimized state before hiding; hiding a minimized window
        // strands it unmapped on some Linux WMs (Cinnamon/Mutter).
        if (window.isMinimized()) {
          window.restore();
        }
        this.hideMainWindow();
      });

      window.on('close', (event) => {
        if (!this.isAppQuitting) {
          event.preventDefault();
          this.hideMainWindow();
        }
      });

      window.on('move', async () => {
        this.debouncedSaveWindowPosition();
      });

      window.on('resize', async () => {
        this.debouncedSaveWindowBounds();
      });
    }

    if (windowType === 'desktop') {
      window.on('close', (event) => {
        if (!this.isAppQuitting) {
          event.preventDefault();
          window.hide();
        }
      });

      window.on('move', () => this.debouncedSaveDesktopBounds());
      window.on('resize', () => this.debouncedSaveDesktopBounds());
      window.on('maximize', () => void this.configService.updateWindowSettings({ desktopMaximized: true }));
      window.on('unmaximize', () => void this.configService.updateWindowSettings({ desktopMaximized: false }));
    }

    if (windowType === 'result') {
      window.on('close', (event) => {
        if (!this.isAppQuitting) {
          event.preventDefault();
          window.hide();
        }
      });
    }

  }

  /**
   * The launcher renderer has mounted its listeners (first paint or reload):
   * everything queued for it can be delivered now.
   */
  public markLauncherReady(senderId: number): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return;
    }
    if (this.mainWindow.webContents.id !== senderId) {
      return;
    }
    this.launcherReady = true;
    this.flushCaptureHandOff();
    this.flushComposeText();
    this.flushLauncherChat();
    this.flushLauncherEvents();
  }

  public showMainWindow(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      void this.createMainWindow()
        .then(() => this.loadApp())
        .catch((error) => console.error('Failed to recreate the launcher window:', error));
      return;
    }

    if (this.mainWindow.isMinimized()) {
      this.mainWindow.restore();
    }

    // Never show the window off-screen (stale saved state, detached
    // monitor): clamp onto a visible display before every show.
    const [w, h] = this.mainWindow.getSize();
    const [x, y] = this.mainWindow.getPosition();
    const clamped = this.clampToWorkArea(x, y, w, h);
    if (clamped.x !== x || clamped.y !== y) {
      this.mainWindow.setPosition(clamped.x, clamped.y);
      console.log(`Main window re-clamped to visible display at ${clamped.x},${clamped.y}.`);
    }

    // Linux WMs (Cinnamon/Mutter): a window hidden while minimized can stay
    // unmapped after restore()+show(). show() → moveTop() → restore() again
    // re-maps it reliably.
    this.mainWindow.show();
    this.mainWindow.moveTop();
    if (this.mainWindow.isMinimized()) {
      this.mainWindow.restore();
    }
    this.mainWindow.focus();

    this.mainWindow.webContents.send('focus-input');
    this.isHidden = false;
    this.emit('window-shown');
  }

  public showSettingsWindow(target?: SettingsOpenTarget): void {
    this.pendingSettingsNav = target ?? null;
    if (!this.settingsWindow || this.settingsWindow.isDestroyed()) {
      void this.createSettingsWindow();
      return;
    }

    if (this.settingsWindow.isMinimized()) {
      this.settingsWindow.restore();
    }

    this.settingsWindow.show();
    this.settingsWindow.focus();
    this.isHidden = false;
    this.emit('window-shown');
    this.flushSettingsNav();
  }

  private pendingSettingsNav: SettingsOpenTarget | null = null;

  /** One-shot pull for the deep link that opened the settings window (plan 59). */
  public takePendingSettingsNav(): SettingsOpenTarget | null {
    const target = this.pendingSettingsNav;
    this.pendingSettingsNav = null;
    return target;
  }

  /** Delivers a queued deep-link once the settings renderer can hear it (plan 14 D11). */
  private flushSettingsNav(keepPending = false): void {
    if (!this.pendingSettingsNav) {
      return;
    }
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.webContents.send('settings:navigate', this.pendingSettingsNav);
      if (!keepPending) {
        this.pendingSettingsNav = null;
      }
    }
  }

  public async createDesktopWindow(conversationId?: string): Promise<BrowserWindow> {
    if (this.desktopWindow && !this.desktopWindow.isDestroyed()) {
      this.desktopWindow.focus();
      return this.desktopWindow;
    }

    const savedBounds = this.configService.getWindowSettings().desktopBounds;
    const clampedPos = savedBounds
      ? this.clampToWorkArea(savedBounds.x, savedBounds.y, savedBounds.width, savedBounds.height)
      : null;

    const look = resolveTransparent(this.configService.getConfig().window?.transparent);
    const preloadDesktopPath = join(__dirname, '../preload/preload.generated.js');

    this.desktopWindow = new BrowserWindow({
      width: savedBounds?.width ?? DESKTOP_WINDOW_SIZE.WIDTH,
      height: savedBounds?.height ?? DESKTOP_WINDOW_SIZE.HEIGHT,
      minWidth: DESKTOP_WINDOW_SIZE.MIN_WIDTH,
      minHeight: DESKTOP_WINDOW_SIZE.MIN_HEIGHT,
      x: clampedPos?.x,
      y: clampedPos?.y,
      show: false,
      frame: false,
      transparent: look.transparent,
      backgroundColor: look.transparent ? '#00000000' : '#1a1d29',
      alwaysOnTop: false,
      skipTaskbar: false,
      resizable: true,
      maximizable: true,
      minimizable: true,
      hasShadow: !look.transparent,
      icon: appWindowIcon(),
      webPreferences: getWebPreferences(isDev, preloadDesktopPath),
      title: 'Desktop Assistant',
    });
    bindWindowRole(this.desktopWindow, 'desktop');

    this.desktopWindow.setMenuBarVisibility(false);

    const query: Record<string, string> = { mode: 'desktop' };
    if (conversationId) {
      query.conversation = conversationId;
    }
    if (isDev) {
      const url = new URL(`${DEV_SERVER_URL}/`);
      for (const [key, value] of Object.entries(query)) {
        url.searchParams.set(key, value);
      }
      await this.desktopWindow.loadURL(url.toString());
    } else {
      const desktopHtmlPath = join(__dirname, '../renderer/index.html');
      await this.desktopWindow.loadFile(desktopHtmlPath, { query });
    }

    this.bindWindowEvents(this.desktopWindow, 'desktop');

    attachRenderCrashRecovery(this.desktopWindow, {
      role: 'desktop',
      recreate: () => {
        if (this.desktopWindow && !this.desktopWindow.isDestroyed()) {
          this.desktopWindow.destroy();
        }
        this.desktopWindow = null;
        void this.showDesktopWindow();
      },
    });

    this.desktopWindow.once('ready-to-show', () => {
      if (this.configService.getWindowSettings().desktopMaximized) {
        this.desktopWindow?.maximize();
      }
      this.desktopWindow?.show();
      this.desktopWindow?.focus();
    });

    return this.desktopWindow;
  }

  public async showDesktopWindow(conversationId?: string): Promise<void> {
    if (!this.desktopWindow || this.desktopWindow.isDestroyed()) {
      await this.createDesktopWindow(conversationId);
      return;
    }
    if (this.desktopWindow.isMinimized()) {
      this.desktopWindow.restore();
    }
    this.desktopWindow.show();
    this.desktopWindow.moveTop();
    this.desktopWindow.focus();
    if (conversationId) {
      this.desktopWindow.webContents.send('session-sync', conversationId);
    }
  }

  public getDesktopWindow(): BrowserWindow | null {
    return this.desktopWindow;
  }

  /** Show the desktop window and launch the setup guide there (tray/launcher entry points). */
  public async openSetupWizard(step?: SetupWizardStepId): Promise<void> {
    await this.showDesktopWindow();
    const win = this.desktopWindow;
    if (!win || win.isDestroyed()) {
      return;
    }
    const payload = step ? { step } : {};
    const send = (): void => {
      if (!win.isDestroyed()) {
        win.webContents.send('setup:open', payload);
      }
    };
    if (win.webContents.isLoading()) {
      win.webContents.once('did-finish-load', send);
    } else {
      send();
    }
    win.focus();
  }

  /**
   * Frameless result-viewer window for a stored tool result. Reuses the
   * hidden window for subsequent results (reload with a new `call` param);
   * close hides instead of destroying so the next open is instant.
   */
  public async showResultWindow(callId: string): Promise<BrowserWindow> {
    return this.showResultSurface({ call: callId }, 'Desktop Assistant — Tool result');
  }

  /**
   * The same window, showing one image (a capture from a draft or a message)
   * instead of a stored tool result — one image surface, one zoom/pan
   * implementation (plan 80 viewer note).
   */
  public async showImageViewerWindow(token: string, title: string): Promise<BrowserWindow> {
    const label = title.trim().slice(0, 60);
    return this.showResultSurface(
      { image: token },
      label ? `Desktop Assistant — ${label}` : 'Desktop Assistant — Image'
    );
  }

  private async showResultSurface(
    query: Record<string, string>,
    title: string
  ): Promise<BrowserWindow> {
    if (this.resultWindow && !this.resultWindow.isDestroyed()) {
      this.resultWindow.setTitle(title);
      await this.loadResultContent(this.resultWindow, query);
      if (this.resultWindow.isMinimized()) {
        this.resultWindow.restore();
      }
      this.resultWindow.show();
      this.resultWindow.moveTop();
      this.resultWindow.focus();
      return this.resultWindow;
    }

    const cursorPoint = screen.getCursorScreenPoint();
    const activeDisplay = screen.getDisplayNearestPoint(cursorPoint);
    const { width: screenWidth, height: screenHeight } = activeDisplay.workArea;
    const width = Math.min(RESULT_WINDOW_SIZE.WIDTH, screenWidth);
    const height = Math.min(RESULT_WINDOW_SIZE.HEIGHT, screenHeight);
    const centerPos = getCenterPosition(width, height, screenWidth, screenHeight);

    const look = resolveTransparent(this.configService.getConfig().window?.transparent);
    const preloadPath = join(__dirname, '../preload/preload.generated.js');

    this.resultWindow = new BrowserWindow({
      width,
      height,
      minWidth: RESULT_WINDOW_SIZE.MIN_WIDTH,
      minHeight: RESULT_WINDOW_SIZE.MIN_HEIGHT,
      x: activeDisplay.workArea.x + centerPos.x,
      y: activeDisplay.workArea.y + centerPos.y,
      show: false,
      frame: false,
      transparent: look.transparent,
      backgroundColor: look.transparent ? '#00000000' : '#1a1d29',
      alwaysOnTop: false,
      skipTaskbar: false,
      resizable: true,
      maximizable: true,
      minimizable: true,
      hasShadow: !look.transparent,
      icon: appWindowIcon(),
      webPreferences: getWebPreferences(isDev, preloadPath),
      title,
    });
    bindWindowRole(this.resultWindow, 'result');

    this.resultWindow.setMenuBarVisibility(false);
    this.bindWindowEvents(this.resultWindow, 'result');
    attachRenderCrashRecovery(this.resultWindow, { role: 'result' });
    await this.loadResultContent(this.resultWindow, query);

    this.resultWindow.once('ready-to-show', () => {
      this.resultWindow?.show();
      this.resultWindow?.focus();
    });

    return this.resultWindow;
  }

  private async loadResultContent(
    window: BrowserWindow,
    query: Record<string, string>
  ): Promise<void> {
    if (isDev) {
      const url = new URL(`${DEV_SERVER_URL}/result-viewer.html`);
      for (const [key, value] of Object.entries(query)) {
        url.searchParams.set(key, value);
      }
      await window.loadURL(url.toString());
    } else {
      const htmlPath = join(__dirname, '../renderer/result-viewer.html');
      await window.loadFile(htmlPath, { query });
    }
  }

  public getResultWindow(): BrowserWindow | null {
    return this.resultWindow;
  }

  private debouncedSaveDesktopBounds(): void {
    if (this.saveDesktopBoundsDebounce) {
      clearTimeout(this.saveDesktopBoundsDebounce);
    }
    this.saveDesktopBoundsDebounce = setTimeout(async () => {
      if (!this.desktopWindow || this.desktopWindow.isDestroyed()) {
        return;
      }
      const bounds = this.desktopWindow.getNormalBounds();
      const clamped = this.clampToWorkArea(bounds.x, bounds.y, bounds.width, bounds.height);
      await this.configService.updateWindowSettings({
        desktopBounds: { ...bounds, x: clamped.x, y: clamped.y },
      });
    }, TIMING.WINDOW_SAVE_DEBOUNCE);
  }

  public hideMainWindow(): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
       if (this.mainWindow.isVisible()) {
         this.saveCurrentPosition();
         this.saveWindowBounds();
       }
      // Leave the WM minimized state before hiding — hiding a minimized
      // window strands it unmapped on some Linux WMs (Cinnamon/Mutter).
      if (this.mainWindow.isMinimized()) {
        this.mainWindow.restore();
      }
      this.mainWindow.hide();
      this.isHidden = true;
      this.emit('window-hidden');
      }
  }

  public hideDesktopWindow(): void {
    if (this.desktopWindow && !this.desktopWindow.isDestroyed()) {
      this.desktopWindow.hide();
    }
  }

  public toggleMainWindow(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      if (this.configService.getConfig().behavior?.defaultMode === 'desktop') {
        void this.showDesktopWindow();
        return;
      }
      void this.createMainWindow()
        .then(() => this.loadApp())
        .catch((error) => console.error('Failed to recreate the launcher window:', error));
      return;
    }

    if (this.isHidden || !this.mainWindow.isVisible() || this.mainWindow.isMinimized()) {
      if (this.configService.getConfig().behavior?.defaultMode === 'desktop' && this.isHidden) {
        void this.showDesktopWindow();
        return;
      }
      this.showMainWindow();
    } else {
      this.hideMainWindow();
    }
  }

  /**
   * True when a chat surface is actually on screen. A minimized window still
   * reports `isVisible()` on Linux, and the launcher converts minimize into
   * hide-to-tray, so minimized must not count as "the user is looking at the
   * launcher".
   */
  public areChatWindowsVisible(): boolean {
    const active = (window: BrowserWindow | null): boolean =>
      !!window && !window.isDestroyed() && window.isVisible() && !window.isMinimized();
    return active(this.mainWindow) || active(this.desktopWindow);
  }

  /** Hide every chat surface at once (the live HUD handoff). */
  public hideChatWindows(): void {
    this.hideMainWindow();
    if (this.desktopWindow && !this.desktopWindow.isDestroyed() && this.desktopWindow.isVisible()) {
      this.desktopWindow.hide();
    }
  }

  /**
   * What the user is looking at right now — the capture engine (plan 80) puts
   * back exactly this after taking a screenshot, so a capture never changes
   * which surface the user was working in.
   */
  public captureSurfaceState(): CaptureSurfaceState {
    const visible = (window: BrowserWindow | null): boolean =>
      !!window && !window.isDestroyed() && window.isVisible() && !window.isMinimized();
    return {
      launcher: visible(this.mainWindow),
      desktop: visible(this.desktopWindow),
      hud: visible(this.speechOverlay),
      popover: visible(this.hubPopover),
    };
  }

  /**
   * Put text in the launcher composer (OCR insert appends, search replaces)
   * and focus the input — the one path both text actions share.
   */
  public composeInLauncher(text: string, mode: 'append' | 'replace'): void {
    const pending = this.pendingComposeText;
    // Two hand-offs before the window is ready must not lose the first one.
    this.pendingComposeText =
      pending && mode === 'append'
        ? { text: `${pending.text.trimEnd()}\n${text}`, mode: pending.mode }
        : { text, mode };
    this.showMainWindow();
    this.flushComposeText();
  }

  private flushComposeText(): void {
    const window = this.mainWindow;
    if (!window || window.isDestroyed() || !this.pendingComposeText || !this.launcherReady) {
      return;
    }
    if (window.webContents.isLoading()) {
      return;
    }
    const payload = this.pendingComposeText;
    this.pendingComposeText = null;
    window.webContents.send('launcher:compose-text', payload);
  }

  /**
   * Hand a capture taken outside the composer (HUD knob, hotkey, tool) to the
   * launcher's draft: the chip is the one place a user can Adjust or remove it.
   * A cold launcher is still loading — the payload waits for `did-finish-load`
   * instead of racing the renderer's subscription.
   */
  /**
   * Show the launcher in expanded mode, optionally on a conversation — the
   * HUD's home button and the grid's Open assistant land in the chat itself.
   */
  public openLauncherExpanded(conversationId?: string): void {
    this.pendingLauncherChat = conversationId ? { id: conversationId } : {};
    this.showMainWindow();
    this.flushLauncherChat();
  }

  private flushLauncherChat(): void {
    const window = this.mainWindow;
    if (!window || window.isDestroyed() || !this.pendingLauncherChat || !this.launcherReady) {
      return;
    }
    if (window.webContents.isLoading()) {
      return;
    }
    const payload = { ...this.pendingLauncherChat, expanded: true };
    this.pendingLauncherChat = null;
    window.webContents.send('launcher:open-conversation', payload);
  }

  public handOffCapture(outcome: unknown): void {
    this.pendingCaptureOutcome = outcome;
    this.showMainWindow();
    this.flushCaptureHandOff();
  }

  private flushCaptureHandOff(): void {
    const window = this.mainWindow;
    if (!window || window.isDestroyed() || this.pendingCaptureOutcome === null || !this.launcherReady) {
      return;
    }
    if (window.webContents.isLoading()) {
      return;
    }
    const outcome = this.pendingCaptureOutcome;
    this.pendingCaptureOutcome = null;
    window.webContents.send('capture:result', outcome);
  }

  /** Hide every surface of ours before a screen freeze (the HUD keeps its session). */
  public hideForCapture(): void {
    this.hideHubPopover();
    this.hideTransportPopover();
    this.hideChatWindows();
    if (this.speechOverlay && !this.speechOverlay.isDestroyed() && this.speechOverlay.isVisible()) {
      this.speechOverlay.hide();
    }
    this.stopSpeechHudHitPolling();
    this.notifyHudStatusChanged();
  }

  /** Restore the snapshot from `captureSurfaceState()` without inventing surfaces. */
  public restoreAfterCapture(state: CaptureSurfaceState): void {
    if (state.desktop) {
      const desktop = this.desktopWindow;
      if (desktop && !desktop.isDestroyed()) {
        desktop.show();
      }
    }
    if (state.launcher) {
      this.showMainWindow();
    }
    if (state.hud) {
      const hud = this.speechOverlay;
      if (hud && !hud.isDestroyed() && !hud.isVisible()) {
        hud.showInactive();
        hud.setIgnoreMouseEvents(true);
        this.speechHudIgnoreMouse = true;
        this.resizeSpeechHudToFace();
        this.startSpeechHudHitPolling();
        this.updateSpeechHudMousePassthrough();
      }
    }
    // The popover is anchored to the HUD and never takes focus, so it only
    // comes back with it — and re-showing is what lets a HUD capture's result
    // land where the user was looking.
    if (state.popover && state.hud) {
      void this.showHubPopover();
    }
    this.notifyHudStatusChanged();
  }


  public resizeMainWindow(width: number|null, height: number|null): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return;
    }
    const [currentWidth, currentHeight] = this.mainWindow.getSize();
    if (width === null) width = currentWidth;
    if (height === null) height = currentHeight;
    // With `resizable: false` Electron reports the current size as the
    // maximum on X11, so the window's own max hints must not be consulted
    // here — every growth request would clamp down to the current size.
    const { adjustedWidth: targetWidth, adjustedHeight: targetHeight } = validateDimensions(width, height);
    if (!resizeTargetChanged(
      { width: currentWidth, height: currentHeight },
      { width: targetWidth, height: targetHeight }
    )) {
      return;
    }

    if (process.platform === 'darwin') {
      this.mainWindow.setSize(targetWidth, targetHeight, true);
      return;
    }

    const [x, y] = this.mainWindow.getPosition();
    this.mainWindow.setBounds({ x, y, width: targetWidth, height: targetHeight });
  }

  beginCornerResize(corner: ResizeCorner): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return;
    }
    const [x, y] = this.mainWindow.getPosition();
    const [width, height] = this.mainWindow.getSize();
    this.cornerResize = { corner, x, y, width, height };
  }

  updateCornerResize(dx: number, dy: number): void {
    if (!this.cornerResize || !this.mainWindow || this.mainWindow.isDestroyed()) {
      return;
    }
    const start = this.cornerResize;
    const workArea = screen.getDisplayMatching(start).workArea;
    this.mainWindow.setBounds(computeCornerResizeBounds(start, start.corner, dx, dy, workArea));
  }

  endCornerResize(): void {
    this.cornerResize = null;
  }

  beginWindowMove(window: BrowserWindow | null): void {
    if (!window || window.isDestroyed()) {
      return;
    }
    const [x, y] = window.getPosition();
    const [width, height] = window.getSize();
    const startCursor = screen.getCursorScreenPoint();
    let restore: { grabX: number; grabY: number; width: number; height: number } | null = null;
    if (typeof window.isMaximized === 'function' && window.isMaximized()) {
      const normal = window.getNormalBounds();
      const horizontal = width > 0 ? Math.min(1, Math.max(0, (startCursor.x - x) / width)) : 0;
      restore = {
        grabX: Math.round(horizontal * normal.width),
        grabY: Math.max(0, startCursor.y - y),
        width: normal.width,
        height: normal.height,
      };
    }
    this.windowMove = { window, x, y, width, height, lastX: x, lastY: y, startCursor, restore };
  }

  updateWindowMove(dx: number, dy: number): void {
    const move = this.windowMove;
    if (!move || move.window.isDestroyed()) {
      return;
    }
    if (move.restore) {
      const normal = move.restore;
      const restoredX = Math.round(move.startCursor.x - normal.grabX);
      const restoredY = Math.round(move.startCursor.y - normal.grabY);
      move.window.unmaximize();
      move.window.setBounds({ x: restoredX, y: restoredY, width: normal.width, height: normal.height });
      move.x = restoredX;
      move.y = restoredY;
      move.width = normal.width;
      move.height = normal.height;
      move.lastX = restoredX;
      move.lastY = restoredY;
      move.restore = null;
    }
    const targetX = move.x + dx;
    const targetY = move.y + dy;
    const display = screen.getDisplayNearestPoint({
      x: Math.round(targetX + move.width / 2),
      y: Math.round(targetY + move.height / 2),
    });
    const moved = computeMovedPosition(move.x, move.y, dx, dy, move.width, move.height, display.workArea);
    if (moved.x !== move.lastX || moved.y !== move.lastY) {
      move.lastX = moved.x;
      move.lastY = moved.y;
      move.window.setPosition(moved.x, moved.y);
    }
  }

  endWindowMove(): void {
    this.windowMove = null;
  }

  public centerWindow(window: BrowserWindow | null): void {
    if (window && !window.isDestroyed()) {
      const primaryDisplay = screen.getPrimaryDisplay();
      const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;
      const [windowWidth, windowHeight] = window.getSize();

      const x = Math.round((screenWidth - windowWidth) / 2);
      const y = Math.round((screenHeight - windowHeight) / 2);

      window.setPosition(x, y);
      }
  }

  public async recreateMainWindow(): Promise<BrowserWindow> {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.saveCurrentPosition();
      this.saveWindowBounds();
      this.mainWindow.destroy();
      this.mainWindow = null;
    }
    const created = await this.createMainWindow();
    await this.loadApp();
    return created;
  }

  public getMainWindow(): BrowserWindow | null {
    return this.mainWindow;
  }

  public getSettingsWindow(): BrowserWindow | null {
    return this.settingsWindow;
  }

  public setQuitting(quitting: boolean): void {
    this.isAppQuitting = quitting;
    console.log(`Application quitting state set to: ${quitting}`);
  }

  public destroy(): void {
    if (this.saveDesktopBoundsDebounce) {
      clearTimeout(this.saveDesktopBoundsDebounce);
      this.saveDesktopBoundsDebounce = null;
    }
    if (this.savePositionDebounce) {
      clearTimeout(this.savePositionDebounce);
      this.savePositionDebounce = null;
    }
    if (this.saveBoundsDebounce) {
      clearTimeout(this.saveBoundsDebounce);
      this.saveBoundsDebounce = null;
    }

    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.close();
      this.settingsWindow = null;
      }
    if (this.desktopWindow && !this.desktopWindow.isDestroyed()) {
      this.desktopWindow.destroy();
      this.desktopWindow = null;
    }
    if (this.resultWindow && !this.resultWindow.isDestroyed()) {
      this.resultWindow.destroy();
      this.resultWindow = null;
    }
    this.destroySpeechOverlay();
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.destroy();
      this.mainWindow = null;
    }
  }

  /**
   * Clamp a window position so the window stays on a visible display's
   * work area (multi-monitor aware: a position on a secondary display is
   * valid). Positions entirely off-screen are pulled onto the display
   * nearest the cursor.
   */
  private clampToWorkArea(x: number, y: number, width: number, height: number): { x: number; y: number } {
    const intersects = (wx: number, wy: number, ww: number, wh: number): boolean =>
      x + width > wx && x < wx + ww && y + height > wy && y < wy + wh;

    const onAnyDisplay = screen.getAllDisplays().some((display) => {
      const area = display.workArea;
      return intersects(area.x, area.y, area.width, area.height);
    });
    if (onAnyDisplay) {
      return { x, y };
    }

    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const clampedX = Math.max(area.x, Math.min(x, area.x + Math.max(0, area.width - width)));
    const clampedY = Math.max(area.y, Math.min(y, area.y + Math.max(0, area.height - height)));
    return { x: clampedX, y: clampedY };
  }

  private async saveCurrentPosition() {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    if (!this.mainWindow.isVisible() || this.mainWindow.isMinimized()) return;

    const [x, y] = this.mainWindow.getPosition();
    const [width, height] = this.mainWindow.getSize();
    const clamped = this.clampToWorkArea(x, y, width, height);
    if (clamped.x !== x || clamped.y !== y) {
      console.warn(`Attempted to save off-screen position: x=${x}, y=${y}. Saving clamped ${clamped.x},${clamped.y}.`);
    }

    try {
      await this.configService.updateWindowSettings({
        position: { x: clamped.x, y: clamped.y }
      });
    } catch (error) {
      console.error('Failed to save main window position:', error);
    }
  }

  public async saveWindowBounds(): Promise<void> {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
       if (!this.mainWindow.isVisible() || this.mainWindow.isMinimized()) return;
      const bounds = this.mainWindow.getBounds();
      const clamped = this.clampToWorkArea(bounds.x, bounds.y, bounds.width, bounds.height);
      await this.configService.updateWindowBounds({ ...bounds, x: clamped.x, y: clamped.y });
    }
  }

  private debouncedSaveWindowPosition() {
    if (this.savePositionDebounce) {
      clearTimeout(this.savePositionDebounce);
    }
    this.savePositionDebounce = setTimeout(() => {
      this.saveCurrentPosition();
    }, TIMING.WINDOW_SAVE_DEBOUNCE);
  }

  private debouncedSaveWindowBounds(): void {
    if (this.saveBoundsDebounce) {
      clearTimeout(this.saveBoundsDebounce);
    }

    this.saveBoundsDebounce = setTimeout(async () => {
      await this.saveWindowBounds();
    }, TIMING.WINDOW_SAVE_DEBOUNCE);
  }
}