import { useCallback, useEffect, useState, type JSX } from 'react';
import type { ToolAppView } from '@shared/apps';
import { TEXT, interpolate } from '@shared/constants/text';
import type {
  PersonaDetailView,
  PersonaToolCatalogEntry,
  PersonaView,
} from '@shared/types';
import type { ToolCatalogEntry } from '@shared/turns';
import { PersonaEditor } from '../personas/PersonaEditor';
import { PersonaList, type PersonaListFeedback } from '../personas/PersonaList';
import {
  parsePersonaHash,
  personaRouteHash,
  type PersonaRoute,
} from '../personas/route';

export interface PersonasTabProps {
  /** The feature flag; off means no tab and no reads. */
  enabled: boolean;
  /** Controlled route from the settings window (hash / deep-link target). */
  route?: PersonaRoute;
  onRouteChange?: (route: PersonaRoute) => void;
}

export function PersonasTab({ enabled, route: controlledRoute, onRouteChange }: PersonasTabProps): JSX.Element | null {
  const [personas, setPersonas] = useState<PersonaView[]>([]);
  const [toolCatalog, setToolCatalog] = useState<PersonaToolCatalogEntry[]>([]);
  const [toolRows, setToolRows] = useState<ToolCatalogEntry[]>([]);
  const [apps, setApps] = useState<ToolAppView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<PersonaListFeedback | null>(null);
  const [internalRoute, setInternalRoute] = useState<PersonaRoute>(
    () => parsePersonaHash(typeof window !== 'undefined' ? window.location.hash : '') ?? { kind: 'list' }
  );

  const route = controlledRoute ?? internalRoute;
  const setRoute = useCallback(
    (next: PersonaRoute) => {
      if (controlledRoute === undefined) {
        setInternalRoute(next);
      }
      onRouteChange?.(next);
    },
    [controlledRoute, onRouteChange]
  );

  useEffect(() => {
    if (controlledRoute !== undefined) {
      return;
    }
    const onHashChange = (): void => {
      const parsed = parsePersonaHash(window.location.hash);
      if (parsed) {
        setInternalRoute(parsed);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [controlledRoute]);

  const loadAll = useCallback(
    async (initial: boolean) => {
      if (!enabled) {
        return;
      }
      if (initial) {
        setLoading(true);
      }
      try {
        const [rows, bootstrap, catalogRows, toolApps] = await Promise.all([
          window.electronAPI.listPersonas(),
          window.electronAPI.getPersonaBootstrap(),
          window.electronAPI.getToolCatalog().catch(() => [] as ToolCatalogEntry[]),
          window.electronAPI
            .getToolApps()
            .then((result) => result.apps ?? [])
            .catch(() => [] as ToolAppView[]),
        ]);
        setPersonas(rows);
        setToolCatalog(bootstrap.toolCatalog ?? []);
        setToolRows(catalogRows.filter((row) => row.source === 'native'));
        setApps(toolApps);
        setError(null);
      } catch {
        setError(TEXT.PERSONA_LOAD_FAILED);
      } finally {
        if (initial) {
          setLoading(false);
        }
      }
    },
    [enabled]
  );

  useEffect(() => {
    void loadAll(true);
  }, [loadAll]);

  const refresh = useCallback(() => {
    void loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const unsubscribe = window.electronAPI.onPersonaDeleted?.((payload) => {
      if (!payload?.personaId) {
        return;
      }
      setPersonas((prev) => prev.filter((persona) => persona.id !== payload.personaId));
      setFeedback({ kind: 'status', text: TEXT.PERSONA_DELETED });
      if (route.kind === 'edit' && route.id === payload.personaId) {
        setRoute({ kind: 'list' });
      }
      refresh();
    });
    return () => unsubscribe?.();
  }, [enabled, refresh, route, setRoute]);

  const openNew = useCallback(() => {
    setFeedback(null);
    setRoute({ kind: 'create' });
  }, [setRoute]);

  const openPersona = useCallback(
    (persona: PersonaView) => {
      setFeedback(null);
      setRoute({ kind: 'edit', id: persona.id });
    },
    [setRoute]
  );

  const handleSaved = useCallback(
    (_detail: PersonaDetailView) => {
      setFeedback({ kind: 'status', text: TEXT.PERSONA_EDITOR_SAVED });
      refresh();
      setRoute({ kind: 'list' });
    },
    [refresh, setRoute]
  );

  const handleDuplicate = useCallback(
    async (persona: PersonaView) => {
      setFeedback(null);
      try {
        const result = await window.electronAPI.duplicatePersona(persona.id);
        if (!result.ok) {
          setFeedback({ kind: 'alert', text: TEXT.PERSONA_DUPLICATE_FAILED });
          return;
        }
        setFeedback({
          kind: 'status',
          text: result.droppedTools?.length
            ? interpolate(TEXT.PERSONA_DUPLICATE_DROPPED, { count: result.droppedTools.length })
            : TEXT.PERSONA_DUPLICATED,
        });
        refresh();
        setRoute({ kind: 'edit', id: result.persona.id });
      } catch {
        setFeedback({ kind: 'alert', text: TEXT.PERSONA_DUPLICATE_FAILED });
      }
    },
    [refresh, setRoute]
  );

  const handleSetDefault = useCallback(
    async (persona: PersonaView) => {
      setFeedback(null);
      try {
        const result = await window.electronAPI.setPersonaDefault({ personaId: persona.id });
        if (!result.ok) {
          setFeedback({ kind: 'alert', text: TEXT.PERSONA_DEFAULT_FAILED });
          return;
        }
        setFeedback({ kind: 'status', text: TEXT.PERSONA_DEFAULT_SET });
        refresh();
      } catch {
        setFeedback({ kind: 'alert', text: TEXT.PERSONA_DEFAULT_FAILED });
      }
    },
    [refresh]
  );

  const handleDelete = useCallback(
    async (persona: PersonaView) => {
      setFeedback(null);
      try {
        const result = await window.electronAPI.deletePersona(persona.id);
        if (!result.ok) {
          setFeedback({ kind: 'alert', text: TEXT.PERSONA_DELETE_FAILED });
          return;
        }
        setFeedback({ kind: 'status', text: TEXT.PERSONA_DELETED });
        refresh();
        if (route.kind === 'edit' && route.id === persona.id) {
          setRoute({ kind: 'list' });
        }
      } catch {
        setFeedback({ kind: 'alert', text: TEXT.PERSONA_DELETE_FAILED });
      }
    },
    [refresh, route, setRoute]
  );

  const handleDeleted = useCallback(() => {
    setFeedback({ kind: 'status', text: TEXT.PERSONA_DELETED });
    refresh();
    setRoute({ kind: 'list' });
  }, [refresh, setRoute]);

  if (!enabled) {
    return null;
  }

  if (route.kind !== 'list') {
    return (
      <PersonaEditor
        personaId={route.kind === 'edit' ? route.id : null}
        personas={personas}
        toolCatalog={toolCatalog}
        toolRows={toolRows}
        apps={apps}
        onBack={() => {
          if (route.kind === 'edit') {
            const hash = personaRouteHash({ kind: 'list' });
            if (controlledRoute === undefined && window.location.hash.startsWith('#/settings/personas')) {
              window.history.replaceState(null, '', hash);
            }
          }
          setRoute({ kind: 'list' });
        }}
        onSaved={handleSaved}
        onOpenPersona={(id) => setRoute({ kind: 'edit', id })}
        onDeleted={handleDeleted}
        onRefresh={refresh}
      />
    );
  }

  return (
    <PersonaList
      personas={personas}
      loading={loading}
      error={error}
      feedback={feedback}
      onRetry={() => void loadAll(true)}
      onCreate={openNew}
      onOpen={openPersona}
      onDuplicate={handleDuplicate}
      onSetDefault={handleSetDefault}
      onDelete={handleDelete}
      onVersionHistory={openPersona}
    />
  );
}
