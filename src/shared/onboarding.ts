export type OnboardingPermissionKind = 'microphone' | 'screen' | 'accessibility';
export type OnboardingPermissionStatus = 'granted' | 'denied' | 'restricted' | 'unknown' | 'not-applicable';

export interface OnboardingPermission {
  kind: OnboardingPermissionKind;
  status: OnboardingPermissionStatus;
}

export const SETUP_WIZARD_VERSION = 1;

export const SETUP_WIZARD_STEP_IDS = [
  'welcome',
  'provider',
  'models',
  'voice',
  'safety',
  'extras',
  'review',
] as const;

export type SetupWizardStepId = (typeof SETUP_WIZARD_STEP_IDS)[number];

export interface SetupWizardState {
  completedAt: string | null;
  dismissedAt: string | null;
  version: number;
}

export const DEFAULT_SETUP_WIZARD_STATE: SetupWizardState = {
  completedAt: null,
  dismissedAt: null,
  version: SETUP_WIZARD_VERSION,
};

export function isSetupWizardStepId(value: unknown): value is SetupWizardStepId {
  return typeof value === 'string' && (SETUP_WIZARD_STEP_IDS as readonly string[]).includes(value);
}

export interface OnboardingStatus {
  platform: NodeJS.Platform;
  hotkey: string;
  permissions: OnboardingPermission[];
  clipboardEnabled: boolean;
  providerConfigured: boolean;
  completed: boolean;
  setupWizard?: SetupWizardState;
}

export interface OnboardingSettings {
  completed: boolean;
  completedAt: string | null;
  setupWizard?: SetupWizardState;
}
