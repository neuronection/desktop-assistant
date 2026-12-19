import type { JSX } from 'react';
import { Modal, ModalContent, ModalHeader, ModalTitle, ModalBody } from '@neuronection/assistant-ui/modal';
import { AnyPresetKey } from '@shared/ai/providerPresets';
import { LLMProvider, type SetupProviderResult, type TaskAssignmentMap } from '@shared/types';
import { TEXT } from '@shared/constants/text';
import { ProviderSetupFlow } from '@renderer/shared/setup/providerSetup/ProviderSetupFlow';
import { SetupFirstRunCard, setupErrorText, setupModelLabel } from '@renderer/shared/setup/providerSetup/helpers';

export { SetupFirstRunCard, setupErrorText, setupModelLabel };
export type { SetupFirstRunCardProps } from '@renderer/shared/setup/providerSetup/helpers';

export interface SetupWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSetupComplete: () => void;
  onOpenManualForm: (partial: Partial<LLMProvider>) => void;
  /** Finish: close and open the task-assignment section. */
  onContinueToTasks?: () => void;
  /** Finish: open the models section (the model ask found none). */
  onOpenModels?: () => void;
  initialPreset?: AnyPresetKey | null;
  /** Live task assignments (threaded from ApiTab's config) — powers the
   * review rows' honest "now:" context like career's re-setup dialog. */
  currentAssignments?: TaskAssignmentMap | null;
  providers?: LLMProvider[];
}

export function SetupWizard({ open, onOpenChange, onSetupComplete, onOpenManualForm, onContinueToTasks, onOpenModels, initialPreset = null, currentAssignments = null, providers = [] }: SetupWizardProps): JSX.Element {
  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent size="lg">
        <ModalHeader>
          <ModalTitle>{TEXT.SETUP_CARD_TITLE}</ModalTitle>
        </ModalHeader>
        <ModalBody className="space-y-3">
          {open && (
            <ProviderSetupFlow
              open={open}
              initialPreset={initialPreset}
              onSetupComplete={onSetupComplete}
              onOpenManualForm={onOpenManualForm}
              onContinueToTasks={onContinueToTasks}
              onOpenModels={onOpenModels}
              onDone={() => onOpenChange(false)}
              currentAssignments={currentAssignments}
              providers={providers}
            />
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
