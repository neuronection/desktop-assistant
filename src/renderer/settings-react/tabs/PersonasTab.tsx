import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { ConfirmationModal } from '@neuronection/assistant-ui/confirmation-modal';
import type { ToolAppView } from '@shared/apps';
import { TEXT, interpolate } from '@shared/constants/text';
import type {
  PersonaDetailView,
  PersonaLocalizeAvailability,
  PersonaToolCatalogEntry,
  PersonaView,
} from '@shared/types';
import { personaLocalizeAvailability } from '@shared/ai/personaLocalize';
import type { ToolCatalogEntry } from '@shared/turns';
import { PersonaEditor } from '../personas/PersonaEditor';
import { PersonaList, type PersonaListFeedback } from '../personas/PersonaList';
import {
  parsePersonaHash,
  personaRouteHash,
  samePersonaRoute,
  type PersonaRoute,
} from '../personas/route';

export interface PersonasTabProps {
  /** The feature flag; off means no tab and no reads. */
  enabled: boolean;
  /** Controlled route from the settings window (hash / deep-link target). */
  route?: PersonaRoute;
  onRouteChange?: (route: PersonaRoute) => void;
  /** Reports editor dirty state so the settings shell can guard tab changes. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Derived persona-localization availability from the settings config snapshot. */
  localizeAvailability?: PersonaLocalizeAvailability;
}

export function PersonasTab({
  enabled,
  route: controlledRoute,
  onRouteChange,
  onDirtyChange,
  localizeAvailability,
}: PersonasTabProps): JSX.Element | null {
  const [loadedLocalizeAvailability, setLoadedLocalizeAvailability] =
    useState<PersonaLocalizeAvailability | undefined>(undefined);
  const [personas, setPersonas] = useState<PersonaView[]>([]);
  const [toolCatalog, setToolCatalog] = useState<PersonaToolCatalogEntry[]>([]);
  const [toolRows, setToolRows] = useState<ToolCatalogEntry[]>([]);
  const [apps, setApps] = useState<ToolAppView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<PersonaListFeedback | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [pendingRoute, setPendingRoute] = useState<{
    route: PersonaRoute;
    previousHash: string;
    controlled: boolean;
  } | null>(null);
  const [displayedRoute, setDisplayedRoute] = useState<PersonaRoute>(
    () =>
      controlledRoute ??
      parsePersonaHash(typeof window !== 'undefined' ? window.location.hash : '') ?? { kind: 'list' }
  );
  const lastControlledRoute = useRef<PersonaRoute | undefined>(controlledRoute);

  const setRoute = useCallback(
    (next: PersonaRoute) => {
      setDisplayedRoute(next);
      onRouteChange?.(next);
    },
    [onRouteChange]
  );

  useEffect(() => {
    if (controlledRoute === undefined) {
      lastControlledRoute.current = undefined;
      return;
    }
    const previous = lastControlledRoute.current;
    lastControlledRoute.current = controlledRoute;
    if (!previous) {
      if (!samePersonaRoute(controlledRoute, displayedRoute)) {
        setDisplayedRoute(controlledRoute);
      }
      return;
    }
    if (samePersonaRoute(controlledRoute, displayedRoute)) {
      return;
    }
    if (editorDirty) {
      setPendingRoute({
        route: controlledRoute,
        previousHash: personaRouteHash(displayedRoute),
        controlled: true,
      });
      return;
    }
    setDisplayedRoute(controlledRoute);
  }, [controlledRoute, displayedRoute, editorDirty]);

  useEffect(() => {
    if (controlledRoute !== undefined) {
      return;
    }
    const onHashChange = (): void => {
      const parsed = parsePersonaHash(window.location.hash);
      if (!parsed) {
        return;
      }
      if (samePersonaRoute(parsed, displayedRoute)) {
        return;
      }
      if (editorDirty) {
        setPendingRoute({
          route: parsed,
          previousHash: personaRouteHash(displayedRoute),
          controlled: false,
        });
        return;
      }
      setDisplayedRoute(parsed);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [controlledRoute, displayedRoute, editorDirty]);

  const handleEditorDirty = useCallback(
    (dirty: boolean) => {
      setEditorDirty(dirty);
      onDirtyChange?.(dirty);
    },
    [onDirtyChange]
  );

  const loadAll = useCallback(
    async (initial: boolean) => {
      if (!enabled) {
        return;
      }
      if (initial) {
        setLoading(true);
      }
      try {
        const [rows, bootstrap, catalogRows, toolApps, loadedConfig] = await Promise.all([
          window.electronAPI.listPersonas(),
          window.electronAPI.getPersonaBootstrap(),
          window.electronAPI.getToolCatalog().catch(() => [] as ToolCatalogEntry[]),
          window.electronAPI
            .getToolApps()
            .then((result) => result.apps ?? [])
            .catch(() => [] as ToolAppView[]),
          window.electronAPI.loadConfig
            ? window.electronAPI.loadConfig().catch(() => null)
            : Promise.resolve(null),
        ]);
        setPersonas(rows);
        setToolCatalog(bootstrap.toolCatalog ?? []);
        setToolRows(catalogRows.filter((row) => row.source === 'native'));
        setApps(toolApps);
        if (loadedConfig) {
          setLoadedLocalizeAvailability(personaLocalizeAvailability(loadedConfig));
        }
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
      if (displayedRoute.kind === 'edit' && displayedRoute.id === payload.personaId) {
        setRoute({ kind: 'list' });
      }
      refresh();
    });
    return () => unsubscribe?.();
  }, [displayedRoute, enabled, refresh, setRoute]);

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
        if (displayedRoute.kind === 'edit' && displayedRoute.id === persona.id) {
          setRoute({ kind: 'list' });
        }
      } catch {
        setFeedback({ kind: 'alert', text: TEXT.PERSONA_DELETE_FAILED });
      }
    },
    [displayedRoute, refresh, setRoute]
  );

  const handleDeleted = useCallback(() => {
    setFeedback({ kind: 'status', text: TEXT.PERSONA_DELETED });
    refresh();
    setRoute({ kind: 'list' });
  }, [refresh, setRoute]);

  if (!enabled) {
    return null;
  }

  if (displayedRoute.kind !== 'list') {
    return (
      <>
        <PersonaEditor
          key={displayedRoute.kind === 'edit' ? `edit:${displayedRoute.id}` : 'create'}
          personaId={displayedRoute.kind === 'edit' ? displayedRoute.id : null}
          personas={personas}
          toolCatalog={toolCatalog}
          toolRows={toolRows}
          apps={apps}
          onBack={() => {
            if (displayedRoute.kind === 'edit') {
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
          onDirtyChange={handleEditorDirty}
          localizeAvailability={
            localizeAvailability ?? loadedLocalizeAvailability ?? {
              available: false,
              disabledReason: 'disabled',
            }
          }
        />
        <ConfirmationModal
          open={pendingRoute !== null}
          onOpenChange={(open) => {
            if (open) {
              return;
            }
            if (pendingRoute) {
              window.history.replaceState(null, '', pendingRoute.previousHash);
              if (pendingRoute.controlled) {
                onRouteChange?.(displayedRoute);
              }
            }
            setPendingRoute(null);
          }}
          title={TEXT.PERSONA_DISCARD_TITLE}
          description={TEXT.PERSONA_DISCARD_DESCRIPTION}
          confirmLabel={TEXT.PERSONA_DISCARD_CONFIRM}
          cancelLabel={TEXT.PERSONA_DISCARD_CANCEL}
          onConfirm={() => {
            if (!pendingRoute) {
              return;
            }
            const next = pendingRoute.route;
            const wasControlled = pendingRoute.controlled;
            setPendingRoute(null);
            setDisplayedRoute(next);
            if (wasControlled) {
              onRouteChange?.(next);
            }
          }}
        />
      </>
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
