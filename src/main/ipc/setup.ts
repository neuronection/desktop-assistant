import type { AppConfig } from '@shared/config/AppConfig';
import { SETUP_WIZARD_VERSION, isSetupWizardStepId, type SetupWizardStepId } from '@shared/onboarding';
import { IPC } from '@shared/ipc/registry';
import { register } from './register';
import { applyConfigPatch, type ConfigIpcDeps } from './config';

export type SetupIpcDeps = ConfigIpcDeps;

export function registerSetupIpc(deps: SetupIpcDeps): void {
  const { configService, windowManager } = deps;

  register(IPC['setup:request-open'], async (_event, step?: SetupWizardStepId) => {
    await windowManager.openSetupWizard(isSetupWizardStepId(step) ? step : undefined);
    return true;
  });

  register(IPC['setup:dismiss'], async () => {
    const current = configService.getConfig();
    const existing = current.onboarding.setupWizard;
    const onboarding = {
      ...current.onboarding,
      setupWizard: {
        completedAt: existing?.completedAt ?? null,
        dismissedAt: new Date().toISOString(),
        version: SETUP_WIZARD_VERSION,
      },
    };
    try {
      await applyConfigPatch(deps, { onboarding }, { preserveOnboarding: false });
      return true;
    } catch (error) {
      console.error('Failed to dismiss setup wizard:', error);
      throw error;
    }
  });

  register(IPC['setup:complete'], async (_event, patch?: Partial<AppConfig>) => {
    const current = configService.getConfig();
    const incoming = patch && typeof patch === 'object' ? patch : {};
    const onboarding = {
      ...current.onboarding,
      setupWizard: {
        completedAt: new Date().toISOString(),
        dismissedAt: null,
        version: SETUP_WIZARD_VERSION,
      },
    };
    try {
      await applyConfigPatch(deps, { ...incoming, onboarding }, { preserveOnboarding: false, allowSetupTools: true });
      return true;
    } catch (error) {
      console.error('Failed to complete setup wizard:', error);
      throw error;
    }
  });
}
