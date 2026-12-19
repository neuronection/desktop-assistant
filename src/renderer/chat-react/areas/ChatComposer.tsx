import type { JSX, ReactNode } from 'react';
import { Composer } from '../Composer';
import { PersonaSwitchStrip } from '../PersonaSwitchStrip';
import { useWindowSelection } from '../useWindowSelection';
import type { ClipboardOffer } from '../useClipboardOffer';
import type { ChatSessionController } from '../useChatSession';

export interface ChatComposerProps {
  session: ChatSessionController;
  onSubmit: () => void;
  toolbarEnd: ReactNode;
  placeholder?: string;
  onAttachMenuOpenChange?: (open: boolean) => void;
  clipboardOffer?: ClipboardOffer | null;
  onInsertClipboard?: (text: string) => void;
}

export function ChatComposer({
  session,
  onSubmit,
  toolbarEnd,
  placeholder,
  onAttachMenuOpenChange,
  clipboardOffer,
  onInsertClipboard,
}: ChatComposerProps): JSX.Element {
  const selection = useWindowSelection(true);
  const speakSelection = (text: string): void => {
    window.getSelection()?.removeAllRanges();
    void session.speakText(text);
  };

  return (
    <Composer
      value={session.input}
      onValueChange={session.setInput}
      onSubmit={onSubmit}
      sending={session.sending}
      onStop={session.sending ? () => void window.electronAPI.cancelTurn() : undefined}
      attachments={session.attachments}
      onRemoveAttachment={(index) => session.setAttachments((prev) => prev.filter((_, i) => i !== index))}
      onAttachFiles={(files) => void session.handleFiles(files)}
      onCaptureChoice={(choice) => void session.captureChoice(choice)}
      onOpenAttachment={(index) => void session.openAttachment(index)}
      onCopyImage={(index) => void session.copyAttachmentImage(index)}
      onReadText={(index) => void session.readAttachmentText(index)}
      captureText={
        session.captureText
          ? {
              state: session.captureText,
              busy: session.captureTextBusy,
              onAction: (action, text) => void session.runCaptureTextAction(action, text),
              onClose: session.dismissCaptureText,
            }
          : null
      }
      onToggleRecording={() => void session.toggleRecording()}
      onCancelRecording={session.cancelRecording}
      onClearInterim={session.clearInterim}
      voiceState={session.voiceState}
      voiceLevel={session.voiceLevel}
      voiceInterim={session.voiceInterim}
      voiceAvailable={session.voiceAvailable}
      speechState={session.speechState}
      speechProgress={session.speechProgress}
      onPauseSpeaking={session.toggleSpeechPause}
      onAttachMenuOpenChange={onAttachMenuOpenChange}
      onStopSpeaking={session.stopSpeaking}
      liveActive={session.liveActive}
      liveState={session.liveSnapshot?.state}
      liveFullDuplex={session.liveFullDuplex}
      liveIgnoredHint={session.liveIgnoredHint}
      voiceInterimSent={session.voiceInterimSent}
      onToggleLive={() => (session.liveActive ? session.stopLive() : void session.startLive())}
      onToggleDuplex={() => session.setLiveFullDuplex(!session.liveFullDuplex)}
      onInsertSelection={session.insertSelection ?? undefined}
      selection={selection}
      onSpeakSelection={speakSelection}
      clipboardOffer={clipboardOffer}
      onInsertClipboard={onInsertClipboard}
      suggestions={
        session.personaEnabled ? (
          <PersonaSwitchStrip
            pendingName={session.personaPending?.name ?? null}
            sending={session.sending}
            onStopAndSwitch={() => void session.stopAndSwitchPersona()}
            notice={session.personaBlockedReason ?? session.personaNotice}
            onDismissNotice={session.personaBlockedReason ? undefined : session.dismissPersonaNotice}
          />
        ) : undefined
      }
      textareaRef={session.composerRef}
      placeholder={placeholder}
      toolbarEnd={toolbarEnd}
    />
  );
}
