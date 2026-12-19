import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type JSX } from 'react';
import { ConfirmationModal } from '@neuronection/assistant-ui/confirmation-modal';
import type { ChatToolCatalogEntry } from '@neuronection/assistant-ui/chat-tools-catalog';
import { useChatSession } from './useChatSession';
import { useCommandPalette } from './useCommandPalette';
import { CommandPalette } from './CommandPalette';
import { useMiniApps } from './useMiniApps';
import { useWindowHeaderDrag } from './useWindowHeaderDrag';
import { Inspector } from './Inspector';
import { PersonaPickerDialog } from './PersonaSwitcher';
import { findActiveDownload } from './DownloadCard';
import { openRunReportWindow } from '@renderer/shared/runReportHost';
import { RunReportModal } from '@renderer/shared/RunReportModal';
import { OnboardingCard } from './OnboardingCard';
import { slashExampleFor } from '@shared/commands';
import { TEXT } from '@shared/constants/text';
import { useLatestRef } from './useLatestRef';
import { useDesktopShellState } from './desktop/useDesktopShellState';
import { DesktopWelcome, DesktopSuggestions } from './desktop/DesktopWelcome';
import { SetupWizardHost } from '@renderer/shared/setup/SetupWizardHost';
import { openSetupWizardLocal } from '@renderer/shared/setup/setupEvents';
import { ChatWorkspace } from './areas/ChatWorkspace';
import { ChatComposer } from './areas/ChatComposer';
import { ComposerStack } from './areas/ComposerStack';
import { TranscriptArea } from './areas/TranscriptArea';
import { WorkspaceContextBar } from './areas/WorkspaceContextBar';
import { WorkspaceTopbar } from '@renderer/shared/WorkspaceTopbar';
import { ConversationSidebar } from '@renderer/shared/ConversationSidebar';
import { useWorkspaceModel } from './useWorkspaceModel';

export function DesktopApp(): JSX.Element {
  const session = useChatSession({
    onMiniAppRequest: (entry, openOptions) => miniApps.enterMiniApp(entry, openOptions),
    isMiniAppActive: () => miniApps.isMiniAppActive(),
    onMiniAppExit: () => miniApps.exitMiniApp(),
    miniContext: () => miniApps.miniContext(),
  });
  const miniApps = useMiniApps({
    input: session.input,
    setInput: session.setInput,
    composerRef: session.composerRef,
    config: session.config,
    onSpeak: (text) => void session.speakText(text),
  });
  const palette = useCommandPalette({
    input: session.input,
    setInput: session.setInput,
    composerRef: session.composerRef,
    executeEntry: session.runCommandEntry,
    sending: session.sending,
    allowedIds: miniApps.paletteAllowedIds,
    extraEntries: miniApps.miniExitEntries,
  });
  const onHeaderPointerDown = useWindowHeaderDrag();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);

  const {
    sessionsVisible,
    sidebarCollapsed,
    inspectorVisible: showInspector,
    inspectorTab,
    setSessionsVisible: applySessionsVisible,
    setSidebarCollapsed: applySidebarCollapsed,
    setInspectorVisible: applyInspectorVisible,
    setInspectorTab,
  } = useDesktopShellState();
  const [fullScreen, setFullScreen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [catalog, setCatalog] = useState<ChatToolCatalogEntry[]>([]);
  const [reportRunId, setReportRunId] = useState<string | null>(null);
  const {
    manager,
    conversations,
    activeId,
    messages,
    config,
    input,
    setInput,
    clearTargetId,
    requestClearConversation,
    dismissClearConversation,
    deletingSession,
    setDeletingSession,
    composerRef,
    trace,
    live,
    liveView,
    sending,
    lastAssistant,
    submit,
    pendingApproval,
    resolveApproval,
    branchTree,
    editMessage,
    regenerateMessage,
    selectVariant,
    newConversation,
    selectSession,
    deleteSession,
    clearConversation,
    renameConversation,
    duplicateConversation,
    exportConversation,
    personaEnabled,
    personaRows,
    personaCurrentId,
    personaCurrent,
    personaPendingId,
    personaPending,
    personaPinnedMissing,
    personaUsingDefault,
    personaLoading,
    personaError,
    personaPickerOpen,
    switchPersona,
    openPersonaPicker,
    closePersonaPicker,
    openPersonaSettings,
    setPersonaDefault,
    retryPersonas,
    setConversationPersona,
    speechState,
    speakText,
    liveSnapshot,
    liveActive,
    interruptLive,
    stopLive,
  } = session;

  const workspaceModel = useWorkspaceModel(config, manager);
  const {
    activeMetadata,
    activeModel,
    activeModelLabel,
    staleModel,
    pickerProviders,
    hasProvider,
  } = workspaceModel;

  const activeDownload = useMemo(() => findActiveDownload(trace.steps), [trace]);

  const selectSessionRef = useLatestRef(selectSession);
  const newConversationRef = useLatestRef(newConversation);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onSessionSync((conversationId) => {
      void selectSessionRef.current(conversationId);
    });
    return unsubscribe;
  }, [selectSessionRef]);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onLauncherNewConversation?.(() => {
      void newConversationRef.current();
    });
    return () => unsubscribe?.();
  }, [newConversationRef]);

  const miniAppRef = useLatestRef(miniApps.miniApp);
  const optionsOpenRef = useLatestRef(miniApps.optionsOpen);
  const exitMiniAppRef = useLatestRef(miniApps.exitMiniApp);
  const liveActiveRef = useLatestRef(liveActive);
  const liveSnapshotRef = useLatestRef(liveSnapshot);
  const interruptLiveRef = useLatestRef(interruptLive);
  const stopLiveRef = useLatestRef(stopLive);
  const inspectorVisibleRef = useLatestRef(showInspector);
  const setInspectorVisibleRef = useLatestRef(applyInspectorVisible);
  const sessionsVisibleRef = useLatestRef(sessionsVisible);
  const sidebarCollapsedRef = useLatestRef(sidebarCollapsed);
  const setSessionsVisibleRef = useLatestRef(applySessionsVisible);
  const setSidebarCollapsedRef = useLatestRef(applySidebarCollapsed);

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'f') {
        event.preventDefault();
        event.stopPropagation();
        if (!sessionsVisibleRef.current) {
          setSessionsVisibleRef.current(true);
          window.setTimeout(() => searchInputRef.current?.focus(), 0);
        } else if (sidebarCollapsedRef.current) {
          setSidebarCollapsedRef.current(false);
          window.setTimeout(() => searchInputRef.current?.focus(), 0);
        } else {
          searchInputRef.current?.focus();
        }
        return;
      }
      if (key === 'n') {
        event.preventDefault();
        event.stopPropagation();
        void newConversationRef.current();
        return;
      }
      if (key === 'b') {
        event.preventDefault();
        event.stopPropagation();
        setSessionsVisibleRef.current(!sessionsVisibleRef.current);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [newConversationRef]);

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      if (optionsOpenRef.current) {
        return;
      }
      if (miniAppRef.current) {
        event.preventDefault();
        event.stopPropagation();
        exitMiniAppRef.current();
        return;
      }
      if (
        inspectorVisibleRef.current &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(max-width: 1239px)').matches
      ) {
        event.preventDefault();
        event.stopPropagation();
        setInspectorVisibleRef.current(false);
        window.setTimeout(() => {
          document.querySelector<HTMLElement>('[data-inspector-toggle]')?.focus();
        }, 0);
        return;
      }
      if (!liveActiveRef.current) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (liveSnapshotRef.current?.state === 'speaking') {
        interruptLiveRef.current();
      } else {
        stopLiveRef.current();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get('conversation');
    if (initial) {
      void selectSession(initial);
    }
  }, [selectSession]);

  useEffect(() => {
    void window.electronAPI.getToolCatalog().then((rows) => {
      setCatalog(
        rows.map((row) => ({
          name: row.name,
          description: row.description,
          scope: row.risk,
          example: slashExampleFor(row.name),
        }))
      );
    });
  }, []);

  const activeTitle =
    conversations.find((conversation) => conversation.id === activeId)?.title ??
    manager.getActiveConversation()?.title ??
    TEXT.DESKTOP_APP_TITLE;

  const toggleFullScreen = useCallback((): void => {
    void window.electronAPI
      .toggleFullScreenWindow()
      .then(setFullScreen)
      .catch(() => undefined);
  }, []);

  const showWelcome = messages.length === 0 && !liveView && !sending && !miniApps.surface;
  const welcomeSubtitle = activeModelLabel
    ? [personaEnabled ? personaCurrent?.name : null, activeModelLabel, TEXT.DESKTOP_LOCAL_BADGE]
        .filter(Boolean)
        .join(' · ')
    : TEXT.DESKTOP_WELCOME_NO_MODEL;
  const openSetup = useCallback((): void => {
    openSetupWizardLocal(hasProvider ? 'welcome' : 'provider');
  }, [hasProvider]);
  const insertSelectionText = useCallback(
    (text: string): void => {
      setInput((prev) => (prev ? `${prev}\n${text}` : text));
      window.setTimeout(() => composerRef.current?.focus(), 0);
    },
    [composerRef, setInput]
  );
  const insertSuggestion = useCallback(
    (prefix?: string): void => {
      if (prefix && input.trim() === '') {
        setInput(prefix);
      }
      window.setTimeout(() => {
        const el = composerRef.current;
        el?.focus();
        if (prefix && el) {
          const end = el.value.length;
          el.setSelectionRange?.(end, end);
        }
      }, 0);
    },
    [composerRef, input, setInput]
  );
  const closeInspector = useCallback((): void => {
    applyInspectorVisible(false);
    window.setTimeout(() => {
      document.querySelector<HTMLElement>('[data-inspector-toggle]')?.focus();
    }, 0);
  }, [applyInspectorVisible]);
  const focusModelControl = useCallback((): void => {
    document.querySelector<HTMLElement>('[data-context-model] button, [data-context-model] [role="combobox"]')?.focus();
  }, []);
  const focusPersonaControl = useCallback((): void => {
    document.querySelector<HTMLElement>('[data-context-persona] button')?.focus();
  }, []);
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const lastUserAttachments = (lastUser?.attachments ?? []).map((att) => ({ name: att.name, isImage: att.kind === 'image' }));

  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>): void => {
      setDragOver(false);
      if (e.defaultPrevented) {
        return;
      }
      e.preventDefault();
      void session.handleFiles(Array.from(e.dataTransfer.files));
    },
    [session]
  );

  const contextBar = (
    <WorkspaceContextBar
      variant="desktop"
      session={session}
      activeModel={activeModel}
      activeModelLabel={activeModelLabel}
      staleModel={staleModel}
      pickerProviders={pickerProviders}
      hasProvider={hasProvider}
      onOpenSetup={openSetup}
      onManagePersona={() => openPersonaSettings()}
    />
  );

  const composerNode = (
    <ChatComposer
      session={session}
      onSubmit={() => {
        if (miniApps.interceptSubmit(input)) {
          return;
        }
        void submit(input);
      }}
      toolbarEnd={contextBar}
      placeholder={miniApps.miniApp?.placeholder}
    />
  );

  const paletteNode = palette.model ? (
    <CommandPalette
      model={palette.model}
      pending={sending}
      pinnedIds={palette.pinnedIds}
      onExecute={palette.execute}
      onOpenApp={miniApps.enterMiniApp}
      onTabComplete={(entry) => {
        const alias = entry.slash ?? entry.aliases[0];
        if (alias) {
          setInput(`/${alias} `);
        }
        composerRef.current?.focus();
      }}
      onRowAction={(entry, action) => void palette.rowAction(entry, action)}
      onClose={palette.close}
    />
  ) : null;

  const transcriptNode = (
    <TranscriptArea
      variant="desktop"
      transcriptRef={transcriptRef}
      messages={messages}
      autoScroll={config?.behavior?.autoScroll ?? false}
      scopeKey={activeId}
      liveView={liveView}
      generating={live.live?.status === 'streaming'}
      trace={trace}
      traceDetails={config?.behavior?.traceDetails}
      onEdit={editMessage}
      onRegenerate={regenerateMessage}
      onSelectVariant={selectVariant}
      personaEnabled={personaEnabled}
      personaCurrentId={personaCurrentId}
      onOpenRunReport={(packId, runId) => {
        void openRunReportWindow(packId, runId).then((opened) => {
          if (!opened) {
            setReportRunId(runId);
          }
        });
      }}
      speechState={speechState}
      onSpeak={(text) => void speakText(text)}
      emptyState={
        showWelcome ? (
          <DesktopWelcome subtitle={welcomeSubtitle} hasProvider={hasProvider} onOpenSetup={openSetup} />
        ) : (
          <div className="p-6 text-center text-sm text-[var(--as-muted-fg)]">
            {TEXT.LAUNCHER_EMPTY_STATE}
          </div>
        )
      }
    />
  );

  return (
    <ChatWorkspace
      variant="desktop"
      sidebarVisible={sessionsVisible}
      sidebarCollapsed={sidebarCollapsed}
      sidebar={(
        <ConversationSidebar
          variant="desktop"
          collapsed={sidebarCollapsed}
          onCollapse={() => applySidebarCollapsed(true)}
          onExpand={() => applySidebarCollapsed(false)}
          onClose={() => applySessionsVisible(false)}
          conversations={conversations}
          activeId={activeId}
          onSelectSession={(id) => void selectSession(id)}
          onNewConversation={() => void newConversation()}
          onRenameCommit={(id, title) => void renameConversation(id, title)}
          onDelete={(id) => setDeletingSession(id)}
          onExport={(id) => void exportConversation(id)}
          onOpenCommands={() => palette.requestOpen()}
          onOpenMiniApps={() => void window.electronAPI.onSettingsOpen({ tab: 'apps' })}
          onOpenMemory={() => void window.electronAPI.onSettingsOpen({ tab: 'tools', section: 'memories' })}
          onOpenSetup={() => openSetupWizardLocal('welcome')}
          onClear={(id) => requestClearConversation(id)}
          onDuplicate={(id) => void duplicateConversation(id)}
          modelLabel={activeModelLabel}
          searchInputRef={searchInputRef}
        />
      )}
      topbar={(
        <WorkspaceTopbar
          variant="desktop"
          title={activeTitle}
          sessionsVisible={sessionsVisible}
          onToggleSessions={() => applySessionsVisible(!sessionsVisible)}
          inspectorVisible={showInspector}
          onToggleInspector={() => applyInspectorVisible(!showInspector)}
          fullScreen={fullScreen}
          onToggleFullScreen={toggleFullScreen}
          onMinimize={() => void window.electronAPI.minimizeWindow()}
          onOpenSettings={() => void window.electronAPI.onSettingsOpen()}
          currentView="desktop"
          onSelectView={(view) => {
            if (view !== 'desktop') {
              void window.electronAPI.openLauncher(view, manager.getActiveConversation()?.id);
            }
          }}
          onHide={() => void window.electronAPI.hideWindow()}
        />
      )}
      transcript={transcriptNode}
      composer={
        <ComposerStack
          variant="desktop"
          pendingApproval={pendingApproval}
          resolveApproval={resolveApproval}
          activeDownload={activeDownload}
          trace={trace}
          sending={sending}
          paletteNode={paletteNode}
          miniAppsSurface={miniApps.surface}
          composer={composerNode}
          belowComposer={
            showWelcome ? (
              <>
                <DesktopSuggestions onSuggestion={insertSuggestion} />
                <p className="da-desktop-composer-hint">{TEXT.DESKTOP_COMPOSER_HINT}</p>
                <OnboardingCard />
              </>
            ) : undefined
          }
        />
      }
      inspectorVisible={showInspector}
      inspector={showInspector ? (
        <Inspector
          live={live.live}
          liveTrace={{ phase: trace.phase, startedAt: trace.startedAt, steps: trace.steps }}
          lastAssistant={lastAssistant}
          lastUserAttachments={lastUserAttachments}
          activeModel={activeModel}
          activeModelLabel={activeModelLabel}
          savedModelId={activeMetadata?.modelId ?? null}
          modelProviders={pickerProviders}
          onModelChange={(modelId) => void session.setConversationModel(modelId)}
          onClose={closeInspector}
          title={activeTitle}
          tab={inspectorTab}
          onTabChange={setInspectorTab}
          onFocusModel={focusModelControl}
          onFocusPersona={focusPersonaControl}
          onOpenToolsSettings={() => void window.electronAPI.onSettingsOpen({ tab: 'tools' })}
          persona={manager.getActiveConversation()?.metadata?.systemPrompt}
          personaKey={activeId ?? undefined}
          onPersonaChange={(persona) => void setConversationPersona(persona)}
          personaEnabled={personaEnabled}
          personaCurrent={personaCurrent}
          personaPending={personaPending}
          personaPinnedMissing={personaPinnedMissing}
          personaUsingDefault={personaUsingDefault}
          onOpenPersonaPicker={openPersonaPicker}
          onEditPersona={() => openPersonaSettings()}
          speak={manager.getActiveConversation()?.metadata?.speakReplies}
          onSpeakChange={(speak) => void session.setConversationSpeak(speak)}
          onExport={(format) => void exportConversation(undefined, format)}
          catalog={catalog}
          branchTree={branchTree}
          onSelectBranch={(id) => void selectVariant(id)}
        />
      ) : null}
      dragOver={dragOver}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setDragOver(false);
        }
      }}
      onDrop={onDrop}
      onPointerDown={onHeaderPointerDown}
      selectionTranslationTarget={config?.translation?.defaultTarget ?? null}
      onInsertSelectionText={insertSelectionText}
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement;
        if (!target.closest("[data-as='chat-panel-header']") || target.closest('button')) {
          return;
        }
        void window.electronAPI.toggleMaximizeWindow();
      }}
      overlays={(
        <>
          {personaEnabled && (
            <PersonaPickerDialog
              open={personaPickerOpen}
              onOpenChange={(open) => (open ? openPersonaPicker() : closePersonaPicker())}
              personas={personaRows}
              currentId={personaCurrentId}
              pendingId={personaPendingId}
              loading={personaLoading}
              error={personaError}
              onSelect={switchPersona}
              onSetDefault={(persona) => void setPersonaDefault(persona)}
              onManage={() => openPersonaSettings()}
              onRetry={retryPersonas}
            />
          )}
          <ConfirmationModal
            open={clearTargetId !== null}
            onOpenChange={(open) => { if (!open) dismissClearConversation(); }}
            title={TEXT.CONFIRM_CLEAR_TITLE}
            description={TEXT.CONFIRM_CLEAR_DESCRIPTION}
            confirmLabel={TEXT.CLEAR_BUTTON}
            destructive
            onConfirm={() => void clearConversation()}
          />
          <ConfirmationModal
            open={deletingSession !== null}
            onOpenChange={(open) => { if (!open) { setDeletingSession(null); } }}
            title={TEXT.CONFIRM_DELETE_TITLE}
            description={TEXT.CONFIRM_DELETE_DESCRIPTION}
            confirmLabel={TEXT.DELETE_BUTTON}
            destructive
            onConfirm={() => { if (deletingSession) { void deleteSession(deletingSession); } }}
          />
          {reportRunId && <RunReportModal runId={reportRunId} onClose={() => setReportRunId(null)} />}
          <SetupWizardHost
            config={config}
            autoOpen
            onDeepLink={(target) => void window.electronAPI.onSettingsOpen(target)}
            onFinished={(outcome) => {
              if (outcome === 'completed') {
                window.setTimeout(() => composerRef.current?.focus(), 0);
              }
            }}
          />
        </>
      )}
    />
  );
}
