import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type JSX,
} from 'react';
import { Badge } from '@neuronection/assistant-ui/badge';
import { Button } from '@neuronection/assistant-ui/button';
import { ConfirmationModal } from '@neuronection/assistant-ui/confirmation-modal';
import { ErrorBanner } from '@neuronection/assistant-ui/error-banner';
import { Input } from '@neuronection/assistant-ui/input';
import { SettingsPageHeader } from '@neuronection/assistant-ui/settings-page-header';
import { Spinner } from '@neuronection/assistant-ui/spinner';
import { SwitchRow } from '@neuronection/assistant-ui/switch-row';
import { TemplatePromptField } from '@neuronection/assistant-ui/template-prompt-field';
import { Textarea } from '@neuronection/assistant-ui/textarea';
import { TextDiffView } from '@neuronection/assistant-ui/text-diff-view';
import { ToolAccessMatrix } from '@neuronection/assistant-ui/tool-access-matrix';
import { Bot, Copy, Save, Trash2 } from 'lucide-react';
import type { ToolAppView } from '@shared/apps';
import { TEXT, interpolate } from '@shared/constants/text';
import type {
  PersonaCreateInput,
  PersonaDetailView,
  PersonaErrorCode,
  PersonaSkillDefaultView,
  PersonaToolCatalogEntry,
  PersonaToolRuleView,
  PersonaView,
} from '@shared/types';
import type { ToolCatalogEntry } from '@shared/turns';
import {
  PERSONA_ACCENTS,
  PERSONA_ICONS,
  accentLabel,
  accentSwatchClass,
  analyzeTemplate,
  buildSkillRows,
  buildToolItems,
  defaultToolKeys,
  formatPersonaDate,
  iconLabel,
  isShippedResponseLanguage,
  joinClass,
  localeRows,
  previewTokenEstimate,
  renderSamplePreview,
  responseLanguageOptions,
  templateIsValid,
  templatePromptLabels,
  templateVariables,
  toolMatrixLabels,
} from './persona-options';

const MAX_NAME = 40;
const MAX_DESCRIPTION = 120;
const MAX_NOTES = 500;

interface LocaleDraft {
  locale: string;
  name: string;
  description: string;
  languageNotes: string;
}

interface LocaleFieldError {
  name?: string;
  description?: string;
  languageNotes?: string;
}

type LocaleErrors = Record<string, LocaleFieldError>;

interface Draft {
  name: string;
  description: string;
  icon: string;
  accent: string;
  promptTemplate: string;
  responseLanguage: string;
  languageNotes: string;
  locales: LocaleDraft[];
  toolRules: PersonaToolRuleView[];
  skillDefaults: PersonaSkillDefaultView[];
}

type FieldKey = 'name' | 'description' | 'prompt' | 'languageNotes' | 'tools' | 'skills' | 'form';
type FieldErrors = Partial<Record<FieldKey, string>>;

function localeDraftRows(
  detail: Pick<PersonaDetailView, 'name' | 'description' | 'defaultLocale' | 'locales'> | null,
  fallback: { name?: string; description?: string } = {}
): LocaleDraft[] {
  return localeRows(detail, fallback).map((row) => ({
    locale: row.code,
    name: row.name,
    description: row.description,
    languageNotes: row.languageNotes,
  }));
}

function blankDraft(): Draft {
  return {
    name: '',
    description: '',
    icon: 'sparkles',
    accent: 'neutral',
    promptTemplate: '',
    responseLanguage: 'auto',
    languageNotes: '',
    locales: localeDraftRows(null),
    toolRules: [],
    skillDefaults: [],
  };
}

function draftFromDetail(detail: PersonaDetailView): Draft {
  return {
    name: detail.name,
    description: detail.description,
    icon: detail.icon || 'sparkles',
    accent: detail.accent || 'neutral',
    promptTemplate: detail.promptTemplate,
    responseLanguage: isShippedResponseLanguage(detail.responseLanguage)
      ? detail.responseLanguage || 'auto'
      : 'auto',
    languageNotes: detail.languageNotes,
    locales: localeDraftRows(detail),
    toolRules: detail.toolRules.map((rule) => ({ ...rule })),
    skillDefaults: detail.skillDefaults.map((skill) => ({ ...skill })),
  };
}

function draftKey(draft: Draft): string {
  return JSON.stringify(draft);
}

function allowedToolKeys(draft: Draft): string[] {
  return draft.toolRules
    .filter((rule) => rule.mode === 'allow')
    .map((rule) => rule.toolKey)
    .sort();
}

function normalizeName(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function toInput(draft: Draft): PersonaCreateInput {
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    icon: draft.icon,
    accent: draft.accent,
    promptTemplate: draft.promptTemplate,
    responseLanguage: draft.responseLanguage,
    languageNotes: draft.languageNotes.trim(),
    locales: draft.locales
      .filter(
        (locale) =>
          locale.name.trim() || locale.description.trim() || locale.languageNotes.trim()
      )
      .map((locale) => ({
        locale: locale.locale,
        name: locale.name.trim(),
        description: locale.description.trim(),
        languageNotes: locale.languageNotes.trim(),
      })),
    toolRules: draft.toolRules,
    skillDefaults: draft.skillDefaults,
  };
}

function toolRulesForSelection(selected: string[]): PersonaToolRuleView[] {
  return selected
    .map((toolKey) => ({ toolKey, mode: 'allow' as const }))
    .sort((a, b) => a.toolKey.localeCompare(b.toolKey));
}

export interface PersonaEditorProps {
  personaId: string | null;
  personas: PersonaView[];
  toolCatalog: PersonaToolCatalogEntry[];
  toolRows: ToolCatalogEntry[];
  apps: ToolAppView[];
  onBack: () => void;
  onSaved: (detail: PersonaDetailView) => void;
  onOpenPersona: (id: string) => void;
  onDeleted: () => void;
  onRefresh: () => void;
}

export function PersonaEditor(props: PersonaEditorProps): JSX.Element {
  const isNew = props.personaId === null;
  const [detail, setDetail] = useState<PersonaDetailView | null>(null);
  const [draft, setDraft] = useState<Draft>(() => blankDraft());
  const [initialKey, setInitialKey] = useState<string>(() => draftKey(blankDraft()));
  const [loading, setLoading] = useState<boolean>(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [localeErrors, setLocaleErrors] = useState<LocaleErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [defaultBusy, setDefaultBusy] = useState(false);
  const [compareVersionId, setCompareVersionId] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    if (props.personaId === null) {
      const next = blankDraft();
      setDetail(null);
      setDraft(next);
      setInitialKey(draftKey(next));
      setLoading(false);
      setLoadError(null);
      return;
    }
    const seq = loadSeq.current + 1;
    loadSeq.current = seq;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await window.electronAPI.getPersona(props.personaId);
      if (loadSeq.current !== seq) {
        return;
      }
      if (!result.ok) {
        setLoadError(
          result.error === 'not_found' || result.error === 'disabled'
            ? TEXT.PERSONA_LOAD_ONE_FAILED
            : TEXT.PERSONA_LOAD_ONE_FAILED
        );
        return;
      }
      const next = draftFromDetail(result.persona);
      setDetail(result.persona);
      setDraft(next);
      setInitialKey(draftKey(next));
      setErrors({});
      setLocaleErrors({});
      setFormError(null);
    } catch {
      if (loadSeq.current === seq) {
        setLoadError(TEXT.PERSONA_LOAD_ONE_FAILED);
      }
    } finally {
      if (loadSeq.current === seq) {
        setLoading(false);
      }
    }
  }, [props.personaId]);

  useEffect(() => {
    void load();
  }, [load]);

  const builtIn = detail?.scope === 'built-in';
  const imported = detail?.imported === true;
  const archived = detail?.status === 'archived';
  const readOnly = builtIn || imported || archived;
  const dirty = !isNew && draftKey(draft) !== initialKey;
  const newDirty = isNew && draftKey(draft) !== initialKey;

  const analysis = useMemo(() => analyzeTemplate(draft.promptTemplate), [draft.promptTemplate]);
  const restricted = draft.toolRules.some((rule) => rule.mode === 'allow');
  const selectedToolKeys = useMemo(() => allowedToolKeys(draft), [draft]);
  const toolItems = useMemo(
    () => buildToolItems(props.toolCatalog, props.toolRows),
    [props.toolCatalog, props.toolRows]
  );
  const skillRows = useMemo(
    () => buildSkillRows(props.apps, detail?.skillDefaults ?? []),
    [props.apps, detail?.skillDefaults]
  );
  const showSkills = skillRows.length > 1 || draft.skillDefaults.some((skill) => skill.activation === 'always');
  const localeMeta = useMemo(
    () =>
      new Map(
        localeRows(detail, {
          name: draft.name,
          description: draft.description,
        }).map((row) => [row.code, row])
      ),
    [detail, draft.name, draft.description]
  );
  const preview = useMemo(() => renderSamplePreview(draft.promptTemplate), [draft.promptTemplate]);

  const userPersonas = useMemo(
    () => props.personas.filter((persona) => persona.scope === 'user' && persona.id !== detail?.id),
    [props.personas, detail?.id]
  );
  const builtInDefaultId = useMemo(
    () =>
      props.personas.find((persona) => persona.scope === 'built-in' && persona.key === 'desktop-general')?.id ??
      props.personas.find((persona) => persona.scope === 'built-in')?.id ??
      null,
    [props.personas]
  );

  const setField = useCallback(<K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setNotice(null);
  }, []);

  const setLocaleField = useCallback(
    (locale: string, key: keyof LocaleDraft, value: string) => {
      setDraft((prev) => ({
        ...prev,
        locales: prev.locales.map((row) =>
          row.locale === locale ? { ...row, [key]: value } : row
        ),
      }));
      setNotice(null);
    },
    []
  );

  const validate = useCallback((): { fields: FieldErrors; locales: LocaleErrors } => {
    const next: FieldErrors = {};
    const localeNext: LocaleErrors = {};
    const name = draft.name.trim();
    if (!name) {
      next.name = TEXT.PERSONA_FIELD_NAME_REQUIRED;
    } else if (name.length > MAX_NAME) {
      next.name = TEXT.PERSONA_FIELD_NAME_TOO_LONG;
    } else if (userPersonas.some((persona) => normalizeName(persona.name) === normalizeName(name))) {
      next.name = TEXT.PERSONA_FIELD_NAME_DUPLICATE;
    }
    if (draft.description.length > MAX_DESCRIPTION) {
      next.description = interpolate(TEXT.PERSONA_CHAR_LIMIT, { max: MAX_DESCRIPTION });
    }
    if (draft.languageNotes.length > MAX_NOTES) {
      next.languageNotes = interpolate(TEXT.PERSONA_CHAR_LIMIT, { max: MAX_NOTES });
    }
    if (!templateIsValid(analysis)) {
      next.prompt = TEXT.PERSONA_UNSUPPORTED_SYNTAX;
    }
    if (restricted && selectedToolKeys.length === 0) {
      next.tools = TEXT.PERSONA_TOOLS_SELECT_ONE;
    }
    for (const locale of draft.locales) {
      const row: LocaleFieldError = {};
      const hasContent =
        Boolean(locale.name.trim()) ||
        Boolean(locale.description.trim()) ||
        Boolean(locale.languageNotes.trim());
      if (hasContent && !locale.name.trim()) {
        row.name = TEXT.PERSONA_FIELD_NAME_REQUIRED;
      } else if (locale.name.trim().length > MAX_NAME) {
        row.name = TEXT.PERSONA_FIELD_NAME_TOO_LONG;
      }
      if (locale.description.length > MAX_DESCRIPTION) {
        row.description = interpolate(TEXT.PERSONA_CHAR_LIMIT, { max: MAX_DESCRIPTION });
      }
      if (locale.languageNotes.length > MAX_NOTES) {
        row.languageNotes = interpolate(TEXT.PERSONA_CHAR_LIMIT, { max: MAX_NOTES });
      }
      if (Object.keys(row).length > 0) {
        localeNext[locale.locale] = row;
      }
    }
    return { fields: next, locales: localeNext };
  }, [analysis, draft, restricted, selectedToolKeys.length, userPersonas]);

  const focusFirstError = useCallback((next: FieldErrors) => {
    if (next.name) {
      nameRef.current?.focus();
      return;
    }
    if (next.prompt) {
      promptRef.current?.focus();
    }
  }, []);

  const save = useCallback(async () => {
    if (saving || readOnly) {
      return;
    }
    const { fields: next, locales: nextLocaleErrors } = validate();
    setErrors(next);
    setLocaleErrors(nextLocaleErrors);
    setFormError(null);
    setNotice(null);
    if (Object.keys(next).length > 0 || Object.keys(nextLocaleErrors).length > 0) {
      setNotice(TEXT.PERSONA_SAVE_BLOCKED);
      focusFirstError(next);
      return;
    }
    setSaving(true);
    try {
      const input = toInput(draft);
      const result =
        detail === null
          ? await window.electronAPI.createPersona(input)
          : await window.electronAPI.updatePersona(detail.id, input);
      if (!result.ok) {
        applyOperationError(result.error, result.key, result.reason, setErrors, setFormError);
        return;
      }
      setDetail(result.persona);
      const stored = draftFromDetail(result.persona);
      setDraft(stored);
      setInitialKey(draftKey(stored));
      setSavedOnce(true);
      props.onSaved(result.persona);
    } catch {
      setFormError(TEXT.PERSONA_SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }, [detail, draft, focusFirstError, props, readOnly, saving, validate]);

  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const effectivelyDirty = dirty || newDirty;
  useEffect(() => {
    if (!effectivelyDirty) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [effectivelyDirty]);

  const requestBack = useCallback(() => {
    if (effectivelyDirty) {
      setConfirmDiscard(true);
      return;
    }
    props.onBack();
  }, [effectivelyDirty, props]);

  const setDefault = useCallback(
    async (checked: boolean) => {
      if (!detail || detail.status !== 'published') {
        return;
      }
      setDefaultBusy(true);
      setFormError(null);
      try {
        const target = checked ? detail.id : builtInDefaultId;
        if (!target) {
          setFormError(TEXT.PERSONA_DEFAULT_FAILED);
          return;
        }
        const result = await window.electronAPI.setPersonaDefault({ personaId: target });
        if (!result.ok) {
          setFormError(TEXT.PERSONA_DEFAULT_FAILED);
          return;
        }
        setDetail((prev) =>
          prev ? { ...prev, isDefault: result.defaultPersonaId === prev.id } : prev
        );
        setNotice(TEXT.PERSONA_DEFAULT_SET);
        props.onRefresh();
      } catch {
        setFormError(TEXT.PERSONA_DEFAULT_FAILED);
      } finally {
        setDefaultBusy(false);
      }
    },
    [builtInDefaultId, detail, props]
  );

  const duplicate = useCallback(async () => {
    if (!detail?.copyable) {
      return;
    }
    setFormError(null);
    setNotice(null);
    try {
      const result = await window.electronAPI.duplicatePersona(detail.id);
      if (!result.ok) {
        applyOperationError(result.error, result.key, result.reason, setErrors, setFormError);
        return;
      }
      const dropped = result.droppedTools?.length
        ? interpolate(TEXT.PERSONA_DUPLICATE_DROPPED, { count: result.droppedTools.length })
        : TEXT.PERSONA_DUPLICATED;
      setNotice(dropped);
      props.onRefresh();
      props.onOpenPersona(result.persona.id);
    } catch {
      setFormError(TEXT.PERSONA_DUPLICATE_FAILED);
    }
  }, [detail, props]);

  const remove = useCallback(async () => {
    if (!detail || detail.scope !== 'user' || detail.imported) {
      return;
    }
    setDeleting(true);
    setFormError(null);
    try {
      const result = await window.electronAPI.deletePersona(detail.id);
      if (!result.ok) {
        setFormError(TEXT.PERSONA_DELETE_FAILED);
        return;
      }
      setConfirmDelete(false);
      props.onDeleted();
    } catch {
      setFormError(TEXT.PERSONA_DELETE_FAILED);
    } finally {
      setDeleting(false);
    }
  }, [detail, props]);

  const currentVersion = detail?.versions.find((version) => version.id === detail.currentVersionId) ?? null;
  const compareVersion = detail?.versions.find((version) => version.id === compareVersionId) ?? null;
  const selectedAccent = PERSONA_ACCENTS.includes(draft.accent as (typeof PERSONA_ACCENTS)[number])
    ? draft.accent
    : null;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm opacity-70" role="status">
        <Spinner size="md" />
        {TEXT.PERSONA_LOADING}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4 py-6">
        <ErrorBanner
          message={loadError}
          action={
            <Button size="sm" variant="outline" onClick={() => void load()}>
              {TEXT.PERSONA_RETRY}
            </Button>
          }
        />
        <Button variant="outline" size="sm" onClick={props.onBack}>
          {TEXT.PERSONA_EDITOR_BACK}
        </Button>
      </div>
    );
  }

  const title = isNew ? TEXT.PERSONA_EDITOR_NEW_TITLE : detail?.name || TEXT.PERSONA_EDITOR_TITLE;
  const scopeBadge = detail ? (builtIn ? TEXT.PERSONA_SCOPE_BUILTIN : TEXT.PERSONA_SCOPE_USER) : null;

  return (
    <div className="space-y-6 pb-6" data-capture="persona-editor">
      <SettingsPageHeader
        icon={Bot}
        title={title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {scopeBadge && <Badge variant={builtIn ? 'secondary' : 'outline'}>{scopeBadge}</Badge>}
            {detail?.version !== null && detail?.version !== undefined && (
              <span className="text-xs opacity-60">
                {interpolate(TEXT.PERSONA_HISTORY_VERSION, { version: detail.version })}
              </span>
            )}
            {imported && <Badge variant="outline">{TEXT.PERSONA_IMPORTED_BADGE}</Badge>}
            {readOnly && <Badge variant="outline">{TEXT.PERSONA_READ_ONLY}</Badge>}
          </span>
        }
        status={
          <span role="status" aria-live="polite" className="text-xs opacity-60">
            {saving
              ? TEXT.PERSONA_EDITOR_SAVING
              : effectivelyDirty
                ? TEXT.PERSONA_EDITOR_DIRTY
                : savedOnce
                  ? TEXT.PERSONA_EDITOR_SAVED
                  : ''}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={requestBack}>
              {TEXT.PERSONA_EDITOR_BACK}
            </Button>
            {!readOnly && (
              <Button size="sm" onClick={() => void save()} disabled={saving} loading={saving}>
                <Save className="mr-1 h-3.5 w-3.5" aria-hidden />
                {TEXT.PERSONA_EDITOR_SAVE}
              </Button>
            )}
            {detail?.copyable && (
              <Button variant="outline" size="sm" onClick={() => void duplicate()}>
                <Copy className="mr-1 h-3.5 w-3.5" aria-hidden />
                {interpolate(TEXT.PERSONA_DUPLICATE, { name: detail.name })}
              </Button>
            )}
            {detail && detail.scope === 'user' && !detail.imported && (
              <Button variant="outline" size="sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden />
                {TEXT.PERSONA_DELETE_CONFIRM}
              </Button>
            )}
          </div>
        }
      />

      {readOnly && (
        <p className="rounded-md border border-[var(--as-border)] bg-[var(--as-muted)] px-3 py-2 text-xs opacity-80">
          {builtIn
            ? TEXT.PERSONA_EDITOR_BUILTIN_HINT
            : imported
              ? TEXT.PERSONA_EDITOR_IMPORTED_HINT
              : TEXT.PERSONA_EDITOR_ARCHIVED_HINT}
        </p>
      )}

      {formError && <ErrorBanner message={formError} />}
      {notice && (
        <p role="status" aria-live="polite" className="text-xs opacity-70">
          {notice}
        </p>
      )}

      <form
        className="space-y-6"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void save();
        }}
      >
        <section className="grid gap-4 md:grid-cols-2">
          <div className="space-y-4">
            <Input
              id="persona-name"
              ref={nameRef}
              label={TEXT.PERSONA_FIELD_NAME}
              value={draft.name}
              onChange={(event) => setField('name', event.target.value)}
              maxLength={MAX_NAME}
              hint={interpolate(TEXT.PERSONA_CHAR_COUNT, {
                count: draft.name.length,
                max: MAX_NAME,
              })}
              error={errors.name}
              disabled={readOnly}
              autoComplete="off"
            />
            <Input
              id="persona-description"
              label={TEXT.PERSONA_FIELD_DESCRIPTION}
              value={draft.description}
              onChange={(event) => setField('description', event.target.value)}
              maxLength={MAX_DESCRIPTION}
              hint={TEXT.PERSONA_FIELD_DESCRIPTION_HINT}
              error={errors.description}
              disabled={readOnly}
              autoComplete="off"
            />
          </div>
          <div className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{TEXT.PERSONA_FIELD_ICON}</legend>
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(PERSONA_ICONS).map((key) => {
                  const Icon = PERSONA_ICONS[key as keyof typeof PERSONA_ICONS];
                  return (
                    <label
                      key={key}
                      className={joinClass(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors focus-within:ring-2 focus-within:ring-[var(--as-focus-ring)]',
                        draft.icon === key
                          ? 'border-[var(--as-primary)] bg-[var(--as-primary)]/10'
                          : 'border-[var(--as-border)]',
                        readOnly && 'cursor-not-allowed opacity-60'
                      )}
                    >
                      <input
                        type="radio"
                        name="persona-icon"
                        value={key}
                        checked={draft.icon === key}
                        onChange={() => setField('icon', key)}
                        className="sr-only"
                        disabled={readOnly}
                      />
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                      <span>{iconLabel(key)}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{TEXT.PERSONA_FIELD_ACCENT}</legend>
              <div className="flex flex-wrap gap-1.5">
                {PERSONA_ACCENTS.map((token) => (
                  <label
                    key={token}
                    className={joinClass(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors focus-within:ring-2 focus-within:ring-[var(--as-focus-ring)]',
                      selectedAccent === token
                        ? 'border-[var(--as-primary)] bg-[var(--as-primary)]/10'
                        : 'border-[var(--as-border)]',
                      readOnly && 'cursor-not-allowed opacity-60'
                    )}
                  >
                    <input
                      type="radio"
                      name="persona-accent"
                      value={token}
                      checked={selectedAccent === token}
                      onChange={() => setField('accent', token)}
                      className="sr-only"
                      disabled={readOnly}
                    />
                    <span className={joinClass('size-3 rounded-full', accentSwatchClass(token))} aria-hidden />
                    <span>{accentLabel(token)}</span>
                  </label>
                ))}
              </div>
              {selectedAccent === null && (
                <p className="text-xs opacity-60">{TEXT.PERSONA_ACCENT_OLDER}</p>
              )}
            </fieldset>
          </div>
        </section>

        <section>
          <TemplatePromptField
            ref={promptRef}
            id="persona-instructions"
            value={draft.promptTemplate}
            onChange={(value) => {
              setField('promptTemplate', value);
              setErrors((prev) => (prev.prompt ? { ...prev, prompt: undefined } : prev));
            }}
            variables={templateVariables()}
            maxLength={8192}
            softMax={4000}
            rows={8}
            labels={templatePromptLabels()}
            error={errors.prompt}
            disabled={readOnly}
            preview={
              preview === null ? (
                <p className="text-xs opacity-70">{TEXT.PERSONA_PREVIEW_INVALID}</p>
              ) : preview ? (
                <div className="space-y-2">
                  <p className="whitespace-pre-wrap">{preview}</p>
                  <p className="text-xs opacity-60">
                    {interpolate(TEXT.PERSONA_PREVIEW_TOKENS, {
                      count: previewTokenEstimate(preview),
                    })}
                  </p>
                </div>
              ) : (
                <p className="text-xs opacity-60">{TEXT.PERSONA_PREVIEW_EMPTY}</p>
              )
            }
          />
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="block font-medium">{TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE}</span>
            <select
              value={draft.responseLanguage}
              aria-label={TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE}
              onChange={(event) => setField('responseLanguage', event.target.value)}
              disabled={readOnly}
              className="h-9 w-full rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)] px-2 text-sm text-[var(--as-fg)] focus-visible:border-[var(--as-focus-ring)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--as-focus-ring)] disabled:opacity-50"
            >
              {responseLanguageOptions().map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <span className="block text-xs opacity-60">
              {TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE_HINT}
            </span>
          </label>
          <Textarea
            id="persona-language-notes"
            label={TEXT.PERSONA_FIELD_LANGUAGE_NOTES}
            value={draft.languageNotes}
            onChange={(event) => setField('languageNotes', event.target.value)}
            maxLength={MAX_NOTES}
            rows={3}
            hint={TEXT.PERSONA_FIELD_LANGUAGE_NOTES_HINT}
            error={errors.languageNotes}
            disabled={readOnly}
          />
        </section>

        <section className="space-y-3 border-t border-[var(--as-border)] pt-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold">{TEXT.PERSONA_FIELD_TOOLS}</h2>
              <p className="max-w-xl text-xs opacity-60">{TEXT.PERSONA_TOOLS_INTRO}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void window.electronAPI.onSettingsOpen({ tab: 'tools' })}
            >
              {TEXT.PERSONA_TOOLS_MANAGE}
            </Button>
          </div>
          <SwitchRow
            label={TEXT.PERSONA_TOOLS_RESTRICT}
            currentValue={TEXT.PERSONA_TOOLS_RESTRICT_HINT}
            checked={restricted}
            disabled={readOnly}
            onCheckedChange={(checked) => {
              if (checked) {
                setField('toolRules', toolRulesForSelection(defaultToolKeys(props.toolCatalog)));
              } else {
                setField('toolRules', []);
              }
              setErrors((prev) => ({ ...prev, tools: undefined }));
            }}
          />
          {restricted ? (
            toolItems.length === 0 ? (
              <p className="text-xs opacity-60">{TEXT.PERSONA_TOOLS_EMPTY}</p>
            ) : (
              <ToolAccessMatrix
                items={toolItems}
                selected={selectedToolKeys}
                onChange={(selected) => setField('toolRules', toolRulesForSelection(selected))}
                labels={toolMatrixLabels()}
              />
            )
          ) : null}
          {errors.tools && (
            <p role="alert" className="text-xs font-medium text-[var(--as-danger)]">
              {errors.tools}
            </p>
          )}
        </section>

        {(showSkills || skillRows.length > 0) && (
          <section className="space-y-2 border-t border-[var(--as-border)] pt-4">
            <h2 className="text-sm font-semibold">{TEXT.PERSONA_SKILLS_TITLE}</h2>
            <p className="text-xs opacity-60">{TEXT.PERSONA_SKILLS_HINT}</p>
            <div className="space-y-2">
              {skillRows.map((skill) => (
                <label
                  key={skill.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--as-border)] px-3 py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{skill.name}</span>
                    {skill.orphan && (
                      <span className="block text-[11px] opacity-60">{skill.key}</span>
                    )}
                  </span>
                  <select
                    aria-label={interpolate(TEXT.PERSONA_SKILLS_ROW_LABEL, { name: skill.name })}
                    value={skill.activation}
                    disabled={readOnly}
                    onChange={(event) => {
                      const activation = event.target.value === 'always' ? 'always' : 'off';
                      setField(
                        'skillDefaults',
                        draft.skillDefaults.some((entry) => entry.skillKey === skill.key)
                          ? draft.skillDefaults.map((entry) =>
                              entry.skillKey === skill.key ? { ...entry, activation } : entry
                            )
                          : [...draft.skillDefaults, { skillKey: skill.key, activation, priority: 0 }]
                      );
                    }}
                    className="h-8 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)] px-2 text-xs"
                  >
                    <option value="always">{TEXT.PERSONA_SKILLS_ALWAYS}</option>
                    <option value="off">{TEXT.PERSONA_SKILLS_OFF}</option>
                  </select>
                </label>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-3 border-t border-[var(--as-border)] pt-4" aria-labelledby="persona-locales-heading">
          <div className="space-y-1">
            <h2 id="persona-locales-heading" className="text-sm font-semibold">
              {TEXT.PERSONA_LOCALES_TITLE}
            </h2>
            <p className="text-xs opacity-60">{TEXT.PERSONA_LOCALES_HINT}</p>
          </div>
          <div className="space-y-3">
            {draft.locales.map((locale) => {
              const meta = localeMeta.get(locale.locale);
              const label = meta?.label ?? locale.locale;
              const localized =
                Boolean(locale.name.trim()) ||
                Boolean(locale.description.trim()) ||
                Boolean(locale.languageNotes.trim());
              const errorsForRow = localeErrors[locale.locale];
              return (
                <fieldset
                  key={locale.locale}
                  className="space-y-2 rounded-md border border-[var(--as-border)] p-3"
                >
                  <legend className="flex flex-wrap items-center gap-2 px-1 text-sm font-medium">
                    <bdi>{label}</bdi>
                    {meta?.isSource ? (
                      <Badge variant="outline">{TEXT.PERSONA_LOCALES_SOURCE}</Badge>
                    ) : localized ? (
                      <span className="flex flex-wrap gap-1">
                        <Badge variant="outline">{TEXT.PERSONA_LOCALES_LOCALIZED}</Badge>
                        {meta?.source === 'machine' && (
                          <Badge variant="outline">{TEXT.PERSONA_LOCALES_MACHINE}</Badge>
                        )}
                      </span>
                    ) : (
                      <Badge variant="secondary">{TEXT.PERSONA_LOCALES_NOT_LOCALIZED}</Badge>
                    )}
                  </legend>
                  <Input
                    id={`persona-locale-${locale.locale}-name`}
                    label={`${label} ${TEXT.PERSONA_FIELD_NAME}`}
                    value={locale.name}
                    onChange={(event) =>
                      setLocaleField(locale.locale, 'name', event.target.value)
                    }
                    placeholder={meta?.inheritedName || undefined}
                    maxLength={MAX_NAME}
                    error={errorsForRow?.name}
                    disabled={readOnly}
                    autoComplete="off"
                  />
                  <Input
                    id={`persona-locale-${locale.locale}-description`}
                    label={`${label} ${TEXT.PERSONA_FIELD_DESCRIPTION}`}
                    value={locale.description}
                    onChange={(event) =>
                      setLocaleField(locale.locale, 'description', event.target.value)
                    }
                    placeholder={meta?.inheritedDescription || undefined}
                    maxLength={MAX_DESCRIPTION}
                    error={errorsForRow?.description}
                    disabled={readOnly}
                    autoComplete="off"
                  />
                  <Textarea
                    id={`persona-locale-${locale.locale}-notes`}
                    label={`${label} ${TEXT.PERSONA_FIELD_LANGUAGE_NOTES}`}
                    value={locale.languageNotes}
                    onChange={(event) =>
                      setLocaleField(locale.locale, 'languageNotes', event.target.value)
                    }
                    maxLength={MAX_NOTES}
                    rows={2}
                    error={errorsForRow?.languageNotes}
                    disabled={readOnly}
                  />
                </fieldset>
              );
            })}
          </div>
        </section>

        {detail && (
          <section className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--as-border)] pt-4">
            <SwitchRow
              label={TEXT.PERSONA_DEFAULT_SWITCH}
              currentValue={TEXT.PERSONA_DEFAULT_SWITCH_HINT}
              checked={detail.isDefault}
              disabled={detail.status !== 'published' || defaultBusy}
              onCheckedChange={(checked) => void setDefault(checked)}
            />
          </section>
        )}

        {detail && detail.versions.length > 0 && (
          <section className="space-y-2 border-t border-[var(--as-border)] pt-4" aria-labelledby="persona-history-heading">
            <h2 id="persona-history-heading" className="text-sm font-semibold">
              {TEXT.PERSONA_HISTORY_TITLE}
            </h2>
            <ul className="space-y-1">
              {detail.versions.map((version) => (
                <li key={version.id} className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--as-border)] px-3 py-1.5 text-xs">
                  <span className="font-medium">
                    {interpolate(TEXT.PERSONA_HISTORY_VERSION, { version: version.version })}
                  </span>
                  <span className="opacity-60">{formatPersonaDate(version.createdAt)}</span>
                  {version.id === detail.currentVersionId && (
                    <Badge variant="outline">{TEXT.PERSONA_HISTORY_CURRENT}</Badge>
                  )}
                  {version.id !== detail.currentVersionId && currentVersion && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[11px]"
                      onClick={() =>
                        setCompareVersionId((prev) => (prev === version.id ? null : version.id))
                      }
                    >
                      {TEXT.PERSONA_HISTORY_COMPARE}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {compareVersion && currentVersion && (
              <div role="region" aria-label={TEXT.PERSONA_HISTORY_DIFF_LABEL} className="pt-1">
                <TextDiffView
                  original={compareVersion.promptTemplate}
                  suggested={currentVersion.promptTemplate}
                  labels={{
                    original: TEXT.PERSONA_DIFF_ORIGINAL,
                    suggested: TEXT.PERSONA_DIFF_CURRENT,
                    unchangedLines: (count) =>
                      interpolate(TEXT.PERSONA_DIFF_UNCHANGED, { count }),
                    showLess: TEXT.PERSONA_DIFF_SHOW_LESS,
                    prevChange: TEXT.PERSONA_DIFF_PREV,
                    nextChange: TEXT.PERSONA_DIFF_NEXT,
                    changePosition: (index, total) =>
                      interpolate(TEXT.PERSONA_DIFF_POSITION, { index, total }),
                  }}
                  bodyClassName="max-h-64"
                />
              </div>
            )}
          </section>
        )}

        {!readOnly && (
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={saving} loading={saving}>
              <Save className="mr-1 h-3.5 w-3.5" aria-hidden />
              {TEXT.PERSONA_EDITOR_SAVE}
            </Button>
          </div>
        )}
      </form>

      <ConfirmationModal
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title={TEXT.PERSONA_DISCARD_TITLE}
        description={TEXT.PERSONA_DISCARD_DESCRIPTION}
        confirmLabel={TEXT.PERSONA_DISCARD_CONFIRM}
        cancelLabel={TEXT.PERSONA_DISCARD_CANCEL}
        onConfirm={() => {
          setConfirmDiscard(false);
          props.onBack();
        }}
      />
      <ConfirmationModal
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={interpolate(TEXT.PERSONA_DELETE_TITLE, { name: detail?.name ?? '' })}
        description={TEXT.PERSONA_DELETE_DESCRIPTION}
        confirmLabel={TEXT.PERSONA_DELETE_CONFIRM}
        destructive
        busy={deleting}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

function applyOperationError(
  error: PersonaErrorCode,
  key: string | undefined,
  reason: string | undefined,
  setErrors: (updater: (prev: FieldErrors) => FieldErrors) => void,
  setFormError: (message: string | null) => void
): void {
  switch (error) {
    case 'duplicate_name':
      setErrors((prev) => ({ ...prev, name: TEXT.PERSONA_FIELD_NAME_DUPLICATE }));
      return;
    case 'tool_unavailable':
      setErrors((prev) => ({
        ...prev,
        tools: interpolate(TEXT.PERSONA_TOOLS_SAVE_ERROR, {
          key: key ?? '',
          reason: reason ?? '',
        }),
      }));
      return;
    case 'activation_unsupported':
      setErrors((prev) => ({ ...prev, skills: TEXT.PERSONA_SKILLS_HINT }));
      return;
    case 'invalid_input':
      if (reason === 'unknown_variable' && key) {
        setErrors((prev) => ({
          ...prev,
          prompt: interpolate(TEXT.PERSONA_UNKNOWN_TOKENS, { tokens: key }),
        }));
        return;
      }
      if (reason === 'template_too_large' || reason === 'template') {
        setErrors((prev) => ({
          ...prev,
          prompt: interpolate(TEXT.PERSONA_OVER_LIMIT, { max: 8192 }),
        }));
        return;
      }
      if (reason === 'name') {
        setErrors((prev) => ({ ...prev, name: TEXT.PERSONA_FIELD_NAME_REQUIRED }));
        return;
      }
      if (reason === 'description') {
        setErrors((prev) => ({
          ...prev,
          description: interpolate(TEXT.PERSONA_CHAR_LIMIT, { max: MAX_DESCRIPTION }),
        }));
        return;
      }
      if (reason === 'language_notes') {
        setErrors((prev) => ({
          ...prev,
          languageNotes: interpolate(TEXT.PERSONA_CHAR_LIMIT, { max: MAX_NOTES }),
        }));
        return;
      }
      setFormError(TEXT.PERSONA_SAVE_FAILED);
      return;
    case 'invalid_locale':
    case 'duplicate_locale':
    case 'prompt_unsupported':
      setFormError(TEXT.PERSONA_SAVE_FAILED);
      return;
    case 'read_only':
    case 'disabled':
      setFormError(TEXT.PERSONA_READ_ONLY);
      return;
    case 'not_found':
      setFormError(TEXT.PERSONA_LOAD_ONE_FAILED);
      return;
    default:
      setFormError(TEXT.PERSONA_SAVE_FAILED);
  }
}
