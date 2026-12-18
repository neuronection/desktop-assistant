import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Wizard, type WizardContext, type WizardStep } from '@neuronection/assistant-ui';
import {
  Blocks,
  ClipboardCheck,
  KeyRound,
  Layers,
  Mic,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { mergeWithDefaults, type AppConfig } from '@shared/config/AppConfig';
import { AiTask, type LLMProvider, type SettingsOpenTarget } from '@shared/types';
import { hasConfiguredProvider } from '@shared/ai/providerPresets';
import {
  DEFAULT_SETUP_WIZARD_STATE,
  SETUP_WIZARD_STEP_IDS,
  SETUP_WIZARD_VERSION,
  type OnboardingPermissionKind,
  type OnboardingStatus,
  type SetupWizardStepId,
} from '@shared/onboarding';
import { TEXT } from '@shared/constants/text';
import { NotificationService } from '@renderer/services/NotificationService';
import { ProviderSetupFlow } from './providerSetup/ProviderSetupFlow';
import { WelcomeStep } from './steps/WelcomeStep';
import { ModelsStep } from './steps/ModelsStep';
import { VoiceStep } from './steps/VoiceStep';
import { SafetyStep } from './steps/SafetyStep';
import { ExtrasStep, type ExtrasStatus } from './steps/ExtrasStep';
import { ReviewStep } from './steps/ReviewStep';
import {
  buildSetupPatch,
  effectiveAssignment,
  useSetupWizardDraft,
  type SetupDraft,
} from './useSetupWizardState';
import { installSetupOpenBridge, registerSetupWizardLocal, subscribeSetupOpen } from './setupEvents';

export interface SetupWizardHostProps {
  config?: AppConfig | null;
  autoOpen?: boolean;
  onReloadConfig?: () => void | Promise<unknown>;
  onDeepLink?: (target: SettingsOpenTarget) => void;
  onFinished?: (outcome: 'completed' | 'dismissed') => void;
  onOpenManualProvider?: (partial: Partial<LLMProvider>) => void;
}

interface WizardSessionProps {
  initialStepIndex: number;
  initialConfig: AppConfig;
  onConfigChanged: () => Promise<AppConfig | null>;
  onReloadConfig?: () => void | Promise<unknown>;
  onDeepLink?: (target: SettingsOpenTarget) => void;
  onOpenManualProvider?: (partial: Partial<LLMProvider>) => void;
  onClose: (outcome: 'completed' | 'dismissed') => void;
}

function stepIndexFor(step?: SetupWizardStepId): number {
  if (!step) {
    return 0;
  }
  const index = SETUP_WIZARD_STEP_IDS.indexOf(step);
  return index >= 0 ? index : 0;
}

function configuredProviderNames(config: AppConfig): string[] {
  return (config.providers ?? [])
    .filter((provider) => Boolean(provider.apiKeyHint) || Boolean(provider.presetKey) || provider.type === 'ollama')
    .map((provider) => provider.name);
}

function extrasConfiguredCount(config: AppConfig, extras: ExtrasStatus): number {
  let count = 0;
  if ((config.search?.providers?.length ?? 0) > 0) count += 1;
  if ((config.translation?.providers?.length ?? 0) > 0) count += 1;
  if ((extras.calendarAccounts ?? 0) > 0) count += 1;
  if ((config.toolApps?.apps?.length ?? 0) > 0) count += 1;
  if ((extras.miniAppsEnabled ?? 0) > 0) count += 1;
  if (config.personas?.enabled === true) count += 1;
  return count;
}

function WizardSession({
  initialStepIndex,
  initialConfig,
  onConfigChanged,
  onReloadConfig,
  onDeepLink,
  onOpenManualProvider,
  onClose,
}: WizardSessionProps): JSX.Element {
  const config = initialConfig;
  const [stepIndex, setStepIndex] = useState(initialStepIndex);
  const { draft, updateDraft, patchDraft } = useSetupWizardDraft(config);
  const [onboarding, setOnboarding] = useState<OnboardingStatus | null>(null);
  const [extras, setExtras] = useState<ExtrasStatus>({ calendarAccounts: null, miniAppsEnabled: null });
  const [providerConnected, setProviderConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const closingRef = useRef(false);

  const refreshOnboarding = useCallback(async (): Promise<void> => {
    try {
      const status = await window.electronAPI?.getOnboardingStatus?.();
      if (status) {
        setOnboarding(status);
      }
    } catch {
      // Permissions stay unknown on platforms without a status bridge.
    }
  }, []);

  useEffect(() => {
    void refreshOnboarding();
  }, [refreshOnboarding]);

  useEffect(() => {
    let cancelled = false;
    void window.electronAPI
      ?.listCalendarAccounts?.()
      .then((rows) => {
        if (!cancelled) {
          setExtras((current) => ({ ...current, calendarAccounts: rows.length }));
        }
      })
      .catch(() => undefined);
    void window.electronAPI
      ?.getMiniApps?.()
      .then((state) => {
        if (!cancelled) {
          setExtras((current) => ({
            ...current,
            miniAppsEnabled: state.packs.filter((pack) => pack.enabled).length,
          }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const closeWithDismiss = useCallback(async (): Promise<void> => {
    if (closingRef.current) {
      return;
    }
    closingRef.current = true;
    try {
      if (typeof window.electronAPI?.dismissSetupWizard === 'function') {
        await window.electronAPI.dismissSetupWizard();
      }
    } catch {
      // Dismissal is best-effort — the wizard still closes.
    }
    onClose('dismissed');
  }, [onClose]);

  const handleProviderChanged = useCallback(async (): Promise<void> => {
    setProviderConnected(true);
    await onConfigChanged();
    await refreshOnboarding();
    await onReloadConfig?.();
  }, [onConfigChanged, onReloadConfig, refreshOnboarding]);

  const handleFinish = useCallback(async (): Promise<void> => {
    if (busy || closingRef.current) {
      return;
    }
    setBusy(true);
    setFinishError(null);
    try {
      const patch = buildSetupPatch(config, draft);
      if (typeof window.electronAPI?.completeSetupWizard === 'function') {
        const ok = await window.electronAPI.completeSetupWizard(patch);
        if (ok === false) {
          throw new Error(TEXT.SETUP_WIZARD_ERROR_UNKNOWN);
        }
      } else if (typeof window.electronAPI?.saveConfig === 'function') {
        await window.electronAPI.saveConfig({ ...config, ...patch });
      }
      await onConfigChanged();
      await onReloadConfig?.();
      NotificationService.showSuccess(TEXT.SETUP_WIZARD_COMPLETE_TOAST);
      closingRef.current = true;
      onClose('completed');
    } catch (error) {
      setFinishError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }, [busy, config, draft, onClose, onConfigChanged, onReloadConfig]);

  const openDeepLink = useCallback(
    (target: SettingsOpenTarget): void => {
      if (onDeepLink) {
        onDeepLink(target);
      } else {
        void window.electronAPI?.onSettingsOpen?.(target);
      }
    },
    [onDeepLink]
  );

  const requestPermission = useCallback(
    async (kind: OnboardingPermissionKind): Promise<void> => {
      try {
        const status = await window.electronAPI?.requestOnboardingPermission?.(kind);
        if (status) {
          setOnboarding(status);
        } else {
          await refreshOnboarding();
        }
      } catch {
        await refreshOnboarding();
      }
    },
    [refreshOnboarding]
  );

  const openPermissionSettings = useCallback(
    async (kind: OnboardingPermissionKind): Promise<void> => {
      try {
        await window.electronAPI?.openOnboardingPermissionSettings?.(kind);
      } catch {
        // Ignore unsupported platforms.
      }
      await refreshOnboarding();
    },
    [refreshOnboarding]
  );

  const addFolder = useCallback(async (): Promise<void> => {
    try {
      const root = await window.electronAPI?.pickGrantedRoot?.();
      if (root) {
        updateDraft((current) =>
          current.grantedRoots.includes(root)
            ? current
            : { ...current, grantedRoots: [...current.grantedRoots, root] }
        );
      }
    } catch {
      // Picker cancelled or unavailable.
    }
  }, [updateDraft]);

  const providerReady =
    hasConfiguredProvider(config.providers) || providerConnected || draft.providerDeferred;
  const chatAssignment = effectiveAssignment(config, draft, AiTask.CHAT);
  const chatReady = Boolean(chatAssignment) || draft.chatDeferred;
  const extrasCount = extrasConfiguredCount(config, extras);
  const providerNames = configuredProviderNames(config);

  const steps = useMemo<WizardStep[]>(
    () => [
      {
        id: 'welcome',
        icon: Sparkles,
        title: TEXT.SETUP_WIZARD_STEP_WELCOME,
        subtitle: TEXT.SETUP_WIZARD_STEP_WELCOME_SUBTITLE,
        canContinue: true,
      },
      {
        id: 'provider',
        icon: KeyRound,
        title: TEXT.SETUP_WIZARD_STEP_PROVIDER,
        subtitle: TEXT.SETUP_WIZARD_STEP_PROVIDER_SUBTITLE,
        canContinue: providerReady,
      },
      {
        id: 'models',
        icon: Layers,
        title: TEXT.SETUP_WIZARD_STEP_MODELS,
        subtitle: TEXT.SETUP_WIZARD_STEP_MODELS_SUBTITLE,
        canContinue: chatReady,
      },
      {
        id: 'voice',
        icon: Mic,
        title: TEXT.SETUP_WIZARD_STEP_VOICE,
        subtitle: TEXT.SETUP_WIZARD_STEP_VOICE_SUBTITLE,
        canContinue: true,
      },
      {
        id: 'safety',
        icon: ShieldCheck,
        title: TEXT.SETUP_WIZARD_STEP_SAFETY,
        subtitle: TEXT.SETUP_WIZARD_STEP_SAFETY_SUBTITLE,
        canContinue: true,
      },
      {
        id: 'extras',
        icon: Blocks,
        title: TEXT.SETUP_WIZARD_STEP_EXTRAS,
        subtitle: TEXT.SETUP_WIZARD_STEP_EXTRAS_SUBTITLE,
        canContinue: true,
      },
      {
        id: 'review',
        icon: ClipboardCheck,
        title: TEXT.SETUP_WIZARD_STEP_REVIEW,
        subtitle: TEXT.SETUP_WIZARD_STEP_REVIEW_SUBTITLE,
        hideFooter: true,
      },
    ],
    [chatReady, providerReady]
  );

  const assignTask = useCallback(
    (task: string, selection: string | null): void => {
      updateDraft((current) => ({
        ...current,
        taskOverrides: { ...current.taskOverrides, [task]: selection },
      }));
    },
    [updateDraft]
  );

  const renderStep = (ctx: WizardContext): JSX.Element => (
    <div className="space-y-4">
      <div hidden={ctx.id !== 'provider'} aria-hidden={ctx.id !== 'provider'} style={ctx.id === 'provider' ? undefined : { display: 'none' }}>
        <div className="space-y-3" data-setup-step="provider">
          {providerNames.length > 0 ? (
            <div className="space-y-1 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] bg-[var(--as-muted)] p-3">
              <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_PROVIDER_EXISTING}</h3>
              <ul className="flex flex-wrap gap-1.5">
                {providerNames.map((name) => (
                  <li key={name} className="rounded-full border border-[var(--as-border)] px-2 py-0.5 text-xs">
                    {name}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_PROVIDER_ADD_ANOTHER}</p>
            </div>
          ) : null}
          <ProviderSetupFlow
            open={true}
            embedded
            initialPreset={null}
            providers={config.providers}
            currentAssignments={config.taskAssignments}
            onSetupComplete={() => void handleProviderChanged()}
            onProviderConnected={() => {
              setProviderConnected(true);
            }}
            onOpenManualForm={(partial) => {
              if (onOpenManualProvider) {
                onOpenManualProvider(partial);
              } else {
                openDeepLink({ tab: 'api', section: 'providers' });
              }
            }}
          />
          {!providerReady && (
            <div className="space-y-1 border-t border-[var(--as-border)] pt-3">
              <button
                type="button"
                className="text-sm font-medium text-[var(--as-primary)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--as-focus-ring)]"
                onClick={() => {
                  patchDraft({ providerDeferred: true });
                  ctx.next();
                }}
              >
                {TEXT.SETUP_WIZARD_PROVIDER_LATER}
              </button>
              <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_PROVIDER_LATER_HINT}</p>
            </div>
          )}
        </div>
      </div>

      {ctx.id === 'welcome' && (
        <WelcomeStep
          config={config}
          language={draft.language}
          onLanguageChange={(language) => patchDraft({ language })}
          onboarding={onboarding}
          extrasConfigured={extrasCount}
        />
      )}

      {ctx.id === 'models' && (
        <ModelsStep
          config={config}
          draft={draft}
          onAssignTask={assignTask}
          onContinueWithoutChat={() => {
            patchDraft({ chatDeferred: true });
            ctx.next();
          }}
          onOpenAdvanced={() => openDeepLink({ tab: 'api', section: 'tasks' })}
        />
      )}

      {ctx.id === 'voice' && (
        <VoiceStep
          config={config}
          draft={draft}
          onVoiceChange={(patch) =>
            updateDraft((current) => ({ ...current, voice: { ...current.voice, ...patch } }))
          }
          onboarding={onboarding}
          onRequestPermission={(kind) => void requestPermission(kind)}
          onOpenPermissionSettings={(kind) => void openPermissionSettings(kind)}
          onOpenVoiceSettings={() => openDeepLink({ tab: 'voice' })}
          onChooseModel={() => ctx.goTo(stepIndexFor('models'))}
        />
      )}

      {ctx.id === 'safety' && (
        <SafetyStep
          config={config}
          draft={draft}
          onClassDefaultsChange={(classDefaults) => patchDraft({ classDefaults })}
          onEgressChange={(egressMode) => patchDraft({ egressMode })}
          onClipboardChange={(clipboardEnabled) => patchDraft({ clipboardEnabled })}
          onAddFolder={() => void addFolder()}
          onRemoveFolder={(root) =>
            updateDraft((current) => ({
              ...current,
              grantedRoots: current.grantedRoots.filter((entry) => entry !== root),
            }))
          }
          onboarding={onboarding}
          onRequestPermission={(kind) => void requestPermission(kind)}
          onOpenPermissionSettings={(kind) => void openPermissionSettings(kind)}
          onOpenPrivacySettings={() => openDeepLink({ tab: 'data' })}
        />
      )}

      {ctx.id === 'extras' && (
        <ExtrasStep config={config} status={extras} onOpenSettings={openDeepLink} />
      )}

      {ctx.id === 'review' && (
        <ReviewStep
          config={config}
          draft={draft as SetupDraft}
          onboarding={onboarding}
          extrasConfigured={extrasCount}
          busy={busy}
          error={finishError}
          onBack={ctx.back}
          onFinish={() => void handleFinish()}
        />
      )}
    </div>
  );

  return (
    <Wizard
      open={true}
      onOpenChange={(open) => {
        if (!open) {
          void closeWithDismiss();
        }
      }}
      title={TEXT.SETUP_WIZARD_TITLE}
      steps={steps}
      step={stepIndex}
      onStepChange={setStepIndex}
      renderStep={renderStep}
      onSkip={() => void closeWithDismiss()}
      skipLabel={TEXT.SETUP_WIZARD_SKIP}
      backLabel={TEXT.SETUP_WIZARD_BACK}
      nextLabel={TEXT.SETUP_WIZARD_NEXT}
      getStartedLabel={TEXT.SETUP_WIZARD_GET_STARTED}
      closeLabel={TEXT.SETUP_WIZARD_CLOSE}
      variant="modal"
      size="xl"
    />
  );
}

export function SetupWizardHost({
  config: configProp,
  autoOpen = false,
  onReloadConfig,
  onDeepLink,
  onFinished,
  onOpenManualProvider,
}: SetupWizardHostProps): JSX.Element | null {
  const [session, setSession] = useState<{ id: number; stepIndex: number; config: AppConfig } | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const configRef = useRef(configProp);
  configRef.current = configProp;
  const sequenceRef = useRef(0);
  const openRequestRef = useRef(0);
  const autoCheckedRef = useRef(false);

  const loadSnapshot = useCallback(async (): Promise<AppConfig | null> => {
    try {
      if (typeof window.electronAPI?.loadConfig === 'function') {
        const loaded = await window.electronAPI.loadConfig();
        if (loaded) {
          return mergeWithDefaults(loaded as Partial<AppConfig>);
        }
      }
    } catch {
      // Fall back to the supplied config.
    }
    return configRef.current ?? null;
  }, []);

  const openWizard = useCallback(
    async (step?: SetupWizardStepId): Promise<void> => {
      const request = ++openRequestRef.current;
      const snapshot = await loadSnapshot();
      if (request !== openRequestRef.current) {
        return;
      }
      if (!snapshot) {
        return;
      }
      sequenceRef.current += 1;
      setSession({ id: sequenceRef.current, stepIndex: stepIndexFor(step), config: snapshot });
    },
    [loadSnapshot]
  );

  useEffect(() => {
    installSetupOpenBridge();
    const unsubscribe = subscribeSetupOpen((payload) => {
      void openWizard(payload.step);
    });
    const unregister = registerSetupWizardLocal((step) => {
      void openWizard(step);
    });
    return () => {
      unsubscribe();
      unregister();
    };
  }, [openWizard]);

  useEffect(() => {
    if (!autoOpen || autoCheckedRef.current) {
      return undefined;
    }
    autoCheckedRef.current = true;
    if (typeof window.electronAPI?.getOnboardingStatus !== 'function') {
      return undefined;
    }
    let cancelled = false;
    void window.electronAPI
      .getOnboardingStatus()
      .then((status) => {
        if (cancelled || sessionRef.current) {
          return;
        }
        const state = status.setupWizard ?? DEFAULT_SETUP_WIZARD_STATE;
        const needsSetup =
          state.version < SETUP_WIZARD_VERSION || (!state.completedAt && !state.dismissedAt);
        if (needsSetup) {
          void openWizard('welcome');
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [autoOpen, openWizard]);

  if (!session) {
    return null;
  }

  const sessionId = session.id;
  return (
    <WizardSession
      key={sessionId}
      initialStepIndex={session.stepIndex}
      initialConfig={session.config}
      onConfigChanged={async () => {
        const next = await loadSnapshot();
        if (next) {
          setSession((current) =>
            current && current.id === sessionId ? { ...current, config: next } : current
          );
        }
        return next;
      }}
      onReloadConfig={onReloadConfig}
      onDeepLink={onDeepLink}
      onOpenManualProvider={onOpenManualProvider}
      onClose={(outcome) => {
        setSession((current) => (current && current.id === sessionId ? null : current));
        onFinished?.(outcome);
      }}
    />
  );
}
