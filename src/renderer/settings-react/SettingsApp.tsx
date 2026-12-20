import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  Bell,
  Blocks,
  CalendarDays,
  ChartColumn,
  Info,
  Keyboard,
  KeyRound,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  SlidersHorizontal,
  Users,
  Volume2,
  Workflow,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@neuronection/assistant-ui/button';
import { ConfirmationModal } from '@neuronection/assistant-ui/confirmation-modal';
import { DesktopMark } from '@neuronection/assistant-ui/logo';
import { AppConfig, DEFAULT_CONFIG, mergeWithDefaults, validateConfig } from '@shared/config/AppConfig';
import { HotkeySettings } from '@shared/types';
import { ThemeType } from '@shared/constants/themes';
import type { PersonaMediaBundle, SettingsOpenTarget } from '@shared/types';
import { TEXT, interpolate } from '@shared/constants/text';
import { NotificationService } from '@renderer/services/NotificationService';
import { GeneralTab } from './tabs/GeneralTab';
import { ApiTab, type ApiSection } from './tabs/ApiTab';
import { VoiceTab } from './tabs/VoiceTab';
import { HotkeysTab } from './tabs/HotkeysTab';
import { ToolsTab } from './tabs/ToolsTab';
import { PersonasTab } from './tabs/PersonasTab';
import { personaLocalizeAvailability } from '@shared/ai/personaLocalize';
import { AppsTab } from './tabs/AppsTab';
import type { SettingsDetailRoute } from './apps/route';
import {
  parsePersonaHash,
  personaRouteHash,
  routeForOpenTarget,
  type PersonaRoute,
} from './personas/route';
import { AutomationTab } from './tabs/AutomationTab';
import { CalendarTab } from './tabs/CalendarTab';
import { HubTab } from './tabs/HubTab';
import { NotificationsTab } from './tabs/NotificationsTab';
import { AboutTab } from './tabs/AboutTab';
import { UpdatesSection } from './UpdatesSection';
import { DataCostTab } from './tabs/DataCostTab';
import { SetupWizardHost } from '@renderer/shared/setup/SetupWizardHost';
import { openSetupWizardLocal } from '@renderer/shared/setup/setupEvents';
import { DesktopWindowFrame } from '@renderer/shared/DesktopWindowFrame';

interface SettingsSnapshot {
  config: AppConfig;
  hotkeys: HotkeySettings;
}

export type SettingsNavSectionId = 'core' | 'personal' | 'system';

export interface SettingsNavItem {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  section: SettingsNavSectionId;
  trailing?: JSX.Element;
}

/** Built during render: module-scope labels would freeze before `setLocale`. */
export function settingsNavItems(): SettingsNavItem[] {
  return [
    { id: 'general', label: TEXT.SETTINGS_NAV_GENERAL, description: TEXT.SETTINGS_NAV_GENERAL_DESCRIPTION, icon: SlidersHorizontal, section: 'core' },
    { id: 'api', label: TEXT.SETTINGS_NAV_API, description: TEXT.SETTINGS_NAV_API_DESCRIPTION, icon: KeyRound, section: 'core' },
    { id: 'voice', label: TEXT.SETTINGS_NAV_VOICE, description: TEXT.SETTINGS_NAV_VOICE_DESCRIPTION, icon: Volume2, section: 'core' },
    { id: 'hub', label: TEXT.SETTINGS_NAV_HUB, description: TEXT.SETTINGS_NAV_HUB_DESCRIPTION, icon: LayoutGrid, section: 'core' },
    { id: 'tools', label: TEXT.SETTINGS_NAV_TOOLS, description: TEXT.SETTINGS_NAV_TOOLS_DESCRIPTION, icon: Wrench, section: 'core' },
    { id: 'personas', label: TEXT.PERSONA_SETTINGS_TITLE, description: TEXT.PERSONA_SETTINGS_DESCRIPTION, icon: Users, section: 'personal' },
    { id: 'data', label: TEXT.SETTINGS_NAV_DATA, description: TEXT.SETTINGS_NAV_DATA_DESCRIPTION, icon: ChartColumn, section: 'personal' },
    { id: 'apps', label: TEXT.SETTINGS_NAV_APPS, description: TEXT.SETTINGS_NAV_APPS_DESCRIPTION, icon: Blocks, section: 'personal' },
    { id: 'notifications', label: TEXT.SETTINGS_NAV_NOTIFICATIONS, description: TEXT.SETTINGS_NAV_NOTIFICATIONS_DESCRIPTION, icon: Bell, section: 'system' },
    { id: 'calendar', label: TEXT.CALENDAR_NAV, description: TEXT.CALENDAR_NAV_DESCRIPTION, icon: CalendarDays, section: 'system' },
    { id: 'automation', label: TEXT.AUTOMATION_NAV, description: TEXT.AUTOMATION_NAV_DESCRIPTION, icon: Workflow, section: 'system' },
    { id: 'hotkeys', label: TEXT.SETTINGS_NAV_HOTKEYS, description: TEXT.SETTINGS_NAV_HOTKEYS_DESCRIPTION, icon: Keyboard, section: 'system' },
    { id: 'about', label: TEXT.SETTINGS_NAV_ABOUT, description: TEXT.SETTINGS_NAV_ABOUT_DESCRIPTION, icon: Info, section: 'system' },
  ];
}

function settingsSectionLabel(section: SettingsNavSectionId): string {
  switch (section) {
    case 'core':
      return TEXT.SETTINGS_GROUP_CORE;
    case 'personal':
      return TEXT.SETTINGS_GROUP_PERSONAL;
    default:
      return TEXT.SETTINGS_GROUP_SYSTEM;
  }
}

export interface SettingsAppProps {
  onThemeChange: (theme: ThemeType) => void;
}

export function SettingsApp({ onThemeChange }: SettingsAppProps): JSX.Element {
  const initialHashRoute =
    typeof window !== 'undefined' ? parsePersonaHash(window.location.hash) : null;
  const [activeTab, setActiveTab] = useState(initialHashRoute ? 'personas' : 'general');
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [hotkeys, setHotkeys] = useState<HotkeySettings | null>(null);
  const [original, setOriginal] = useState<SettingsSnapshot | null>(null);
  const [appVersion, setAppVersion] = useState('…');
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [focusCommandId, setFocusCommandId] = useState<string | null>(null);
  const [apiSection, setApiSection] = useState<ApiSection>('providers');
  const [toolsSection, setToolsSection] = useState<string>('tools');
  const [dataFocusModel, setDataFocusModel] = useState<string | null>(null);
  const [miniAppRunFocus, setMiniAppRunFocus] = useState<{ packId: string; runId: string; at: number } | null>(null);
  const [detailRoute, setDetailRoute] = useState<SettingsDetailRoute | null>(null);
  const [personaRoute, setPersonaRoute] = useState<PersonaRoute>(
    () => initialHashRoute ?? { kind: 'list' }
  );
  const [personaDirty, setPersonaDirty] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<{
    run: () => void;
    cancel?: () => void;
  } | null>(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const personaDirtyRef = useRef(personaDirty);
  personaDirtyRef.current = personaDirty;

  const requestTabChange = useCallback((nextTab: string) => {
    if (nextTab === activeTabRef.current) {
      return;
    }
    if (activeTabRef.current === 'personas' && personaDirtyRef.current) {
      setPendingDiscard({ run: () => setActiveTab(nextTab) });
      return;
    }
    setActiveTab(nextTab);
  }, []);

  const applyPersonaRoute = useCallback((next: PersonaRoute) => {
    setPersonaRoute(next);
    if (typeof window !== 'undefined') {
      const hash = personaRouteHash(next);
      if (window.location.hash !== hash) {
        window.history.replaceState(null, '', hash);
      }
    }
  }, []);

  useEffect(() => {
    const onHashChange = (): void => {
      const parsed = parsePersonaHash(window.location.hash);
      if (!parsed) {
        return;
      }
      setActiveTab('personas');
      setPersonaRoute(parsed);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const applySettingsTarget = useCallback(
    (target: SettingsOpenTarget | null | undefined): void => {
      if (target?.tab) {
        setActiveTab(target.tab === 'commands' ? 'apps' : target.tab);
      }
      const nextPersonaRoute = routeForOpenTarget(target);
      if (nextPersonaRoute) {
        setActiveTab('personas');
        applyPersonaRoute(nextPersonaRoute);
      } else if (target?.tab === 'personas') {
        applyPersonaRoute({ kind: 'list' });
      }
      if (target?.tab === 'api' && target.section && ['providers', 'models', 'tasks'].includes(target.section)) {
        setApiSection(target.section as ApiSection);
      }
      if (target?.tab === 'tools' && target.section) {
        setToolsSection(target.section);
      }
      setFocusCommandId(target?.commandId ?? null);
      if (target?.miniAppsConfigurePackId) {
        setDetailRoute({ kind: 'pack-config', packId: target.miniAppsConfigurePackId });
      }
      if (target?.miniAppsReportPackId) {
        if (target.miniAppsReportRunId) {
          setMiniAppRunFocus({ packId: target.miniAppsReportPackId, runId: target.miniAppsReportRunId, at: Date.now() });
        } else {
          setMiniAppRunFocus(null);
        }
        setDetailRoute({ kind: 'pack-runs', packId: target.miniAppsReportPackId });
      }
    },
    [applyPersonaRoute]
  );

  useEffect(() => {
    const applyTarget = (target: SettingsOpenTarget | null | undefined): void => {
      if (!target) {
        return;
      }
      const nextTab = target.tab ? (target.tab === 'commands' ? 'apps' : target.tab) : activeTabRef.current;
      const changesTab = nextTab !== activeTabRef.current;
      if (activeTabRef.current === 'personas' && personaDirtyRef.current && changesTab) {
        setPendingDiscard({ run: () => applySettingsTarget(target) });
        return;
      }
      applySettingsTarget(target);
    };
    const unsubscribe = window.electronAPI.onSettingsNavigate?.(applyTarget);
    void window.electronAPI
      .takePendingSettingsNav?.()
      .then((target) => {
        if (target) {
          applyTarget(target);
        }
      })
      .catch(() => undefined);
    return () => unsubscribe?.();
  }, [applyPersonaRoute, applySettingsTarget]);

  const dirty = useMemo(() => {
    if (!config || !hotkeys || !original) {
      return false;
    }
    return JSON.stringify({ config, hotkeys }) !== JSON.stringify(original);
  }, [config, hotkeys, original]);

  useEffect(() => {
    (async () => {
      try {
        if (window.electronAPI?.getAppVersion) {
          setAppVersion((await window.electronAPI.getAppVersion()) || TEXT.SETTINGS_VERSION_UNAVAILABLE);
        }
        const loaded = await window.electronAPI.loadConfig();
        const hotkeySettings = await window.electronAPI.getHotkeySettings();
        const effective = loaded ? mergeWithDefaults(loaded) : { ...DEFAULT_CONFIG };
        setConfig(effective);
        setHotkeys(hotkeySettings);
        setOriginal({ config: JSON.parse(JSON.stringify(effective)), hotkeys: JSON.parse(JSON.stringify(hotkeySettings)) });
      } catch (error) {
        NotificationService.showError(interpolate(TEXT.SETTINGS_LOAD_FAILED, { error: error instanceof Error ? error.message : String(error) }));
        setConfig({ ...DEFAULT_CONFIG });
        setHotkeys({} as HotkeySettings);
        setOriginal({ config: { ...DEFAULT_CONFIG }, hotkeys: {} as HotkeySettings });
      }
    })();
  }, []);

  const updateConfig = useCallback((updates: Partial<AppConfig>) => {
    setConfig((prev) => (prev ? { ...prev, ...updates } : prev));
  }, []);

  const [updateAvailable, setUpdateAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.getUpdateStatus
      ?.()
      .then((state) => {
        if (alive) setUpdateAvailable(Boolean(state.release));
      })
      .catch(() => undefined);
    const unsubscribe = window.electronAPI.onUpdateState?.((state) => {
      setUpdateAvailable(Boolean(state.release));
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  const contentRef = useRef<HTMLDivElement>(null);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  const nav: SettingsNavItem[] = settingsNavItems()
    .filter((item) => item.id !== 'personas' || config?.personas.enabled === true)
    .map((item) =>
      item.id === 'about' && updateAvailable
        ? {
            ...item,
            trailing: (
              <span
                aria-hidden
                className="inline-block size-1.5 rounded-full bg-primary-600"
              />
            ),
          }
        : item,
    );

  useEffect(() => {
    if (config && !config.personas.enabled && activeTab === 'personas') {
      setActiveTab('general');
    }
  }, [config, activeTab]);

  const toggleMaximize = useCallback((): void => {
    setMaximized((previous) => !previous);
    void window.electronAPI?.toggleMaximizeWindow?.();
  }, []);

  const activeNav = nav.find((item) => item.id === activeTab) ?? nav[0];
  const navGroups = (['core', 'personal', 'system'] as const)
    .map((section) => ({
      section,
      label: settingsSectionLabel(section),
      items: nav.filter((item) => item.section === section),
    }))
    .filter((group) => group.items.length > 0);

  const adoptMainConfig = useCallback(async () => {
    try {
      const loaded = await window.electronAPI.loadConfig();
      if (loaded) {
        const effective = mergeWithDefaults(loaded);
        setConfig(effective);
        setOriginal((prev) => (prev ? { ...prev, config: JSON.parse(JSON.stringify(effective)) } : prev));
      }
    } catch (error) {
      console.error('Failed to adopt main config after setup:', error);
    }
  }, []);

  const saveConfiguration = useCallback(async () => {
    if (!config || !hotkeys || !dirty) {
      return;
    }
    setSaving(true);
    try {
      const hotkeysChanged = JSON.stringify(hotkeys) !== JSON.stringify(original?.hotkeys);
      if (hotkeysChanged) {
        await window.electronAPI.saveHotkeySettings(hotkeys);
      }
      const channelChanged = original?.config.updates.channel !== config.updates.channel;
      await window.electronAPI.saveConfig(config);
      setOriginal({ config: JSON.parse(JSON.stringify(config)), hotkeys: JSON.parse(JSON.stringify(hotkeys)) });
      if (channelChanged) {
        await window.electronAPI.checkForUpdates().catch(() => undefined);
      }
      NotificationService.showSuccess(TEXT.SETTINGS_SAVED_OK);
    } catch (error) {
      NotificationService.showError(interpolate(TEXT.SETTINGS_SAVE_FAILED, { error: error instanceof Error ? error.message : String(error) }));
    } finally {
      setSaving(false);
    }
  }, [config, hotkeys, dirty, original]);

  const resetToDefaults = useCallback(async () => {
    try {
      await window.electronAPI.resetConfig();
      const loaded = await window.electronAPI.loadConfig();
      const hotkeySettings = await window.electronAPI.getHotkeySettings();
      const effective = loaded ? mergeWithDefaults(loaded) : { ...DEFAULT_CONFIG };
      setConfig(effective);
      setHotkeys(hotkeySettings);
      setOriginal({ config: JSON.parse(JSON.stringify(effective)), hotkeys: JSON.parse(JSON.stringify(hotkeySettings)) });
      NotificationService.showSuccess(TEXT.SETTINGS_RESET_OK);
    } catch (error) {
      NotificationService.showError(interpolate(TEXT.SETTINGS_RESET_FAILED, { error: error instanceof Error ? error.message : String(error) }));
    }
  }, []);

  const exportConfiguration = useCallback(async () => {
    if (!config) {
      return;
    }
    try {
      const mediaBundle =
        typeof window.electronAPI.exportPersonaMediaBundle === 'function'
          ? await window.electronAPI.exportPersonaMediaBundle()
          : undefined;
      const payload = mediaBundle
        ? {
            kind: 'desktop-assistant-backup',
            version: 1,
            config,
            personaMedia: mediaBundle,
          }
        : config;
      const filePath = await window.electronAPI.saveFile({
        title: TEXT.SETTINGS_EXPORT_DIALOG_TITLE,
        defaultPath: `desktop-assistant-settings-${new Date().toISOString().split('T')[0]}.json`,
        content: JSON.stringify(payload, null, 2),
        filters: [{ name: 'JSON Files', extensions: ['json'] }],
      });
      if (filePath) {
        NotificationService.showSuccess(interpolate(TEXT.SETTINGS_EXPORT_OK, { path: filePath }));
      }
    } catch (error) {
      NotificationService.showError(interpolate(TEXT.SETTINGS_EXPORT_FAILED, { error: error instanceof Error ? error.message : String(error) }));
    }
  }, [config]);

  const importConfiguration = useCallback(async () => {
    try {
      const result = await window.electronAPI.openFile({});
      if (!result?.content) {
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(result.content);
      } catch {
        NotificationService.showError(TEXT.SETTINGS_IMPORT_INVALID_JSON);
        return;
      }
      let configPart: unknown = parsed;
      let personaMedia: PersonaMediaBundle | undefined;
      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        (parsed as { kind?: unknown }).kind === 'desktop-assistant-backup'
      ) {
        const record = parsed as { version?: unknown; config?: unknown; personaMedia?: unknown };
        const media = record.personaMedia;
        if (
          record.version !== 1 ||
          (media !== undefined &&
            (!media ||
              typeof media !== 'object' ||
              Array.isArray(media) ||
              (media as { version?: unknown }).version !== 1 ||
              !Array.isArray((media as { assets?: unknown }).assets)))
        ) {
          NotificationService.showError(TEXT.SETTINGS_IMPORT_INCOMPATIBLE);
          return;
        }
        configPart = record.config;
        personaMedia = media as PersonaMediaBundle | undefined;
      }
      if (!validateConfig(configPart as Partial<AppConfig>)) {
        NotificationService.showError(TEXT.SETTINGS_IMPORT_INCOMPATIBLE);
        return;
      }
      setConfirmImport({
        config: configPart as AppConfig,
        ...(personaMedia ? { personaMedia } : {}),
      });
    } catch (error) {
      NotificationService.showError(interpolate(TEXT.SETTINGS_IMPORT_FAILED, { error: error instanceof Error ? error.message : String(error) }));
    }
  }, []);

  const [confirmImport, setConfirmImport] = useState<{
    config: AppConfig;
    personaMedia?: PersonaMediaBundle;
  } | null>(null);
  const applyImport = useCallback(async (imported: { config: AppConfig; personaMedia?: PersonaMediaBundle }) => {
    setConfirmImport(null);
    setSaving(true);
    try {
      if (
        imported.personaMedia &&
        typeof window.electronAPI.importPersonaMediaBundle === 'function'
      ) {
        const restored = await window.electronAPI.importPersonaMediaBundle(imported.personaMedia);
        if (!restored.ok) {
          NotificationService.showError(
            interpolate(TEXT.SETTINGS_IMPORT_FAILED, { error: restored.reason })
          );
          return;
        }
      }
      const effective = mergeWithDefaults(imported.config);
      await window.electronAPI.saveConfig(effective);
      const hotkeySettings = await window.electronAPI.getHotkeySettings();
      setConfig(effective);
      setHotkeys(hotkeySettings);
      setOriginal({ config: JSON.parse(JSON.stringify(effective)), hotkeys: JSON.parse(JSON.stringify(hotkeySettings)) });
      NotificationService.showSuccess(TEXT.SETTINGS_IMPORT_OK);
    } catch (error) {
      NotificationService.showError(interpolate(TEXT.SETTINGS_IMPORT_FAILED, { error: error instanceof Error ? error.message : String(error) }));
    } finally {
      setSaving(false);
    }
  }, []);

  if (!config || !hotkeys) {
    return <div className="da-settings-loading flex h-screen items-center justify-center text-sm opacity-60">{TEXT.SETTINGS_WINDOW_LOADING}</div>;
  }

  const ActiveIcon = activeNav?.icon;
  return (
    <DesktopWindowFrame
      className="da-settings-shell"
      mainRole="main"
      mainAriaLabel={TEXT.SETTINGS_WINDOW_TITLE}
      sidebar={
        <nav
          aria-label={TEXT.SETTINGS_NAV_ARIA}
          className="da-desktop-sidebar da-settings-sidebar flex shrink-0 flex-col"
        >
          <div className="da-sidebar-header da-settings-brand">
            <DesktopMark className="h-5 w-5 shrink-0 text-[var(--as-primary)]" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{TEXT.SETTINGS_WINDOW_TITLE}</span>
          </div>
          <div className="da-settings-nav-scroll min-h-0 flex-1 overflow-y-auto">
            {navGroups.map((group) => (
              <div key={group.section} className="da-settings-nav-section">
                <div className="da-sidebar-section-label">{group.label}</div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.id === activeTab;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="da-sidebar-nav-item da-settings-nav-item"
                      data-active={active ? 'true' : undefined}
                      aria-current={active ? 'page' : undefined}
                      title={item.description}
                      onClick={() => requestTabChange(item.id)}
                    >
                      <Icon className="da-settings-nav-icon h-4 w-4 shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.trailing}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="da-sidebar-footer da-settings-sidebar-footer">
            <div className="da-sidebar-status flex items-center gap-1.5" title={TEXT.DESKTOP_LOCAL_HINT}>
              <span className="da-local-dot" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--as-muted-fg)]">
                {TEXT.DESKTOP_LOCAL_BADGE} · v{appVersion}
              </span>
            </div>
          </div>
        </nav>
      }
      overlays={(
        <>
          <ConfirmationModal
            open={confirmReset}
            onOpenChange={setConfirmReset}
            title={TEXT.SETTINGS_RESET_TITLE}
            description={TEXT.SETTINGS_RESET_DESCRIPTION}
            confirmLabel={TEXT.SETTINGS_RESET_CONFIRM}
            destructive
            onConfirm={() => void resetToDefaults()}
          />
          <ConfirmationModal
            open={confirmImport !== null}
            onOpenChange={(open) => { if (!open) { setConfirmImport(null); } }}
            title={TEXT.SETTINGS_IMPORT_TITLE}
            description={TEXT.SETTINGS_IMPORT_DESCRIPTION}
            confirmLabel={TEXT.SETTINGS_IMPORT_CONFIRM}
            onConfirm={() => { if (confirmImport) { void applyImport(confirmImport); } }}
          />
          <ConfirmationModal
            open={pendingDiscard !== null}
            onOpenChange={(open) => {
              if (open) {
                return;
              }
              pendingDiscard?.cancel?.();
              setPendingDiscard(null);
            }}
            title={TEXT.PERSONA_DISCARD_TITLE}
            description={TEXT.PERSONA_DISCARD_DESCRIPTION}
            confirmLabel={TEXT.PERSONA_DISCARD_CONFIRM}
            cancelLabel={TEXT.PERSONA_DISCARD_CANCEL}
            onConfirm={() => {
              const action = pendingDiscard;
              setPendingDiscard(null);
              action?.run();
            }}
          />
          <div id="notification-container" className="notification-container" />
          <SetupWizardHost
            config={config}
            onReloadConfig={() => adoptMainConfig()}
            onDeepLink={(target) => applySettingsTarget(target)}
          />
        </>
      )}
    >
      <header
        className="da-settings-topbar"
        onDoubleClick={(event) => {
          const target = event.target as HTMLElement;
          if (target.closest('button') || target.closest('input') || target.closest('a')) {
            return;
          }
          toggleMaximize();
        }}
      >
        <h1 className="da-sr-only">{TEXT.SETTINGS_WINDOW_TITLE}</h1>
        <div className="da-settings-topbar-heading min-w-0 flex-1">
          <div className="da-settings-topbar-title-row">
            {ActiveIcon && (
              <span className="da-settings-topbar-icon" aria-hidden>
                <ActiveIcon className="h-4 w-4" />
              </span>
            )}
            <h2 className="da-settings-topbar-title truncate">{activeNav?.label ?? TEXT.SETTINGS_WINDOW_TITLE}</h2>
          </div>
          {activeNav?.description && (
            <p className="da-settings-topbar-description truncate">{activeNav.description}</p>
          )}
        </div>
        <div className="da-desktop-topbar-actions flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={TEXT.DESKTOP_MINIMIZE}
            aria-label={TEXT.DESKTOP_MINIMIZE}
            onClick={() => void window.electronAPI.minimizeWindow()}
          >
            <Minus className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={maximized ? TEXT.DESKTOP_RESTORE : TEXT.DESKTOP_MAXIMIZE}
            aria-label={maximized ? TEXT.DESKTOP_RESTORE : TEXT.DESKTOP_MAXIMIZE}
            aria-pressed={maximized}
            onClick={toggleMaximize}
          >
            {maximized ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="da-desktop-icon-button"
            title={TEXT.CLOSE_BUTTON}
            aria-label={TEXT.CLOSE_BUTTON}
            onClick={() => window.close()}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </header>
      <div ref={contentRef} className="da-settings-content min-h-0 flex-1 overflow-y-auto">
        <div className="da-settings-content-inner">
          {activeTab === 'general' && (
            <GeneralTab
              config={config}
              onChange={updateConfig}
              onThemeChange={onThemeChange}
              setupCompletedAt={config.onboarding?.setupWizard?.completedAt ?? null}
              onRunSetupGuide={() => openSetupWizardLocal('welcome')}
            />
          )}
          {activeTab === 'api' && (
            <ApiTab
              config={config}
              onChange={updateConfig}
              section={apiSection}
              onSectionChange={setApiSection}
              onSetupComplete={() => void adoptMainConfig()}
              onOpenSetupWizard={() => openSetupWizardLocal('provider')}
              onOpenDataCost={(modelId) => {
                setDataFocusModel(modelId);
                setActiveTab('data');
              }}
            />
          )}
          {activeTab === 'voice' && config && (
            <VoiceTab
              config={config}
              onChange={updateConfig}
              onOpenTasks={() => {
                setApiSection('tasks');
                setActiveTab('api');
              }}
              onOpenDecision={() => {
                setApiSection('tasks');
                setActiveTab('api');
              }}
              onOpenHub={() => setActiveTab('hub')}
            />
          )}
          {activeTab === 'hub' && config && <HubTab config={config} onChange={updateConfig} />}
          {activeTab === 'tools' && config && <ToolsTab initialSection={toolsSection as import('./tabs/ToolsTab').ToolSection} config={config} updateConfig={updateConfig} />}
          {activeTab === 'personas' && config?.personas.enabled === true && (
            <PersonasTab
              enabled
              route={personaRoute}
              onRouteChange={applyPersonaRoute}
              onDirtyChange={setPersonaDirty}
              localizeAvailability={personaLocalizeAvailability(config)}
            />
          )}
          {activeTab === 'apps' && config && (
            <AppsTab
              miniAppRunFocus={miniAppRunFocus}
              config={config}
              updateConfig={updateConfig}
              focusCommandId={focusCommandId}
              detailRoute={detailRoute}
              onDetailRouteChange={setDetailRoute}
            />
          )}
          {activeTab === 'data' && config && (
            <DataCostTab
              config={config}
              onChange={updateConfig}
              focusModel={dataFocusModel}
              onFocusConsumed={() => setDataFocusModel(null)}
            />
          )}
          {activeTab === 'notifications' && <NotificationsTab />}
          {activeTab === 'calendar' && <CalendarTab />}
          {activeTab === 'automation' && <AutomationTab />}
          {activeTab === 'hotkeys' && (
            <HotkeysTab
              hotkeys={hotkeys}
              onHotkeysChange={setHotkeys}
              commandOptions={
                config.commands.enabled
                  ? config.commands.custom.map((def) => ({ id: `custom:${def.id}`, title: def.name }))
                  : []
              }
              commandBindings={config.commands.commandHotkeys}
              onCommandBindingChange={(commandId, accelerator) => {
                if (!config) {
                  return;
                }
                const next = { ...config.commands.commandHotkeys };
                if (accelerator) {
                  next[commandId] = { ...(next[commandId] ?? { accelerator }), accelerator };
                } else {
                  delete next[commandId];
                }
                updateConfig({ commands: { ...config.commands, commandHotkeys: next } });
              }}
            />
          )}
          {activeTab === 'about' && (
            <>
              <AboutTab version={appVersion} />
              <UpdatesSection config={config} onChange={updateConfig} />
            </>
          )}
        </div>
      </div>
      <footer className="da-settings-footer">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setConfirmReset(true)}>{TEXT.SETTINGS_RESET_DEFAULTS}</Button>
          <Button variant="outline" size="sm" onClick={() => void exportConfiguration()}>{TEXT.SETTINGS_EXPORT_CONFIG}</Button>
          <Button variant="outline" size="sm" onClick={() => void importConfiguration()}>{TEXT.SETTINGS_IMPORT_CONFIG}</Button>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={() => window.close()}>{TEXT.CLOSE_BUTTON}</Button>
          <Button size="sm" disabled={!dirty || saving} loading={saving} onClick={() => void saveConfiguration()}>
            {dirty ? TEXT.SETTINGS_SAVE_CHANGES : TEXT.SETTINGS_SAVED}
          </Button>
        </div>
      </footer>
    </DesktopWindowFrame>
  );
}
