import React from 'react';
import { createRoot } from 'react-dom/client';
import '@neuronection/assistant-ui/styles.css';
import '@renderer/styles/motion.css';
import '@renderer/styles/result-viewer.css';
import '@renderer/styles/theme.css';
import { ToolResultViewerApp } from './ToolResultViewerApp';
import { ErrorBoundary } from '@renderer/shared/ErrorBoundary';
import { installErrorReporting } from '@renderer/shared/installErrorReporting';
import { ThemeType } from '@shared/constants/themes';
import { AppConfig } from '@shared/config/AppConfig';
import { applyTheme } from '@renderer/settings-react/theme';
import { applyRendererLocale } from '@renderer/shared/i18nBootstrap';
import { markRendererReady } from '@renderer/shared/rendererReady';

async function bootstrap(): Promise<void> {
  installErrorReporting();
  const container = document.getElementById('result-viewer-root');
  if (!container) {
    console.error('Result viewer root element not found!');
    return;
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
  applyTheme(initialTheme);

  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <ToolResultViewerApp />
      </ErrorBoundary>
    </React.StrictMode>
  );
  markRendererReady('result-viewer.html');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void bootstrap());
} else {
  void bootstrap();
}
