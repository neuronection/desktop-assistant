import type { JSX, ReactNode } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import {
  History,
  Maximize2,
  Minimize2,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import { ViewSwitcher, type ViewId } from './ViewSwitcher';
import { TEXT } from '@shared/constants/text';

export type WorkspaceTopbarVariant = 'desktop' | 'expanded';

export interface WorkspaceTopbarProps {
  variant: WorkspaceTopbarVariant;
  title: ReactNode;
  identity?: ReactNode;
  sessionsVisible: boolean;
  onToggleSessions: () => void;
  onNewConversation?: () => void;
  inspectorVisible?: boolean;
  onToggleInspector?: () => void;
  fullScreen?: boolean;
  onToggleFullScreen?: () => void;
  onMinimize?: () => void;
  onOpenSettings: () => void;
  currentView: ViewId;
  onSelectView: (view: ViewId) => void;
  viewHints?: Partial<Record<ViewId, string>>;
  onHide: () => void;
}

export function WorkspaceTopbar({
  variant,
  title,
  identity,
  sessionsVisible,
  onToggleSessions,
  onNewConversation,
  inspectorVisible = false,
  onToggleInspector,
  fullScreen = false,
  onToggleFullScreen,
  onMinimize,
  onOpenSettings,
  currentView,
  onSelectView,
  viewHints,
  onHide,
}: WorkspaceTopbarProps): JSX.Element {
  const isDesktop = variant === 'desktop';
  const sidebarLabel = sessionsVisible ? TEXT.LAUNCHER_HISTORY_HIDE : TEXT.LAUNCHER_HISTORY_SHOW;
  const inspectorLabel = inspectorVisible ? TEXT.DESKTOP_HIDE_INSPECTOR : TEXT.DESKTOP_SHOW_INSPECTOR;

  return (
    <div className="da-desktop-topbar flex min-w-0 flex-1 items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={isDesktop ? 'da-desktop-icon-button' : 'size-7'}
        title={sidebarLabel}
        aria-label={sidebarLabel}
        aria-pressed={sessionsVisible}
        onClick={onToggleSessions}
      >
        {isDesktop ? (
          sessionsVisible ? (
            <PanelLeftClose className="h-4 w-4" aria-hidden />
          ) : (
            <PanelLeftOpen className="h-4 w-4" aria-hidden />
          )
        ) : (
          <History className="h-4 w-4" aria-hidden />
        )}
      </Button>
      <h1 className={isDesktop ? 'da-desktop-title min-w-0 flex-1 truncate' : 'min-w-0 flex-1 truncate text-sm font-semibold opacity-80'}>
        {title}
      </h1>
      {identity}
      <div className="da-desktop-topbar-actions flex shrink-0 items-center gap-1">
        <div className="da-desktop-topbar-group flex items-center gap-1">
          {!isDesktop && onNewConversation && (
            <Button
              type="button"
              variant="default"
              size="icon"
              className="size-7"
              title={TEXT.MENU_NEW_CONVERSATION}
              aria-label={TEXT.MENU_NEW_CONVERSATION}
              onClick={onNewConversation}
            >
              <Plus className="h-4 w-4" aria-hidden />
            </Button>
          )}
          {isDesktop && onToggleInspector && (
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
          )}
          {isDesktop && (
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
          )}
          <ViewSwitcher current={currentView} onSelect={onSelectView} hints={viewHints} />
          {!isDesktop && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7"
              title={TEXT.LAUNCHER_SETTINGS_TITLE}
              aria-label={TEXT.LAUNCHER_SETTINGS_TITLE}
              onClick={onOpenSettings}
            >
              <Settings className="h-4 w-4" aria-hidden />
            </Button>
          )}
        </div>
        {isDesktop && (
          <>
            <span className="da-desktop-topbar-divider" aria-hidden />
            <div className="da-desktop-topbar-group flex items-center gap-1">
              {onToggleFullScreen && (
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
              )}
              {onMinimize && (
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
              )}
            </div>
          </>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={isDesktop ? 'da-desktop-icon-button' : 'size-7'}
          title={TEXT.DESKTOP_HIDE_TO_TRAY}
          aria-label={TEXT.DESKTOP_HIDE_TO_TRAY}
          onClick={onHide}
        >
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
