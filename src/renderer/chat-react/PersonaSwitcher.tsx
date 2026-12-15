import type { JSX, RefObject } from 'react';
import {
  PersonaPickerScreen,
  PersonaSwitcher,
  type PersonaAccent,
  type PersonaItem,
  type PersonaScope,
  type PersonaSwitcherLabels,
} from '@neuronection/assistant-ui/persona-switcher';
import {
  Modal,
  ModalContent,
  ModalDescription,
  ModalTitle,
} from '@neuronection/assistant-ui/modal';
import {
  BookOpen,
  Briefcase,
  Compass,
  Focus,
  GraduationCap,
  HeartPulse,
  MessageCircle,
  Search,
  Sparkles,
  WandSparkles,
} from 'lucide-react';
import { findLanguage } from '@shared/languages';
import { PERSONA_ICON_TOKENS } from '@shared/personas';
import type { PersonaView } from '@shared/types';
import { TEXT, interpolate } from '@shared/constants/text';

export const PERSONA_ICON_COMPONENTS = {
  sparkles: Sparkles,
  compass: Compass,
  briefcase: Briefcase,
  'graduation-cap': GraduationCap,
  'heart-pulse': HeartPulse,
  search: Search,
  focus: Focus,
  'book-open': BookOpen,
  'message-circle': MessageCircle,
  wand: WandSparkles,
} satisfies Record<(typeof PERSONA_ICON_TOKENS)[number], unknown>;

const ACCENTS: ReadonlySet<string> = new Set(['primary', 'ai', 'success', 'warning', 'neutral']);

/** Map the local-persona scope to the shared switcher vocabulary. */
export function toSwitcherScope(scope: PersonaView['scope']): PersonaScope {
  return scope === 'built-in' ? 'builtin' : 'user';
}

/** Project the prompt-free list row onto the presentational switcher item. */
export function toPersonaItem(persona: PersonaView): PersonaItem {
  const language =
    persona.responseLanguage && persona.responseLanguage !== 'auto'
      ? findLanguage(persona.responseLanguage)
      : null;
  return {
    id: persona.id,
    name: persona.name,
    description: persona.description || undefined,
    scope: toSwitcherScope(persona.scope),
    icon: PERSONA_ICON_COMPONENTS[persona.icon as keyof typeof PERSONA_ICON_COMPONENTS] ?? Sparkles,
    accent: ACCENTS.has(persona.accent) ? (persona.accent as PersonaAccent) : 'neutral',
    avatarUrl: persona.avatar?.dataUrl,
    tags: persona.tags,
    isDefault: persona.isDefault,
    copyable: persona.copyable,
    archived: persona.status === 'archived',
    unavailable: persona.status !== 'published',
    unavailableReason:
      persona.status !== 'published' && persona.status !== 'archived'
        ? TEXT.PERSONA_UNAVAILABLE_BADGE
        : undefined,
    rowLocked: persona.scope === 'built-in',
    replyLanguage: language
      ? language.nativeName || language.name
      : persona.responseLanguage && persona.responseLanguage !== 'auto'
        ? persona.responseLanguage
        : undefined,
  };
}

/**
 * Every string the shared switcher can render. Persona names/descriptions are
 * data and are interpolated verbatim; only chrome is translated.
 */
export function personaSwitcherLabels(): Partial<PersonaSwitcherLabels> {
  const scopeLabel = (scope: PersonaScope): string =>
    scope === 'builtin' ? TEXT.PERSONA_SCOPE_BUILTIN : TEXT.PERSONA_SCOPE_USER;
  return {
    trigger: (name) => interpolate(TEXT.PERSONA_TRIGGER_NAME, { name }),
    pendingTrigger: (name) => interpolate(TEXT.PERSONA_PENDING_TRIGGER, { name }),
    triggerEmpty: TEXT.PERSONA_TRIGGER_EMPTY,
    pendingNote: (name) => interpolate(TEXT.PERSONA_PENDING_NOTE, { name }),
    panelTitle: TEXT.PERSONA_PANEL_TITLE,
    panelDescription: TEXT.PERSONA_PANEL_DESCRIPTION,
    searchLabel: TEXT.PERSONA_SEARCH_LABEL,
    searchPlaceholder: TEXT.PERSONA_SEARCH_PLACEHOLDER,
    empty: TEXT.PERSONA_EMPTY,
    emptyQuery: (query) => interpolate(TEXT.PERSONA_EMPTY_QUERY, { query }),
    clearSearch: TEXT.PERSONA_CLEAR_SEARCH,
    loading: TEXT.PERSONA_LOADING,
    retry: TEXT.PERSONA_RETRY,
    currentBadge: TEXT.PERSONA_CURRENT_BADGE,
    defaultBadge: TEXT.PERSONA_DEFAULT_BADGE,
    pendingBadge: TEXT.PERSONA_PENDING_BADGE,
    archivedBadge: TEXT.PERSONA_ARCHIVED_BADGE,
    unavailableBadge: TEXT.PERSONA_UNAVAILABLE_BADGE,
    managedByOrg: TEXT.PERSONA_MANAGED_BY_ORG,
    rowLocked: TEXT.PERSONA_READ_ONLY,
    makeDefault: (name) => interpolate(TEXT.PERSONA_MAKE_DEFAULT, { name }),
    duplicate: (name) => interpolate(TEXT.PERSONA_DUPLICATE, { name }),
    manage: TEXT.PERSONA_MANAGE,
    create: TEXT.PERSONA_CREATE,
    back: TEXT.PERSONA_BACK,
    replyLanguage: (language) => interpolate(TEXT.PERSONA_REPLY_LANGUAGE, { language }),
    scopeLabel,
    rowLabel: (name, scope) => interpolate(TEXT.PERSONA_ROW_LABEL, { name, scope }),
    searchToNarrow: TEXT.PERSONA_SEARCH_TO_NARROW,
    filterByTags: TEXT.PERSONA_LIST_FILTER_TAGS,
    clearFilters: TEXT.PERSONA_LIST_CLEAR_FILTERS,
    noMatchForTags: (tags) => interpolate(TEXT.PERSONA_NO_MATCH_FOR_TAGS, { tags: tags.join(', ') }),
    tagChipLabel: (tag) => tag.label,
    removeTag: (tag) => interpolate(TEXT.PERSONA_LIST_REMOVE_TAG, { label: tag.label }),
    tagsCount: (count) =>
      count === 1 ? TEXT.PERSONA_LIST_TAG_COUNT_ONE : interpolate(TEXT.PERSONA_LIST_TAG_COUNT, { count }),
    showAllTags: (count) => interpolate(TEXT.PERSONA_LIST_SHOW_ALL_TAGS, { count }),
    showFewerTags: TEXT.PERSONA_LIST_SHOW_FEWER_TAGS,
  };
}

export interface PersonaSwitcherControlProps {
  personas: PersonaView[];
  currentId: string | null;
  pendingId?: string | null;
  loading?: boolean;
  error?: string | null;
  onSelect: (persona: PersonaView) => void;
  onSetDefault?: (persona: PersonaView) => void;
  onManage?: () => void;
  onCreate?: () => void;
  onDuplicate?: (persona: PersonaView) => void;
  onRetry?: () => void;
  variant?: 'popover' | 'inline';
  size?: 'sm' | 'md';
  disabled?: boolean;
  disabledReason?: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
  enableTagFilter?: boolean;
  tagFilterMode?: 'any' | 'all';
  selectedTags?: string[];
  onSelectedTagsChange?: (labels: string[]) => void;
  className?: string;
}

/**
 * App adapter over the shared `persona-switcher`. The library owns the popover,
 * focus trap, search and keyboard navigation; this adapter only translates
 * local `PersonaView` rows and intercepts the selected row id.
 */
export function PersonaSwitcherControl(props: PersonaSwitcherControlProps): JSX.Element {
  const items = props.personas.map(toPersonaItem);
  const byId = new Map(props.personas.map((persona) => [persona.id, persona]));
  const pick = (item: PersonaItem): void => {
    const persona = byId.get(item.id);
    if (persona) {
      props.onSelect(persona);
    }
  };
  return (
    <PersonaSwitcher
      personas={items}
      currentId={props.currentId}
      pendingId={props.pendingId ?? null}
      onSelect={pick}
      onSetDefault={
        props.onSetDefault
          ? (item) => {
              const persona = byId.get(item.id);
              if (persona) {
                props.onSetDefault?.(persona);
              }
            }
          : undefined
      }
      onDuplicate={
        props.onDuplicate
          ? (item) => {
              const persona = byId.get(item.id);
              if (persona) {
                props.onDuplicate?.(persona);
              }
            }
          : undefined
      }
      onManage={props.onManage}
      onCreate={props.onCreate}
      loading={props.loading}
      error={props.error}
      onRetry={props.onRetry}
      variant={props.variant}
      size={props.size}
      disabled={props.disabled}
      disabledReason={props.disabledReason}
      returnFocusRef={props.returnFocusRef}
      enableTagFilter={props.enableTagFilter ?? true}
      tagFilterMode={props.tagFilterMode}
      selectedTags={props.selectedTags}
      onSelectedTagsChange={props.onSelectedTagsChange}
      labels={personaSwitcherLabels()}
      className={props.className}
    />
  );
}

export interface PersonaPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  personas: PersonaView[];
  currentId: string | null;
  pendingId?: string | null;
  loading?: boolean;
  error?: string | null;
  onSelect: (persona: PersonaView) => void;
  onSetDefault?: (persona: PersonaView) => void;
  onManage?: () => void;
  onCreate?: () => void;
  onDuplicate?: (persona: PersonaView) => void;
  onRetry?: () => void;
  enableTagFilter?: boolean;
  tagFilterMode?: 'any' | 'all';
  selectedTags?: string[];
  onSelectedTagsChange?: (labels: string[]) => void;
}

/**
 * Controlled picker used by `/persona` and Inspector → Change in the full
 * windows. It is the same `PersonaPickerScreen` the header popover renders,
 * inside a focus-trapped modal dialog.
 */
export function PersonaPickerDialog(props: PersonaPickerDialogProps): JSX.Element {
  const labels = personaSwitcherLabels();
  const items = props.personas.map(toPersonaItem);
  const byId = new Map(props.personas.map((persona) => [persona.id, persona]));
  const pick = (item: PersonaItem): void => {
    const persona = byId.get(item.id);
    if (persona) {
      props.onSelect(persona);
    }
    props.onOpenChange(false);
  };
  return (
    <Modal open={props.open} onOpenChange={props.onOpenChange}>
      <ModalContent size="sm" padding="none" closeLabel={TEXT.CLOSE_BUTTON} className="w-[min(22.5rem,calc(100vw-2rem))]">
        <ModalTitle className="sr-only">{TEXT.PERSONA_PANEL_TITLE}</ModalTitle>
        <ModalDescription className="sr-only">{TEXT.PERSONA_PANEL_DESCRIPTION}</ModalDescription>
        <PersonaPickerScreen
          personas={items}
          currentId={props.currentId}
          pendingId={props.pendingId ?? null}
          onSelect={pick}
          onSetDefault={
            props.onSetDefault
              ? (item) => {
                  const persona = byId.get(item.id);
                  if (persona) {
                    props.onSetDefault?.(persona);
                  }
                }
              : undefined
          }
          onDuplicate={
            props.onDuplicate
              ? (item) => {
                  const persona = byId.get(item.id);
                  if (persona) {
                    props.onDuplicate?.(persona);
                  }
                }
              : undefined
          }
          onManage={props.onManage}
          onCreate={props.onCreate}
          loading={props.loading}
          error={props.error}
          onRetry={props.onRetry}
          onClose={() => props.onOpenChange(false)}
          enableTagFilter={props.enableTagFilter ?? true}
          tagFilterMode={props.tagFilterMode}
          selectedTags={props.selectedTags}
          onSelectedTagsChange={props.onSelectedTagsChange}
          labels={labels}
          className="max-h-[min(70vh,520px)] rounded-none border-0 shadow-none"
        />
      </ModalContent>
    </Modal>
  );
}

export interface PersonaPickerPanelProps {
  personas: PersonaView[];
  currentId: string | null;
  pendingId?: string | null;
  loading?: boolean;
  error?: string | null;
  onSelect: (persona: PersonaView) => void;
  onSetDefault?: (persona: PersonaView) => void;
  onManage?: () => void;
  onCreate?: () => void;
  onDuplicate?: (persona: PersonaView) => void;
  onRetry?: () => void;
  onClose: () => void;
  enableTagFilter?: boolean;
  tagFilterMode?: 'any' | 'all';
  selectedTags?: string[];
  onSelectedTagsChange?: (labels: string[]) => void;
  className?: string;
}

/**
 * Inline picker panel used by the compact launcher's bottom persona button.
 * Unlike the modal dialog it lives inside the measured launcher chrome, so the
 * window grows to fit the list instead of clipping the dialog to the 98 px
 * idle launcher height.
 */
export function PersonaPickerPanel(props: PersonaPickerPanelProps): JSX.Element {
  const labels = personaSwitcherLabels();
  const items = props.personas.map(toPersonaItem);
  const byId = new Map(props.personas.map((persona) => [persona.id, persona]));
  const pick = (item: PersonaItem): void => {
    const persona = byId.get(item.id);
    if (persona) {
      props.onSelect(persona);
    }
    props.onClose();
  };
  return (
    <PersonaPickerScreen
      personas={items}
      currentId={props.currentId}
      pendingId={props.pendingId ?? null}
      onSelect={pick}
      onSetDefault={
        props.onSetDefault
          ? (item) => {
              const persona = byId.get(item.id);
              if (persona) {
                props.onSetDefault?.(persona);
              }
            }
          : undefined
      }
      onDuplicate={
        props.onDuplicate
          ? (item) => {
              const persona = byId.get(item.id);
              if (persona) {
                props.onDuplicate?.(persona);
              }
            }
          : undefined
      }
      onManage={props.onManage}
      onCreate={props.onCreate}
      loading={props.loading}
      error={props.error}
      onRetry={props.onRetry}
      onClose={props.onClose}
      enableTagFilter={props.enableTagFilter ?? true}
      tagFilterMode={props.tagFilterMode}
      selectedTags={props.selectedTags}
      onSelectedTagsChange={props.onSelectedTagsChange}
      labels={labels}
      className={['max-h-[460px] shadow-[var(--as-shadow-3)]', props.className].filter(Boolean).join(' ')}
    />
  );
}

export { PersonaPickerScreen, PersonaSwitcher };
