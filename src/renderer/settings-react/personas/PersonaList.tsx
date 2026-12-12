import { useEffect, useMemo, useState, type JSX } from 'react';
import { AdminResourceTable, type AdminResourceRow } from '@neuronection/assistant-ui/admin-resource-table';
import { Badge } from '@neuronection/assistant-ui/badge';
import { Button } from '@neuronection/assistant-ui/button';
import { ConfirmationModal } from '@neuronection/assistant-ui/confirmation-modal';
import { ErrorBanner } from '@neuronection/assistant-ui/error-banner';
import { SettingsPageHeader } from '@neuronection/assistant-ui/settings-page-header';
import { Bot, Plus } from 'lucide-react';
import { TEXT, interpolate } from '@shared/constants/text';
import type { PersonaView } from '@shared/types';
import { formatPersonaDate, joinClass, personaLabels, personaIcon, replyLanguageName } from './persona-options';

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
  onDuplicate: (persona: PersonaView) => void;
  onSetDefault: (persona: PersonaView) => void;
  onDelete: (persona: PersonaView) => void;
}

type ScopeFilter = 'all' | 'user' | 'built-in';
type StatusFilter = 'all' | 'published' | 'archived';

export function PersonaList(props: PersonaListProps): JSX.Element {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [confirmDelete, setConfirmDelete] = useState<PersonaView | null>(null);
  const pageSize = 20;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = props.personas.filter((persona) => {
      if (scope !== 'all' && persona.scope !== scope) {
        return false;
      }
      if (status !== 'all' && persona.status !== status) {
        return false;
      }
      if (!needle) {
        return true;
      }
      const language = replyLanguageName(persona.responseLanguage) ?? '';
      return (
        persona.name.toLowerCase().includes(needle) ||
        persona.description.toLowerCase().includes(needle) ||
        language.toLowerCase().includes(needle)
      );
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
  }, [props.personas, query, scope, status]);

  useEffect(() => {
    setPage(1);
  }, [query, scope, status]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const rows: AdminResourceRow[] = pageRows.map((persona) => {
    const Icon = personaIcon(persona.icon);
    const scopeLabel = persona.scope === 'built-in' ? TEXT.PERSONA_SCOPE_BUILTIN : TEXT.PERSONA_SCOPE_USER;
    const language = replyLanguageName(persona.responseLanguage);
    return {
      id: persona.id,
      label: interpolate(TEXT.PERSONA_ROW_LABEL, { name: persona.name, scope: scopeLabel }),
      cells: {
        name: (
          <span className="flex min-w-0 items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
            <bdi className="min-w-0 truncate font-medium">{persona.name}</bdi>
            {persona.imported && (
              <Badge variant="outline" className="shrink-0 text-[10px] font-normal">
                {TEXT.PERSONA_IMPORTED_BADGE}
              </Badge>
            )}
          </span>
        ),
        description: (
          <span className="block max-w-md truncate text-xs opacity-70">{persona.description || '—'}</span>
        ),
        language: <span className="text-xs opacity-70">{language ?? '—'}</span>,
        updated: <span className="whitespace-nowrap text-xs opacity-60">{formatPersonaDate(persona.updatedAt)}</span>,
      },
      status:
        persona.status === 'archived'
          ? { label: TEXT.PERSONA_ARCHIVED_BADGE, variant: 'warning' as const }
          : { label: TEXT.PERSONA_STATUS_PUBLISHED, variant: 'success' as const },
      scope: {
        label: scopeLabel,
        variant: persona.scope === 'built-in' ? ('secondary' as const) : ('outline' as const),
      },
      isDefault: persona.isDefault,
    };
  });

  const scopeBadge = (value: ScopeFilter): string =>
    value === 'all'
      ? TEXT.PERSONA_LIST_FILTER_ALL
      : value === 'user'
        ? TEXT.PERSONA_SCOPE_USER
        : TEXT.PERSONA_SCOPE_BUILTIN;
  const statusBadge = (value: StatusFilter): string =>
    value === 'all'
      ? TEXT.PERSONA_LIST_FILTER_ALL
      : value === 'published'
        ? TEXT.PERSONA_STATUS_PUBLISHED
        : TEXT.PERSONA_ARCHIVED_BADGE;

  return (
    <div className="space-y-5" data-capture="personas-list">
      <SettingsPageHeader
        icon={Bot}
        title={TEXT.PERSONA_SETTINGS_TITLE}
        description={TEXT.PERSONA_SETTINGS_DESCRIPTION}
        actions={
          <Button size="sm" onClick={props.onCreate}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
            {TEXT.PERSONA_CREATE}
          </Button>
        }
      />

      {props.feedback && props.feedback.kind === 'alert' ? (
        <ErrorBanner message={props.feedback.text} />
      ) : props.feedback ? (
        <p role="status" aria-live="polite" className="text-xs opacity-70">
          {props.feedback.text}
        </p>
      ) : null}

      {query.trim() && filtered.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs opacity-80">
          <span role="status">{interpolate(TEXT.PERSONA_EMPTY_QUERY, { query: query.trim() })}</span>
          <Button variant="outline" size="sm" onClick={() => setQuery('')}>
            {TEXT.PERSONA_CLEAR_SEARCH}
          </Button>
        </div>
      ) : null}

      <AdminResourceTable
        caption={TEXT.PERSONA_LIST_CAPTION}
        columns={[
          { key: 'name', label: TEXT.PERSONA_LIST_COLUMN_NAME },
          { key: 'description', label: TEXT.PERSONA_LIST_COLUMN_DESCRIPTION },
          { key: 'language', label: TEXT.PERSONA_LIST_COLUMN_LANGUAGE },
          { key: 'updated', label: TEXT.PERSONA_LIST_COLUMN_UPDATED },
        ]}
        rows={rows}
        query={query}
        onQueryChange={setQuery}
        page={currentPage}
        total={filtered.length}
        pageSize={pageSize}
        onPageChange={setPage}
        filters={[
          {
            key: 'scope',
            label: TEXT.PERSONA_LIST_FILTER_SCOPE,
            value: scope,
            options: (['all', 'user', 'built-in'] as ScopeFilter[]).map((value) => ({
              value,
              label: scopeBadge(value),
            })),
          },
          {
            key: 'status',
            label: TEXT.PERSONA_LIST_FILTER_STATUS,
            value: status,
            options: (['all', 'published', 'archived'] as StatusFilter[]).map((value) => ({
              value,
              label: statusBadge(value),
            })),
          },
        ]}
        onFilterChange={(key, value) => {
          if (key === 'scope') {
            setScope(value as ScopeFilter);
          } else if (key === 'status') {
            setStatus(value as StatusFilter);
          }
        }}
        labels={personaLabels()}
        loading={props.loading}
        error={props.error}
        onRetry={props.onRetry}
        emptyIcon={Bot}
        rowActions={(row) => {
          const persona = props.personas.find((entry) => entry.id === row.id);
          if (!persona) {
            return null;
          }
          return (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-[11px]"
                aria-label={interpolate(TEXT.PERSONA_LIST_EDIT_ACTION, { name: persona.name })}
                onClick={() => props.onOpen(persona)}
              >
                {TEXT.PERSONA_INSPECTOR_EDIT}
              </Button>
              {persona.copyable && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px]"
                  aria-label={interpolate(TEXT.PERSONA_DUPLICATE, { name: persona.name })}
                  onClick={() => props.onDuplicate(persona)}
                >
                  {TEXT.PERSONA_DUPLICATE_ACTION}
                </Button>
              )}
              {!persona.isDefault && persona.status === 'published' && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px]"
                  aria-label={interpolate(TEXT.PERSONA_MAKE_DEFAULT, { name: persona.name })}
                  onClick={() => props.onSetDefault(persona)}
                >
                  {TEXT.PERSONA_DEFAULT_BADGE}
                </Button>
              )}
              {persona.scope === 'user' && !persona.imported && (
                <Button
                  variant="ghost"
                  size="sm"
                  className={joinClass('h-7 text-[11px] text-[var(--as-danger)]')}
                  aria-label={interpolate(TEXT.PERSONA_LIST_DELETE_ACTION, { name: persona.name })}
                  onClick={() => setConfirmDelete(persona)}
                >
                  {TEXT.PERSONA_DELETE_CONFIRM}
                </Button>
              )}
            </>
          );
        }}
      />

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
            props.onDelete(confirmDelete);
          }
          setConfirmDelete(null);
        }}
      />
    </div>
  );
}
