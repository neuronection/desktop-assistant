import type { JSX } from 'react';
import { Badge } from '@neuronection/assistant-ui/badge';
import type { TurnPersonaAttribution } from '@shared/schema/turnMetadata';
import { TEXT, interpolate } from '@shared/constants/text';
import { PersonaSwitcherControl, type PersonaSwitcherControlProps } from './PersonaSwitcher';

export interface PersonaHeaderIdentityProps extends PersonaSwitcherControlProps {
  /** Keeps the trigger readable beside the conversation title at 320 px. */
  className?: string;
}

/**
 * The conversation header's persona identity. `ChatPanel.title` keeps the
 * conversation/product identity; this sits beside it and is the only trigger.
 */
export function PersonaHeaderIdentity(props: PersonaHeaderIdentityProps): JSX.Element {
  return (
    <div data-as="persona-header-identity" className="min-w-0 shrink-0">
      <PersonaSwitcherControl
        {...props}
        className={['min-w-0', props.className].filter(Boolean).join(' ')}
      />
    </div>
  );
}

export interface PersonaTurnChipProps {
  attribution?: TurnPersonaAttribution | null;
  /** The conversation's current persona; a chip only shows when it differs. */
  currentId: string | null;
  className?: string;
}

/**
 * Attribution chip for a historical turn. The name is authored data, so it is
 * rendered as text inside `<bdi>` and never passed through `t()`.
 */
export function PersonaTurnChip({ attribution, currentId, className }: PersonaTurnChipProps): JSX.Element | null {
  if (!attribution || attribution.personaId === currentId) {
    return null;
  }
  return (
    <Badge
      variant="outline"
      className={['text-[10px] font-normal', className].filter(Boolean).join(' ')}
      data-as="persona-turn-chip"
      aria-label={interpolate(TEXT.PERSONA_TURN_CHIP, { name: attribution.personaName })}
    >
      <bdi>{attribution.personaName}</bdi>
    </Badge>
  );
}
