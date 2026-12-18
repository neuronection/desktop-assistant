import { useCallback, useEffect, useState } from 'react';
import type { InspectorTab, UiState } from '@shared/types';

export interface DesktopShellState {
  sessionsVisible: boolean;
  sidebarCollapsed: boolean;
  inspectorVisible: boolean;
  inspectorTab: InspectorTab;
  setSessionsVisible: (visible: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setInspectorVisible: (visible: boolean) => void;
  setInspectorTab: (tab: InspectorTab) => void;
}

function persistUiState(patch: UiState): void {
  if (typeof window.electronAPI?.saveUiState === 'function') {
    void window.electronAPI.saveUiState(patch).catch(() => undefined);
  }
}

export function useDesktopShellState(): DesktopShellState {
  const [sessionsVisible, setSessionsVisibleState] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(
    () => typeof window !== 'undefined' && typeof window.innerWidth === 'number' && window.innerWidth < 1024
  );
  const [inspectorVisible, setInspectorVisibleState] = useState(false);
  const [inspectorTab, setInspectorTabState] = useState<InspectorTab>('session');

  useEffect(() => {
    if (typeof window.electronAPI?.getUiState !== 'function') {
      return undefined;
    }
    let cancelled = false;
    void window.electronAPI
      .getUiState()
      .then((state) => {
        if (cancelled) {
          return;
        }
        if (typeof state.desktopHistoryVisible === 'boolean') {
          setSessionsVisibleState(state.desktopHistoryVisible);
        }
        if (typeof state.desktopSidebarCollapsed === 'boolean') {
          setSidebarCollapsedState(state.desktopSidebarCollapsed);
        }
        if (typeof state.inspectorVisible === 'boolean') {
          setInspectorVisibleState(state.inspectorVisible);
        }
        if (state.inspectorTab === 'session' || state.inspectorTab === 'activity' || state.inspectorTab === 'tools') {
          setInspectorTabState(state.inspectorTab);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const setSessionsVisible = useCallback((visible: boolean): void => {
    setSessionsVisibleState(visible);
    persistUiState({ desktopHistoryVisible: visible });
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean): void => {
    setSidebarCollapsedState(collapsed);
    persistUiState({ desktopSidebarCollapsed: collapsed });
  }, []);

  const setInspectorVisible = useCallback((visible: boolean): void => {
    setInspectorVisibleState(visible);
    persistUiState({ inspectorVisible: visible });
  }, []);

  const setInspectorTab = useCallback((tab: InspectorTab): void => {
    setInspectorTabState(tab);
    persistUiState({ inspectorTab: tab });
  }, []);

  return {
    sessionsVisible,
    sidebarCollapsed,
    inspectorVisible,
    inspectorTab,
    setSessionsVisible,
    setSidebarCollapsed,
    setInspectorVisible,
    setInspectorTab,
  };
}
