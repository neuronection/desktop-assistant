import type { JSX } from 'react';
import { ChatWelcome } from '@neuronection/assistant-ui/chat-welcome';
import { ChatSuggestionCard } from '@neuronection/assistant-ui/chat-suggestion-card';
import { Button } from '@neuronection/assistant-ui/button';
import { DesktopMark } from '@neuronection/assistant-ui/logo';
import { Globe, Languages, MessageSquare, MonitorUp } from 'lucide-react';
import { TEXT } from '@shared/constants/text';

export interface DesktopWelcomeProps {
  subtitle: string;
  hasProvider: boolean;
  onOpenSetup: () => void;
}

export function DesktopWelcome({ subtitle, hasProvider, onOpenSetup }: DesktopWelcomeProps): JSX.Element {
  return (
    <div className="da-desktop-welcome flex w-full flex-col items-center gap-4">
      <ChatWelcome
        variant="page"
        icon={<DesktopMark className="h-6 w-6" aria-hidden />}
        title={TEXT.DESKTOP_WELCOME_TITLE}
        subtitle={subtitle}
      />
      {hasProvider ? (
        <Button type="button" variant="outline" size="sm" onClick={onOpenSetup}>
          {TEXT.DESKTOP_RUN_SETUP_GUIDE}
        </Button>
      ) : (
        <Button type="button" size="sm" onClick={onOpenSetup}>
          {TEXT.DESKTOP_SETUP_CTA}
        </Button>
      )}
    </div>
  );
}

export interface DesktopSuggestionsProps {
  onSuggestion: (prefix?: string) => void;
}

export function DesktopSuggestions({ onSuggestion }: DesktopSuggestionsProps): JSX.Element {
  return (
    <div
      className="da-desktop-suggestions"
      role="group"
      aria-label={TEXT.DESKTOP_SUGGESTIONS_LABEL}
    >
      <ChatSuggestionCard
        type="button"
        icon={MessageSquare}
        hint={TEXT.DESKTOP_SUGGESTION_ASK_HINT}
        onClick={() => onSuggestion()}
      >
        {TEXT.DESKTOP_SUGGESTION_ASK}
      </ChatSuggestionCard>
      <ChatSuggestionCard
        type="button"
        icon={MonitorUp}
        hint={TEXT.DESKTOP_SUGGESTION_CAPTURE_HINT}
        onClick={() => onSuggestion('/screenshot ')}
      >
        {TEXT.DESKTOP_SUGGESTION_CAPTURE}
      </ChatSuggestionCard>
      <ChatSuggestionCard
        type="button"
        icon={Globe}
        hint={TEXT.DESKTOP_SUGGESTION_WEB_HINT}
        onClick={() => onSuggestion('/web ')}
      >
        {TEXT.DESKTOP_SUGGESTION_WEB}
      </ChatSuggestionCard>
      <ChatSuggestionCard
        type="button"
        icon={Languages}
        hint={TEXT.DESKTOP_SUGGESTION_TRANSLATE_HINT}
        onClick={() => onSuggestion('/tr ')}
      >
        {TEXT.DESKTOP_SUGGESTION_TRANSLATE}
      </ChatSuggestionCard>
    </div>
  );
}
