import type { JSX, ReactNode } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import {
  Maximize2,
  Minimize2,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Settings,
  X,
} from 'lucide-react';
import { ViewSwitcher } from '@renderer/shared/ViewSwitcher';
import { TEXT } from '@shared/constants/text';

export interface DesktopTopbarProps {
  title: string;
  identity?: ReactNode;
  sessionsVisible: boolean;
  onToggleSessions: () => void;
  inspectorVisible: boolean;
  onToggleInspector: () => void;
  onOpenSettings: () => void;
  onSelectView: (view: 'compact' | 'expanded' | 'desktop') => void;
  fullScreen: boolean;
  onToggleFullScreen: () => void;
  onMinimize: () => void;
  onHide: () => void;
}

export function DesktopTopbar({
  title,
  identity,
  sessionsVisible,
  onToggleSessions,
  inspectorVisible,
  onToggleInspector,
  onOpenSettings,
  onSelectView,
  fullScreen,
  onToggleFullScreen,
  onMinimize,
  onHide,
}: DesktopTopbarProps): JSX.Element {
  const sidebarLabel = sessionsVisible ? TEXT.LAUNCHER_HISTORY_HIDE : TEXT.LAUNCHER_HISTORY_SHOW;
  const inspectorLabel = inspectorVisible ? TEXT.DESKTOP_HIDE_INSPECTOR : TEXT.DESKTOP_SHOW_INSPECTOR;
  return (
    <div className="da-desktop-topbar flex min-w-0 flex-1 items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="da-desktop-icon-button"
        title={sidebarLabel}
        aria-label={sidebarLabel}
        aria-pressed={sessionsVisible}
        onClick={onToggleSessions}
      >
        {sessionsVisible ? (
          <PanelLeftClose className="h-4 w-4" aria-hidden />
        ) : (
          <PanelLeftOpen className="h-4 w-4" aria-hidden />
        )}
      </Button>
      <h1 className="da-desktop-title min-w-0 flex-1 truncate">{title}</h1>
      {identity}
      <div className="da-desktop-topbar-actions flex shrink-0 items-center gap-1">
        <div className="da-desktop-topbar-group flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={inspectorLabel}
            aria-label={inspectorLabel}
            aria-pressed={inspectorVisible}
            data-inspector-toggle
            onClick={onToggleInspector}
          >
            {inspectorVisible ? (
              <PanelRightClose className="h-4 w-4" aria-hidden />
            ) : (
              <PanelRightOpen className="h-4 w-4" aria-hidden />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={TEXT.LAUNCHER_SETTINGS_TITLE}
            aria-label={TEXT.LAUNCHER_SETTINGS_TITLE}
            onClick={onOpenSettings}
          >
            <Settings className="h-4 w-4" aria-hidden />
          </Button>
          <ViewSwitcher current="desktop" onSelect={onSelectView} />
        </div>
        <span className="da-desktop-topbar-divider" aria-hidden />
        <div className="da-desktop-topbar-group flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={fullScreen ? TEXT.DESKTOP_EXIT_FULLSCREEN : TEXT.DESKTOP_FULLSCREEN}
            aria-label={fullScreen ? TEXT.DESKTOP_EXIT_FULLSCREEN : TEXT.DESKTOP_FULLSCREEN}
            aria-pressed={fullScreen}
            onClick={onToggleFullScreen}
          >
            {fullScreen ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={TEXT.DESKTOP_MINIMIZE}
            aria-label={TEXT.DESKTOP_MINIMIZE}
            onClick={onMinimize}
          >
            <Minus className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={TEXT.DESKTOP_HIDE_TO_TRAY}
            aria-label={TEXT.DESKTOP_HIDE_TO_TRAY}
            onClick={onHide}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
