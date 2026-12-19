import { modelSelectionKey, resolveTaskModel } from '@shared/ai/tasks';
import { formatModelLabel, providerDisplayNames } from '@shared/ai/modelLabel';
import { AiTask } from '@shared/types';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type JSX } from 'react';
import { ConfirmationModal } from '@neuronection/assistant-ui/confirmation-modal';
import { ChatPanel } from '@neuronection/assistant-ui/chat-panel';
import { ChatTranscript } from '@neuronection/assistant-ui/chat-transcript';
import { ChatMessage } from '@neuronection/assistant-ui/chat-message';
import { MessageBubble } from './MessageBubble';
import { MarkdownSurface } from '@neuronection/assistant-ui/chat-markdown';
import { StreamedContent } from './StreamedContent';
import type { ChatToolCatalogEntry } from '@neuronection/assistant-ui/chat-tools-catalog';
import { Loader2, Volume2 } from 'lucide-react';

import { useChatSession } from './useChatSession';
import { useCommandPalette } from './useCommandPalette';
import { CommandPalette } from './CommandPalette';
import { useMiniApps } from './useMiniApps';
import { useWindowHeaderDrag } from './useWindowHeaderDrag';
import { TraceTimeline, ExpandableTraceMeta } from './TraceTimeline';
import { FlowCard, hasFlowTimeline } from './FlowCard';
import type { TurnMetadata } from '@shared/schema/turnMetadata';
import { Composer } from './Composer';
import { MessageAttachments } from './MessageAttachments';
import { Inspector } from './Inspector';
import { PersonaHeaderIdentity, PersonaTurnChip } from './PersonaHeaderIdentity';
import { PersonaPickerDialog } from './PersonaSwitcher';
import { PersonaSwitchStrip } from './PersonaSwitchStrip';
import { SCROLL_STICK_THRESHOLD_PX } from './launcherLayout';
import { useTranscriptResponseAnchor } from './useTranscriptResponseAnchor';
import { ApprovalCard } from './ApprovalCard';
import { DownloadCard, findActiveDownload } from './DownloadCard';
import { ArtifactChips } from './ArtifactChips';
import { MiniAppRunCard } from './MiniAppRunCard';
import { openRunReportWindow } from '@renderer/shared/runReportHost';
import { RunReportModal } from '@renderer/shared/RunReportModal';
import { OnboardingCard } from './OnboardingCard';
import { useWindowSelection } from './useWindowSelection';
import { slashExampleFor } from '@shared/commands';
import { TEXT } from '@shared/constants/text';
import { useLatestRef } from './useLatestRef';
import { DesktopShell } from './desktop/DesktopShell';
import { DesktopTopbar } from './desktop/DesktopTopbar';
import { useDesktopShellState } from './desktop/useDesktopShellState';
import { DesktopSidebar } from './desktop/DesktopSidebar';
import { DesktopWelcome, DesktopSuggestions } from './desktop/DesktopWelcome';
import { DesktopContextBar } from './desktop/DesktopContextBar';
import { hasConfiguredProvider } from '@shared/ai/providerPresets';
import { SetupWizardHost } from '@renderer/shared/setup/SetupWizardHost';
import { openSetupWizardLocal } from '@renderer/shared/setup/setupEvents';
import { buildPickerProviders } from './modelOptions';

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
    attachments,
    setAttachments,
    input,
    setInput,
    voiceState,
    voiceLevel,
    voiceInterim,
    voiceAvailable,
    insertSelection,
    confirmClear,
    setConfirmClear,
    deletingSession,
    setDeletingSession,
    composerRef,
    trace,
    live,
    liveView,
    sending,
    lastAssistant,
    submit,
    toggleRecording,
    cancelRecording,
    clearInterim,
    speechState,
    speechProgress,
    toggleSpeechPause,
    stopSpeaking,
    speakText,
    liveSnapshot,
    liveActive,
    liveFullDuplex,
    liveIgnoredHint,
    voiceInterimSent,
    startLive,
    stopLive,
    interruptLive,
    setLiveFullDuplex,
    setConversationPersona,
    setConversationSpeak,
    personaEnabled,
    personaRows,
    personaCurrentId,
    personaCurrent,
    personaPendingId,
    personaPending,
    personaPinnedMissing,
    personaUsingDefault,
    personaBlockedReason,
    personaLoading,
    personaError,
    personaNotice,
    personaPickerOpen,
    switchPersona,
    stopAndSwitchPersona,
    openPersonaPicker,
    closePersonaPicker,
    dismissPersonaNotice,
    openPersonaSettings,
    setPersonaDefault,
    retryPersonas,
    handleFiles,
    captureChoice,
    openAttachment,
    copyAttachmentImage,
    readAttachmentText,
    captureText,
    captureTextBusy,
    runCaptureTextAction,
    dismissCaptureText,
    newConversation,
    selectSession,
    deleteSession,
    clearConversation,
    renameConversation,
    duplicateConversation,
    exportConversation,
    setConversationModel,
    pendingApproval,
    resolveApproval,
    branchTree,
    editMessage,
    regenerateMessage,
    selectVariant,
  } = session;

  let latestUserId: string | null = null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'user') {
      latestUserId = messages[index].id ?? null;
      break;
    }
  }
  const transcriptAnchor = useTranscriptResponseAnchor({
    transcriptRef,
    live: liveView !== null,
    generating: live.live?.status === 'streaming',
    latestAssistantId: lastAssistant?.id ?? null,
    latestUserId,
    scopeKey: activeId,
    autoScroll: config?.behavior?.autoScroll ?? false,
  });

  const activeDownload = useMemo(() => findActiveDownload(trace.steps), [trace]);
  const selection = useWindowSelection(true);
  const speakSelection = (text: string): void => {
    window.getSelection()?.removeAllRanges();
    void speakText(text);
  };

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
  const metadata = manager.getActiveConversation()?.metadata;
  const selected = metadata?.modelId
    ? metadata.modelProviderId
      ? modelSelectionKey(metadata.modelProviderId, metadata.modelId)
      : metadata.modelId
    : null;
  const active = config ? resolveTaskModel(config, AiTask.CHAT, selected) : null;
  const activeModel = active ? modelSelectionKey(active.provider.id, active.model.id) : null;
  const providerNames = useMemo(
    () => providerDisplayNames(config?.providers ?? []),
    [config]
  );
  const activeModelLabel = active
    ? formatModelLabel(providerNames.get(active.provider.id) ?? active.provider.name, active.model.name)
    : null;
  const pickerProviders = useMemo(() => buildPickerProviders(config), [config]);

  const toggleFullScreen = useCallback((): void => {
    void window.electronAPI
      .toggleFullScreenWindow()
      .then(setFullScreen)
      .catch(() => undefined);
  }, []);

  const hasProvider = hasConfiguredProvider(config?.providers);
  const showWelcome = messages.length === 0 && !liveView && !sending && !miniApps.surface;
  const staleModel = Boolean(metadata?.modelId) && activeModel === null;
  const welcomeSubtitle = activeModelLabel
    ? [personaEnabled ? personaCurrent?.name : null, activeModelLabel, TEXT.DESKTOP_LOCAL_BADGE]
        .filter(Boolean)
        .join(' · ')
    : TEXT.DESKTOP_WELCOME_NO_MODEL;
  const openSetup = useCallback((): void => {
    openSetupWizardLocal(hasProvider ? 'welcome' : 'provider');
  }, [hasProvider]);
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
    (e: DragEvent<HTMLDivElement>) => {
      setDragOver(false);
      if (e.defaultPrevented) {
        return;
      }
      e.preventDefault();
      void handleFiles(Array.from(e.dataTransfer.files));
    },
    [handleFiles]
  );

  return (
    <DesktopShell
      sidebarVisible={sessionsVisible}
      sidebarCollapsed={sidebarCollapsed}
      inspectorVisible={showInspector}
      onCloseInspector={closeInspector}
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
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement;
        if (!target.closest("[data-as='chat-panel-header']") || target.closest('button')) {
          return;
        }
        void window.electronAPI.toggleMaximizeWindow();
      }}
      sidebar={(
        <DesktopSidebar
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
          footerDisabled={messages.length === 0}
          onClear={() => setConfirmClear(true)}
          onDuplicate={() => void duplicateConversation()}
          modelLabel={activeModelLabel}
          searchInputRef={searchInputRef}
        />
      )}
      main={(
        <ChatPanel
          variant="page"
          title={
            <DesktopTopbar
              title={activeTitle}
              sessionsVisible={sessionsVisible}
              onToggleSessions={() => applySessionsVisible(!sessionsVisible)}
              inspectorVisible={showInspector}
              onToggleInspector={() => applyInspectorVisible(!showInspector)}
              onOpenSettings={() => void window.electronAPI.onSettingsOpen()}
              onSelectView={(view) => {
                if (view !== 'desktop') {
                  void window.electronAPI.openLauncher(view, manager.getActiveConversation()?.id);
                }
              }}
              fullScreen={fullScreen}
              onToggleFullScreen={toggleFullScreen}
              onMinimize={() => void window.electronAPI.minimizeWindow()}
              onHide={() => void window.electronAPI.hideWindow()}
            />
          }
          transcript={
            <div data-no-drag className="contents">
              <ChatTranscript
                ref={transcriptRef}
                autoScroll={transcriptAnchor.autoScrollActive}
                labels={{ scrollToBottom: TEXT.TRANSCRIPT_SCROLL_LATEST }}
                scrollThresholdPx={SCROLL_STICK_THRESHOLD_PX}
                items={messages}
                renderItem={(message, index) => {
                  const runMeta = (message.meta as unknown as TurnMetadata | undefined)?.miniAppRun;
                  const anchored = message.id !== undefined && message.id === transcriptAnchor.anchorMessageId;
                  return (
                    <div key={message.id ?? index} className={anchored ? 'da-transcript-response-anchor' : undefined}>
                      <MessageBubble
                        message={message}
                        compact={false}
                        content={
                          runMeta ? (
                            <MiniAppRunCard
                              run={runMeta}
                              onOpenDetails={(runId, packId) => {
                                void openRunReportWindow(packId, runId).then((opened) => {
                                  if (!opened) {
                                    setReportRunId(runId);
                                  }
                                });
                              }}
                              className="mt-0.5"
                            />
                          ) : (
                            <MarkdownSurface value={message.content} />
                          )
                        }
                        attachments={message.attachments?.length ? <MessageAttachments attachments={message.attachments} /> : undefined}
                        onEdit={editMessage}
                        onRegenerate={regenerateMessage}
                        onSelectVariant={selectVariant}
                      >
                        {message.role === 'assistant' ? (
                          <>
                            {personaEnabled && (
                              <PersonaTurnChip
                                attribution={(message.meta as unknown as TurnMetadata | undefined)?.persona}
                                currentId={personaCurrentId}
                                className="mt-1"
                              />
                            )}
                            {config?.behavior?.traceDetails ? (
                              <TraceTimeline meta={message.meta as unknown as TurnMetadata | undefined} className="mt-1" />
                            ) : (
                              <ExpandableTraceMeta meta={message.meta as unknown as TurnMetadata | undefined} className="mt-1" />
                            )}
                            {!runMeta && (
                              <ArtifactChips
                                artifacts={(message.meta as unknown as TurnMetadata | undefined)?.artifacts ?? []}
                                className="mt-1"
                              />
                            )}
                            {message.content && (
                            <button
                              type="button"
                              className="mt-1 flex w-fit items-center gap-1 rounded px-1 py-0.5 text-[11px] text-[var(--as-muted-fg)] transition-colors hover:text-[var(--as-fg)] disabled:text-[var(--as-muted-fg)]"
                              aria-label={TEXT.SPEECH_SPEAK_REPLY}
                              disabled={speechState === 'loading'}
                              onClick={() => void speakText(message.content)}
                            >
                              {speechState === 'loading' ? (
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                              ) : (
                                <Volume2 className="h-3 w-3" aria-hidden />
                              )}
                              {TEXT.SPEECH_SPEAK_REPLY}
                            </button>
                          )}
                        </>
                      ) : undefined}
                    </MessageBubble>
                    </div>
                  );
                }}
                live={
                  liveView ? (
                    <div className="da-transcript-response-anchor">
                      <ChatMessage role="assistant" content={<StreamedContent value={liveView.content} streaming={true} />} status="streaming" compact={false}>
                        {config?.behavior?.traceDetails ? (
                          <TraceTimeline meta={{ outcome: 'ok', steps: trace.steps }} startedAt={trace.startedAt} className="mt-1" />
                        ) : undefined}
                        <ArtifactChips artifacts={trace.artifacts} className="mt-1" />
                      </ChatMessage>
                    </div>
                  ) : undefined
                }
                emptyState={
                  showWelcome ? (
                    <DesktopWelcome
                      subtitle={welcomeSubtitle}
                      hasProvider={hasProvider}
                      onOpenSetup={openSetup}
                    />
                  ) : (
                    <div className="p-6 text-center text-sm text-[var(--as-muted-fg)]">
                      {TEXT.LAUNCHER_EMPTY_STATE}
                    </div>
                  )
                }
              />
            </div>
          }
          composer={
            <div data-no-drag className="da-desktop-composer-column flex flex-col gap-2">
              <FlowCard
                phase={trace.phase}
                steps={trace.steps}
                error={trace.error}
                onCancel={sending ? () => void window.electronAPI.cancelTurn() : undefined}
                className="da-rise mb-2"
                detail={
                  pendingApproval ? (
                    <ApprovalCard
                      variant="rich"
                      requests={pendingApproval.requests}
                      deadline={pendingApproval.deadline}
                      onResolve={resolveApproval}
                    />
                  ) : activeDownload ? (
                    <DownloadCard
                      variant="rich"
                      progress={activeDownload}
                      onCancel={(id) => void window.electronAPI.cancelDownload(id)}
                    />
                  ) : undefined
                }
              />
              {!hasFlowTimeline(trace.phase, trace.steps) && pendingApproval && (
                <ApprovalCard
                  variant="rich"
                  requests={pendingApproval.requests}
                  deadline={pendingApproval.deadline}
                  onResolve={resolveApproval}
                  className="mb-2"
                />
              )}
              {!hasFlowTimeline(trace.phase, trace.steps) && !pendingApproval && activeDownload && (
                <DownloadCard
                  variant="rich"
                  progress={activeDownload}
                  onCancel={(id) => void window.electronAPI.cancelDownload(id)}
                  className="mb-2"
                />
              )}
              {palette.model && (
                <CommandPalette
                  model={palette.model}
                  pending={session.sending}
                  pinnedIds={palette.pinnedIds}
                  onExecute={palette.execute}
                  onOpenApp={miniApps.enterMiniApp}
                  onTabComplete={(entry) => {
                    const alias = entry.slash ?? entry.aliases[0];
                    if (alias) {
                      session.setInput(`/${alias} `);
                    }
                    session.composerRef.current?.focus();
                  }}
                  onRowAction={(entry, action) => void palette.rowAction(entry, action)}
                  onClose={palette.close}
                />
              )}
              {miniApps.surface}
              <Composer
                value={input}
                onValueChange={setInput}
                onSubmit={() => {
                  if (miniApps.interceptSubmit(input)) {
                    return;
                  }
                  void submit(input);
                }}
                sending={sending}
                onStop={sending ? () => void window.electronAPI.cancelTurn() : undefined}
                attachments={attachments}
                onRemoveAttachment={(index) => setAttachments((prev) => prev.filter((_, i) => i !== index))}
                onAttachFiles={(files) => void handleFiles(files)}
      onCaptureChoice={(choice) => void captureChoice(choice)}
                onOpenAttachment={(index) => void openAttachment(index)}
                onCopyImage={(index) => void copyAttachmentImage(index)}
                onReadText={(index) => void readAttachmentText(index)}
      captureText={
        captureText
          ? {
              state: captureText,
              busy: captureTextBusy,
              onAction: (action, text) => void runCaptureTextAction(action, text),
              onClose: dismissCaptureText,
            }
          : null
      }
                onToggleRecording={() => void toggleRecording()}
                onCancelRecording={cancelRecording}
                onClearInterim={clearInterim}
                voiceState={voiceState}
                voiceLevel={voiceLevel}
                voiceInterim={voiceInterim}
                voiceAvailable={voiceAvailable}
                speechState={speechState}
                speechProgress={speechProgress}
                onPauseSpeaking={toggleSpeechPause}
                onStopSpeaking={stopSpeaking}
                liveActive={liveActive}
                liveState={liveSnapshot?.state}
                liveFullDuplex={liveFullDuplex}
                liveIgnoredHint={liveIgnoredHint}
                voiceInterimSent={voiceInterimSent}
                onToggleLive={() => (liveActive ? stopLive() : void startLive())}
                onToggleDuplex={() => setLiveFullDuplex(!liveFullDuplex)}
                onInsertSelection={insertSelection ?? undefined}
                selection={selection}
                onSpeakSelection={speakSelection}
                suggestions={
                  personaEnabled ? (
                    <PersonaSwitchStrip
                      pendingName={personaPending?.name ?? null}
                      sending={sending}
                      onStopAndSwitch={() => void stopAndSwitchPersona()}
                      notice={personaBlockedReason ?? personaNotice}
                      onDismissNotice={personaBlockedReason ? undefined : dismissPersonaNotice}
                    />
                  ) : undefined
                }
                textareaRef={composerRef}
                toolbarEnd={
                  <DesktopContextBar
                  modelProviders={pickerProviders}
                  activeModel={activeModel}
                  activeModelLabel={activeModelLabel}
                  hasProvider={hasProvider}
                  staleModel={staleModel}
                  onModelChange={(modelId) => void setConversationModel(modelId)}
                  onOpenSetup={openSetup}
                  personaControl={
                    personaEnabled ? (
                      <PersonaHeaderIdentity
                        personas={personaRows}
                        currentId={personaCurrentId}
                        pendingId={personaPendingId}
                        loading={personaLoading}
                        error={personaError}
                        onSelect={switchPersona}
                        onSetDefault={(persona) => void setPersonaDefault(persona)}
                        onManage={() => openPersonaSettings()}
                        onRetry={retryPersonas}
                        size="md"
                        className="da-context-persona"
                      />
                    ) : undefined
                  }
                  speak={manager.getActiveConversation()?.metadata?.speakReplies}
                  onSpeakChange={(speak) => void setConversationSpeak(speak)}
                  />
                }
              />
              {showWelcome && (
                <>
                  <DesktopSuggestions onSuggestion={insertSuggestion} />
                  <p className="da-desktop-composer-hint">{TEXT.DESKTOP_COMPOSER_HINT}</p>
                  <OnboardingCard />
                </>
              )}
            </div>
          }
        />
      )}
      inspector={showInspector ? (
        <Inspector
          live={live.live}
          liveTrace={{ phase: trace.phase, startedAt: trace.startedAt, steps: trace.steps }}
          lastAssistant={lastAssistant}
          lastUserAttachments={lastUserAttachments}
          activeModel={activeModel}
          activeModelLabel={activeModelLabel}
          savedModelId={metadata?.modelId ?? null}
          modelProviders={pickerProviders}
          onModelChange={(modelId) => void setConversationModel(modelId)}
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
          onSpeakChange={(speak) => void setConversationSpeak(speak)}
          onExport={(format) => void exportConversation(undefined, format)}
          catalog={catalog}
          branchTree={branchTree}
          onSelectBranch={(id) => void selectVariant(id)}
        />
      ) : null}
    >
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
        open={confirmClear}
        onOpenChange={setConfirmClear}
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
    </DesktopShell>
  );
}
