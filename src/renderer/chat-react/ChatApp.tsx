import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, type JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { ConfirmationModal } from '@neuronection/assistant-ui/confirmation-modal';
import { ChatPanel } from '@neuronection/assistant-ui/chat-panel';
import { Check, ChevronDown, Ellipsis, Heart, History, LayoutGrid, Plus, Search, Settings, UserRound, X } from 'lucide-react';
import { PersonaAvatar } from '@neuronection/assistant-ui/persona-switcher';
import { ThemeType } from '@shared/constants/themes';
import { WINDOW_SIZE, getWindowSize } from '@shared/constants/window';
import { TEXT, interpolate } from '@shared/constants/text';
import { AiTask, WindowState } from '@shared/types';
import { initialLauncherState, launcherReducer, shouldExpandForHistory, shouldExpandOnFollowUp } from './launcherState';
import { RESPONSE_PANEL_CHROME_PX, compactWindowHeight, desiredResponsePanelHeight } from './launcherLayout';
import { useLauncherResize } from './useLauncherResize';
import { scrollTranscriptToResponseStart, type TranscriptResponseTarget } from './transcriptScroll';
import { Composer } from './Composer';
import { PersonaHeaderIdentity } from './PersonaHeaderIdentity';
import { PersonaPickerDialog, PersonaPickerPanel, toPersonaItem } from './PersonaSwitcher';
import { PersonaSwitchStrip } from './PersonaSwitchStrip';
import { useChatSession } from './useChatSession';
import { usePushToTalk } from './usePushToTalk';
import { useLatestRef } from './useLatestRef';
import { CommandPalette } from './CommandPalette';
import { LaunchPane } from '@renderer/shared/LaunchPane';
import { RunReportModal } from '@renderer/shared/RunReportModal';
import { formatSlashEntry } from './commandSource';
import { useCommandPalette } from './useCommandPalette';
import { miniAppForEntry, packIdForEntry } from './miniApps';
import { useMiniApps } from './useMiniApps';
import type { CommandEntry } from '@shared/commands';
import type { MiniAppView } from '@shared/app-pack';
import { needsLaunchMenu, startAssessmentLaunch } from '@renderer/shared/PackLaunchMenu';
import { openRunReportWindow } from '@renderer/shared/runReportHost';
import type { PackLaunchValues } from '@renderer/shared/PackLaunchMenu';
import type { LaunchOutcome } from '@renderer/shared/LaunchPane';
import { useClipboardOffer } from './useClipboardOffer';
import { useWindowHeaderDrag } from './useWindowHeaderDrag';
import { ResizeHandle } from './ResizeHandle';
import { beginDialog, endDialog, isDialogOpen } from './dialogGuard';
import { NOTICE_ACTION_TIMEOUT_MS, NOTICE_EVENT, NOTICE_TIMEOUT_MS, nextNotice, noticeActionFor, notificationNotice, toNoticeEvent, type NoticeAction, type NoticeState } from './notice';
import { hasConfiguredProvider } from '@shared/ai/providerPresets';
import { modelSelectionKey, resolveTaskModel } from '@shared/ai/tasks';
import { DesktopContextBar } from './desktop/DesktopContextBar';
import { buildPickerProviders, filterModelProviders } from './modelOptions';
import { findActiveDownload } from './DownloadCard';
import { NoticeBanner } from './NoticeBanner';
import { CompactFlow } from './areas/CompactFlow';
import { SpeechDiscoveryCard } from './SpeechDiscoveryCard';
import { RecentSpeechPanel } from './RecentSpeechPanel';
import { ShortcutsSheet } from './ShortcutsSheet';
import { ComposerStack } from './areas/ComposerStack';
import { ResponseFlow } from './areas/ResponseFlow';
import { LauncherMetaRow } from './areas/LauncherMetaRow';
import { TranscriptArea } from './areas/TranscriptArea';
import { ViewSwitcher } from '@renderer/shared/ViewSwitcher';
import { inWindowShortcutFor } from '@shared/shortcuts';
import { ConversationRailFooter } from '@renderer/shared/ConversationRailFooter';
import { ConversationSearch } from '@renderer/shared/ConversationSearch';
import { ConversationSessionList } from '@renderer/shared/ConversationSessionList';
import { useWindowSelection } from './useWindowSelection';

interface ChatAppProps {
  onThemeChange: (theme: ThemeType) => void;
}

export function ChatApp(_props: ChatAppProps): JSX.Element {
  const [launcher, dispatch] = useReducer(launcherReducer, initialLauncherState);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [showSessions, setShowSessions] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const historySearchRef = useRef<HTMLInputElement | null>(null);
  const chromeRef = useRef<HTMLDivElement | null>(null);
  const launcherPersonaButtonRef = useRef<HTMLButtonElement | null>(null);
  const launcherModelButtonRef = useRef<HTMLButtonElement | null>(null);
  const panelContentRef = useRef<HTMLDivElement | null>(null);
  const panelScrollRef = useRef<HTMLDivElement | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const panelStickRef = useRef<boolean>(true);
  const panelHRef = useRef<number>(WINDOW_SIZE.LAUNCHER_RESPONSE_BASE_HEIGHT);
  const [panelH, setPanelH] = useState<number>(WINDOW_SIZE.LAUNCHER_RESPONSE_BASE_HEIGHT);
  const [chromeH, setChromeH] = useState<number>(0);
  const chromeHRef = useRef<number>(0);
  const [panelClamped, setPanelClamped] = useState<boolean>(false);
  const panelClampedRef = useRef<boolean>(false);
  const [manualResize, setManualResize] = useState<boolean>(false);
  const [speechHistoryOpen, setSpeechHistoryOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState<boolean>(false);
  const manualResizeRef = useRef<boolean>(false);
  const {
    request: requestLauncherResize,
    resizeNow: resizeLauncherNow,
    cancel: cancelLauncherResize,
  } = useLauncherResize();

  const exitManualResize = useCallback((): void => {
    if (manualResizeRef.current) {
      manualResizeRef.current = false;
      setManualResize(false);
    }
  }, []);

  const enterManualResize = useCallback((): void => {
    manualResizeRef.current = true;
    setManualResize(true);
  }, []);

  const launcherUiRef = useRef(launcher.ui);
  launcherUiRef.current = launcher.ui;
  const bootExpandPendingRef = useRef(true);
  const latestMessagesRef = useRef<Array<{ role?: string }>>([]);

  useEffect(() => {
    if (typeof window.electronAPI.getUiState !== 'function') {
      return undefined;
    }
    let cancelled = false;
    void window.electronAPI
      .getUiState()
      .then((state) => {
        if (cancelled || typeof state.launcherHistoryVisible !== 'boolean') {
          return;
        }
        setHistoryVisible(state.launcherHistoryVisible);
        setShowSessions(state.launcherHistoryVisible);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const applyHistoryVisible = useCallback((visible: boolean): void => {
    setHistoryVisible(visible);
    setShowSessions(visible);
    if (!visible) {
      setHistoryQuery('');
    }
    if (typeof window.electronAPI.saveUiState === 'function') {
      void window.electronAPI.saveUiState({ launcherHistoryVisible: visible }).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!historyVisible || !showSessions) {
      setHistoryQuery('');
    }
  }, [historyVisible, showSessions]);

  const session = useChatSession({
    onSessionChanged: () => {
      bootExpandPendingRef.current = false;
      exitManualResize();
      // Expanded mode is a full-size surface — new/select/clear happen in
      // place instead of collapsing the window back to the compact bar.
      if (launcherUiRef.current !== 'expanded') {
        dispatch({ type: 'dismiss' });
        setHistoryVisible(false);
        setShowSessions(false);
      }
    },
    onAutoSendSubmit: () => {
      if (launcherUiRef.current !== 'expanded') {
        dispatch({ type: 'send' });
      }
    },
    onTurnSubmitting: () => {
      exitManualResize();
      if (launcherUiRef.current !== 'expanded') {
        dispatch({ type: 'send' });
        if (shouldExpandOnFollowUp(latestMessagesRef.current)) {
          dispatch({ type: 'auto_expand' });
        }
      }
    },
    onMiniAppRequest: (entry, openOptions) => miniApps.enterMiniApp(entry, openOptions),
    isMiniAppActive: () => miniApps.isMiniAppActive(),
    onMiniAppExit: () => miniApps.exitMiniApp(),
    miniContext: () => miniApps.miniContext(),
  });
  const {
    manager,
    conversations,
    activeId,
    config,
    messages,
    ready,
    attachments,
    setAttachments,
    input,
    setInput,
    voiceState,
    voiceLevel,
    voiceInterim,
    voiceAvailable,
    speechProgress,
    toggleSpeechPause,
    insertSelection,
    confirmClear,
    setConfirmClear,
    deletingSession,
    setDeletingSession,
    composerRef,
    trace,
    traceStore,
    live,
    liveView,
    sending,
    lastAssistant,
    lastMeta,
    submit,
    toggleRecording,
    startPushToTalk,
    stopPushToTalk,
    cancelRecording,
    clearInterim,
    speechState,
    renameConversation,
    duplicateConversation,
    exportConversation,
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
    pendingApproval,
    resolveApproval,
    personaEnabled,
    personaRows,
    personaCurrentId,
    personaPendingId,
    personaPending,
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
    setConversationModel,
    setConversationSpeak,
  } = session;
  latestMessagesRef.current = messages;
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const [modelActiveIndex, setModelActiveIndex] = useState(0);
  const modelListId = useId();
  const [fundOpen, setFundOpen] = useState(false);
  const activeDownload = useMemo(() => findActiveDownload(trace.steps), [trace]);
  const selection = useWindowSelection(true);
  const speakSelection = (text: string): void => {
    window.getSelection()?.removeAllRanges();
    void speakText(text);
  };
  const viewHints = useMemo(() => {
    const expand = inWindowShortcutFor(TEXT.HOTKEYS_FIXED_EXPAND);
    const desktop = inWindowShortcutFor(TEXT.HOTKEYS_FIXED_DESKTOP);
    return {
      ...(expand !== null ? { expanded: expand } : {}),
      ...(desktop !== null ? { desktop } : {}),
    };
  }, []);

  const miniApps = useMiniApps({
    input,
    setInput,
    composerRef,
    config,
    onSpeak: (text) => void speakText(text),
  });
  const onHeaderPointerDown = useWindowHeaderDrag();

  usePushToTalk({
    enabled: voiceAvailable,
    onStart: () => startPushToTalk(),
    onStop: () => void stopPushToTalk(),
  });

  const palette = useCommandPalette({
    input,
    setInput,
    composerRef,
    executeEntry: session.runCommandEntry,
    sending,
    enabled: true,
    allowedIds: miniApps.paletteAllowedIds,
    extraEntries: miniApps.miniExitEntries,
  });
  const { model: paletteModel } = palette;

  const [launchPacks, setLaunchPacks] = useState<MiniAppView[]>([]);
  const [reportRunId, setReportRunId] = useState<string | null>(null);
  const [launchTarget, setLaunchTarget] = useState<{ entry: CommandEntry; pack: MiniAppView } | null>(null);
  const paletteOpen = paletteModel !== null;

  const refreshLaunchPacks = useCallback(async (): Promise<void> => {
    if (typeof window.electronAPI.getMiniApps !== 'function') {
      return;
    }
    try {
      const state = await window.electronAPI.getMiniApps();
      setLaunchPacks(state.packs.filter((pack) => pack.enabled));
    } catch {
      setLaunchPacks([]);
    }
  }, []);

  useEffect(() => {
    void refreshLaunchPacks();
  }, [refreshLaunchPacks]);

  useEffect(() => {
    if (paletteOpen) {
      void refreshLaunchPacks();
    }
  }, [paletteOpen, refreshLaunchPacks]);

  const packForEntry = useCallback(
    (entry: CommandEntry): MiniAppView | null => {
      const packId = packIdForEntry(entry);
      return packId !== null ? launchPacks.find((pack) => pack.id === packId) ?? null : null;
    },
    [launchPacks]
  );

  const routeMiniEntry = useCallback(
    (entry: CommandEntry): boolean => {
      const pack = packForEntry(entry);
      if (!pack || !needsLaunchMenu(pack)) {
        return false;
      }
      if (entry.id.startsWith('miniapp:run:') && !pack.launchOptions?.some((option) => option.type === 'path')) {
        return false;
      }
      setLaunchTarget({ entry, pack });
      return true;
    },
    [packForEntry]
  );

  const openActiveInDesktop = useCallback((): void => {
    void window.electronAPI.openDesktop(manager.getActiveConversation()?.id ?? undefined);
  }, [manager]);

  const openConversationExpanded = useCallback(
    async (id: string): Promise<void> => {
      await selectSession(id);
      if (launcherUiRef.current !== 'expanded') {
        dispatch({ type: 'toggle_expand' });
      }
    },
    [selectSession]
  );

  useLayoutEffect(() => {
    const subscribe = window.electronAPI.onLauncherOpenConversation;
    if (typeof subscribe !== 'function') {
      return undefined;
    }
    return subscribe((payload) => {
      if (payload?.id) {
        void openConversationExpanded(payload.id);
        return;
      }
      if (launcherUiRef.current !== 'expanded') {
        dispatch({ type: 'toggle_expand' });
      }
      composerRef.current?.focus();
    });
  }, [openConversationExpanded]);

  const openConversationDesktop = useCallback((id: string): void => {
    void window.electronAPI.openDesktop(id);
  }, []);

  const browseMiniAppRoot = useCallback(async (): Promise<string | null> => {
    beginDialog();
    try {
      const picked = await window.electronAPI.pickMiniAppRoot();
      return picked.ok ? picked.root : null;
    } finally {
      endDialog();
    }
  }, []);

  const openRunsFor = useCallback(
    (pack: MiniAppView): void => {
      void window.electronAPI.onSettingsOpen({ tab: 'apps', miniAppsReportPackId: pack.id });
      setLaunchTarget(null);
      palette.close();
    },
    [palette]
  );

  const openConfigure = useCallback(
    (pack: MiniAppView): void => {
      void window.electronAPI.onSettingsOpen({ tab: 'apps', miniAppsConfigurePackId: pack.id });
      setLaunchTarget(null);
      palette.close();
    },
    [palette]
  );

  const openRunReport = useCallback(async (packId: string, runId: string): Promise<void> => {
    if (await openRunReportWindow(packId, runId)) {
      return;
    }
    dispatch({ type: 'auto_expand' });
    setReportRunId(runId);
  }, []);

  const handlePaneLaunch = useCallback(
    async (values: PackLaunchValues): Promise<LaunchOutcome | void> => {
      const target = launchTarget;
      if (!target) {
        return;
      }
      const { pack, entry } = target;
      if (entry.id.startsWith('miniapp:run:')) {
        const started = await startAssessmentLaunch(pack, values);
        if (started.error !== undefined) {
          return { error: started.error };
        }
        setLaunchTarget(null);
        palette.close();
        const report = started.runId !== undefined ? await window.electronAPI.miniAppRunReport(started.runId).catch(() => null) : null;
        const conversationId = report?.run.conversationId ?? null;
        if (conversationId !== null) {
          openConversationDesktop(conversationId);
        }
        return;
      }
      if (!miniApps.enterMiniApp(entry, values)) {
        return { error: { message: TEXT.MINIAPPS_LAUNCH_UNAVAILABLE } };
      }
      setLaunchTarget(null);
      palette.close();
    },
    [launchTarget, miniApps, openConversationDesktop, palette]
  );

  const liveStatus = live.live?.status ?? null;
  useEffect(() => {
    if (liveStatus === 'streaming') {
      dispatch({ type: 'first_delta' });
    } else if (liveStatus === 'done' || liveStatus === 'interrupted') {
      dispatch({ type: 'turn_finished' });
    } else if (liveStatus === 'error') {
      dispatch({ type: 'turn_failed' });
    }
  }, [liveStatus]);

  const goIdle = useCallback((): void => {
    exitManualResize();
    dispatch({ type: 'dismiss' });
    traceStore.reset();
    live.reset();
  }, [live, traceStore]);

  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        dispatch({ type: 'window_hidden' });
        setMenuOpen(false);
        setShortcutsOpen(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const newConversationRef = useLatestRef(newConversation);
  const selectSessionRef = useLatestRef(selectSession);
  const paletteRef = useLatestRef(palette);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onLauncherToggleExpand?.(() => dispatch({ type: 'toggle_expand' }));
    return () => unsubscribe?.();
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onLauncherNewConversation?.(() => {
      void newConversationRef.current();
    });
    return () => unsubscribe?.();
  }, [newConversationRef]);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onSessionSync?.((conversationId) => {
      void selectSessionRef.current(conversationId);
    });
    return () => unsubscribe?.();
  }, [selectSessionRef]);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onLauncherSetMode?.((mode) => {
      dispatch({ type: mode === 'expanded' ? 'auto_expand' : 'collapse' });
    });
    return () => unsubscribe?.();
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onLauncherOpenPalette?.(() => {
      paletteRef.current.requestOpen();
    });
    return () => unsubscribe?.();
  }, [paletteRef]);

  useEffect(() => {
    const onNotice = (event: Event): void => {
      const noticeEvent = toNoticeEvent((event as CustomEvent).detail);
      if (!noticeEvent) {
        return;
      }
      setNotice((current) => nextNotice(current, noticeEvent));
    };
    window.addEventListener(NOTICE_EVENT, onNotice);
    return () => window.removeEventListener(NOTICE_EVENT, onNotice);
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onMiniAppRunEvent?.((event) => {
      if (event.type !== 'run:finished') {
        return;
      }
      setNotice((current) =>
        nextNotice(current, {
          type: 'success',
          message: TEXT.MINIAPPS_RUN_FINISHED_NOTICE,
          action: { label: TEXT.MINIAPPS_REPORT_OPEN, target: 'miniapp-report', packId: event.packId, runId: event.runId },
        })
      );
    });
    return () => unsubscribe?.();
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onNotificationsChanged?.((change) => {
      if (change.reason !== 'created' || !change.record) {
        return;
      }
      setNotice((current) => nextNotice(current, notificationNotice(change.record!)));
    });
    return () => unsubscribe?.();
  }, []);

  useEffect(() => {
    let alive = true;
    void window.electronAPI.getUpdateStatus?.().then((state) => {
      if (alive) setUpdateVersion(state.release?.tag ?? null);
    }).catch(() => undefined);
    const unsubscribe = window.electronAPI.onUpdateState?.((state) => {
      setUpdateVersion(state.release?.tag ?? null);
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!notice) {
      return undefined;
    }
    const actionable = notice.action !== undefined || noticeActionFor(notice.message, hasConfiguredProvider(config?.providers)) !== null;
    const timer = window.setTimeout(() => {
      setNotice((current) => (current?.id === notice.id ? null : current));
    }, actionable ? NOTICE_ACTION_TIMEOUT_MS : NOTICE_TIMEOUT_MS[notice.type]);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const blurStateRef = useLatestRef({
    hideOnBlur: config?.behavior?.hideOnBlur === true,
    voiceState,
    confirmClear,
    deletingSession,
  });

  useLayoutEffect(() => {
    const onHide = (): void => {
      const current = blurStateRef.current;
      // Dev keeps the launcher up when focus moves to DevTools — the
      // click-away hide makes renderer debugging impossible otherwise.
      if (process.env.NODE_ENV === 'development') {
        return;
      }
      // Opt-in (Settings → General): the launcher never hides on blur
      // unless hide-on-blur is enabled.
      if (!current.hideOnBlur) {
        return;
      }
      if (current.voiceState !== 'idle' || current.confirmClear || current.deletingSession !== null || isDialogOpen()) {
        return;
      }
      window.setTimeout(() => {
        if (!document.hasFocus() && !isDialogOpen()) {
          window.electronAPI.hideWindow();
        }
      }, 150);
    };
    window.addEventListener('blur', onHide);
    return () => window.removeEventListener('blur', onHide);
  }, []);

  const autoExpandRef = useLatestRef({
    ui: launcher.ui,
    messages,
    hasMiniApp: Boolean(miniApps.miniApp),
    sending,
    liveActive,
    liveState: liveSnapshot?.state,
  });

  useLayoutEffect(() => {
    const maybeAutoExpand = (): void => {
      const current = autoExpandRef.current;
      if (current.ui === 'expanded' || current.hasMiniApp || current.sending || current.liveActive) {
        return;
      }
      if (!shouldExpandForHistory(current.messages)) {
        return;
      }
      dispatch({ type: 'auto_expand' });
      window.setTimeout(() => composerRef.current?.focus(), 0);
    };
    const unsubscribe = window.electronAPI?.onFocusInput?.(maybeAutoExpand);
    window.addEventListener('focus', maybeAutoExpand);
    return () => {
      unsubscribe?.();
      window.removeEventListener('focus', maybeAutoExpand);
    };
  }, [autoExpandRef, composerRef]);

  useEffect(() => {
    if (!ready || !bootExpandPendingRef.current) {
      return;
    }
    bootExpandPendingRef.current = false;
    if (
      launcher.ui === 'idle' &&
      !miniApps.miniApp &&
      !liveActive &&
      !sending &&
      shouldExpandForHistory(messages)
    ) {
      dispatch({ type: 'auto_expand' });
    }
  }, [ready, launcher.ui, messages, miniApps.miniApp, liveActive, sending]);

  const closeModelMenu = useCallback((restoreFocus = false): void => {
    setModelMenuOpen(false);
    setModelQuery('');
    setModelActiveIndex(0);
    if (restoreFocus) {
      launcherModelButtonRef.current?.focus();
    }
  }, []);

  const keyStateRef = useLatestRef({
    launcherUi: launcher.ui,
    openActiveInDesktop,
    voiceState,
    miniApps,
    liveActive,
    liveSnapshot,
    interruptLive,
    stopLive,
    requestPalette: palette.requestOpen,
    closePalette: palette.close,
    attachMenuOpen,
    modeMenuOpen,
    modelMenuOpen,
    closeModeMenu: () => setModeMenuOpen(false),
    closeModelMenu,
  });

  useLayoutEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      const current = keyStateRef.current;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (current.miniApps.miniApp) {
          current.miniApps.exitMiniApp();
          return;
        }
        dispatch({ type: 'toggle_expand' });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        current.openActiveInDesktop();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '/' || e.code === 'Slash')) {
        if (current.launcherUi === 'expanded' || current.attachMenuOpen) {
          return;
        }
        e.preventDefault();
        current.closePalette();
        setMenuOpen(false);
        exitManualResize();
        setShortcutsOpen((open) => !open);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        current.requestPalette();
        return;
      }
      if (e.key === 'Escape' && current.modelMenuOpen) {
        e.preventDefault();
        current.closeModelMenu(true);
        return;
      }
      if (e.key === 'Escape' && current.modeMenuOpen) {
        e.preventDefault();
        current.closeModeMenu();
        return;
      }
      if (e.key === 'Escape' && current.miniApps.miniApp) {
        e.preventDefault();
        current.miniApps.exitMiniApp();
        return;
      }
      if (e.key === 'Escape' && current.liveActive) {
        e.preventDefault();
        if (current.liveSnapshot?.state === 'speaking') {
          current.interruptLive();
        } else {
          current.stopLive();
        }
        return;
      }
      if (e.key === 'Escape' && current.voiceState === 'idle') {
        if (current.launcherUi === 'expanded') {
          dispatch({ type: 'collapse' });
          setHistoryVisible(false);
          setShowSessions(false);
        } else {
          window.electronAPI.hideWindow();
        }
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  useLayoutEffect(() => {
    if (!modeMenuOpen) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-mode-menu]')) {
        setModeMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [modeMenuOpen]);

  useEffect(() => {
    if (!modelMenuOpen) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-model-menu]')) {
        closeModelMenu();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [modelMenuOpen, closeModelMenu]);

  useEffect(() => {
    if (launcher.ui === 'expanded') {
      closeModelMenu();
    }
  }, [launcher.ui, closeModelMenu]);

  useEffect(() => {
    if (modelMenuOpen && !hasConfiguredProvider(config?.providers)) {
      closeModelMenu();
    }
  }, [modelMenuOpen, config?.providers, closeModelMenu]);

  useEffect(() => {
    if (launcher.ui !== 'thinking' && launcher.ui !== 'idle' && launcher.ui !== 'failed') {
      return;
    }
    panelHRef.current = RESPONSE_PANEL_CHROME_PX;
    setPanelH(RESPONSE_PANEL_CHROME_PX);
    panelClampedRef.current = false;
    setPanelClamped(false);
  }, [launcher.ui]);

  useEffect(() => {
    if (launcher.ui !== 'responding' && launcher.ui !== 'done') {
      return;
    }
    if (launcher.ui === 'responding') {
      panelStickRef.current = true;
    }
    panelClampedRef.current = false;
    setPanelClamped(false);
    const maxPanel = Math.round(window.screen.availHeight * WINDOW_SIZE.LAUNCHER_RESPONSE_MAX_RATIO);
    const observer = new ResizeObserver(() => {
      const content = panelContentRef.current;
      if (content) {
        const desired = desiredResponsePanelHeight(content.scrollHeight, maxPanel);
        const clamped = desired >= maxPanel - 4;
        if (clamped !== panelClampedRef.current) {
          panelClampedRef.current = clamped;
          setPanelClamped(clamped);
        }
        if (Math.abs(desired - panelHRef.current) >= 2) {
          panelHRef.current = desired;
          setPanelH(desired);
        }
      }
    });
    if (panelContentRef.current) {
      observer.observe(panelContentRef.current);
    }
    return () => observer.disconnect();
  }, [launcher.ui]);

  useEffect(() => {
    if (launcher.ui === 'expanded') {
      return;
    }
    const chrome = chromeRef.current;
    if (!chrome) {
      return;
    }
    const observer = new ResizeObserver(() => {
      const next = chrome.offsetHeight;
      if (next > 0 && Math.abs(next - chromeHRef.current) >= 2) {
        chromeHRef.current = next;
        setChromeH(next);
      }
    });
    observer.observe(chrome);
    return () => observer.disconnect();
  }, [launcher.ui]);

  useEffect(() => {
    if (launcher.ui === 'expanded') {
      const size = getWindowSize(WindowState.EXPANDED, null, historyVisible);
      resizeLauncherNow(size.height, size.width);
      return;
    }
    // A manual corner drag owns the window until the next turn, dismiss or
    // session change — otherwise every streaming delta snaps the user's
    // size back to the content-fit budget.
    if (manualResize) {
      cancelLauncherResize();
      return;
    }
    requestLauncherResize(Math.max(compactWindowHeight(launcher.ui, chromeH, panelH), WINDOW_SIZE.MIN_HEIGHT), {
      streaming: launcher.ui === 'responding',
      deferShrink: launcher.ui === 'done',
    });
  }, [
    launcher.ui,
    historyVisible,
    chromeH,
    panelH,
    manualResize,
    requestLauncherResize,
    resizeLauncherNow,
    cancelLauncherResize,
  ]);

  const responseScrollTarget = useMemo<TranscriptResponseTarget | null>(() => {
    if (liveView) {
      return { live: true, messageId: null };
    }
    return lastAssistant?.id ? { live: false, messageId: lastAssistant.id } : null;
  }, [liveView, lastAssistant?.id]);
  const expandedFocusPendingRef = useRef(false);
  const previousLauncherUiRef = useRef(launcher.ui);

  useLayoutEffect(() => {
    const enteredExpanded = previousLauncherUiRef.current !== 'expanded' && launcher.ui === 'expanded';
    previousLauncherUiRef.current = launcher.ui;
    if (enteredExpanded) {
      expandedFocusPendingRef.current = true;
    }
    if (launcher.ui !== 'expanded') {
      expandedFocusPendingRef.current = false;
      return;
    }
    if (!expandedFocusPendingRef.current) {
      return;
    }
    if (!responseScrollTarget) {
      if (messages.length > 0) {
        expandedFocusPendingRef.current = false;
      }
      return;
    }
    let second: number | null = null;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (!expandedFocusPendingRef.current) {
          return;
        }
        if (scrollTranscriptToResponseStart(transcriptRef.current, responseScrollTarget)) {
          expandedFocusPendingRef.current = false;
        }
      });
    });
    return () => {
      cancelAnimationFrame(first);
      if (second !== null) {
        cancelAnimationFrame(second);
      }
    };
  }, [launcher.ui, responseScrollTarget, messages.length]);

  const responseContent =
    launcher.ui === 'responding' ? live.live?.text ?? '' : launcher.ui === 'done' ? lastAssistant?.content ?? '' : '';

  useEffect(() => {
    const el = panelScrollRef.current;
    if (el && panelStickRef.current && (config?.behavior?.autoScroll ?? false)) {
      el.scrollTop = el.scrollHeight;
    }
  }, [responseContent, config]);

  const launcherPersonaCurrent = personaCurrentId
    ? personaRows.find((persona) => persona.id === personaCurrentId) ?? null
    : null;
  const launcherPersona = personaPending ?? launcherPersonaCurrent;
  const launcherPersonaLabel = launcherPersona
    ? personaPending
      ? interpolate(TEXT.PERSONA_PENDING_TRIGGER, { name: launcherPersona.name })
      : interpolate(TEXT.PERSONA_TRIGGER_NAME, { name: launcherPersona.name })
    : TEXT.PERSONA_TRIGGER_EMPTY;

  const insertContext = useCallback(
    (text: string): void => {
      setInput((prev) => (prev ? `${prev}\n${text}` : text));
      composerRef.current?.focus();
    },
    [setInput, composerRef]
  );
  const clipboardOffer = useClipboardOffer();

  const submitFromComposer = useCallback((): void => {
    if (miniApps.interceptSubmit(input)) {
      return;
    }
    if (!input.trim() && attachments.length === 0) {
      return;
    }
    exitManualResize();
    void submit(input);
  }, [input, attachments.length, submit, exitManualResize, miniApps]);

  const executeCommandEntry = useCallback(
    (entry: CommandEntry, argv: string[]): void => {
      if (entry.action === 'snippet:insert') {
        void session.runCommandEntry(entry, argv);
        return;
      }
      void submit(formatSlashEntry(entry, argv));
    },
    [session, submit]
  );

  const inlineTraceMeta =
    launcher.ui === 'done' && lastMeta && config?.behavior?.traceDetails !== true ? lastMeta : undefined;
  const conversationMeta = (
    <LauncherMetaRow
      messageCount={messages.length}
      live={launcher.ui === 'thinking' || launcher.ui === 'responding'}
      phase={trace.phase}
      startedAt={trace.startedAt}
      steps={trace.steps}
      doneMeta={inlineTraceMeta}
      onToggleExpand={() => dispatch({ type: 'toggle_expand' })}
      onNewConversation={() => void newConversation()}
    />
  );

  const closeCompactPersonaPicker = (): void => {
    closePersonaPicker();
    launcherPersonaButtonRef.current?.focus();
  };

  const openPersonaSettingsFromLauncher = useCallback(
    (target?: { personaId?: string; personaNew?: boolean }): void => {
      closePersonaPicker();
      openPersonaSettings(target);
      void window.electronAPI.hideWindow?.();
    },
    [closePersonaPicker, openPersonaSettings]
  );

  const compactPersonaPicker =
    personaEnabled && personaPickerOpen ? (
      <div id="compact-persona-picker" className="da-rise min-w-0">
        <PersonaPickerPanel
          personas={personaRows}
          currentId={personaCurrentId}
          pendingId={personaPendingId}
          loading={personaLoading}
          error={personaError}
          onSelect={switchPersona}
          onSetDefault={(persona) => void setPersonaDefault(persona)}
          onManage={() => openPersonaSettingsFromLauncher()}
          onRetry={retryPersonas}
          onClose={closeCompactPersonaPicker}
        />
      </div>
    ) : null;

  const activeMetadata = manager.getActiveConversation()?.metadata;
  const selectedModel = activeMetadata?.modelId
    ? activeMetadata.modelProviderId
      ? modelSelectionKey(activeMetadata.modelProviderId, activeMetadata.modelId)
      : activeMetadata.modelId
    : null;
  const resolvedModel = config ? resolveTaskModel(config, AiTask.CHAT, selectedModel) : null;
  const activeModel = resolvedModel ? modelSelectionKey(resolvedModel.provider.id, resolvedModel.model.id) : null;
  const activeModelLabel = resolvedModel ? `${resolvedModel.provider.name} · ${resolvedModel.model.name}` : null;
  const staleModel = Boolean(activeMetadata?.modelId) && activeModel === null;
  const pickerProviders = useMemo(() => buildPickerProviders(config), [config]);
  const filteredModelProviders = useMemo(
    () => filterModelProviders(pickerProviders, modelQuery),
    [pickerProviders, modelQuery]
  );
  const expandedContextBar = (
    <DesktopContextBar
      modelProviders={pickerProviders}
      activeModel={activeModel}
      activeModelLabel={activeModelLabel}
      hasProvider={hasConfiguredProvider(config?.providers)}
      staleModel={staleModel}
      onModelChange={(modelId) => void setConversationModel(modelId)}
      onOpenSetup={() => {
        if (typeof window.electronAPI.requestSetupWizard === 'function') {
          void window.electronAPI.requestSetupWizard('provider');
        } else {
          void window.electronAPI.onSettingsOpen({ tab: 'api' });
        }
      }}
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
            onManage={() => openPersonaSettingsFromLauncher()}
            onRetry={retryPersonas}
            size="sm"
            className="da-context-persona"
          />
        ) : undefined
      }
      speak={manager.getActiveConversation()?.metadata?.speakReplies}
      onSpeakChange={(speak) => void setConversationSpeak(speak)}
    />
  );

  const hasConfiguredModelProvider = hasConfiguredProvider(config?.providers);
  const openModelSetup = (): void => {
    if (typeof window.electronAPI.requestSetupWizard === 'function') {
      void window.electronAPI.requestSetupWizard('provider');
    } else {
      void window.electronAPI.onSettingsOpen({ tab: 'api' });
    }
  };
  const compactModelChipLabel = !hasConfiguredModelProvider
    ? TEXT.SETUP_CARD_TITLE
    : resolvedModel
      ? resolvedModel.model.name
      : TEXT.LAUNCHER_MODEL_NONE;
  const compactModelTriggerLabel = hasConfiguredModelProvider
    ? activeModelLabel
      ? `${TEXT.LAUNCHER_MODEL_PICKER_ARIA}: ${activeModelLabel}`
      : TEXT.LAUNCHER_MODEL_PICKER_ARIA
    : TEXT.SETUP_CARD_TITLE;
  const compactDefaultOptionVisible = Boolean(activeMetadata?.modelId && !modelQuery.trim());
  const compactModelChoices = useMemo(() => {
    const choices: Array<{ key: string; modelId: string | null; label: string }> = [];
    if (compactDefaultOptionVisible) {
      choices.push({ key: '__default__', modelId: null, label: TEXT.INSPECTOR_CLEAR_MODEL_LABEL });
    }
    for (const provider of filteredModelProviders) {
      for (const model of provider.models) {
        choices.push({ key: model.id, modelId: model.id, label: model.name });
      }
    }
    return choices;
  }, [compactDefaultOptionVisible, filteredModelProviders]);
  const compactModelOptionIndex = useMemo(
    () => new Map(compactModelChoices.map((choice, index) => [choice.key, index])),
    [compactModelChoices]
  );
  const activeModelOptionIndex = compactModelChoices.length === 0
    ? -1
    : Math.min(Math.max(modelActiveIndex, 0), compactModelChoices.length - 1);
  const activeModelOptionId = activeModelOptionIndex >= 0
    ? `${modelListId}-option-${activeModelOptionIndex}`
    : undefined;
  const selectCompactModel = (modelId: string | null): void => {
    void setConversationModel(modelId);
    closeModelMenu(true);
  };
  const selectedCompactModelIndex = (): number => {
    if (!activeMetadata?.modelId) {
      let index = 0;
      for (const provider of pickerProviders) {
        for (const model of provider.models) {
          if (model.id === activeModel) {
            return index;
          }
          index += 1;
        }
      }
      return 0;
    }
    let index = 1;
    for (const provider of pickerProviders) {
      for (const model of provider.models) {
        if (model.id === activeModel) {
          return index;
        }
        index += 1;
      }
    }
    return 0;
  };

  useEffect(() => {
    if (!modelMenuOpen || !activeModelOptionId) {
      return;
    }
    document.getElementById(activeModelOptionId)?.scrollIntoView?.({ block: 'nearest' });
  }, [modelMenuOpen, activeModelOptionId]);

  const compactModelMenu = modelMenuOpen ? (
    <div data-model-menu data-no-drag className="da-rise da-compact-model-menu self-end">
      <div className="da-compact-model-search">
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--as-muted-fg)]" aria-hidden />
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={modelListId}
          aria-activedescendant={activeModelOptionId}
          aria-autocomplete="list"
          aria-label={TEXT.LAUNCHER_MODEL_SEARCH_LABEL}
          placeholder={TEXT.LAUNCHER_MODEL_SEARCH_PLACEHOLDER}
          value={modelQuery}
          onChange={(event) => {
            setModelQuery(event.target.value);
            setModelActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (compactModelChoices.length === 0) {
                return;
              }
              setModelActiveIndex((current) => {
                const from = Math.min(Math.max(current, 0), compactModelChoices.length - 1);
                return event.key === 'ArrowDown'
                  ? (from + 1) % compactModelChoices.length
                  : (from - 1 + compactModelChoices.length) % compactModelChoices.length;
              });
              return;
            }
            if (event.key === 'Home' && compactModelChoices.length > 0) {
              event.preventDefault();
              setModelActiveIndex(0);
              return;
            }
            if (event.key === 'End' && compactModelChoices.length > 0) {
              event.preventDefault();
              setModelActiveIndex(compactModelChoices.length - 1);
              return;
            }
            if (event.key === 'Enter') {
              const choice = compactModelChoices[activeModelOptionIndex];
              if (!choice) {
                return;
              }
              event.preventDefault();
              selectCompactModel(choice.modelId);
              return;
            }
            if (event.key === 'Tab') {
              closeModelMenu();
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-[var(--as-muted-fg)]"
        />
      </div>
      <div id={modelListId} role="listbox" aria-label={TEXT.LAUNCHER_MODEL_PANEL_LABEL} className="da-compact-model-list">
        {compactDefaultOptionVisible && (() => {
          const index = compactModelOptionIndex.get('__default__') ?? 0;
          const active = index === activeModelOptionIndex;
          const selected = activeModel === null;
          return (
            <button
              id={`${modelListId}-option-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={selected}
              data-active={active || undefined}
              className="da-compact-model-option"
              onMouseMove={() => setModelActiveIndex(index)}
              onClick={() => selectCompactModel(null)}
            >
              <span className="min-w-0 flex-1 truncate">{TEXT.INSPECTOR_CLEAR_MODEL_LABEL}</span>
              {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
            </button>
          );
        })()}
        {filteredModelProviders.map((provider) => (
          <div key={provider.id} role="group" aria-label={provider.name} className="pb-1">
            <p className="da-compact-model-provider">{provider.name}</p>
            {provider.models.map((model) => {
              const index = compactModelOptionIndex.get(model.id) ?? 0;
              const selected = activeModel === model.id;
              const active = index === activeModelOptionIndex;
              return (
                <button
                  key={model.id}
                  id={`${modelListId}-option-${index}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  data-active={active || undefined}
                  className="da-compact-model-option"
                  onMouseMove={() => setModelActiveIndex(index)}
                  onClick={() => selectCompactModel(model.id)}
                >
                  <span className="min-w-0 flex-1 truncate">{model.name}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>
        ))}
        {pickerProviders.every((provider) => provider.models.length === 0) ? (
          <p className="px-2 py-2 text-xs text-[var(--as-muted-fg)]">{TEXT.LAUNCHER_MODEL_EMPTY}</p>
        ) : filteredModelProviders.length === 0 ? (
          <p className="px-2 py-2 text-xs text-[var(--as-muted-fg)]">{TEXT.LAUNCHER_MODEL_NO_MATCHES}</p>
        ) : null}
      </div>
    </div>
  ) : null;

  const launcherToolbar = (
    <>
      <Button
        ref={launcherModelButtonRef}
        type="button"
        variant="ghost"
        size="sm"
        data-model-menu
        data-testid="launcher-model-button"
        className="da-launcher-model-chip h-7 max-w-32 gap-1 px-1.5 text-[11px] font-medium"
        title={compactModelTriggerLabel}
        aria-label={compactModelTriggerLabel}
        aria-haspopup={hasConfiguredModelProvider ? 'listbox' : undefined}
        aria-expanded={hasConfiguredModelProvider ? modelMenuOpen : undefined}
        aria-controls={hasConfiguredModelProvider && modelMenuOpen ? modelListId : undefined}
        onClick={() => {
          setMenuOpen(false);
          setModeMenuOpen(false);
          setShortcutsOpen(false);
          if (personaPickerOpen) closePersonaPicker();
          if (!hasConfiguredModelProvider) {
            openModelSetup();
            return;
          }
          if (modelMenuOpen) {
            closeModelMenu(true);
            return;
          }
          setModelQuery('');
          setModelActiveIndex(selectedCompactModelIndex());
          setModelMenuOpen(true);
        }}
      >
        <span className="min-w-0 truncate">{compactModelChipLabel}</span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
      </Button>
      {personaEnabled && (
        <Button
          ref={launcherPersonaButtonRef}
          type="button"
          variant="ghost"
          size="icon"
          data-testid="launcher-persona-button"
          className={`relative size-7 ${
            personaPickerOpen
              ? 'bg-[var(--as-secondary)] opacity-100'
              : 'opacity-80 hover:opacity-100'
          }`}
          title={launcherPersonaLabel}
          aria-label={launcherPersonaLabel}
          aria-expanded={personaPickerOpen}
          aria-controls={personaPickerOpen ? 'compact-persona-picker' : undefined}
          onClick={() => {
            setMenuOpen(false);
            setModeMenuOpen(false);
            closeModelMenu();
            setShortcutsOpen(false);
            if (personaPickerOpen) {
              closePersonaPicker();
              return;
            }
            openPersonaPicker();
          }}
        >
          {launcherPersona ? (
            <PersonaAvatar persona={toPersonaItem(launcherPersona)} size="sm" />
          ) : (
            <UserRound className="h-3.5 w-3.5" aria-hidden />
          )}
          {personaPendingId && (
            <span
              aria-hidden
              className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-[var(--as-warning)]"
            />
          )}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-mode-menu
        data-expand-hint={panelClamped || undefined}
        className={`size-7 ${
          panelClamped
            ? 'bg-[var(--as-primary)]/15 text-[var(--as-primary)] ring-1 ring-[var(--as-primary)]/40 hover:bg-[var(--as-primary)]/25'
            : 'opacity-60 hover:opacity-100'
        }`}
        title={TEXT.SWITCH_VIEW_ARIA}
        aria-label={TEXT.SWITCH_VIEW_ARIA}
        aria-haspopup="menu"
        aria-expanded={modeMenuOpen}
        onClick={() => {
          if (personaPickerOpen) closePersonaPicker();
          setMenuOpen(false);
          closeModelMenu();
          setShortcutsOpen(false);
          setModeMenuOpen((open) => !open);
        }}
      >
        <LayoutGrid className="h-3.5 w-3.5" aria-hidden />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 opacity-35 transition-opacity hover:opacity-100 hover:text-rose-400"
        title={TEXT.LAUNCHER_SUPPORT_TITLE}
        aria-label={TEXT.LAUNCHER_SUPPORT_TITLE}
        onClick={() => {
          if (personaPickerOpen) closePersonaPicker();
          closeModelMenu();
          setFundOpen(true);
        }}
      >
        <Heart className="h-3.5 w-3.5" aria-hidden />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="relative size-7"
        title={TEXT.LAUNCHER_MORE_BUTTON}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          if (personaPickerOpen) closePersonaPicker();
          closeModelMenu();
          setShortcutsOpen(false);
          setMenuOpen((open) => !open);
        }}
      >
        <Ellipsis className="h-3.5 w-3.5" aria-hidden />
        {updateVersion !== null && (
          <span
            aria-hidden
            className="bg-primary absolute right-1.5 top-1.5 size-1.5 rounded-full"
          />
        )}
      </Button>
    </>
  );

  const composer = (
    <Composer
      value={input}
      onValueChange={setInput}
      onSubmit={submitFromComposer}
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
      onAttachMenuOpenChange={setAttachMenuOpen}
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
      clipboardOffer={clipboardOffer}
      onInsertClipboard={insertContext}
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
      placeholder={miniApps.miniApp?.placeholder}
      toolbarEnd={launcher.ui === 'expanded' ? expandedContextBar : launcherToolbar}
    />
  );

  const paletteNode = launchTarget ? (
    <LaunchPane
      pack={launchTarget.pack}
      onBack={() => {
        setLaunchTarget(null);
        composerRef.current?.focus();
      }}
      onLaunch={handlePaneLaunch}
      onOpenRuns={() => openRunsFor(launchTarget.pack)}
      onConfigure={() => openConfigure(launchTarget.pack)}
      onBrowsePath={browseMiniAppRoot}
    />
  ) : paletteModel ? (
    <CommandPalette
      model={paletteModel}
      pending={sending}
      pinnedIds={palette.pinnedIds}
      argDefaults={config?.commands?.argDefaults}
      onExecute={(entry, argv) => {
        if (argv.length === 0 && routeMiniEntry(entry)) {
          return;
        }
        const mini = miniAppForEntry(entry);
        if (mini && argv.length === 0 && miniApps.enterMiniApp(entry)) {
          return;
        }
        executeCommandEntry(entry, argv);
      }}
      onOpenApp={(entry) => {
        if (!routeMiniEntry(entry)) {
          miniApps.enterMiniApp(entry);
        }
      }}
      onRowAction={(entry, action) => void palette.rowAction(entry, action)}
      onTabComplete={(entry) => {
        const alias = entry.slash ?? entry.aliases[0];
        if (alias) {
          setInput(`/${alias} `);
        }
        composerRef.current?.focus();
      }}
      onClose={palette.close}
    />
  ) : null;

  const dismissNotice = useCallback((): void => {
    setNotice(null);
  }, []);

  const derivedNoticeAction = notice ? noticeActionFor(notice.message, hasConfiguredProvider(config?.providers)) : null;
  const noticeAction: NoticeAction | null = notice
    ? (notice.action ?? derivedNoticeAction)
    : null;
  const noticeBanner = notice ? (
    <NoticeBanner
      notice={notice}
      onDismiss={dismissNotice}
      action={
        noticeAction
          ? {
              label: noticeAction.label,
              onActivate: () => {
                dismissNotice();
                if (noticeAction.target === 'notification') {
                  if (noticeAction.notificationId) {
                    void window.electronAPI.clickNotification?.(noticeAction.notificationId);
                  }
                  return;
                }
                if (noticeAction.target === 'miniapp-report') {
                  if (noticeAction.runId !== undefined) {
                    dispatch({ type: 'auto_expand' });
                    setReportRunId(noticeAction.runId);
                  }
                  return;
                }
                void window.electronAPI.onSettingsOpen({
                  tab: 'api',
                  section: noticeAction.target === 'tasks' ? 'tasks' : 'providers',
                });
              },
            }
          : undefined
      }
      className="mb-0.5"
    />
  ) : null;

  return (
    <div
      role="main"
      aria-label={TEXT.LAUNCHER_ROLE_LABEL}
      onPointerDown={onHeaderPointerDown}
      className="chat-drag-root relative flex h-screen overflow-hidden rounded-[var(--da-window-radius,24px)] border border-[var(--as-border)] bg-[linear-gradient(160deg,var(--bg-window-start),var(--bg-window-end))] text-[var(--as-fg)]"
    >
      {launcher.ui === 'expanded' ? (
        <>
          {historyVisible && showSessions && (
            <aside data-no-drag className="da-sidebar-full flex w-64 shrink-0 flex-col gap-2 border-r border-[var(--as-border)] p-2">
              <div className="da-sidebar-header flex items-center gap-1.5 px-1 pt-1">
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{TEXT.MENU_HISTORY}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="da-desktop-icon-button-sm"
                  title={TEXT.LAUNCHER_HISTORY_CLOSE}
                  aria-label={TEXT.LAUNCHER_HISTORY_CLOSE}
                  onClick={() => {
                    setHistoryQuery('');
                    setHistoryVisible(false);
                    setShowSessions(false);
                  }}
                >
                  <X className="h-4 w-4" aria-hidden />
                </Button>
              </div>
              <ConversationSearch
                query={historyQuery}
                onQueryChange={setHistoryQuery}
                conversations={conversations}
                onSelectSession={(id) => void selectSession(id)}
                inputRef={historySearchRef}
                onNewConversation={() => void newConversation()}
                includeMessageSearch={false}
              />
              <div className="da-sidebar-history min-h-0 flex-1 overflow-y-auto outline-none">
                {!historyQuery.trim() && (
                  <ConversationSessionList
                    sessions={conversations}
                    activeId={activeId}
                    onSelect={(id) => void selectSession(id)}
                    onRenameCommit={(id, title) => void renameConversation(id, title)}
                    onDelete={(id) => setDeletingSession(id)}
                    onExport={(id) => void exportConversation(id)}
                  />
                )}
              </div>
              <div className="da-sidebar-footer space-y-1">
                <ConversationRailFooter
                  disabled={messages.length === 0}
                  onClear={() => setConfirmClear(true)}
                  onDuplicate={() => void duplicateConversation()}
                />
                <div className="da-sidebar-status flex items-center gap-1.5 px-1 pb-1" title={TEXT.DESKTOP_LOCAL_HINT}>
                  <span className="da-local-dot" aria-hidden />
                  <span className="truncate text-[11px] text-[var(--as-muted-fg)]">
                    {TEXT.DESKTOP_LOCAL_BADGE}{activeModelLabel ? ` · ${activeModelLabel}` : ''}
                  </span>
                </div>
              </div>
            </aside>
          )}
          <div className="min-w-0 flex-1">
            <ChatPanel
              variant="bubble"
              title={
                <span className="truncate text-sm font-semibold opacity-80">{TEXT.LAUNCHER_CONVERSATION_TITLE}</span>
              }
              actions={
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    title={historyVisible ? TEXT.LAUNCHER_HISTORY_HIDE : TEXT.LAUNCHER_HISTORY_SHOW}
                    aria-label={historyVisible ? TEXT.LAUNCHER_HISTORY_HIDE : TEXT.LAUNCHER_HISTORY_SHOW}
                    aria-pressed={historyVisible}
                    onClick={() => applyHistoryVisible(!historyVisible)}
                  >
                    <History className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    variant="default"
                    size="icon"
                    className="size-7"
                    title={TEXT.MENU_NEW_CONVERSATION}
                    aria-label={TEXT.MENU_NEW_CONVERSATION}
                    onClick={() => void newConversation()}
                  >
                    <Plus className="h-4 w-4" aria-hidden />
                  </Button>
                  <ViewSwitcher
                    current="expanded"
                    hints={viewHints}
                    onSelect={(view) => {
                      if (view === 'compact') {
                        dispatch({ type: 'collapse' });
                      } else if (view === 'desktop') {
                        openActiveInDesktop();
                      }
                    }}
                  />
                  <Button variant="ghost" size="icon" className="size-7" title={TEXT.LAUNCHER_SETTINGS_TITLE} aria-label={TEXT.LAUNCHER_SETTINGS_TITLE} onClick={() => void window.electronAPI.onSettingsOpen()}>
                    <Settings className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    title={TEXT.DESKTOP_HIDE_TO_TRAY}
                    aria-label={TEXT.DESKTOP_HIDE_TO_TRAY}
                    onClick={() => void window.electronAPI.hideWindow()}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              }
              transcript={
                <TranscriptArea
                  transcriptRef={transcriptRef}
                  messages={messages}
                  autoScroll={config?.behavior?.autoScroll ?? false}
                  scopeKey={activeId}
                  providers={config?.providers}
                  liveView={liveView}
                  generating={liveStatus === 'streaming'}
                  trace={trace}
                  traceDetails={config?.behavior?.traceDetails}
                  onEdit={session.editMessage}
                  onRegenerate={session.regenerateMessage}
                  onSelectVariant={session.selectVariant}
                  personaEnabled={personaEnabled}
                  personaCurrentId={personaCurrentId}
                  onOpenRunReport={(packId, runId) => void openRunReport(packId, runId)}
                />
              }
              composer={
                <ComposerStack
                  noticeBanner={noticeBanner}
                  pendingApproval={pendingApproval}
                  resolveApproval={resolveApproval}
                  activeDownload={activeDownload}
                  paletteNode={paletteNode}
                  miniAppsSurface={miniApps.surface}
                  composer={composer}
                />
              }
            />
          </div>
        </>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col justify-end">
          {(launcher.ui === 'responding' || launcher.ui === 'done') && (
            <ResponseFlow
              ui={launcher.ui}
              lastAssistant={lastAssistant}
              speechState={speechState}
              onSpeak={(text) => void speakText(text)}
              responseContent={responseContent}
              onSelectVariant={session.selectVariant}
              panelScrollRef={panelScrollRef}
              panelContentRef={panelContentRef}
              panelStickRef={panelStickRef}
              panelClamped={panelClamped}
            />
          )}
          <div ref={chromeRef} className="flex flex-col gap-1.5 p-3">
            <CompactFlow
              noticeBanner={noticeBanner}
              speechDiscovery={
                launcher.ui === 'idle' ? (
                  <SpeechDiscoveryCard
                    assigned={Boolean(config?.taskAssignments?.[AiTask.TTS])}
                    onSetupVoice={() => {
                      void window.electronAPI.onSettingsOpen({ tab: 'api', section: 'tasks' });
                      void window.electronAPI.hideWindow();
                    }}
                  />
                ) : null
              }
              speechHistory={
                speechHistoryOpen ? <RecentSpeechPanel onClose={() => setSpeechHistoryOpen(false)} /> : null
              }
              shortcutsSheet={shortcutsOpen ? <ShortcutsSheet onClose={() => setShortcutsOpen(false)} /> : null}
              pendingApproval={pendingApproval}
              resolveApproval={resolveApproval}
              activeDownload={activeDownload}
              launcherDone={launcher.ui === 'done'}
              launcherFailed={launcher.ui === 'failed'}
              lastMeta={lastMeta}
              traceDetails={config?.behavior?.traceDetails}
              artifacts={trace.artifacts}
              failedMessage={live.live?.error?.message ?? TEXT.LAUNCHER_TURN_FAILED}
              onDismissError={goIdle}
              menuOpen={menuOpen}
              conversations={conversations}
              activeId={activeId}
              onMenuNewConversation={() => {
                setMenuOpen(false);
                void newConversation();
              }}
              onMenuOpenSettings={() => {
                setMenuOpen(false);
                void window.electronAPI.onSettingsOpen();
                void window.electronAPI.hideWindow();
              }}
              onMenuHide={() => void window.electronAPI.hideWindow()}
              updateVersion={updateVersion}
              onMenuOpenUpdate={() => {
                setMenuOpen(false);
                void window.electronAPI.onSettingsOpen({ tab: 'about' });
                void window.electronAPI.hideWindow();
              }}
              onMenuOpenAbout={() => {
                setMenuOpen(false);
                void window.electronAPI.onSettingsOpen({ tab: 'about' });
                void window.electronAPI.hideWindow();
              }}
              onMenuOpenConversation={(id) => {
                setMenuOpen(false);
                void openConversationExpanded(id);
              }}
              onMenuOpenConversationDesktop={openConversationDesktop}
              onMenuOpenSpeechHistory={() => setSpeechHistoryOpen(true)}
              onMenuOpenShortcuts={() => setShortcutsOpen(true)}
              onMenuClose={() => setMenuOpen(false)}
              fundOpen={fundOpen}
              onFundClose={() => setFundOpen(false)}
              paletteNode={paletteNode}
              miniAppsSurface={miniApps.surface}
              personaPicker={compactPersonaPicker}
              conversationMeta={conversationMeta}
            />
            {compactModelMenu}
            {modeMenuOpen && (
              <div
                data-mode-menu
                data-testid="compact-view-menu"
                className="da-rise rounded-xl border border-[var(--as-border)] bg-[var(--as-surface-raised)] p-1.5"
              >
                <ViewSwitcher
                  variant="inline"
                  current="compact"
                  hints={viewHints}
                  onSelect={(view) => {
                    setModeMenuOpen(false);
                    if (view === 'expanded') {
                      dispatch({ type: 'toggle_expand' });
                    } else if (view === 'desktop') {
                      openActiveInDesktop();
                    }
                  }}
                />
              </div>
            )}
            {composer}
          </div>
        </div>
      )}
      <ResizeHandle corner="bottom-right" onResizeStart={enterManualResize} />
      <ResizeHandle corner="bottom-left" onResizeStart={enterManualResize} />
      {personaEnabled && launcher.ui === 'expanded' && (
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
          onManage={() => openPersonaSettingsFromLauncher()}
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

      {reportRunId !== null && <RunReportModal runId={reportRunId} onClose={() => setReportRunId(null)} />}
    </div>
  );
}
