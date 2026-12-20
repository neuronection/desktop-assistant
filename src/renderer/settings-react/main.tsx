import React from 'react';
import { createRoot } from 'react-dom/client';
import '@neuronection/assistant-ui/styles.css';
import '@renderer/styles/motion.css';
import '@renderer/styles/desktop.css';
import '@renderer/styles/settings.css';
import '@renderer/styles/theme.css';
import '@renderer/styles/notifications.css';
import { SettingsApp } from './SettingsApp';
import { ErrorBoundary } from '@renderer/shared/ErrorBoundary';
import { installErrorReporting } from '@renderer/shared/installErrorReporting';
import { ThemeManager } from '@renderer/managers/ThemeManager';
import { ThemeType } from '@shared/constants/themes';
import { AppConfig } from '@shared/config/AppConfig';
import { applyTheme } from './theme';
import { NotificationService } from '@renderer/services/NotificationService';
import { applyRendererLocale } from '@renderer/shared/i18nBootstrap';
import { installSetupOpenBridge } from '@renderer/shared/setup/setupEvents';
import { markRendererReady } from '@renderer/shared/rendererReady';
import { SelectionContextMenu } from '@renderer/shared/SelectionContextMenu';

/** Deterministic capture override (mirrors the speech-overlay `capTheme`). */
function captureTheme(): ThemeType | null {
  const value = new URLSearchParams(window.location.search).get('capTheme');
  if (!value) {
    return null;
  }
  return Object.values(ThemeType).find((theme) => theme.toLowerCase() === value.toLowerCase()) ?? null;
}

async function bootstrap(): Promise<void> {
  installErrorReporting();
  installSetupOpenBridge();
  const container = document.getElementById('settings-root');
  if (!container) {
    console.error('Settings root element not found!');
    return;
  }

  const notificationContainer = document.getElementById('notification-container');
  if (notificationContainer) {
    NotificationService.init(notificationContainer);
  }

  let initialTheme: ThemeType = ThemeType.CLASSIC;
  let config: Partial<AppConfig> | undefined;
  try {
    if (window.electronAPI) {
      config = await window.electronAPI.loadConfig();
      if (config?.theme) {
        initialTheme = config.theme;
      }
    }
  } catch (error) {
    console.warn('Failed to load theme preference, using default:', error);
  }
  await applyRendererLocale(config);
  const pinnedTheme = captureTheme();
  applyTheme(pinnedTheme ?? initialTheme);

  if (!pinnedTheme && window.electronAPI?.onConfigUpdate) {
    window.electronAPI.onConfigUpdate((newConfig: Partial<AppConfig>) => {
      if (newConfig.theme && newConfig.theme !== ThemeManager.getInstance().getCurrentThemeType()) {
        applyTheme(newConfig.theme);
      }
    });
  }

  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <SettingsApp onThemeChange={applyTheme} />
        <SelectionContextMenu />
      </ErrorBoundary>
    </React.StrictMode>
  );
  markRendererReady('settings.html');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void bootstrap());
} else {
  void bootstrap();
}
