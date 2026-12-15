import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { Badge } from '@neuronection/assistant-ui/badge';
import { Button } from '@neuronection/assistant-ui/button';
import { Combobox } from '@neuronection/assistant-ui/combobox';
import { ConfirmationModal } from '@neuronection/assistant-ui/confirmation-modal';
import { PersonaTagChip } from '@neuronection/assistant-ui/persona-fields';
import {
  PersonaCardGrid,
  matchesPersonaQuery,
  uniquePersonaTags,
  type PersonaCardGridLabels,
  type PersonaCardItem,
} from '@neuronection/assistant-ui/persona-list';
import { SearchInput } from '@neuronection/assistant-ui/search-input';
import { Bot, Plus } from 'lucide-react';
import { TEXT, interpolate } from '@shared/constants/text';
import type { PersonaView } from '@shared/types';
import {
  personaAvatarDisplayFields,
  personaTagsToPickerTags,
} from '@renderer/shared/personaMedia';
import {
  formatPersonaDate,
  personaIcon,
  replyLanguageName,
} from './persona-options';

export interface PersonaListFeedback {
  kind: 'status' | 'alert';
  text: string;
}

export interface PersonaListProps {
  personas: PersonaView[];
  loading: boolean;
  error: string | null;
  feedback: PersonaListFeedback | null;
  onRetry: () => void;
  onCreate: () => void;
  onOpen: (persona: PersonaView) => void;
  onDuplicate: (persona: PersonaView) => void | Promise<void>;
  onSetDefault: (persona: PersonaView) => void | Promise<void>;
  onDelete: (persona: PersonaView) => void | Promise<void>;
  onVersionHistory?: (persona: PersonaView) => void;
}

type ScopeFilter = 'all' | 'user' | 'built-in';

const PAGE_SIZE = 20;

function scopeLabel(scope: PersonaView['scope']): string {
  return scope === 'built-in' ? TEXT.PERSONA_SCOPE_BUILTIN : TEXT.PERSONA_SCOPE_USER;
}

function toCardItem(persona: PersonaView): PersonaCardItem {
  const archived = persona.status === 'archived';
  return {
    id: persona.id,
    name: persona.name,
    description: persona.description,
    scope: persona.scope === 'built-in' ? 'builtin' : 'user',
    icon: personaIcon(persona.icon),
    accent: ['primary', 'ai', 'success', 'warning', 'neutral'].includes(persona.accent)
      ? (persona.accent as PersonaCardItem['accent'])
      : 'neutral',
    ...personaAvatarDisplayFields(persona.avatar),
    tags: personaTagsToPickerTags(persona.tags),
    isDefault: persona.isDefault,
    copyable: persona.copyable,
    imported: persona.imported,
    archived,
    statusLabel: archived ? TEXT.PERSONA_ARCHIVED_BADGE : TEXT.PERSONA_STATUS_PUBLISHED,
    statusTone: archived ? 'warning' : 'neutral',
    rowLocked: persona.scope === 'built-in' || persona.imported || archived,
    replyLanguage: replyLanguageName(persona.responseLanguage) ?? undefined,
    meta: interpolate(TEXT.PERSONA_LIST_UPDATED, {
      date: formatPersonaDate(persona.updatedAt),
    }),
  };
}

export function PersonaList(props: PersonaListProps): JSX.Element {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [confirmDelete, setConfirmDelete] = useState<PersonaView | null>(null);
  const [busy, setBusy] = useState<{ id: string; action: string } | null>(null);

  const tagOptions = useMemo(
    () =>
      uniquePersonaTags(
        props.personas.map((persona) => ({
          ...persona,
          tags: personaTagsToPickerTags(persona.tags),
        }))
      ),
    [props.personas]
  );
  const selectedLower = useMemo(
    () => selectedTags.map((tag) => tag.trim().toLowerCase()).filter(Boolean),
    [selectedTags]
  );

  const filtered = useMemo(() => {
    const term = query.trim();
    const rows = props.personas.filter((persona) => {
      if (scope !== 'all' && persona.scope !== scope) {
        return false;
      }
      const item = toCardItem(persona);
      if (term && !matchesPersonaQuery(item, term) && !scopeLabel(persona.scope).toLowerCase().includes(term.toLowerCase())) {
        return false;
      }
      if (selectedLower.length > 0) {
        const labels = new Set(persona.tags.map((tag) => tag.label.trim().toLowerCase()));
        if (!selectedLower.some((label) => labels.has(label))) {
          return false;
        }
      }
      return true;
    });
    return rows.sort((a, b) => {
      if (a.scope !== b.scope) {
        return a.scope === 'user' ? -1 : 1;
      }
      if (a.isDefault !== b.isDefault) {
        return a.isDefault ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
  }, [props.personas, query, scope, selectedLower]);

  useEffect(() => {
    setPage(1);
  }, [query, scope, selectedTags]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const cardItems = useMemo(() => pageRows.map(toCardItem), [pageRows]);
  const byId = useMemo(() => new Map(props.personas.map((persona) => [persona.id, persona])), [props.personas]);

  const runFor = useCallback(
    async (action: string, personaId: string, fn: ((persona: PersonaView) => void | Promise<void>) | undefined) => {
      const persona = byId.get(personaId);
      if (!persona || !fn) {
        return;
      }
      setBusy({ id: personaId, action });
      try {
        await fn(persona);
      } finally {
        setBusy((prev) => (prev && prev.id === personaId && prev.action === action ? null : prev));
      }
    },
    [byId]
  );

  const hasFilters = query.trim().length > 0 || scope !== 'all' || selectedTags.length > 0;
  const emptyLabel = hasFilters
    ? query.trim()
      ? interpolate(TEXT.PERSONA_EMPTY_QUERY, { query: query.trim() })
      : TEXT.PERSONA_LIST_EMPTY_FILTERED
    : TEXT.PERSONA_LIST_EMPTY;
  const emptyDescription = hasFilters
    ? TEXT.PERSONA_LIST_NO_RESULTS_DESCRIPTION
    : TEXT.PERSONA_LIST_EMPTY_DESCRIPTION;

  const labels: Partial<PersonaCardGridLabels> = {
    gridLabel: TEXT.PERSONA_LIST_CAPTION,
    loading: TEXT.PERSONA_LOADING,
    empty: emptyLabel,
    emptyDescription,
    noResults: TEXT.PERSONA_LIST_EMPTY_FILTERED,
    noResultsDescription: TEXT.PERSONA_LIST_NO_RESULTS_DESCRIPTION,
    create: TEXT.PERSONA_CREATE,
    retry: TEXT.PERSONA_RETRY,
    clearFilters: TEXT.PERSONA_LIST_CLEAR_FILTERS,
    clearSearch: TEXT.PERSONA_CLEAR_SEARCH,
    searchLabel: TEXT.PERSONA_SEARCH_LABEL,
    searchPlaceholder: TEXT.PERSONA_LIST_SEARCH_PLACEHOLDER,
    filterByTags: TEXT.PERSONA_LIST_FILTER_TAGS,
    tagsCount: (count) =>
      count === 1 ? TEXT.PERSONA_LIST_TAG_COUNT_ONE : interpolate(TEXT.PERSONA_LIST_TAG_COUNT, { count }),
    tagChipLabel: (tag) => tag.label,
    showAllTags: (count) => interpolate(TEXT.PERSONA_LIST_SHOW_ALL_TAGS, { count }),
    showFewerTags: TEXT.PERSONA_LIST_SHOW_FEWER_TAGS,
    actionsNamed: (name) => interpolate(TEXT.PERSONA_LIST_ACTIONS_NAMED, { name }),
    editNamed: (name) => interpolate(TEXT.PERSONA_LIST_EDIT_ACTION, { name }),
    duplicateNamed: (name) => interpolate(TEXT.PERSONA_DUPLICATE, { name }),
    defaultNamed: (name) => interpolate(TEXT.PERSONA_MAKE_DEFAULT, { name }),
    deleteNamed: (name) => interpolate(TEXT.PERSONA_LIST_DELETE_ACTION, { name }),
    historyNamed: (name) => interpolate(TEXT.PERSONA_LIST_HISTORY_NAMED, { name }),
    scopeLabel: (itemScope) =>
      itemScope === 'builtin' ? TEXT.PERSONA_SCOPE_BUILTIN : TEXT.PERSONA_SCOPE_USER,
    defaultBadge: TEXT.PERSONA_DEFAULT_BADGE,
    importedBadge: TEXT.PERSONA_IMPORTED_BADGE,
    archivedBadge: TEXT.PERSONA_ARCHIVED_BADGE,
    unavailableBadge: TEXT.PERSONA_UNAVAILABLE_BADGE,
    managedByOrg: TEXT.PERSONA_LIST_MANAGED_BY_ORG,
    rowLocked: TEXT.PERSONA_READ_ONLY,
    replyLanguage: (language) => interpolate(TEXT.PERSONA_REPLY_LANGUAGE, { language }),
    secondaryOverflow: (count) => `+${count}`,
  };

  const scopeOptions = (['all', 'user', 'built-in'] as ScopeFilter[]).map((value) => ({
    value,
    label:
      value === 'all'
        ? TEXT.PERSONA_LIST_FILTER_ALL
        : value === 'user'
          ? TEXT.PERSONA_SCOPE_USER
          : TEXT.PERSONA_SCOPE_BUILTIN,
  }));

  const clearFilters = (): void => {
    setQuery('');
    setScope('all');
    setSelectedTags([]);
  };

  const toggleTag = (label: string): void => {
    const key = label.trim().toLowerCase();
    setSelectedTags((prev) =>
      prev.some((entry) => entry.trim().toLowerCase() === key)
        ? prev.filter((entry) => entry.trim().toLowerCase() !== key)
        : [...prev, label]
    );
  };

  const toolbar = (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={TEXT.PERSONA_LIST_SEARCH_PLACEHOLDER}
            ariaLabel={TEXT.PERSONA_SEARCH_LABEL}
            clearLabel={TEXT.PERSONA_CLEAR_SEARCH}
          />
        </div>
        <div className="w-full sm:w-48">
          <Combobox
            label={TEXT.PERSONA_LIST_FILTER_SCOPE}
            options={scopeOptions}
            value={scope}
            onChange={(value) => setScope((value || 'all') as ScopeFilter)}
            placeholder={TEXT.PERSONA_LIST_FILTER_ALL}
            searchLabel={TEXT.PERSONA_LIST_FILTER_SCOPE}
            searchPlaceholder={TEXT.PERSONA_LIST_FILTER_SCOPE}
            emptyLabel={TEXT.PERSONA_LIST_EMPTY_FILTERED}
          />
        </div>
      </div>
      {tagOptions.length > 0 && (
        <div
          data-as="persona-card-tag-filter"
          role="group"
          aria-label={TEXT.PERSONA_LIST_FILTER_TAGS}
          className="flex min-w-0 flex-col gap-1.5"
        >
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--as-muted-fg)]">
            {TEXT.PERSONA_LIST_FILTER_TAGS}
          </span>
          <div className="flex max-h-24 flex-wrap items-center gap-1 overflow-y-auto">
            {tagOptions.map((tag) => {
              const selected = selectedLower.includes(tag.label.trim().toLowerCase());
              return (
                <button
                  key={tag.label.toLowerCase()}
                  type="button"
                  data-persona-card-tag-filter-option=""
                  data-tag={tag.label}
                  aria-pressed={selected}
                  aria-label={tag.label}
                  onClick={() => toggleTag(tag.label)}
                  className={[
                    'inline-flex cursor-pointer items-center rounded-full border px-0.5 py-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--as-focus-ring)] max-sm:min-h-11 motion-reduce:transition-none',
                    selected
                      ? 'border-[var(--as-primary)] bg-[color-mix(in_srgb,var(--as-primary)_12%,transparent)] text-[var(--as-fg)]'
                      : 'border-[var(--as-border)] bg-[var(--as-surface)] text-[var(--as-muted-fg)] hover:bg-[var(--as-secondary)]',
                  ].join(' ')}
                >
                  <PersonaTagChip tag={tag} className="border-0 bg-transparent px-1 text-inherit" />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {hasFilters && (
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs max-sm:min-h-11" onClick={clearFilters}>
            {TEXT.PERSONA_LIST_CLEAR_FILTERS}
          </Button>
        </div>
      )}
    </div>
  );

  const footer =
    !props.loading && filtered.length > 0 ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs opacity-70">
        <span>
          {interpolate(TEXT.PERSONA_RESULT_COUNT, { shown: filtered.length, total: props.personas.length })}
        </span>
        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs max-sm:min-h-11"
              disabled={currentPage <= 1}
              onClick={() => setPage(Math.max(1, currentPage - 1))}
            >
              {TEXT.PERSONA_PREVIOUS_PAGE}
            </Button>
            <span>{interpolate(TEXT.PERSONA_PAGE, { page: currentPage, total: totalPages })}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs max-sm:min-h-11"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
            >
              {TEXT.PERSONA_NEXT_PAGE}
            </Button>
          </div>
        )}
      </div>
    ) : null;

  const shownCount = filtered.length;

  return (
    <div className="min-w-0 space-y-5" data-capture="personas-list">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <Bot className="mt-0.5 h-5 w-5 shrink-0 opacity-70" aria-hidden />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">{TEXT.PERSONA_SETTINGS_TITLE}</h2>
            <p className="max-w-2xl text-xs opacity-70">{TEXT.PERSONA_SETTINGS_DESCRIPTION}</p>
          </div>
        </div>
        <Button size="sm" className="max-sm:min-h-11" onClick={props.onCreate}>
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
          {TEXT.PERSONA_CREATE}
        </Button>
      </div>

      {props.feedback && props.feedback.kind === 'alert' ? (
        <div
          role="alert"
          className="rounded-[var(--as-radius)] border border-[var(--as-danger)] bg-[color-mix(in_srgb,var(--as-danger)_8%,var(--as-surface))] px-3 py-2 text-xs font-medium text-[var(--as-danger)]"
        >
          {props.feedback.text}
        </div>
      ) : props.feedback ? (
        <p role="status" aria-live="polite" className="text-xs opacity-70">
          {props.feedback.text}
        </p>
      ) : null}

      <PersonaCardGrid
        personas={cardItems}
        loading={props.loading}
        error={props.error}
        onRetry={props.onRetry}
        onCreate={hasFilters ? undefined : props.onCreate}
        onOpen={(item) => {
          const persona = byId.get(item.id);
          if (persona) {
            props.onOpen(persona);
          }
        }}
        hrefFor={(item) => `#/settings/personas/${encodeURIComponent(item.id)}`}
        onDuplicate={(item) => void runFor('duplicate', item.id, props.onDuplicate)}
        onSetDefault={(item) => void runFor('default', item.id, props.onSetDefault)}
        onDelete={(item) => {
          const persona = byId.get(item.id);
          if (persona) {
            setConfirmDelete(persona);
          }
        }}
        onVersionHistory={(item) => {
          const persona = byId.get(item.id);
          if (persona) {
            (props.onVersionHistory ?? props.onOpen)(persona);
          }
        }}
        renderActions={(item) =>
          item.rowLocked ? (
            <Badge variant="outline" className="ms-1 text-[10px] font-normal">
              {TEXT.PERSONA_READ_ONLY}
            </Badge>
          ) : null
        }
        busyAction={(item) => (busy && busy.id === item.id ? busy.action : null)}
        labels={labels}
        icons={{ empty: Bot, create: Plus }}
        searchable={false}
        enableTagFilter={false}
        toolbar={toolbar}
        footer={footer}
        data-capture="persona-card-grid"
      />

      {shownCount === 0 && props.loading === false && !props.error && tagOptions.length > 0 && (
        <span className="sr-only">{TEXT.PERSONA_LIST_EMPTY_FILTERED}</span>
      )}

      <ConfirmationModal
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmDelete(null);
          }
        }}
        title={interpolate(TEXT.PERSONA_DELETE_TITLE, { name: confirmDelete?.name ?? '' })}
        description={TEXT.PERSONA_DELETE_DESCRIPTION}
        confirmLabel={TEXT.PERSONA_DELETE_CONFIRM}
        destructive
        onConfirm={() => {
          if (confirmDelete) {
            const target = confirmDelete;
            setConfirmDelete(null);
            void runFor('delete', target.id, props.onDelete);
          }
        }}
      />
    </div>
  );
}
