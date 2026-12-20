import { Tray, Menu, nativeImage } from 'electron';
import { join } from 'path';
import { EventEmitter } from 'events';
import { TEXT, interpolate } from '@shared/constants/index';
import { trayBadgeSupport } from '@shared/notifications';
import { MainConfigService } from '@main/services/ConfigService';
import { hasConfiguredProvider } from '@shared/ai/providerPresets';
import { getAssetsPath } from '@main/utils/config';
import { trayIconPathFor } from '@main/utils/trayIcon';
import { SPEECH_HUD_POSTURES, type SpeechHudPosture, type SpeechSnapshot } from '@shared/speech';
import type { LiveSnapshot, LiveState } from '@shared/live';
import { SPEECH_HUD_STYLES, type SpeechHudStatus, type SpeechHudStyle } from '@shared/speechHud';

export class TrayManager extends EventEmitter {
  private tray: Tray | null = null;
  private isInitialized = false;
  private initializationError: string | null = null;
  private unreadBadge = 0;
  private speechState: SpeechSnapshot | null = null;
  private speechReplayAvailable = false;
  private liveState: LiveSnapshot | null = null;
  private hudStatusProvider: (() => SpeechHudStatus) | null = null;
  private windowVisibleProvider: (() => boolean) | null = null;
  private hudStyleIcons = new Map<SpeechHudStyle, Electron.NativeImage | null>();
  private speechMenuKey = '';
  private liveMenuKey = '';

  public setHudStatusProvider(provider: (() => SpeechHudStatus) | null): void {
    this.hudStatusProvider = provider;
    this.refreshMenu();
  }

  public setWindowVisibilityProvider(provider: (() => boolean) | null): void {
    this.windowVisibleProvider = provider;
    this.refreshMenu();
  }

  private chatWindowVisible(): boolean {
    return this.windowVisibleProvider?.() ?? false;
  }

  private speechHudStatus(): SpeechHudStatus {
    if (this.hudStatusProvider) {
      return this.hudStatusProvider();
    }
    const voice = MainConfigService.getInstance().getConfig().voice;
    return {
      style: voice?.speechHudStyle ?? 'card',
      posture: voice?.speechHudPosture ?? 'auto',
      visible: false,
      hiddenByUser: false,
      forceShown: false,
      chatSurfaceVisible: false,
    };
  }

  private speechHudPostureLabel(posture: SpeechHudPosture): string {
    switch (posture) {
      case 'pinned':
        return TEXT.VOICE_SPEECH_HUD_POSTURE_PINNED;
      case 'never':
        return TEXT.VOICE_SPEECH_HUD_POSTURE_NEVER;
      default:
        return TEXT.VOICE_SPEECH_HUD_POSTURE_AUTO;
    }
  }

  private hudEnabled(status: SpeechHudStatus): boolean {
    return !status.hiddenByUser && (status.posture !== 'never' || status.forceShown);
  }

  private hudStateLabel(status: SpeechHudStatus): string {
    if (!this.hudEnabled(status)) {
      return TEXT.TRAY_HUD_STATE_OFF;
    }
    if (status.visible) {
      return TEXT.TRAY_HUD_STATE_VISIBLE;
    }
    if (status.chatSurfaceVisible) {
      return TEXT.TRAY_HUD_STATE_CHAT_OPEN;
    }
    return TEXT.TRAY_HUD_STATE_READY;
  }

  private hudStatusLabel(status: SpeechHudStatus): string {
    return interpolate(TEXT.TRAY_HUD_STATUS, {
      style: this.speechHudStyleLabel(status.style),
      state: this.hudStateLabel(status),
    });
  }

  private liveStateLabel(state: LiveState): string {
    switch (state) {
      case 'arming':
      case 'listening':
        return TEXT.LIVE_STATE_LISTENING;
      case 'transcribing':
        return TEXT.VOICE_TRANSCRIBING;
      case 'thinking':
        return TEXT.LIVE_STATE_THINKING;
      case 'preparing':
        return TEXT.LIVE_STATE_PREPARING;
      case 'speaking':
        return TEXT.LIVE_STATE_SPEAKING;
      case 'paused':
        return TEXT.LIVE_STATE_PAUSED;
      case 'error':
        return TEXT.TRAY_LIVE_STATUS_ERROR;
      default:
        return TEXT.TRAY_LIVE_OFF;
    }
  }

  private liveStatusLabel(): string {
    const snapshot = this.liveState;
    if (!snapshot || snapshot.state === 'idle') {
      return TEXT.TRAY_LIVE_OFF;
    }
    if (snapshot.state === 'error') {
      return TEXT.TRAY_LIVE_STATUS_ERROR;
    }
    return interpolate(TEXT.TRAY_LIVE_STATUS, {
      state: this.liveStateLabel(snapshot.state),
      mode: snapshot.downgraded ? TEXT.TRAY_LIVE_MODE_HALF : TEXT.TRAY_LIVE_MODE_FULL,
    });
  }

  private voiceSubmenuLabel(): string {
    if (this.liveSessionExists()) {
      return interpolate(TEXT.TRAY_VOICE_STATUS, { status: this.liveStatusLabel() });
    }
    if (this.speechActive()) {
      return interpolate(TEXT.TRAY_VOICE_STATUS, { status: this.speechStatusText() });
    }
    return TEXT.TRAY_VOICE;
  }

  private liveActionItem(): { label: string; click: () => void } {
    const snapshot = this.liveState;
    if (!this.liveSessionExists() || !snapshot) {
      return {
        label: TEXT.TRAY_START_LIVE,
        click: () => {
          this.emit('start-live');
        },
      };
    }
    const label =
      snapshot.state === 'error'
        ? TEXT.TRAY_END_LIVE
        : interpolate(TEXT.TRAY_END_LIVE_STATE, {
            state: this.liveStateLabel(snapshot.state),
            mode: snapshot.downgraded ? TEXT.TRAY_LIVE_MODE_HALF : TEXT.TRAY_LIVE_MODE_FULL,
          });
    return {
      label,
      click: () => {
        this.emit('end-live');
      },
    };
  }

  private speechHudStyle(): SpeechHudStyle {
    return MainConfigService.getInstance().getConfig().voice?.speechHudStyle ?? 'card';
  }

  private speechHudStyleLabel(style: SpeechHudStyle): string {
    switch (style) {
      case 'edge':
        return TEXT.VOICE_SPEECH_HUD_STYLE_EDGE;
      case 'dot':
        return TEXT.VOICE_SPEECH_HUD_STYLE_DOT;
      default:
        return TEXT.VOICE_SPEECH_HUD_STYLE_CARD;
    }
  }

  private hudStyleIcon(style: SpeechHudStyle): Electron.NativeImage | undefined {
    if (this.hudStyleIcons.has(style)) {
      return this.hudStyleIcons.get(style) ?? undefined;
    }
    const dir = join(getAssetsPath(), 'icons');
    const image = nativeImage.createFromPath(join(dir, `hud-style-${style}.png`));
    if (image.isEmpty()) {
      this.hudStyleIcons.set(style, null);
      return undefined;
    }
    const hiDpi = nativeImage.createFromPath(join(dir, `hud-style-${style}@2x.png`));
    if (!hiDpi.isEmpty()) {
      image.addRepresentation({ scaleFactor: 2, buffer: hiDpi.toPNG() });
    }
    this.hudStyleIcons.set(style, image);
    return image;
  }

  /** Rebuilds the menu after an out-of-band change (the style cycle). */
  public refreshMenu(): void {
    if (this.tray) {
      this.updateTrayMenu();
    }
  }

  public initialize(): void {
    if (this.isInitialized) return;

    try {
      const iconPath = this.getTrayIconPath();
      const icon = nativeImage.createFromPath(iconPath);
      if (icon.isEmpty()) {
        throw new Error(`tray icon could not be loaded: ${iconPath}`);
      }

      const trayIcon = icon.resize({ width: 16, height: 16 });
      if (process.platform === 'darwin') {
        trayIcon.setTemplateImage(true);
      }

      this.tray = new Tray(trayIcon);
      
      this.tray.setToolTip(TEXT.TRAY_TOOLTIP);
      this.tray.setIgnoreDoubleClickEvents(false);
      
      this.updateTrayMenu();
      this.bindTrayEvents();
      this.setUnreadBadge(this.unreadBadge);
      
      this.isInitialized = true;
      this.initializationError = null;
      console.log('System tray initialized');
    } catch (error) {
      this.initializationError = error instanceof Error ? error.message : String(error);
      console.error('Failed to initialize system tray:', error);
    }
  }

  /** The tray is the app's primary entry point; callers (smoke) surface this rather than swallowing it. */
  public getInitializationError(): string | null {
    return this.initializationError;
  }

  private getTrayIconPath(): string {
      return trayIconPathFor(join(getAssetsPath(), 'icons'), process.platform);
  }

  private bindTrayEvents(): void {
    if (!this.tray) return;

    // Single click to toggle window
    this.tray.on('click', () => {
      this.emit('toggle-window');
    });

    // Double click to show window
    this.tray.on('double-click', () => {
      this.emit('show-window');
    });

    // Right click to show context menu
    this.tray.on('right-click', () => {
      if (this.tray) {
        this.updateTrayMenu();
        this.tray.popUpContextMenu();
      }
    });
  }

  private speechMenuSignature(snapshot: SpeechSnapshot | null): string {
    return snapshot ? `${snapshot.state}|${snapshot.chunkIndex}|${snapshot.chunkCount}` : '';
  }

  private liveMenuSignature(snapshot: LiveSnapshot | null): string {
    return snapshot ? `${snapshot.state}|${snapshot.downgraded}|${snapshot.reason ?? ''}` : '';
  }

  /** Mirrors the bus into the tray (plan 58 S3b): labels, enablement, progress tooltip. */
  public setSpeechState(snapshot: SpeechSnapshot): void {
    this.speechState = snapshot;
    this.refreshTooltip();
    const nextKey = this.speechMenuSignature(snapshot);
    if (nextKey !== this.speechMenuKey) {
      this.speechMenuKey = nextKey;
      this.updateTrayMenu();
    }
  }

  /** Live presence drives Start/End enablement and the live status/mode readout. */
  public setLiveState(snapshot: LiveSnapshot | null): void {
    this.liveState = snapshot;
    this.refreshTooltip();
    const nextKey = this.liveMenuSignature(snapshot);
    if (nextKey !== this.liveMenuKey) {
      this.liveMenuKey = nextKey;
      this.updateTrayMenu();
    }
  }

  /** A terminal live error still owns the session (End works, Start retries). */
  private liveSessionExists(): boolean {
    return this.liveState !== null && this.liveState.state !== 'idle';
  }

  private liveRunning(): boolean {
    return this.liveSessionExists() && this.liveState?.state !== 'error';
  }

  public setSpeechReplayAvailable(available: boolean): void {
    if (this.speechReplayAvailable === available) {
      return;
    }
    this.speechReplayAvailable = available;
    if (this.tray) {
      this.updateTrayMenu();
    }
  }

  private speechStatusText(): string {
    const snapshot = this.speechState;
    if (!snapshot || snapshot.state === 'idle') {
      return TEXT.TRAY_TOOLTIP;
    }
    const current = Math.min(Math.max(snapshot.chunkIndex + 1, 1), Math.max(snapshot.chunkCount, 1));
    return interpolate(snapshot.state === 'paused' ? TEXT.TRAY_SPEECH_PAUSED : TEXT.TRAY_SPEECH_SPEAKING, {
      current,
      total: Math.max(snapshot.chunkCount, 1),
    });
  }

  private speechActive(): boolean {
    return this.speechState !== null && this.speechState.state !== 'idle';
  }

  private refreshTooltip(): void {
    if (!this.tray) {
      return;
    }
    const activity =
      this.liveState !== null && this.liveState.state !== 'idle'
        ? this.liveStatusLabel()
        : this.speechActive()
          ? this.speechStatusText()
          : null;
    const base = activity ?? TEXT.TRAY_TOOLTIP;
    const suffix =
      this.unreadBadge > 0 ? ` ${interpolate(TEXT.TRAY_UNREAD, { count: this.unreadBadge })}` : '';
    this.tray.setToolTip(`${base}${suffix}`);
  }

  private updateVersion: string | null = null;

  private updateTrayMenu(): void {
    if (!this.tray) return;

    const hudStatus = this.speechHudStatus();
    const hudEnabled = this.hudEnabled(hudStatus);
    const windowVisible = this.chatWindowVisible();
    const setupConfigured = hasConfiguredProvider(MainConfigService.getInstance().getConfig().providers);

    const voiceSubmenu = [
      this.liveActionItem(),
      { type: 'separator' as const },
      {
        label: TEXT.TRAY_SPEAK_CLIPBOARD,
        click: () => {
          this.emit('speak-clipboard');
        },
      },
      {
        label: this.speechState?.state === 'paused' ? TEXT.TRAY_RESUME_SPEAKING : TEXT.TRAY_PAUSE_SPEAKING,
        enabled: this.speechActive(),
        click: () => {
          this.emit('pause-speaking');
        },
      },
      {
        label: TEXT.TRAY_STOP_SPEAKING,
        enabled: this.speechActive(),
        click: () => {
          this.emit('stop-speaking');
        },
      },
      {
        label: TEXT.TRAY_REPLAY_LAST,
        enabled: this.speechReplayAvailable,
        click: () => {
          this.emit('replay-speaking');
        },
      },
    ];

    const hudSubmenu = [
      {
        label: hudEnabled ? TEXT.TRAY_HUD_HIDE : TEXT.HUB_TRAY_SHOW_HUB,
        click: () => {
          this.emit(hudEnabled ? 'hide-hud' : 'show-hud');
        },
      },
      { type: 'separator' as const },
      {
        label: TEXT.VOICE_SPEECH_HUD_STYLE,
        submenu: SPEECH_HUD_STYLES.map((style) => {
          const icon = this.hudStyleIcon(style);
          return {
            label: this.speechHudStyleLabel(style),
            ...(icon ? { icon } : {}),
            type: 'radio' as const,
            checked: style === hudStatus.style,
            click: () => {
              this.emit('set-hud-style', style);
            },
          };
        }),
      },
      {
        label: TEXT.VOICE_SPEECH_HUD_POSTURE,
        submenu: SPEECH_HUD_POSTURES.map((posture) => ({
          label: this.speechHudPostureLabel(posture),
          type: 'radio' as const,
          checked: posture === hudStatus.posture,
          click: () => {
            this.emit('set-hud-posture', posture);
          },
        })),
      },
    ];

    const setupSubmenu = [
      setupConfigured
        ? {
            label: TEXT.TRAY_SETUP_GUIDE,
            click: () => {
              this.emit('open-setup-guide');
            },
          }
        : {
            label: TEXT.SETUP_TRAY_ITEM,
            click: () => {
              this.emit('open-setup');
            },
          },
      this.updateVersion !== null
        ? {
            label: interpolate(TEXT.TRAY_UPDATE_AVAILABLE, { version: this.updateVersion }),
            click: () => {
              this.emit('open-about');
            },
          }
        : {
            label: TEXT.TRAY_CHECK_UPDATES,
            click: () => {
              this.emit('check-updates');
            },
          },
      { type: 'separator' as const },
      {
        label: TEXT.TRAY_ABOUT,
        click: () => {
          this.emit('open-about');
        },
      },
    ];

    const contextMenu = Menu.buildFromTemplate([
      {
        label: windowVisible ? TEXT.TRAY_HIDE_WINDOW : TEXT.TRAY_SHOW_WINDOW,
        click: () => {
          this.emit(windowVisible ? 'hide-window' : 'show-window');
        },
      },
      {
        label: TEXT.TRAY_DESKTOP,
        click: () => {
          this.emit('open-desktop');
        },
      },
      {
        label: TEXT.TRAY_SETTINGS,
        click: () => {
          this.emit('open-settings');
        },
      },
      { type: 'separator' },
      {
        label: this.voiceSubmenuLabel(),
        submenu: voiceSubmenu,
      },
      {
        label: this.hudStatusLabel(hudStatus),
        submenu: hudSubmenu,
      },
      { type: 'separator' },
      {
        label: TEXT.TRAY_SETUP_UPDATES,
        submenu: setupSubmenu,
      },
      { type: 'separator' },
      {
        label: TEXT.TRAY_QUIT,
        click: () => {
          this.emit('quit-app');
        },
      },
    ]);

    this.tray.setContextMenu(contextMenu);
  }

  public showNotification(title: string, body: string): void {
    if (this.tray) {
      this.tray.displayBalloon({
        title,
        content: body,
        icon: nativeImage.createFromPath(this.getTrayIconPath())
      });
    }
  }

    /** Remember the offered version so the context menu surfaces it until
   * the app catches up (plan 48 W5a amendment: updates are not hidden). */
  public setUpdateVersion(version: string | null): void {
    this.updateVersion = version;
    this.updateTrayMenu();
  }

  public setTrayIcon(iconPath: string): void {
    if (this.tray) {
        const icon = nativeImage.createFromPath(iconPath);
        // this.tray.setIcon(icon.resize({ width: 16, height: 16 }));
        this.tray.setImage(icon.resize({ width: 16, height: 16 }));
    }
    }

  public updateTrayTitle(title: string): void {
    if (this.tray) {
      this.tray.setTitle(title);
    }
  }

  /**
   * Unread warn/error badge (plan 42 S2). macOS renders a numeric title
   * beside the icon; Windows and Linux tray icons have no badge API, so
   * the count rides the tooltip there — degrade honestly, never fake one.
   */
  public setUnreadBadge(count: number): void {
    this.unreadBadge = Math.max(0, Math.floor(count));
    if (!this.tray) {
      return;
    }
    this.refreshTooltip();
    if (process.platform === 'darwin') {
      this.tray.setTitle(this.unreadBadge > 0 ? String(this.unreadBadge) : '');
    }
  }

  public getUnreadBadge(): number {
    return this.unreadBadge;
  }

  /** What the current platform actually shows for the badge. */
  public static badgeSupport(platform: string = process.platform): { native: boolean; description: string } {
    return trayBadgeSupport(platform);
  }

  public destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
      this.isInitialized = false;
    }
  }
}

