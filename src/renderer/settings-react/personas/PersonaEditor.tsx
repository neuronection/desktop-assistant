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
import { Combobox } from '@neuronection/assistant-ui/combobox';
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
import {
  PersonaAccentPicker,
  PersonaAvatarPicker,
  PersonaIconPicker,
  PersonaResponseLanguageField,
  PersonaTagEditor,
  PERSONA_MAX_TAGS,
} from '@neuronection/assistant-ui/persona-fields';
import {
  PersonaLocalesEditor,
  type PersonaLocaleRow,
  type PersonaLocalesEditorLabels,
} from '@neuronection/assistant-ui/persona-locales';
import {
  PersonaVersionHistory,
  type PersonaVersion,
  type PersonaVersionHistoryLabels,
} from '@neuronection/assistant-ui/persona-version-history';
import { localeOptions } from '@neuronection/assistant-ui/languages';
import { personaActionRules } from '@neuronection/assistant-ui/persona-list';
import { Bot, Copy, Save, Trash2 } from 'lucide-react';
import type { ToolAppView } from '@shared/apps';
import { TEXT, interpolate } from '@shared/constants/text';
import { SHIPPED_LOCALES } from '@shared/i18n';
import {
  PERSONA_ICON_TOKENS,
  normalizePersonaAccentToken,
  normalizePersonaIconToken,
} from '@shared/personas';
import type {
  PersonaCreateInput,
  PersonaDetailView,
  PersonaErrorCode,
  PersonaSkillDefaultView,
  PersonaTag,
  PersonaToolCatalogEntry,
  PersonaToolRuleView,
  PersonaView,
} from '@shared/types';
import type { ToolCatalogEntry } from '@shared/turns';
import {
  PERSONA_ACCENTS,
  PERSONA_ICONS,
  accentLabel,
  analyzeTemplate,
  buildSkillRows,
  buildToolItems,
  defaultToolKeys,
  formatPersonaDate,
  iconLabel,
  isShippedResponseLanguage,
  previewTokenEstimate,
  renderSamplePreview,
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
  /** Only machine provenance is client-declarable; authored is implicit. */
  source?: 'machine';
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
  avatar: string | null;
  tags: PersonaTag[];
  promptTemplate: string;
  responseLanguage: string;
  languageNotes: string;
  defaultLocale: string;
  locales: LocaleDraft[];
  toolRules: PersonaToolRuleView[];
  skillDefaults: PersonaSkillDefaultView[];
}

type FieldKey = 'name' | 'description' | 'prompt' | 'languageNotes' | 'tools' | 'skills' | 'form';
type FieldErrors = Partial<Record<FieldKey, string>>;

function localeDraftRows(
  detail: Pick<PersonaDetailView, 'defaultLocale' | 'locales'> | null,
  sourceLocale: string
): LocaleDraft[] {
  if (!detail) {
    return [];
  }
  const rowsByLocale = new Map<string, LocaleDraft>();
  for (const entry of detail.locales) {
    if (entry.locale === sourceLocale) {
      continue;
    }
    rowsByLocale.set(entry.locale, {
      locale: entry.locale,
      name: entry.name,
      description: entry.description,
      languageNotes: entry.languageNotes,
      ...(entry.source === 'machine' ? { source: 'machine' as const } : {}),
    });
  }
  return [...rowsByLocale.values()];
}

function blankDraft(): Draft {
  return {
    name: '',
    description: '',
    icon: 'sparkles',
    accent: 'neutral',
    avatar: null,
    tags: [],
    promptTemplate: '',
    responseLanguage: 'auto',
    languageNotes: '',
    defaultLocale: 'en',
    locales: [],
    toolRules: [],
    skillDefaults: [],
  };
}

function draftFromDetail(detail: PersonaDetailView): Draft {
  const defaultLocale = detail.defaultLocale || 'en';
  return {
    name: detail.name,
    description: detail.description,
    icon: normalizePersonaIconToken(detail.icon),
    accent: normalizePersonaAccentToken(detail.accent),
    avatar: detail.avatar?.dataUrl ?? null,
    tags: detail.tags.map((tag) => ({ ...tag })),
    promptTemplate: detail.promptTemplate,
    responseLanguage: isShippedResponseLanguage(detail.responseLanguage)
      ? detail.responseLanguage || 'auto'
      : 'auto',
    languageNotes: detail.languageNotes,
    defaultLocale,
    locales: localeDraftRows(detail, defaultLocale),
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
    icon: normalizePersonaIconToken(draft.icon),
    accent: normalizePersonaAccentToken(draft.accent),
    avatar: draft.avatar ? { dataUrl: draft.avatar } : null,
    tags: draft.tags,
    promptTemplate: draft.promptTemplate,
    responseLanguage: draft.responseLanguage,
    languageNotes: draft.languageNotes.trim(),
    defaultLocale: draft.defaultLocale,
    locales: draft.locales
      .filter(
        (locale) =>
          locale.locale !== draft.defaultLocale &&
          (locale.name.trim() || locale.description.trim() || locale.languageNotes.trim())
      )
      .map((locale) => ({
        locale: locale.locale,
        name: locale.name.trim(),
        description: locale.description.trim(),
        languageNotes: locale.languageNotes.trim(),
        ...(locale.source === 'machine' ? { source: 'machine' as const } : {}),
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

function localeEditorLabels(): Partial<PersonaLocalesEditorLabels> {
  return {
    title: TEXT.PERSONA_LOCALES_TITLE,
    localeSwitcherLabel: TEXT.PERSONA_LOCALES_SWITCHER,
    localeOptionLabel: (endonym, code, badge) =>
      badge
        ? interpolate(TEXT.PERSONA_LOCALES_OPTION, { native: endonym, code, badge })
        : interpolate(TEXT.PERSONA_LOCALES_OPTION_NO_BADGE, { native: endonym, code }),
    sourceBadge: TEXT.PERSONA_LOCALES_SOURCE,
    authoredBadge: TEXT.PERSONA_LOCALES_AUTHORED,
    machineBadge: TEXT.PERSONA_LOCALES_MACHINE,
    needsReviewBadge: TEXT.PERSONA_LOCALES_NEEDS_REVIEW,
    notLocalizedBadge: TEXT.PERSONA_LOCALES_NOT_LOCALIZED,
    publishedBadge: TEXT.PERSONA_LOCALES_PUBLISHED,
    sourceLanguageLabel: TEXT.PERSONA_LOCALES_SOURCE_LANGUAGE,
    sourceLanguagePlaceholder: TEXT.PERSONA_LOCALES_SOURCE_PLACEHOLDER,
    sourceLanguageDisabledHint: TEXT.PERSONA_LOCALES_SOURCE_DISABLED,
    nameLabel: TEXT.PERSONA_FIELD_NAME,
    descriptionLabel: TEXT.PERSONA_FIELD_DESCRIPTION,
    languageNotesLabel: TEXT.PERSONA_FIELD_LANGUAGE_NOTES,
    sourceFallback: (value) => interpolate(TEXT.PERSONA_LOCALES_SOURCE_FALLBACK, { value }),
    nameTooLong: (max) => interpolate(TEXT.PERSONA_LOCALES_NAME_TOO_LONG, { max }),
    descriptionTooLong: (max) => interpolate(TEXT.PERSONA_LOCALES_DESCRIPTION_TOO_LONG, { max }),
    languageNotesTooLong: (max) => interpolate(TEXT.PERSONA_LOCALES_NOTES_TOO_LONG, { max }),
    addLocaleLabel: TEXT.PERSONA_LOCALES_ADD_LABEL,
    addLocalePlaceholder: TEXT.PERSONA_LOCALES_ADD_PLACEHOLDER,
    addLocale: TEXT.PERSONA_LOCALES_ADD,
    removeLocale: TEXT.PERSONA_LOCALES_REMOVE,
    removeNamed: (locale) => interpolate(TEXT.PERSONA_LOCALES_REMOVE_NAMED, { locale }),
    empty: TEXT.PERSONA_LOCALES_EMPTY,
  };
}

function versionHistoryLabels(): Partial<PersonaVersionHistoryLabels> {
  return {
    title: TEXT.PERSONA_HISTORY_TITLE,
    empty: TEXT.PERSONA_HISTORY_EMPTY,
    versionLabel: (version) => interpolate(TEXT.PERSONA_HISTORY_VERSION, { version }),
    publishedBadge: TEXT.PERSONA_STATUS_PUBLISHED,
    currentBadge: TEXT.PERSONA_HISTORY_CURRENT,
    compare: TEXT.PERSONA_HISTORY_COMPARE,
    compareNamed: (version) => interpolate(TEXT.PERSONA_HISTORY_COMPARE_NAMED, { version }),
    diffLabel: TEXT.PERSONA_HISTORY_DIFF_LABEL,
    diffEmpty: TEXT.PERSONA_HISTORY_DIFF_EMPTY,
  };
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
  /** Reports the effective dirty state so the settings shell can guard tab/route changes. */
  onDirtyChange?: (dirty: boolean) => void;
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
  const [confirmDiscardRoute, setConfirmDiscardRoute] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [defaultBusy, setDefaultBusy] = useState(false);
  const [compareVersionId, setCompareVersionId] = useState<string | null>(null);
  const [activeLocale, setActiveLocale] = useState<string>('en');
  const [reviewing, setReviewing] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const loadSeq = useRef(0);
  const loadedPersonaIdRef = useRef<string | null | undefined>(undefined);

  const builtIn = detail?.scope === 'built-in';
  const imported = detail?.imported === true;
  const archived = detail?.status === 'archived';
  const readOnly = builtIn || imported || archived;
  const dirty = !isNew && draftKey(draft) !== initialKey;
  const newDirty = isNew && draftKey(draft) !== initialKey;
  const effectivelyDirty = dirty || newDirty;
  const onDirtyChangeRef = useRef(props.onDirtyChange);
  onDirtyChangeRef.current = props.onDirtyChange;

  const load = useCallback(async () => {
    if (props.personaId === null) {
      const next = blankDraft();
      setDetail(null);
      setDraft(next);
      setInitialKey(draftKey(next));
      setActiveLocale(next.defaultLocale);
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
        setLoadError(TEXT.PERSONA_LOAD_ONE_FAILED);
        return;
      }
      const next = draftFromDetail(result.persona);
      setDetail(result.persona);
      setDraft(next);
      setInitialKey(draftKey(next));
      setActiveLocale(next.locales[0]?.locale ?? next.defaultLocale);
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
    const nextId = props.personaId;
    if (loadedPersonaIdRef.current === undefined) {
      loadedPersonaIdRef.current = nextId;
      void load();
      return;
    }
    if (loadedPersonaIdRef.current === nextId) {
      return;
    }
    if (effectivelyDirty) {
      setConfirmDiscardRoute(true);
      return;
    }
    loadedPersonaIdRef.current = nextId;
    void load();
  }, [effectivelyDirty, load, props.personaId]);

  useEffect(() => {
    onDirtyChangeRef.current?.(effectivelyDirty);
  }, [effectivelyDirty]);

  useEffect(
    () => () => {
      onDirtyChangeRef.current?.(false);
    },
    []
  );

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
      if (locale.locale === draft.defaultLocale) {
        continue;
      }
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

  const reviewLocale = useCallback(async () => {
    if (!detail || reviewing) {
      return;
    }
    const meta = detail.locales.find((entry) => entry.locale === activeLocale);
    if (!meta || meta.source !== 'machine' || !meta.needsReview) {
      return;
    }
    setReviewing(true);
    setFormError(null);
    setNotice(null);
    try {
      const result = await window.electronAPI.reviewPersonaLocale(detail.id, {
        locale: meta.locale,
        contentHash: meta.contentHash,
      });
      if (!result.ok) {
        setFormError(TEXT.PERSONA_LOCALES_REVIEW_FAILED);
        return;
      }
      setDetail(result.persona);
      setNotice(TEXT.PERSONA_LOCALES_REVIEW_DONE);
    } catch {
      setFormError(TEXT.PERSONA_LOCALES_REVIEW_FAILED);
    } finally {
      setReviewing(false);
    }
  }, [activeLocale, detail, reviewing]);

  const currentVersion = detail?.versions.find((version) => version.id === detail.currentVersionId) ?? null;
  const compareVersion = detail?.versions.find((version) => version.id === compareVersionId) ?? null;
  const selectedAccent: (typeof PERSONA_ACCENTS)[number] | null = PERSONA_ACCENTS.includes(
    draft.accent as (typeof PERSONA_ACCENTS)[number]
  )
    ? (draft.accent as (typeof PERSONA_ACCENTS)[number])
    : null;

  const iconOptions = useMemo(
    () =>
      PERSONA_ICON_TOKENS.map((key) => ({
        key,
        icon: PERSONA_ICONS[key],
        label: iconLabel(key),
      })),
    []
  );

  const detailLocaleMeta = useMemo(
    () => new Map((detail?.locales ?? []).map((entry) => [entry.locale, entry])),
    [detail?.locales]
  );

  const localizedRows = useMemo<PersonaLocaleRow[]>(() => {
    const sourceMeta = detailLocaleMeta.get(draft.defaultLocale);
    const sourceRow: PersonaLocaleRow = {
      locale: draft.defaultLocale,
      name: draft.name,
      description: draft.description,
      languageNotes: draft.languageNotes,
      source: 'source',
      status: sourceMeta?.status,
      localized: true,
      removable: false,
    };
    const rows = draft.locales
      .filter((row) => row.locale !== draft.defaultLocale)
      .map((row) => {
        const meta = detailLocaleMeta.get(row.locale);
        const localized = Boolean(
          row.name.trim() || row.description.trim() || row.languageNotes.trim()
        );
        const needsReview = meta?.needsReview === true;
        return {
          locale: row.locale,
          name: row.name,
          description: row.description,
          languageNotes: row.languageNotes,
          // Library 0.99.2 precedence shows source before needs-review; omit the
          // source badge on needs-review rows so the warning stays visible here
          // (the review panel below keeps the machine/review context).
          source: needsReview ? undefined : meta?.source ?? row.source,
          status: needsReview ? 'needs-review' : meta?.status,
          localized,
          removable: true,
        };
      });
    return [sourceRow, ...rows];
  }, [detailLocaleMeta, draft.defaultLocale, draft.description, draft.languageNotes, draft.locales, draft.name]);

  const activeLocaleMeta = detailLocaleMeta.get(activeLocale) ?? null;
  const localeRowForActive = localizedRows.find((row) => row.locale === activeLocale) ?? null;

  useEffect(() => {
    if (localizedRows.some((row) => row.locale === activeLocale)) {
      return;
    }
    const next = localizedRows.find((row) => row.source !== 'source') ?? localizedRows[0];
    if (next) {
      setActiveLocale(next.locale);
    }
  }, [activeLocale, localizedRows]);

  const handleLocaleChange = useCallback(
    (locale: string, patch: Partial<PersonaLocaleRow>) => {
      setNotice(null);
      setDraft((prev) => {
        if (locale === prev.defaultLocale) {
          return {
            ...prev,
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.description !== undefined ? { description: patch.description } : {}),
            ...(patch.languageNotes !== undefined ? { languageNotes: patch.languageNotes } : {}),
          };
        }
        const existing = prev.locales.find((row) => row.locale === locale);
        if (existing) {
          return {
            ...prev,
            locales: prev.locales.map((row) =>
              row.locale === locale
                ? {
                    ...row,
                    ...(patch.name !== undefined ? { name: patch.name } : {}),
                    ...(patch.description !== undefined ? { description: patch.description } : {}),
                    ...(patch.languageNotes !== undefined
                      ? { languageNotes: patch.languageNotes }
                      : {}),
                  }
                : row
            ),
          };
        }
        return {
          ...prev,
          locales: [
            ...prev.locales,
            {
              locale,
              name: patch.name ?? '',
              description: patch.description ?? '',
              languageNotes: patch.languageNotes ?? '',
            },
          ],
        };
      });
    },
    []
  );

  const handleAddLocale = useCallback(
    (locale: string) => {
      setNotice(null);
      setDraft((prev) => {
        if (prev.locales.some((row) => row.locale === locale) || locale === prev.defaultLocale) {
          return prev;
        }
        return {
          ...prev,
          locales: [...prev.locales, { locale, name: '', description: '', languageNotes: '' }],
        };
      });
      setActiveLocale(locale);
    },
    []
  );

  const handleRemoveLocale = useCallback(
    (locale: string) => {
      if (locale === draft.defaultLocale) {
        return;
      }
      setNotice(null);
      setDraft((prev) => ({
        ...prev,
        locales: prev.locales.filter((row) => row.locale !== locale),
      }));
      if (activeLocale === locale) {
        setActiveLocale(draft.defaultLocale);
      }
    },
    [activeLocale, draft.defaultLocale]
  );

  const handleSourceLocaleChange = useCallback((next: string) => {
    setNotice(null);
    setDraft((prev) => {
      if (!next || next === prev.defaultLocale) {
        return prev;
      }
      const promoted = prev.locales.find((row) => row.locale === next);
      const remaining = prev.locales.filter((row) => row.locale !== next);
      const oldSource: LocaleDraft = {
        locale: prev.defaultLocale,
        name: prev.name,
        description: prev.description,
        languageNotes: prev.languageNotes,
      };
      const oldIndex = remaining.findIndex((row) => row.locale === prev.defaultLocale);
      const nextLocales =
        oldIndex >= 0
          ? remaining.map((row, index) => (index === oldIndex ? oldSource : row))
          : [...remaining, oldSource];
      return {
        ...prev,
        defaultLocale: next,
        name: promoted?.name?.trim() ? promoted.name : prev.name,
        description: promoted?.description?.trim() ? promoted.description : prev.description,
        languageNotes: promoted?.languageNotes?.trim()
          ? promoted.languageNotes
          : prev.languageNotes,
        locales: nextLocales,
      };
    });
    setActiveLocale(next);
  }, []);

  if (loading) {
    return (
      <div
        className="flex items-center justify-center gap-2 py-16 text-sm opacity-70"
        role="status"
        aria-busy="true"
        data-capture="persona-editor"
      >
        <Spinner size="md" />
        {TEXT.PERSONA_LOADING}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4 py-6" data-capture="persona-editor">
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

  const versionsForHistory: PersonaVersion[] = (detail?.versions ?? []).map((version) => ({
    id: version.id,
    version: version.version,
    createdAt: version.createdAt,
    published: version.publishedAt !== null,
    current: version.id === detail?.currentVersionId,
    contentHash: version.contentHash,
  }));

  const localeElementOptions = localeOptions([...SHIPPED_LOCALES]);

  const localeErrorsForActive = localeErrors[activeLocale];
  const localeEditorError =
    localeErrorsForActive?.name ??
    localeErrorsForActive?.description ??
    localeErrorsForActive?.languageNotes ??
    null;

  const localeReviewRow =
    activeLocaleMeta &&
    activeLocaleMeta.source === 'machine' &&
    activeLocale !== draft.defaultLocale;
  const reviewDate =
    activeLocaleMeta?.reviewedAt ? formatPersonaDate(activeLocaleMeta.reviewedAt) : null;
  const actionRules = personaActionRules({
    rowLocked: readOnly,
    copyable: detail?.copyable === true,
    isDefault: detail?.isDefault,
    archived,
    hasSetDefault: Boolean(detail),
    hasDuplicate: Boolean(detail),
    hasDelete: Boolean(detail),
  });
  const defaultEditable =
    Boolean(detail) &&
    detail!.status === 'published' &&
    !archived &&
    (detail!.isDefault || actionRules.setDefault);

  return (
    <div className="min-w-0 space-y-6 pb-6" data-capture="persona-editor">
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
            <Button variant="outline" size="sm" className="max-sm:min-h-11" onClick={requestBack}>
              {TEXT.PERSONA_EDITOR_BACK}
            </Button>
            {!readOnly && (
              <Button
                size="sm"
                className="max-sm:min-h-11"
                onClick={() => void save()}
                disabled={saving}
                loading={saving}
              >
                <Save className="mr-1 h-3.5 w-3.5" aria-hidden />
                {TEXT.PERSONA_EDITOR_SAVE}
              </Button>
            )}
            {detail && actionRules.duplicate && (
              <Button
                variant="outline"
                size="sm"
                className="max-sm:min-h-11"
                onClick={() => void duplicate()}
              >
                <Copy className="mr-1 h-3.5 w-3.5" aria-hidden />
                {interpolate(TEXT.PERSONA_DUPLICATE, { name: detail.name })}
              </Button>
            )}
            {detail && actionRules.delete && (
              <Button
                variant="outline"
                size="sm"
                className="max-sm:min-h-11"
                onClick={() => setConfirmDelete(true)}
              >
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
        className="min-w-0 space-y-6"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void save();
        }}
      >
        <section className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-4">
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
            <PersonaAvatarPicker
              value={draft.avatar}
              icon={personaIconForEditor(draft.icon)}
              name={draft.name}
              accent={selectedAccent ?? 'neutral'}
              onChange={(dataUrl) => setField('avatar', dataUrl)}
              disabled={readOnly}
              labels={{
                label: TEXT.PERSONA_FIELD_AVATAR,
                upload: TEXT.PERSONA_AVATAR_UPLOAD,
                remove: TEXT.PERSONA_AVATAR_REMOVE,
                hint: TEXT.PERSONA_AVATAR_HINT,
                errorUnsupportedType: TEXT.PERSONA_AVATAR_ERROR_TYPE,
                errorTooLarge: TEXT.PERSONA_AVATAR_ERROR_TOO_LARGE,
                errorReadFailed: TEXT.PERSONA_AVATAR_ERROR_READ,
              }}
            />
          </div>
          <div className="min-w-0 space-y-4">
            <PersonaIconPicker
              options={iconOptions}
              value={draft.icon}
              onChange={(key) => {
                if (key) {
                  setField('icon', key);
                }
              }}
              labels={{ label: TEXT.PERSONA_FIELD_ICON, clear: TEXT.PERSONA_ICON_CLEAR }}
              disabled={readOnly}
              clearable={false}
            />
            <PersonaAccentPicker
              value={selectedAccent ?? 'neutral'}
              onChange={(token) => setField('accent', token)}
              labels={{
                label: TEXT.PERSONA_FIELD_ACCENT,
                accents: {
                  primary: accentLabel('primary'),
                  ai: accentLabel('ai'),
                  success: accentLabel('success'),
                  warning: accentLabel('warning'),
                  neutral: accentLabel('neutral'),
                },
              }}
              disabled={readOnly}
            />
            {selectedAccent === null && (
              <p className="text-xs opacity-60">{TEXT.PERSONA_ACCENT_OLDER}</p>
            )}
            <PersonaTagEditor
              tags={draft.tags}
              onChange={(tags) => setField('tags', tags)}
              maxTags={PERSONA_MAX_TAGS}
              disabled={readOnly}
              labels={{
                label: TEXT.PERSONA_FIELD_TAGS,
                hint: (max) => interpolate(TEXT.PERSONA_TAGS_HINT, { max }),
                addTag: TEXT.PERSONA_TAGS_ADD,
                empty: TEXT.PERSONA_TAGS_EMPTY,
                labelField: TEXT.PERSONA_TAG_LABEL_FIELD,
                iconField: TEXT.PERSONA_TAG_ICON_FIELD,
                iconPlaceholder: TEXT.PERSONA_TAG_ICON_PLACEHOLDER,
                logoField: TEXT.PERSONA_TAG_LOGO_FIELD,
                uploadLogo: TEXT.PERSONA_TAG_UPLOAD_LOGO,
                removeLogo: (label) =>
                  label
                    ? interpolate(TEXT.PERSONA_TAG_REMOVE_LOGO, { label })
                    : TEXT.PERSONA_TAG_REMOVE_LOGO_FALLBACK,
                removeTag: (tag) =>
                  interpolate(TEXT.PERSONA_TAG_REMOVE_TAG, {
                    label: tag.label || TEXT.PERSONA_FIELD_TAGS,
                  }),
                count: (count, max) => interpolate(TEXT.PERSONA_TAG_COUNT, { count, max }),
                errorEmptyLabel: TEXT.PERSONA_TAG_ERROR_EMPTY,
                errorDuplicateLabel: (label) =>
                  interpolate(TEXT.PERSONA_TAG_ERROR_DUPLICATE, { label }),
                errorLabelTooLong: TEXT.PERSONA_TAG_ERROR_LABEL_LONG,
                errorIconTooLong: TEXT.PERSONA_TAG_ERROR_ICON_LONG,
                errorMaxTags: (max) => interpolate(TEXT.PERSONA_TAG_ERROR_MAX, { max }),
                errorLogoUnsupportedType: TEXT.PERSONA_TAG_ERROR_LOGO_TYPE,
                errorLogoTooLarge: TEXT.PERSONA_TAG_ERROR_LOGO_LARGE,
                errorLogoReadFailed: TEXT.PERSONA_TAG_ERROR_LOGO_READ,
              }}
            />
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

        <section className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-1">
            <PersonaResponseLanguageField
              id="persona-response-language"
              value={draft.responseLanguage}
              onChange={(value) => setField('responseLanguage', value)}
              codes={[...SHIPPED_LOCALES]}
              disabled={readOnly}
              labels={{
                label: TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE,
                autoLabel: TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE_AUTO,
                placeholder: TEXT.PERSONA_RESPONSE_LANGUAGE_PLACEHOLDER,
                searchLabel: TEXT.PERSONA_RESPONSE_LANGUAGE_SEARCH,
                searchPlaceholder: TEXT.PERSONA_RESPONSE_LANGUAGE_SEARCH_PLACEHOLDER,
                clearLabel: TEXT.PERSONA_RESPONSE_LANGUAGE_CLEAR,
                emptyLabel: TEXT.PERSONA_RESPONSE_LANGUAGE_EMPTY,
              }}
            />
            <span className="block text-xs opacity-60">
              {TEXT.PERSONA_FIELD_RESPONSE_LANGUAGE_HINT}
            </span>
          </div>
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
              className="max-sm:min-h-11"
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
                <div
                  key={skill.key}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--as-border)] px-3 py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{skill.name}</span>
                    {skill.orphan && (
                      <span className="block text-[11px] opacity-60">{skill.key}</span>
                    )}
                  </span>
                  <div className="w-36 shrink-0">
                    <Combobox
                      label={interpolate(TEXT.PERSONA_SKILLS_ROW_LABEL, { name: skill.name })}
                      hideLabel
                      options={[
                        { value: 'always', label: TEXT.PERSONA_SKILLS_ALWAYS },
                        { value: 'off', label: TEXT.PERSONA_SKILLS_OFF },
                      ]}
                      value={skill.activation}
                      disabled={readOnly}
                      searchLabel={TEXT.PERSONA_SEARCH_LABEL}
                      searchPlaceholder={TEXT.PERSONA_SEARCH_PLACEHOLDER}
                      emptyLabel={TEXT.PERSONA_EMPTY_QUERY.replace('{query}', skill.name)}
                      onChange={(value) => {
                        const activation = value === 'always' ? 'always' : 'off';
                        setField(
                          'skillDefaults',
                          draft.skillDefaults.some((entry) => entry.skillKey === skill.key)
                            ? draft.skillDefaults.map((entry) =>
                                entry.skillKey === skill.key ? { ...entry, activation } : entry
                              )
                            : [...draft.skillDefaults, { skillKey: skill.key, activation, priority: 0 }]
                        );
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-3 border-t border-[var(--as-border)] pt-4">
          <PersonaLocalesEditor
            locales={localizedRows}
            activeLocale={activeLocale}
            onActiveLocaleChange={setActiveLocale}
            sourceLocale={draft.defaultLocale}
            onSourceLocaleChange={readOnly ? undefined : handleSourceLocaleChange}
            sourceLocaleOptions={localeElementOptions}
            availableLocales={[...SHIPPED_LOCALES].filter((code) => code !== draft.defaultLocale)}
            onAddLocale={readOnly ? undefined : handleAddLocale}
            onRemoveLocale={readOnly ? undefined : handleRemoveLocale}
            onChange={handleLocaleChange}
            readOnly={readOnly}
            labels={localeEditorLabels()}
            error={localeEditorError}
          />
          {localeRowForActive && activeLocaleMeta && localeReviewRow && (
            <div
              data-as="persona-locale-review"
              className="flex min-w-0 flex-col gap-2 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-secondary)]/40 px-3 py-2 text-xs"
            >
              <p className="opacity-70">
                {activeLocaleMeta.needsReview
                  ? TEXT.PERSONA_LOCALES_NEEDS_REVIEW_HINT
                  : TEXT.PERSONA_LOCALES_REVIEW_HINT}
              </p>
              {activeLocaleMeta.reviewedAt && !activeLocaleMeta.needsReview ? (
                <p role="status" className="opacity-80">
                  {interpolate(TEXT.PERSONA_LOCALES_REVIEWED, {
                    by: activeLocaleMeta.reviewedBy ?? 'local',
                    date: reviewDate ?? '',
                  })}
                </p>
              ) : null}
              {activeLocaleMeta.needsReview && !readOnly ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="max-sm:min-h-11"
                    disabled={reviewing}
                    loading={reviewing}
                    onClick={() => void reviewLocale()}
                  >
                    {reviewing
                      ? TEXT.PERSONA_LOCALES_REVIEWING
                      : TEXT.PERSONA_LOCALES_REVIEW_ACTION}
                  </Button>
                  <Badge variant="warning">{TEXT.PERSONA_LOCALES_NEEDS_REVIEW}</Badge>
                </div>
              ) : null}
            </div>
          )}
        </section>

        {detail && (
          <section className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--as-border)] pt-4">
            <SwitchRow
              label={TEXT.PERSONA_DEFAULT_SWITCH}
              currentValue={TEXT.PERSONA_DEFAULT_SWITCH_HINT}
              checked={detail.isDefault}
              disabled={!defaultEditable || defaultBusy}
              onCheckedChange={(checked) => void setDefault(checked)}
            />
          </section>
        )}

        {detail && (
          <section className="space-y-3 border-t border-[var(--as-border)] pt-4">
            <PersonaVersionHistory
              versions={versionsForHistory}
              selectedVersionId={compareVersionId}
              onCompare={(version) =>
                setCompareVersionId((prev) => (prev === version.id ? null : version.id))
              }
              labels={versionHistoryLabels()}
              diffSlot={
                compareVersion && currentVersion ? (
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
                ) : undefined
              }
            />
            <p className="text-xs opacity-60">{TEXT.PERSONA_HISTORY_READ_ONLY_NOTE}</p>
          </section>
        )}

        {!readOnly && (
          <div className="flex justify-end pt-2">
            <Button type="submit" className="max-sm:min-h-11" disabled={saving} loading={saving}>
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
        open={confirmDiscardRoute}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmDiscardRoute(false);
          }
        }}
        title={TEXT.PERSONA_DISCARD_TITLE}
        description={TEXT.PERSONA_DISCARD_DESCRIPTION}
        confirmLabel={TEXT.PERSONA_DISCARD_CONFIRM}
        cancelLabel={TEXT.PERSONA_DISCARD_CANCEL}
        onConfirm={() => {
          setConfirmDiscardRoute(false);
          loadedPersonaIdRef.current = props.personaId;
          void load();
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

function personaIconForEditor(key: string) {
  return (
    PERSONA_ICONS[key as keyof typeof PERSONA_ICONS] ?? PERSONA_ICONS.sparkles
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
    case 'invalid_input': {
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
      if (reason === 'media_too_large') {
        setFormError(TEXT.PERSONA_MEDIA_TOO_LARGE);
        return;
      }
      if (reason?.startsWith('avatar_')) {
        setFormError(
          reason === 'avatar_too_large' || reason === 'avatar_dimensions'
            ? TEXT.PERSONA_AVATAR_ERROR_TOO_LARGE
            : reason === 'avatar_invalid' ||
                reason === 'avatar_remote_url' ||
                reason === 'avatar_magic' ||
                reason === 'avatar_unsupported_format' ||
                reason === 'avatar_animated'
              ? TEXT.PERSONA_AVATAR_ERROR_TYPE
              : TEXT.PERSONA_AVATAR_ERROR_READ
        );
        return;
      }
      if (reason?.startsWith('tag_image_')) {
        setFormError(
          reason === 'tag_image_too_large' || reason === 'tag_image_dimensions'
            ? TEXT.PERSONA_TAG_ERROR_LOGO_LARGE
            : reason === 'tag_image_invalid' ||
                reason === 'tag_image_remote_url' ||
                reason === 'tag_image_magic' ||
                reason === 'tag_image_unsupported_format' ||
                reason === 'tag_image_animated'
              ? TEXT.PERSONA_TAG_ERROR_LOGO_TYPE
              : TEXT.PERSONA_TAG_ERROR_LOGO_READ
        );
        return;
      }
      if (reason === 'tags') {
        setFormError(interpolate(TEXT.PERSONA_TAG_ERROR_MAX, { max: PERSONA_MAX_TAGS }));
        return;
      }
      if (reason === 'tag_label') {
        setFormError(TEXT.PERSONA_TAG_ERROR_LABEL_LONG);
        return;
      }
      if (reason === 'duplicate_tag') {
        setFormError(TEXT.PERSONA_TAG_ERROR_DUPLICATE_FALLBACK);
        return;
      }
      if (reason === 'tag_icon') {
        setFormError(TEXT.PERSONA_TAG_ERROR_ICON_LONG);
        return;
      }
      setFormError(TEXT.PERSONA_SAVE_FAILED);
      return;
    }
    case 'invalid_locale':
      setFormError(TEXT.PERSONA_SAVE_FAILED);
      return;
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
