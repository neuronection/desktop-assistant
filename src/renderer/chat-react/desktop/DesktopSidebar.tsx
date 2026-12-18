import { memo, useRef, useState, type JSX, type RefObject } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { ChatSessionList, type ChatSessionView } from '@neuronection/assistant-ui/chat-session-list';
import { DesktopMark } from '@neuronection/assistant-ui/logo';
import {
  Blocks,
  BookOpen,
  Brain,
  Command,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  SquarePen,
  X,
} from 'lucide-react';
import { ConversationRailFooter } from '@renderer/shared/ConversationRailFooter';
import { TEXT } from '@shared/constants/text';
import { DesktopSearch } from './DesktopSearch';

export interface DesktopSidebarProps {
  collapsed: boolean;
  onCollapse: () => void;
  onExpand: () => void;
  onClose: () => void;
  conversations: ChatSessionView[];
  activeId: string | null;
  onSelectSession: (id: string) => void;
  onNewConversation: () => void;
  onRenameCommit: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onExport: (id: string) => void;
  onOpenCommands: () => void;
  onOpenMiniApps: () => void;
  onOpenMemory: () => void;
  onOpenSetup: () => void;
  footerDisabled: boolean;
  onClear: () => void;
  onDuplicate: () => void;
  modelLabel?: string | null;
  searchInputRef: RefObject<HTMLInputElement | null>;
}

function sessionListLabels(): Record<string, string> {
  return {
    search: TEXT.DESKTOP_SESSION_SEARCH,
    searchPlaceholder: TEXT.DESKTOP_SESSION_SEARCH_PLACEHOLDER,
    newChat: TEXT.DESKTOP_NEW_CHAT,
    rename: TEXT.DESKTOP_SESSION_RENAME,
    renameInput: TEXT.DESKTOP_SESSION_RENAME_INPUT,
    delete: TEXT.DELETE_BUTTON,
    export: TEXT.DESKTOP_SESSION_EXPORT,
    today: TEXT.DESKTOP_SESSION_TODAY,
    yesterday: TEXT.DESKTOP_SESSION_YESTERDAY,
    earlier: TEXT.DESKTOP_SESSION_EARLIER,
    empty: TEXT.DESKTOP_SESSION_EMPTY,
    noResults: TEXT.DESKTOP_SESSION_NO_RESULTS,
  };
}

const NAV_ITEMS = [
  { id: 'chats', labelKey: 'DESKTOP_NAV_CHATS', icon: MessageSquare },
  { id: 'commands', labelKey: 'DESKTOP_NAV_COMMANDS', icon: Command },
  { id: 'miniApps', labelKey: 'DESKTOP_NAV_MINI_APPS', icon: Blocks },
  { id: 'memory', labelKey: 'DESKTOP_NAV_MEMORY', icon: Brain },
] as const;

export const DesktopSidebar = memo(function DesktopSidebar({
  collapsed,
  onCollapse,
  onExpand,
  onClose,
  conversations,
  activeId,
  onSelectSession,
  onNewConversation,
  onRenameCommit,
  onDelete,
  onExport,
  onOpenCommands,
  onOpenMiniApps,
  onOpenMemory,
  onOpenSetup,
  footerDisabled,
  onClear,
  onDuplicate,
  modelLabel,
  searchInputRef,
}: DesktopSidebarProps): JSX.Element {
  const [query, setQuery] = useState('');
  const historyRef = useRef<HTMLDivElement | null>(null);

  const handleNav = (id: (typeof NAV_ITEMS)[number]['id']): void => {
    if (id === 'chats') {
      if (collapsed) {
        onExpand();
      }
      historyRef.current?.focus();
      return;
    }
    if (id === 'commands') {
      onOpenCommands();
      return;
    }
    if (id === 'miniApps') {
      onOpenMiniApps();
      return;
    }
    onOpenMemory();
  };

  const navLabel = (key: (typeof NAV_ITEMS)[number]['labelKey']): string => TEXT[key];

  if (collapsed) {
    return (
      <div className="da-sidebar-rail flex h-full min-h-0 flex-col items-center gap-1 p-2">
        <span className="da-sidebar-brand-mark" title={TEXT.DESKTOP_APP_TITLE}>
          <DesktopMark className="h-5 w-5" aria-hidden />
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="da-desktop-icon-button"
          title={TEXT.DESKTOP_SIDEBAR_EXPAND}
          aria-label={TEXT.DESKTOP_SIDEBAR_EXPAND}
          aria-expanded={false}
          onClick={onExpand}
        >
          <PanelLeftOpen className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="da-desktop-icon-button"
          title={TEXT.DESKTOP_NEW_CHAT}
          aria-label={TEXT.DESKTOP_NEW_CHAT}
          onClick={onNewConversation}
        >
          <SquarePen className="h-4 w-4" aria-hidden />
        </Button>
        <nav aria-label={TEXT.DESKTOP_NAV_LABEL} className="mt-2 flex flex-col items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const label = navLabel(item.labelKey);
            return (
              <Button
                key={item.id}
                type="button"
                variant="ghost"
                size="icon"
                className="da-desktop-icon-button da-sidebar-nav-item"
                data-active={item.id === 'chats' ? 'true' : undefined}
                aria-current={item.id === 'chats' ? 'page' : undefined}
                title={label}
                aria-label={label}
                onClick={() => handleNav(item.id)}
              >
                <Icon className="h-4 w-4" aria-hidden />
              </Button>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={TEXT.DESKTOP_SETUP_GUIDE}
            aria-label={TEXT.DESKTOP_SETUP_GUIDE}
            onClick={onOpenSetup}
          >
            <BookOpen className="h-4 w-4" aria-hidden />
          </Button>
          <span className="da-sidebar-local-dot" title={TEXT.DESKTOP_LOCAL_HINT} aria-label={TEXT.DESKTOP_LOCAL_HINT} role="img" />
        </div>
      </div>
    );
  }

  return (
    <div className="da-sidebar-full flex h-full min-h-0 flex-col gap-2 p-2">
      <div className="da-sidebar-header flex items-center gap-1.5 px-1 pt-1">
        <DesktopMark className="h-5 w-5 shrink-0 text-[var(--as-primary)]" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{TEXT.DESKTOP_APP_TITLE}</span>
        <span className="da-local-pill" title={TEXT.DESKTOP_LOCAL_HINT} aria-label={TEXT.DESKTOP_LOCAL_HINT}>
          <span className="da-local-dot" aria-hidden />
          {TEXT.DESKTOP_LOCAL_BADGE}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="da-desktop-icon-button-sm"
          title={TEXT.DESKTOP_SIDEBAR_COLLAPSE}
          aria-label={TEXT.DESKTOP_SIDEBAR_COLLAPSE}
          aria-expanded={true}
          onClick={onCollapse}
        >
          <PanelLeftClose className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="da-desktop-icon-button-sm"
          title={TEXT.LAUNCHER_HISTORY_CLOSE}
          aria-label={TEXT.LAUNCHER_HISTORY_CLOSE}
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="da-sidebar-new-chat justify-start"
        onClick={onNewConversation}
      >
        <SquarePen className="mr-2 h-4 w-4" aria-hidden />
        {TEXT.DESKTOP_NEW_CHAT}
      </Button>

      <DesktopSearch
        query={query}
        onQueryChange={setQuery}
        conversations={conversations}
        onSelectSession={onSelectSession}
        inputRef={searchInputRef}
      />

      <nav aria-label={TEXT.DESKTOP_NAV_LABEL} className="da-sidebar-nav flex flex-col gap-0.5">
        <button
          type="button"
          className="da-sidebar-nav-item"
          data-active="true"
          aria-current="page"
          onClick={() => handleNav('chats')}
        >
          <MessageSquare className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">{TEXT.DESKTOP_NAV_CHATS}</span>
        </button>
        <span className="da-sidebar-section-label">{TEXT.DESKTOP_NAV_TOOLS_GROUP}</span>
        {NAV_ITEMS.slice(1).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className="da-sidebar-nav-item"
              onClick={() => handleNav(item.id)}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{navLabel(item.labelKey)}</span>
            </button>
          );
        })}
      </nav>

      <div ref={historyRef} tabIndex={-1} className="da-sidebar-history min-h-0 flex-1 overflow-y-auto p-1 outline-none">
        {!query.trim() && (
          <ChatSessionList
            sessions={conversations}
            activeId={activeId}
            onSelect={onSelectSession}
            onNew={onNewConversation}
            onRenameCommit={onRenameCommit}
            onDelete={onDelete}
            onExport={onExport}
            searchable={false}
            groupByDate={true}
            labels={sessionListLabels()}
          />
        )}
      </div>

      <div className="da-sidebar-footer space-y-1">
        <button type="button" className="da-sidebar-nav-item" onClick={onOpenSetup}>
          <BookOpen className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">{TEXT.DESKTOP_SETUP_GUIDE}</span>
        </button>
        <ConversationRailFooter disabled={footerDisabled} onClear={onClear} onDuplicate={onDuplicate} />
        <div className="da-sidebar-status flex items-center gap-1.5 px-1 pb-1" title={TEXT.DESKTOP_LOCAL_HINT}>
          <span className="da-local-dot" aria-hidden />
          <span className="truncate text-[11px] text-[var(--as-muted-fg)]">
            {TEXT.DESKTOP_LOCAL_BADGE}{modelLabel ? ` · ${modelLabel}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
});
