import type { SetupWizardStepId } from '@shared/onboarding';

export interface SetupOpenPayload {
  step?: SetupWizardStepId;
}

let bridgeInstalled = false;
let buffered: SetupOpenPayload | null = null;
const listeners = new Set<(payload: SetupOpenPayload) => void>();
let localHandler: ((step?: SetupWizardStepId) => void) | null = null;

export function installSetupOpenBridge(): void {
  if (bridgeInstalled || typeof window === 'undefined') {
    return;
  }
  bridgeInstalled = true;
  window.electronAPI?.onSetupOpen?.((payload) => {
    const normalized: SetupOpenPayload =
      payload && typeof payload === 'object' && 'step' in payload && payload.step
        ? { step: payload.step }
        : {};
    if (listeners.size === 0) {
      buffered = normalized;
      return;
    }
    for (const listener of listeners) {
      listener(normalized);
    }
  });
}

export function subscribeSetupOpen(listener: (payload: SetupOpenPayload) => void): () => void {
  installSetupOpenBridge();
  listeners.add(listener);
  if (buffered) {
    const pending = buffered;
    buffered = null;
    listener(pending);
  }
  return () => {
    listeners.delete(listener);
  };
}

export function registerSetupWizardLocal(handler: (step?: SetupWizardStepId) => void): () => void {
  localHandler = handler;
  return () => {
    if (localHandler === handler) {
      localHandler = null;
    }
  };
}

export function openSetupWizardLocal(step?: SetupWizardStepId): void {
  localHandler?.(step);
}
