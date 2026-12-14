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

export interface PersonasTabProps {
  /** The feature flag; off means no tab and no reads. */
  enabled: boolean;
}

interface EditorTarget {
  id: string | null;
}

export function PersonasTab({ enabled }: PersonasTabProps): JSX.Element | null {
  const [personas, setPersonas] = useState<PersonaView[]>([]);
  const [toolCatalog, setToolCatalog] = useState<PersonaToolCatalogEntry[]>([]);
  const [toolRows, setToolRows] = useState<ToolCatalogEntry[]>([]);
  const [apps, setApps] = useState<ToolAppView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<PersonaListFeedback | null>(null);
  const [editor, setEditor] = useState<EditorTarget | null>(null);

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

  const openNew = useCallback(() => {
    setFeedback(null);
    setEditor({ id: null });
  }, []);

  const openPersona = useCallback((persona: PersonaView) => {
    setFeedback(null);
    setEditor({ id: persona.id });
  }, []);

  const handleSaved = useCallback(
    (_detail: PersonaDetailView) => {
      setFeedback({ kind: 'status', text: TEXT.PERSONA_EDITOR_SAVED });
      refresh();
      setEditor(null);
    },
    [refresh]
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
        setEditor({ id: result.persona.id });
      } catch {
        setFeedback({ kind: 'alert', text: TEXT.PERSONA_DUPLICATE_FAILED });
      }
    },
    [refresh]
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
        if (editor?.id === persona.id) {
          setEditor(null);
        }
      } catch {
        setFeedback({ kind: 'alert', text: TEXT.PERSONA_DELETE_FAILED });
      }
    },
    [editor?.id, refresh]
  );

  const handleDeleted = useCallback(() => {
    setFeedback({ kind: 'status', text: TEXT.PERSONA_DELETED });
    refresh();
    setEditor(null);
  }, [refresh]);

  if (!enabled) {
    return null;
  }

  if (editor) {
    return (
      <PersonaEditor
        personaId={editor.id}
        personas={personas}
        toolCatalog={toolCatalog}
        toolRows={toolRows}
        apps={apps}
        onBack={() => setEditor(null)}
        onSaved={handleSaved}
        onOpenPersona={(id) => setEditor({ id })}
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
      onDuplicate={(persona) => void handleDuplicate(persona)}
      onSetDefault={(persona) => void handleSetDefault(persona)}
      onDelete={(persona) => void handleDelete(persona)}
    />
  );
}
