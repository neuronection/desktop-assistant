import type { JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { X } from 'lucide-react';
import { AppConfig } from '@shared/config/AppConfig';
import type { EgressMode } from '@shared/egress';
import type { ToolClassDefaults } from '@shared/turns';
import type { OnboardingPermissionKind, OnboardingStatus } from '@shared/onboarding';
import { TEXT } from '@shared/constants/text';
import { TOOL_PRESET_DEFAULTS, presetFromDefaults, type SetupDraft, type ToolPresetId } from '../useSetupWizardState';

function permissionLabel(kind: OnboardingPermissionKind): string {
  switch (kind) {
    case 'microphone':
      return TEXT.ONBOARDING_PERMISSION_MICROPHONE;
    case 'screen':
      return TEXT.ONBOARDING_PERMISSION_SCREEN;
    default:
      return TEXT.ONBOARDING_PERMISSION_ACCESSIBILITY;
  }
}

function permissionStatusLabel(status: string): string {
  switch (status) {
    case 'granted':
      return TEXT.ONBOARDING_PERMISSION_GRANTED;
    case 'denied':
      return TEXT.ONBOARDING_PERMISSION_DENIED;
    case 'restricted':
      return TEXT.ONBOARDING_PERMISSION_RESTRICTED;
    case 'not-applicable':
      return TEXT.ONBOARDING_PERMISSION_NA;
    default:
      return TEXT.ONBOARDING_PERMISSION_UNKNOWN;
  }
}

function presetCards(): { id: ToolPresetId; label: string; hint: string }[] {
  return [
    { id: 'cautious', label: TEXT.TOOLS_PRESET_CAUTIOUS, hint: TEXT.TOOLS_PRESET_CAUTIOUS_HINT },
    { id: 'trusted', label: TEXT.TOOLS_PRESET_TRUSTED, hint: TEXT.TOOLS_PRESET_TRUSTED_HINT },
    { id: 'manual', label: TEXT.TOOLS_PRESET_MANUAL, hint: TEXT.TOOLS_PRESET_MANUAL_HINT },
  ];
}

function egressOptions(): { value: EgressMode; label: string }[] {
  return [
    { value: 'off', label: TEXT.EGRESS_MODE_OFF },
    { value: 'local-network', label: TEXT.EGRESS_MODE_LOCAL },
    { value: 'strict-local', label: TEXT.EGRESS_MODE_STRICT },
  ];
}

export interface SafetyStepProps {
  config: AppConfig;
  draft: SetupDraft;
  onClassDefaultsChange: (defaults: ToolClassDefaults) => void;
  onEgressChange: (mode: EgressMode) => void;
  onClipboardChange: (enabled: boolean) => void;
  onAddFolder: () => void;
  onRemoveFolder: (root: string) => void;
  onboarding: OnboardingStatus | null;
  onRequestPermission: (kind: OnboardingPermissionKind) => void;
  onOpenPermissionSettings: (kind: OnboardingPermissionKind) => void;
  onOpenPrivacySettings: () => void;
}

export function SafetyStep({
  draft,
  onClassDefaultsChange,
  onEgressChange,
  onClipboardChange,
  onAddFolder,
  onRemoveFolder,
  onboarding,
  onRequestPermission,
  onOpenPermissionSettings,
  onOpenPrivacySettings,
}: SafetyStepProps): JSX.Element {
  const activePreset = presetFromDefaults(draft.classDefaults);
  const permissions = onboarding?.permissions ?? [];
  return (
    <div className="space-y-4" data-setup-step="safety">
      <section className="space-y-2">
        <div>
          <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_SAFETY_TITLE}</h3>
          <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_SAFETY_HINT}</p>
        </div>
        <div role="radiogroup" aria-label={TEXT.SETUP_WIZARD_SAFETY_TITLE} className="space-y-2">
          {presetCards().map((card) => {
            const selected = activePreset === card.id;
            return (
              <label
                key={card.id}
                className={`flex cursor-pointer items-start gap-2 rounded-[var(--as-radius-lg)] border p-3 text-sm ${
                  selected ? 'border-[var(--as-primary)] bg-[var(--as-muted)]' : 'border-[var(--as-border)]'
                }`}
              >
                <input
                  type="radio"
                  name="setup-wizard-tool-preset"
                  value={card.id}
                  checked={selected}
                  onChange={() => onClassDefaultsChange(TOOL_PRESET_DEFAULTS[card.id])}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block font-medium">{card.label}</span>
                  <span className="block text-xs text-[var(--as-muted-fg)]">{card.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
        {activePreset === 'trusted' && (
          <p role="status" className="rounded-[var(--as-radius)] border border-[var(--as-warning)] bg-[var(--as-muted)] px-2.5 py-2 text-xs">
            {TEXT.SETUP_WIZARD_SAFETY_TRUSTED_WARN}
          </p>
        )}
      </section>

      <section className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
        <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_PERMISSIONS_TITLE}</h3>
        {permissions.length === 0 ? (
          <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.ONBOARDING_NO_PERMISSIONS}</p>
        ) : (
          <ul className="space-y-1.5">
            {permissions
              .filter((permission) => permission.status !== 'not-applicable')
              .map((permission) => (
                <li key={permission.kind} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{permissionLabel(permission.kind)}</span>
                  <span className="flex items-center gap-1.5">
                    <span className={permission.status === 'granted' ? 'text-[var(--as-success)]' : 'text-[var(--as-muted-fg)]'}>
                      {permissionStatusLabel(permission.status)}
                    </span>
                    {permission.status !== 'granted' && (
                      <>
                        {permission.status === 'unknown' && (
                          <Button type="button" variant="outline" size="sm" onClick={() => onRequestPermission(permission.kind)}>
                            {TEXT.ONBOARDING_REQUEST}
                          </Button>
                        )}
                        <Button type="button" variant="ghost" size="sm" onClick={() => onOpenPermissionSettings(permission.kind)}>
                          {TEXT.ONBOARDING_OPEN_SETTINGS}
                        </Button>
                      </>
                    )}
                  </span>
                </li>
              ))}
          </ul>
        )}
      </section>

      <div className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
        <label htmlFor="setup-wizard-egress" className="block text-sm font-semibold">
          {TEXT.SETUP_WIZARD_EGRESS_TITLE}
        </label>
        <select
          id="setup-wizard-egress"
          className="w-full rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)] px-3 py-2 text-sm"
          value={draft.egressMode}
          onChange={(event) => onEgressChange(event.target.value as EgressMode)}
        >
          {egressOptions().map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_EGRESS_HINT}</p>
      </div>

      <section className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={draft.clipboardEnabled}
            onChange={(event) => onClipboardChange(event.target.checked)}
          />
          <span>
            <span className="block font-medium">{TEXT.SETUP_WIZARD_CLIPBOARD_LABEL}</span>
            <span className="block text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_CLIPBOARD_HINT}</span>
          </span>
        </label>
      </section>

      <section className="space-y-2 rounded-[var(--as-radius-lg)] border border-[var(--as-border)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">{TEXT.SETUP_WIZARD_FOLDERS_TITLE}</h3>
            <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_FOLDERS_HINT}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onAddFolder}>
            {TEXT.SETUP_WIZARD_FOLDERS_ADD}
          </Button>
        </div>
        {draft.grantedRoots.length === 0 ? (
          <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.SETUP_WIZARD_FOLDERS_EMPTY}</p>
        ) : (
          <ul className="space-y-1">
            {draft.grantedRoots.map((root) => (
              <li key={root} className="flex items-center justify-between gap-2 rounded-[var(--as-radius)] border border-[var(--as-border)] px-2 py-1 text-xs">
                <span className="min-w-0 flex-1 truncate font-mono">{root}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  aria-label={TEXT.SETUP_WIZARD_FOLDERS_REMOVE.replace('{path}', root)}
                  title={TEXT.SETUP_WIZARD_FOLDERS_REMOVE.replace('{path}', root)}
                  onClick={() => onRemoveFolder(root)}
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" onClick={onOpenPrivacySettings}>
          {TEXT.SETUP_WIZARD_PRIVACY_LINK}
        </Button>
      </div>
    </div>
  );
}
