import type { JSX } from 'react';
import { DesktopContextBar } from '../desktop/DesktopContextBar';
import { PersonaHeaderIdentity } from '../PersonaHeaderIdentity';
import type { ChatSessionController } from '../useChatSession';

export interface WorkspaceContextBarProps {
  variant: 'expanded' | 'desktop';
  session: ChatSessionController;
  activeModel: string | null;
  activeModelLabel: string | null;
  staleModel: boolean;
  pickerProviders: ReturnType<typeof import('../modelOptions').buildPickerProviders>;
  hasProvider: boolean;
  onOpenSetup: () => void;
  onManagePersona: () => void;
}

export function WorkspaceContextBar({
  variant,
  session,
  activeModel,
  activeModelLabel,
  staleModel,
  pickerProviders,
  hasProvider,
  onOpenSetup,
  onManagePersona,
}: WorkspaceContextBarProps): JSX.Element {
  return (
    <DesktopContextBar
      modelProviders={pickerProviders}
      activeModel={activeModel}
      activeModelLabel={activeModelLabel}
      hasProvider={hasProvider}
      staleModel={staleModel}
      onModelChange={(modelId) => void session.setConversationModel(modelId)}
      onOpenSetup={onOpenSetup}
      personaControl={
        session.personaEnabled ? (
          <PersonaHeaderIdentity
            personas={session.personaRows}
            currentId={session.personaCurrentId}
            pendingId={session.personaPendingId}
            loading={session.personaLoading}
            error={session.personaError}
            onSelect={session.switchPersona}
            onSetDefault={(persona) => void session.setPersonaDefault(persona)}
            onManage={onManagePersona}
            onRetry={session.retryPersonas}
            size={variant === 'desktop' ? 'md' : 'sm'}
            className="da-context-persona"
          />
        ) : undefined
      }
      speak={session.manager.getActiveConversation()?.metadata?.speakReplies}
      onSpeakChange={(speak) => void session.setConversationSpeak(speak)}
    />
  );
}
