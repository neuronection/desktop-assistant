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
  type PersonaMediaAsset,
  type PersonaTag as PickerPersonaTag,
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
import { localeLabel, localeOptions } from '@neuronection/assistant-ui/languages';
import {
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@neuronection/assistant-ui/modal';
import { personaActionRules } from '@neuronection/assistant-ui/persona-list';
import { Bot, Copy, RotateCcw, Save, Trash2 } from 'lucide-react';
import type { ToolAppView } from '@shared/apps';
import { TEXT, interpolate } from '@shared/constants/text';
import { SHIPPED_LOCALES } from '@shared/i18n';
import {
  PERSONA_ICON_TOKENS,
  normalizePersonaAccentToken,
  normalizePersonaIconToken,
  personaMediaToContract,
  type ContractPersonaMedia,
} from '@shared/personas';
import type {
  PersonaAvatar,
  PersonaCreateInput,
  PersonaDetailView,
  PersonaErrorCode,
  PersonaLocalizeAvailability,
  PersonaLocalizeErrorCode,
  PersonaLocalizedLocale,
  PersonaSkillDefaultView,
  PersonaTag,
  PersonaToolCatalogEntry,
  PersonaToolRuleView,
  PersonaView,
} from '@shared/types';
import {
  deleteUnreferencedPersonaMedia,
  normalizePersonaAvatarForSave,
  normalizePersonaTagForSave,
  personaAvatarFromPickerAsset,
  personaAvatarFromPickerValue,
  personaAvatarToPickerValue,
  personaTagsFromPickerTags,
  personaTagsToPickerTags,
  resolvePortablePersonaMedia,
  uploadPersonaPickerFile,
} from '@renderer/shared/personaMedia';
import { PersonaSectionRow } from './PersonaSectionRow';
import { buildPersonaPackPreview, personaPackKeyPreview } from './persona-pack';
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
  avatar: PersonaAvatar | null;
  tags: PersonaTag[];
  promptTemplate: string;
  responseLanguage: string;
  languageNotes: string;
  defaultLocale: string;
  locales: LocaleDraft[];
  toolRules: PersonaToolRuleView[];
  skillDefaults: PersonaSkillDefaultView[];
}

type SectionId = 'languages' | 'tools' | 'tool-rules' | 'skills' | 'generation';
const SECTION_IDS: SectionId[] = ['languages', 'tools', 'tool-rules', 'skills', 'generation'];

function initialExpandedSections(): Record<SectionId, boolean> {
  const expanded: Record<SectionId, boolean> = {
    languages: false,
    tools: false,
    'tool-rules': false,
    skills: false,
    generation: false,
  };
  if (typeof window !== 'undefined') {
    const requested = new URLSearchParams(window.location.search).get('section');
    if (requested && (SECTION_IDS as string[]).includes(requested)) {
      expanded[requested as SectionId] = true;
    }
  }
  return expanded;
}

function updateSectionQuery(id: SectionId, open: boolean): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const url = new URL(window.location.href);
    if (open) {
      url.searchParams.set('section', id);
    } else if (url.searchParams.get('section') === id) {
      url.searchParams.delete('section');
    }
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Deep-link updates are best-effort and never block editing.
  }
}

function summarizeItems(items: string[], visible = 2): string {
  if (items.length === 0) {
    return '';
  }
  if (items.length <= visible) {
    return items.join(', ');
  }
  return `${items.slice(0, visible).join(', ')}, ${interpolate(TEXT.PERSONA_SECTION_MORE, {
    count: items.length - visible,
  })}`;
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
    avatar: normalizePersonaAvatarForSave(detail.avatar),
    tags: detail.tags.map(normalizePersonaTagForSave),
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
    avatar: normalizePersonaAvatarForSave(draft.avatar),
    tags: draft.tags.map(normalizePersonaTagForSave),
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
    generate: TEXT.PERSONA_LOCALES_GENERATE,
    generating: TEXT.PERSONA_LOCALES_GENERATING,
    generateNamed: (locale) => interpolate(TEXT.PERSONA_LOCALES_GENERATE_NAMED, { locale }),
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
  /** Plan 250 derived flag/task availability from the config snapshot. */
  localizeAvailability?: PersonaLocalizeAvailability;
}

const LOCALIZE_UNAVAILABLE: PersonaLocalizeAvailability = {
  available: false,
  disabledReason: 'disabled',
};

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
  const [initialDraft, setInitialDraft] = useState<Draft>(() => blankDraft());
  const [expandedSections, setExpandedSections] = useState<Record<SectionId, boolean>>(
    initialExpandedSections
  );
  const [showDraftDiff, setShowDraftDiff] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [exportState, setExportState] = useState<'idle' | 'exported' | 'failed'>('idle');
  const [confirmReset, setConfirmReset] = useState(false);
  const [localizeOpen, setLocalizeOpen] = useState(false);
  const [localizeTargets, setLocalizeTargets] = useState<string[]>([]);
  const [localizeOverwriteAck, setLocalizeOverwriteAck] = useState(false);
  const [generatingLocale, setGeneratingLocale] = useState<string | null>(null);
  const [generationErrors, setGenerationErrors] = useState<Record<string, string>>({});
  const [localizeStatus, setLocalizeStatus] = useState<string | null>(null);
  const [confirmMachineSave, setConfirmMachineSave] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const loadSeq = useRef(0);
  const loadedPersonaIdRef = useRef<string | null | undefined>(undefined);
  const uploadedAssetIdsRef = useRef<Set<string>>(new Set());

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
      setInitialDraft(next);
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
      setInitialDraft(next);
      setInitialKey(draftKey(next));
      setShowDraftDiff(false);
      setActiveLocale(next.locales[0]?.locale ?? next.defaultLocale);
      setErrors({});
      setLocaleErrors({});
      setGenerationErrors({});
      setLocalizeStatus(null);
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
    () => buildSkillRows(props.apps, draft.skillDefaults),
    [props.apps, draft.skillDefaults]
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

  const unreviewedMachineLocales = useMemo(
    () => machineLocalesNeedingReviewAck(draft, detail),
    [detail, draft]
  );
  const liveValidation = useMemo(() => validate(), [validate]);
  const formValid =
    Object.keys(liveValidation.fields).length === 0 &&
    Object.keys(liveValidation.locales).length === 0;
  const firstValidationMessage =
    liveValidation.fields.name ??
    liveValidation.fields.prompt ??
    liveValidation.fields.description ??
    liveValidation.fields.languageNotes ??
    liveValidation.fields.tools ??
    Object.values(liveValidation.locales)[0]?.name ??
    Object.values(liveValidation.locales)[0]?.description ??
    Object.values(liveValidation.locales)[0]?.languageNotes ??
    null;

  const toggleSection = useCallback(
    (id: SectionId) => {
      const open = !expandedSections[id];
      setExpandedSections((prev) => ({ ...prev, [id]: open }));
      updateSectionQuery(id, open);
    },
    [expandedSections]
  );

  const discardUploadedAssets = useCallback(() => {
    const ids = [...uploadedAssetIdsRef.current];
    uploadedAssetIdsRef.current.clear();
    for (const id of ids) {
      void deleteUnreferencedPersonaMedia(id);
    }
  }, []);

  useEffect(
    () => () => {
      discardUploadedAssets();
    },
    [discardUploadedAssets]
  );

  const resetDraft = useCallback(() => {
    const next = initialDraft.locales.length > 0 || initialDraft.name ? initialDraft : blankDraft();
    discardUploadedAssets();
    setDraft(next);
    setActiveLocale(next.locales[0]?.locale ?? next.defaultLocale);
    setErrors({});
    setLocaleErrors({});
    setGenerationErrors({});
    setLocalizeStatus(null);
    setFormError(null);
    setNotice(null);
    setShowDraftDiff(false);
    setCopyState('idle');
    setExportState('idle');
    setConfirmReset(false);
  }, [discardUploadedAssets, initialDraft]);

  const uploadMedia = useCallback(
    async (
      file: File,
      context: Parameters<typeof uploadPersonaPickerFile>[1]
    ): Promise<PersonaMediaAsset> => {
      const asset = await uploadPersonaPickerFile(file, context);
      if (typeof asset.asset_id === 'string') {
        uploadedAssetIdsRef.current.add(asset.asset_id);
      }
      return asset;
    },
    []
  );

  const avatarPickerValue = useMemo(() => personaAvatarToPickerValue(draft.avatar), [draft.avatar]);
  const pickerTags = useMemo(() => personaTagsToPickerTags(draft.tags), [draft.tags]);

  const handleAvatarChange = useCallback(
    (next: string | null) => {
      const avatar = personaAvatarFromPickerValue(next);
      if (next !== null && avatar === null) {
        return;
      }
      setField('avatar', avatar);
    },
    [setField]
  );

  const handleAvatarAsset = useCallback(
    (asset: PersonaMediaAsset | null) => {
      if (!asset) {
        return;
      }
      const avatar = personaAvatarFromPickerAsset(asset);
      if (avatar) {
        setField('avatar', avatar);
      }
    },
    [setField]
  );

  const handleTagsChange = useCallback(
    (tags: PickerPersonaTag[]) => {
      setField('tags', personaTagsFromPickerTags(tags));
    },
    [setField]
  );

  const focusFirstError = useCallback((next: FieldErrors) => {
    if (next.name) {
      nameRef.current?.focus();
      return;
    }
    if (next.prompt) {
      promptRef.current?.focus();
    }
  }, []);

  const performSave = useCallback(async () => {
    if (saving || readOnly) {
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
      setInitialDraft(stored);
      setInitialKey(draftKey(stored));
      setShowDraftDiff(false);
      setSavedOnce(true);
      props.onSaved(result.persona);
    } catch {
      setFormError(TEXT.PERSONA_SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }, [detail, draft, props, readOnly, saving]);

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
    if (unreviewedMachineLocales.length > 0) {
      setConfirmMachineSave(true);
      return;
    }
    await performSave();
  }, [focusFirstError, performSave, readOnly, saving, unreviewedMachineLocales, validate]);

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
      discardUploadedAssets();
      props.onDeleted();
    } catch {
      setFormError(TEXT.PERSONA_DELETE_FAILED);
    } finally {
      setDeleting(false);
    }
  }, [detail, discardUploadedAssets, props]);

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
  const activeLocaleDraft =
    draft.locales.find((row) => row.locale === activeLocale) ?? null;
  const activeLocaleIsCustom =
    activeLocale !== draft.defaultLocale &&
    Boolean(
      activeLocaleDraft &&
        (activeLocaleDraft.name.trim() ||
          activeLocaleDraft.description.trim() ||
          activeLocaleDraft.languageNotes.trim())
    );

  const localizedLocaleCodes = draft.locales
    .filter(
      (row) =>
        row.locale !== draft.defaultLocale &&
        (row.name.trim() || row.description.trim() || row.languageNotes.trim())
    )
    .map((row) => row.locale);
  const localizedSummary =
    localizedLocaleCodes.length > 0
      ? `${interpolate(TEXT.PERSONA_SECTION_LOCALIZED_COUNT, {
          count: localizedLocaleCodes.length,
        })} · ${summarizeItems(localizedLocaleCodes)}`
      : TEXT.PERSONA_SECTION_NO_LOCALIZED;

  const availableToolItems = toolItems.filter((item) => item.available && !item.alwaysOn);
  const toolsSummary = restricted
    ? interpolate(TEXT.PERSONA_SECTION_TOOLS_ALLOWED, {
        count: selectedToolKeys.length,
        total: availableToolItems.length,
      })
    : availableToolItems.length > 0
      ? interpolate(TEXT.PERSONA_SECTION_TOOLS_AVAILABLE, {
          count: availableToolItems.length,
        })
      : TEXT.PERSONA_SECTION_NO_TOOLS;
  const toolRulesSummary =
    selectedToolKeys.length > 0
      ? `${interpolate(TEXT.PERSONA_SECTION_RULES_ALLOWED, {
          count: selectedToolKeys.length,
        })} · ${summarizeItems(selectedToolKeys)}`
      : TEXT.PERSONA_SECTION_RULES_NONE;

  const enabledSkills = draft.skillDefaults
    .filter((skill) => skill.activation === 'always')
    .map((skill) => skillRows.find((row) => row.key === skill.skillKey)?.name ?? skill.skillKey);
  const skillsSummary =
    enabledSkills.length > 0
      ? `${interpolate(TEXT.PERSONA_SECTION_SKILLS_ENABLED, {
          count: enabledSkills.length,
        })} · ${summarizeItems(enabledSkills)}`
      : TEXT.PERSONA_SECTION_SKILLS_NONE;

  const promptDraftChanged =
    detail !== null && draft.promptTemplate !== (currentVersion?.promptTemplate ?? detail.promptTemplate);
  const packPreview = useMemo(
    () => buildPersonaPackPreview({ detail, draft }),
    [detail, draft]
  );
  const packPreviewJson = useMemo(() => JSON.stringify(packPreview, null, 2), [packPreview]);

  const copyPreviewJson = useCallback(async () => {
    setExportState('idle');
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(packPreviewJson);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const area = document.createElement('textarea');
        area.value = packPreviewJson;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        copied = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
        area.remove();
      } catch {
        copied = false;
      }
    }
    setCopyState(copied ? 'copied' : 'failed');
  }, [packPreviewJson]);

  const exportPortableJson = useCallback(async () => {
    setExportState('idle');
    setCopyState('idle');
    try {
      let media: ContractPersonaMedia | undefined;
      if (
        detail &&
        typeof window.electronAPI.exportPersonaPortableMedia === 'function' &&
        JSON.stringify(personaMediaToContract({ avatar: draft.avatar, tags: draft.tags })) ===
          JSON.stringify(personaMediaToContract({ avatar: detail.avatar, tags: detail.tags }))
      ) {
        const portable = await window.electronAPI.exportPersonaPortableMedia(detail.id);
        if (!portable.ok) {
          setExportState('failed');
          return;
        }
        media = portable.media;
      } else {
        media = await resolvePortablePersonaMedia({
          avatar: draft.avatar,
          tags: draft.tags,
        });
      }
      const pack = buildPersonaPackPreview({
        detail,
        draft,
        ...(media ? { mediaOverride: media } : {}),
      });
      const saveFile = window.electronAPI.saveFile;
      if (typeof saveFile !== 'function') {
        setExportState('failed');
        return;
      }
      const filePath = await saveFile({
        title: TEXT.PERSONA_JSON_EXPORT_DIALOG_TITLE,
        defaultPath: `persona-${detail?.key ?? 'draft'}.json`,
        content: JSON.stringify(pack, null, 2),
        filters: [{ name: 'JSON Files', extensions: ['json'] }],
      });
      setExportState(filePath ? 'exported' : 'idle');
    } catch {
      setExportState('failed');
    }
  }, [detail, draft]);

  const resetActiveLocaleToSource = useCallback(() => {
    if (activeLocale === draft.defaultLocale || !activeLocaleDraft) {
      return;
    }
    setNotice(null);
    setDraft((prev) => ({
      ...prev,
      locales: prev.locales.map((row) =>
        row.locale === activeLocale
          ? { ...row, name: '', description: '', languageNotes: '' }
          : row
      ),
    }));
  }, [activeLocale, activeLocaleDraft, draft.defaultLocale]);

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
    setGenerationErrors({});
    setLocalizeStatus(null);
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

  const localizeAvailability = props.localizeAvailability ?? LOCALIZE_UNAVAILABLE;
  const targetCandidateLocales = useMemo(() => {
    const seen = new Set<string>();
    const codes: string[] = [];
    for (const code of [...SHIPPED_LOCALES, ...draft.locales.map((row) => row.locale)]) {
      if (code === draft.defaultLocale || seen.has(code)) {
        continue;
      }
      seen.add(code);
      codes.push(code);
    }
    return codes;
  }, [draft.defaultLocale, draft.locales]);
  const existingTargetLocales = useMemo(
    () =>
      new Set(
        draft.locales
          .filter(
            (row) =>
              row.locale !== draft.defaultLocale &&
              Boolean(row.name.trim() || row.description.trim() || row.languageNotes.trim())
          )
          .map((row) => row.locale)
      ),
    [draft.defaultLocale, draft.locales]
  );
  const selectedOverwriteLocales = localizeTargets.filter((locale) =>
    existingTargetLocales.has(locale)
  );
  const localizeDisabledReason =
    localizeAvailability.disabledReason === 'disabled'
      ? TEXT.PERSONA_LOCALES_GENERATE_DISABLED
      : localizeAvailability.disabledReason === 'unassigned'
        ? TEXT.PERSONA_LOCALES_GENERATE_UNASSIGNED
        : undefined;

  const openGenerateDialog = useCallback(() => {
    if (!localizeAvailability.available || readOnly) {
      return;
    }
    const preselect =
      activeLocale !== draft.defaultLocale && targetCandidateLocales.includes(activeLocale)
        ? [activeLocale]
        : [];
    setLocalizeTargets(preselect);
    setLocalizeOverwriteAck(false);
    setLocalizeOpen(true);
  }, [
    activeLocale,
    draft.defaultLocale,
    localizeAvailability.available,
    readOnly,
    targetCandidateLocales,
  ]);

  const toggleLocalizeTarget = useCallback((locale: string) => {
    setLocalizeTargets((prev) => {
      if (prev.includes(locale)) {
        return prev.filter((entry) => entry !== locale);
      }
      if (prev.length >= 5) {
        return prev;
      }
      return [...prev, locale];
    });
    setLocalizeOverwriteAck(false);
  }, []);

  const runLocalize = useCallback(async () => {
    if (!localizeAvailability.available || localizeTargets.length === 0) {
      return;
    }
    if (selectedOverwriteLocales.length > 0 && !localizeOverwriteAck) {
      return;
    }
    const targets = [...localizeTargets];
    const sourceLocale = draft.defaultLocale;
    const source = {
      name: draft.name,
      description: draft.description,
      languageNotes: draft.languageNotes,
    };
    setLocalizeOpen(false);
    setLocalizeStatus(null);
    setGenerationErrors((prev) => {
      const next = { ...prev };
      for (const locale of targets) {
        delete next[locale];
      }
      return next;
    });
    let okCount = 0;
    for (const locale of targets) {
      setDraft((prev) =>
        prev.locales.some((row) => row.locale === locale) || locale === prev.defaultLocale
          ? prev
          : {
              ...prev,
              locales: [
                ...prev.locales,
                { locale, name: '', description: '', languageNotes: '' },
              ],
            }
      );
      setActiveLocale(locale);
      setGeneratingLocale(locale);
      setLocalizeStatus(interpolate(TEXT.PERSONA_LOCALES_GENERATE_PROGRESS, { locale }));
      try {
        const result = await window.electronAPI.localizePersonaLocale({
          sourceLocale,
          source,
          targetLocales: [locale],
        });
        if (!result.ok) {
          setGenerationErrors((prev) => ({
            ...prev,
            [locale]: localizeErrorMessage(result.error),
          }));
          continue;
        }
        const localization: PersonaLocalizedLocale | undefined =
          result.localizations.find((entry) => entry.locale === locale) ??
          result.localizations[0];
        if (!localization || localization.locale !== locale) {
          setGenerationErrors((prev) => ({
            ...prev,
            [locale]: TEXT.PERSONA_LOCALES_ERROR_INVALID_OUTPUT,
          }));
          continue;
        }
        setDraft((prev) => {
          if (locale === prev.defaultLocale) {
            return prev;
          }
          const nextRow: LocaleDraft = {
            locale,
            name: localization.name,
            description: localization.description,
            languageNotes: localization.languageNotes,
            source: 'machine',
          };
          const exists = prev.locales.some((row) => row.locale === locale);
          return {
            ...prev,
            locales: exists
              ? prev.locales.map((row) => (row.locale === locale ? nextRow : row))
              : [...prev.locales, nextRow],
          };
        });
        setGenerationErrors((prev) => {
          if (!(locale in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[locale];
          return next;
        });
        okCount += 1;
      } catch {
        setGenerationErrors((prev) => ({
          ...prev,
          [locale]: TEXT.PERSONA_LOCALES_ERROR_UNKNOWN,
        }));
      } finally {
        setGeneratingLocale(null);
      }
    }
    if (okCount === targets.length) {
      setLocalizeStatus(
        interpolate(TEXT.PERSONA_LOCALES_GENERATE_DONE, { count: okCount })
      );
    } else {
      setLocalizeStatus(
        interpolate(TEXT.PERSONA_LOCALES_GENERATE_PARTIAL, {
          ok: okCount,
          total: targets.length,
        })
      );
    }
  }, [
    draft.defaultLocale,
    draft.description,
    draft.languageNotes,
    draft.name,
    localizeAvailability.available,
    localizeOverwriteAck,
    localizeTargets,
    selectedOverwriteLocales.length,
  ]);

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

  const title = isNew ? TEXT.PERSONA_EDITOR_NEW_TITLE : TEXT.PERSONA_EDITOR_TITLE;
  const scopeBadge = detail ? (builtIn ? TEXT.PERSONA_SCOPE_BUILTIN : TEXT.PERSONA_SCOPE_USER) : null;
  const accessBadge = detail
    ? builtIn
      ? TEXT.PERSONA_ACCESS_BUILTIN
      : TEXT.PERSONA_ACCESS_OWNER
    : null;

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

  const imageFieldLabels = {
    uploading: TEXT.PERSONA_UPLOAD_UPLOADING,
    uploadProgress: (percent: number) =>
      interpolate(TEXT.PERSONA_UPLOAD_PROGRESS, { percent }),
    errorUploadFailed: TEXT.PERSONA_UPLOAD_FAILED,
    dropActive: TEXT.PERSONA_UPLOAD_DROP,
    cropTitle: TEXT.PERSONA_IMAGE_CROP_TITLE,
    cropDescription: TEXT.PERSONA_IMAGE_CROP_DESCRIPTION,
    cropArea: TEXT.PERSONA_IMAGE_CROP_AREA,
    cropZoom: TEXT.PERSONA_IMAGE_CROP_ZOOM,
    cropZoomIn: TEXT.PERSONA_IMAGE_CROP_ZOOM_IN,
    cropZoomOut: TEXT.PERSONA_IMAGE_CROP_ZOOM_OUT,
    cropReset: TEXT.PERSONA_IMAGE_CROP_RESET,
    cropApply: TEXT.PERSONA_IMAGE_CROP_APPLY,
    cropCancel: TEXT.PERSONA_IMAGE_CROP_CANCEL,
    cropClose: TEXT.PERSONA_IMAGE_CROP_CLOSE,
  };

  const avatarPickerLabels = {
    ...imageFieldLabels,
    label: TEXT.PERSONA_FIELD_AVATAR,
    upload: TEXT.PERSONA_AVATAR_UPLOAD,
    remove: TEXT.PERSONA_AVATAR_REMOVE,
    hint: TEXT.PERSONA_AVATAR_HINT,
    errorUnsupportedType: TEXT.PERSONA_AVATAR_ERROR_TYPE,
    errorTooLarge: TEXT.PERSONA_AVATAR_ERROR_TOO_LARGE,
    errorReadFailed: TEXT.PERSONA_AVATAR_ERROR_READ,
  };

  const tagEditorLabels = {
    ...imageFieldLabels,
    label: TEXT.PERSONA_FIELD_TAGS,
    hint: (max: number) => interpolate(TEXT.PERSONA_TAGS_HINT, { max }),
    addTag: TEXT.PERSONA_TAGS_ADD,
    empty: TEXT.PERSONA_TAGS_EMPTY,
    labelField: TEXT.PERSONA_TAG_LABEL_FIELD,
    iconField: TEXT.PERSONA_TAG_ICON_FIELD,
    iconPlaceholder: TEXT.PERSONA_TAG_ICON_PLACEHOLDER,
    logoField: TEXT.PERSONA_TAG_LOGO_FIELD,
    uploadLogo: TEXT.PERSONA_TAG_UPLOAD_LOGO,
    removeLogo: (label: string) =>
      label
        ? interpolate(TEXT.PERSONA_TAG_REMOVE_LOGO, { label })
        : TEXT.PERSONA_TAG_REMOVE_LOGO_FALLBACK,
    removeTag: (tag: PickerPersonaTag) =>
      interpolate(TEXT.PERSONA_TAG_REMOVE_TAG, {
        label: tag.label || TEXT.PERSONA_FIELD_TAGS,
      }),
    count: (count: number, max: number) =>
      interpolate(TEXT.PERSONA_TAG_COUNT, { count, max }),
    errorEmptyLabel: TEXT.PERSONA_TAG_ERROR_EMPTY,
    errorDuplicateLabel: (label: string) =>
      interpolate(TEXT.PERSONA_TAG_ERROR_DUPLICATE, { label }),
    errorLabelTooLong: TEXT.PERSONA_TAG_ERROR_LABEL_LONG,
    errorIconTooLong: TEXT.PERSONA_TAG_ERROR_ICON_LONG,
    errorMaxTags: (max: number) => interpolate(TEXT.PERSONA_TAG_ERROR_MAX, { max }),
    errorLogoUnsupportedType: TEXT.PERSONA_TAG_ERROR_LOGO_TYPE,
    errorLogoTooLarge: TEXT.PERSONA_TAG_ERROR_LOGO_LARGE,
    errorLogoReadFailed: TEXT.PERSONA_TAG_ERROR_LOGO_READ,
  };

  const saveLabel = isNew ? TEXT.PERSONA_EDITOR_SAVE_CREATE : TEXT.PERSONA_EDITOR_SAVE;
  const saveDisabled = saving || !formValid;

  return (
    <div className="min-w-0 space-y-6 pb-6" data-capture="persona-editor">
      <SettingsPageHeader
        icon={Bot}
        title={title}
        description={
          <span className="flex flex-wrap items-center gap-2" data-persona-header-badges>
            {scopeBadge && <Badge variant={builtIn ? 'secondary' : 'outline'}>{scopeBadge}</Badge>}
            {accessBadge && <Badge variant="outline">{accessBadge}</Badge>}
            {detail?.isDefault && <Badge variant="secondary">{TEXT.PERSONA_DEFAULT_BADGE}</Badge>}
            {detail && (
              <Badge variant={archived ? 'warning' : 'outline'}>
                {archived ? TEXT.PERSONA_ARCHIVED_BADGE : TEXT.PERSONA_STATUS_PUBLISHED}
              </Badge>
            )}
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
            {detail && defaultEditable && !detail.isDefault && (
              <Button
                variant="outline"
                size="sm"
                className="max-sm:min-h-11"
                disabled={defaultBusy}
                onClick={() => void setDefault(true)}
              >
                {TEXT.PERSONA_EDITOR_MAKE_DEFAULT}
              </Button>
            )}
            {detail && actionRules.duplicate && (
              <Button
                variant="outline"
                size="sm"
                className="max-sm:min-h-11"
                onClick={() => void duplicate()}
              >
                <Copy className="me-1 h-3.5 w-3.5" aria-hidden />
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
                <Trash2 className="me-1 h-3.5 w-3.5" aria-hidden />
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

      {formError && (
        <ErrorBanner
          message={formError}
          action={
            !readOnly ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => void save()}
              >
                {TEXT.PERSONA_EDITOR_RETRY_SAVE}
              </Button>
            ) : undefined
          }
        />
      )}
      {notice && (
        <p role="status" aria-live="polite" className="text-xs opacity-70">
          {notice}
        </p>
      )}

      <form
        className="min-w-0 space-y-4"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void save();
        }}
      >
        <section
          data-persona-identity=""
          className="grid min-w-0 gap-4 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)] p-4 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]"
        >
          <div className="min-w-0 space-y-3">
            <PersonaAvatarPicker
              value={avatarPickerValue}
              icon={personaIconForEditor(draft.icon)}
              name={draft.name}
              accent={selectedAccent ?? 'neutral'}
              onChange={handleAvatarChange}
              onChangeAsset={handleAvatarAsset}
              onUpload={uploadMedia}
              fallbackToEncode
              disabled={readOnly}
              labels={avatarPickerLabels}
            />
          </div>
          <div className="min-w-0 space-y-3">
            <Input
              id="persona-name"
              ref={nameRef}
              label={TEXT.PERSONA_FIELD_NAME}
              value={draft.name}
              onChange={(event) => setField('name', event.target.value)}
              maxLength={MAX_NAME}
              className="text-lg font-semibold"
              hint={interpolate(TEXT.PERSONA_CHAR_COUNT, {
                count: draft.name.length,
                max: MAX_NAME,
              })}
              error={errors.name}
              disabled={readOnly}
              autoComplete="off"
            />
            <p
              data-persona-identity-subtitle=""
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--as-muted-fg)]"
            >
              {detail ? (
                <>
                  <span data-persona-key={detail.key}>
                    {TEXT.PERSONA_IDENTITY_KEY_LABEL}: <code>{detail.key}</code>
                  </span>
                  <span data-persona-id={detail.id}>
                    {TEXT.PERSONA_IDENTITY_ID_LABEL}: <code>{detail.id}</code>
                  </span>
                </>
              ) : (
                <span>
                  {TEXT.PERSONA_IDENTITY_KEY_NEW}
                  {draft.name.trim()
                    ? ` ${interpolate(TEXT.PERSONA_IDENTITY_KEY_PREVIEW, {
                        key: personaPackKeyPreview(draft.name),
                      })}`
                    : ''}
                </span>
              )}
            </p>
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
            <div
              data-persona-description-meta=""
              className="flex flex-wrap items-center gap-2 text-xs text-[var(--as-muted-fg)]"
            >
              <span data-persona-description-count="">
                {interpolate(TEXT.PERSONA_CHAR_COUNT, {
                  count: draft.description.length,
                  max: MAX_DESCRIPTION,
                })}
              </span>
              <Badge variant="outline">
                {builtIn
                  ? TEXT.PERSONA_DESCRIPTION_SOURCE_BADGE
                  : TEXT.PERSONA_DESCRIPTION_CUSTOM_BADGE}
              </Badge>
            </div>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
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
            </div>
            {selectedAccent === null && (
              <p className="text-xs opacity-60">{TEXT.PERSONA_ACCENT_OLDER}</p>
            )}
            <PersonaTagEditor
              tags={pickerTags}
              onChange={handleTagsChange}
              onUpload={uploadMedia}
              fallbackToEncode
              maxTags={PERSONA_MAX_TAGS}
              disabled={readOnly}
              labels={tagEditorLabels}
            />
          </div>
        </section>

        <section
          data-persona-context=""
          className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-secondary)]/30 px-3 py-3"
        >
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{TEXT.PERSONA_CONTEXT_TITLE}</h2>
            <p className="max-w-2xl text-xs text-[var(--as-muted-fg)]">
              {TEXT.PERSONA_CONTEXT_DESCRIPTION}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-sm:min-h-11"
            onClick={() => void window.electronAPI.onSettingsOpen({ tab: 'api', section: 'tasks' })}
          >
            {TEXT.PERSONA_CONTEXT_ACTION}
          </Button>
        </section>

        <section
          data-persona-prompt=""
          className="min-w-0 space-y-3 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)] p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">{TEXT.PERSONA_PROMPT_SECTION_TITLE}</h2>
              {effectivelyDirty && <Badge variant="warning">{TEXT.PERSONA_EDITOR_DIRTY}</Badge>}
            </div>
            {detail && promptDraftChanged && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-sm:min-h-11"
                aria-expanded={showDraftDiff}
                aria-controls="persona-draft-diff"
                onClick={() => setShowDraftDiff((prev) => !prev)}
              >
                {showDraftDiff
                  ? TEXT.PERSONA_PROMPT_COMPARE_HIDE
                  : TEXT.PERSONA_PROMPT_COMPARE}
              </Button>
            )}
          </div>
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
          {detail && promptDraftChanged && showDraftDiff && (
            <div id="persona-draft-diff" data-persona-draft-diff="" className="space-y-2 pt-1">
              <p className="text-xs opacity-70">{TEXT.PERSONA_PROMPT_DIFF_LABEL}</p>
              <TextDiffView
                original={currentVersion?.promptTemplate ?? detail.promptTemplate}
                suggested={draft.promptTemplate}
                labels={{
                  original: TEXT.PERSONA_PROMPT_DIFF_ORIGINAL,
                  suggested: TEXT.PERSONA_PROMPT_DIFF_SUGGESTED,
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

        <PersonaSectionRow
          id="persona-section-languages"
          title={TEXT.PERSONA_SECTION_LANGUAGES}
          summary={localizedSummary}
          expanded={expandedSections.languages}
          onToggle={() => toggleSection('languages')}
        >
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
          {activeLocale !== draft.defaultLocale && (
            <div
              data-persona-locale-custom=""
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-secondary)]/40 px-3 py-2 text-xs"
            >
              <Badge variant={activeLocaleIsCustom ? 'secondary' : 'outline'}>
                {activeLocaleIsCustom
                  ? TEXT.PERSONA_LOCALES_CUSTOM_BADGE
                  : TEXT.PERSONA_LOCALES_INHERITED_BADGE}
              </Badge>
              {activeLocaleIsCustom && !readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="max-sm:min-h-11"
                  onClick={resetActiveLocaleToSource}
                >
                  {TEXT.PERSONA_LOCALES_RESET_SOURCE}
                </Button>
              )}
            </div>
          )}
          <div className="min-w-0 space-y-3">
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
              generateAction={readOnly ? undefined : openGenerateDialog}
              generatingLocale={generatingLocale}
              generationErrors={generationErrors}
              generateDisabledReason={localizeDisabledReason}
              readOnly={readOnly}
              labels={localeEditorLabels()}
              error={localeEditorError}
            />
            {localizeStatus && (
              <p
                role="status"
                aria-live="polite"
                data-persona-localize-status=""
                className="text-xs text-[var(--as-muted-fg)]"
              >
                {localizeStatus}
              </p>
            )}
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
          </div>
        </PersonaSectionRow>

        <PersonaSectionRow
          id="persona-section-tools"
          title={TEXT.PERSONA_SECTION_TOOLS}
          summary={toolsSummary}
          expanded={expandedSections.tools}
          onToggle={() => toggleSection('tools')}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="max-w-xl text-xs opacity-60">{TEXT.PERSONA_TOOLS_INTRO}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="max-sm:min-h-11"
              onClick={() => void window.electronAPI.onSettingsOpen({ tab: 'tools' })}
            >
              {TEXT.PERSONA_TOOLS_MANAGE}
            </Button>
          </div>
          {availableToolItems.length === 0 ? (
            <p className="text-xs opacity-60">{TEXT.PERSONA_TOOLS_EMPTY}</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5" data-persona-tools-list="">
              {availableToolItems.map((item) => (
                <li key={item.key} className="inline-flex">
                  <Badge variant="outline">
                    <code>{item.label}</code>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </PersonaSectionRow>

        <PersonaSectionRow
          id="persona-section-tool-rules"
          title={TEXT.PERSONA_SECTION_TOOL_RULES}
          summary={toolRulesSummary}
          expanded={expandedSections['tool-rules']}
          onToggle={() => toggleSection('tool-rules')}
        >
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
        </PersonaSectionRow>

        {(showSkills || skillRows.length > 0 || expandedSections.skills) && (
          <PersonaSectionRow
            id="persona-section-skills"
            title={TEXT.PERSONA_SECTION_SKILLS}
            summary={skillsSummary}
            expanded={expandedSections.skills}
            onToggle={() => toggleSection('skills')}
          >
            <p className="text-xs opacity-60">{TEXT.PERSONA_SKILLS_HINT}</p>
            {skillRows.length === 0 ? (
              <p className="text-xs opacity-60">{TEXT.PERSONA_SECTION_SKILLS_NONE}</p>
            ) : (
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
            )}
          </PersonaSectionRow>
        )}

        <PersonaSectionRow
          id="persona-section-generation"
          title={TEXT.PERSONA_SECTION_GENERATION}
          summary={TEXT.PERSONA_SECTION_GENERATION_DEFAULT}
          expanded={expandedSections.generation}
          onToggle={() => toggleSection('generation')}
        >
          <p className="text-xs opacity-70">{TEXT.PERSONA_GENERATION_BODY}</p>
          <p className="text-xs opacity-60">{TEXT.PERSONA_CONTEXT_DESCRIPTION}</p>
        </PersonaSectionRow>

        {detail && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--as-radius)] border border-[var(--as-border)] px-3 py-3">
            <SwitchRow
              label={TEXT.PERSONA_DEFAULT_SWITCH}
              currentValue={TEXT.PERSONA_DEFAULT_SWITCH_HINT}
              checked={detail.isDefault}
              disabled={!defaultEditable || defaultBusy}
              onCheckedChange={(checked) => void setDefault(checked)}
            />
          </section>
        )}

        <section
          id="persona-section-preview-json"
          data-persona-section="preview-json"
          className="min-w-0 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)]"
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <h2 className="m-0 min-w-0 flex-1">
              <button
                type="button"
                aria-label={`${TEXT.PERSONA_SECTION_PREVIEW_JSON} — ${
                  previewOpen ? TEXT.PERSONA_JSON_HIDE : TEXT.PERSONA_JSON_SHOW
                }`}
                aria-expanded={previewOpen}
                aria-controls="persona-preview-json-content"
                className="flex min-w-0 cursor-pointer items-center gap-2 text-start text-sm font-semibold text-[var(--as-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--as-focus-ring)] max-sm:min-h-11 motion-reduce:transition-none"
                onClick={() => {
                  setPreviewOpen((prev) => !prev);
                  setCopyState('idle');
                  setExportState('idle');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setPreviewOpen((prev) => !prev);
                    setCopyState('idle');
                    setExportState('idle');
                  }
                }}
              >
                {TEXT.PERSONA_SECTION_PREVIEW_JSON}
                <span className="text-xs font-normal text-[var(--as-muted-fg)]">
                  {previewOpen ? TEXT.PERSONA_JSON_HIDE : TEXT.PERSONA_JSON_SHOW}
                </span>
              </button>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="max-sm:min-h-11"
                onClick={() => void copyPreviewJson()}
              >
                <Copy className="me-1 h-3.5 w-3.5" aria-hidden />
                {TEXT.PERSONA_JSON_COPY}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="max-sm:min-h-11"
                onClick={() => void exportPortableJson()}
              >
                {TEXT.PERSONA_JSON_EXPORT}
              </Button>
              <span role="status" aria-live="polite" className="text-xs opacity-70">
                {exportState === 'exported'
                  ? TEXT.PERSONA_JSON_EXPORTED
                  : exportState === 'failed'
                    ? TEXT.PERSONA_JSON_EXPORT_FAILED
                    : copyState === 'copied'
                      ? TEXT.PERSONA_JSON_COPIED
                      : copyState === 'failed'
                        ? TEXT.PERSONA_JSON_COPY_FAILED
                        : ''}
              </span>
            </div>
          </div>
          <div
            id="persona-preview-json-content"
            hidden={!previewOpen}
            className="min-w-0 space-y-2 border-t border-[var(--as-border)] px-3 py-3"
          >
            <p className="text-xs opacity-60">{TEXT.PERSONA_JSON_HINT}</p>
            <pre
              data-persona-json=""
              className="max-h-72 overflow-auto rounded-[var(--as-radius-sm)] border border-[var(--as-border)] bg-[var(--as-secondary)]/40 p-2 text-[11px] leading-relaxed"
            >
              {packPreviewJson}
            </pre>
          </div>
        </section>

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
          <div
            data-persona-footer=""
            className="sticky bottom-0 z-10 -mx-2 flex min-w-0 flex-col gap-2 border-t border-[var(--as-border)] bg-[var(--as-surface)]/95 px-2 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <p id="persona-save-status" role="status" aria-live="polite" className="text-xs opacity-70">
                {saving
                  ? TEXT.PERSONA_EDITOR_SAVING
                  : formError
                    ? TEXT.PERSONA_EDITOR_SAVE_ERROR_RETRY
                    : effectivelyDirty
                      ? TEXT.PERSONA_EDITOR_DIRTY
                      : savedOnce
                        ? TEXT.PERSONA_EDITOR_SAVED
                        : ''}
              </p>
              {!formValid && (
                <p id="persona-save-reason" className="text-xs text-[var(--as-muted-fg)]">
                  {firstValidationMessage ?? TEXT.PERSONA_EDITOR_DISABLED_REASON}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {effectivelyDirty && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="max-sm:min-h-11"
                  disabled={saving}
                  onClick={() => setConfirmReset(true)}
                >
                  <RotateCcw className="me-1 h-3.5 w-3.5" aria-hidden />
                  {TEXT.PERSONA_EDITOR_RESET}
                </Button>
              )}
              <Button
                type="submit"
                size="sm"
                className="max-sm:min-h-11"
                disabled={saveDisabled}
                loading={saving}
                aria-describedby={!formValid ? 'persona-save-reason' : undefined}
              >
                <Save className="me-1 h-3.5 w-3.5" aria-hidden />
                {saveLabel}
              </Button>
            </div>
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
          discardUploadedAssets();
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
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={TEXT.PERSONA_EDITOR_RESET_TITLE}
        description={TEXT.PERSONA_EDITOR_RESET_DESCRIPTION}
        confirmLabel={TEXT.PERSONA_EDITOR_RESET_CONFIRM}
        cancelLabel={TEXT.PERSONA_DISCARD_CANCEL}
        onConfirm={resetDraft}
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
      <ConfirmationModal
        open={confirmMachineSave}
        onOpenChange={setConfirmMachineSave}
        title={TEXT.PERSONA_MACHINE_REVIEW_TITLE}
        description={interpolate(TEXT.PERSONA_MACHINE_REVIEW_DESCRIPTION, {
          locales: unreviewedMachineLocales.map(localeDisplayName).join(', '),
        })}
        confirmLabel={TEXT.PERSONA_MACHINE_REVIEW_CONFIRM}
        cancelLabel={TEXT.PERSONA_MACHINE_REVIEW_CANCEL}
        busy={saving}
        onConfirm={() => {
          setConfirmMachineSave(false);
          void performSave();
        }}
      />
      <Modal open={localizeOpen} onOpenChange={setLocalizeOpen}>
        <ModalContent size="md">
          <ModalHeader>
            <ModalTitle>{TEXT.PERSONA_LOCALES_TARGET_TITLE}</ModalTitle>
          </ModalHeader>
          <ModalBody className="space-y-3 text-sm">
            <p className="text-xs opacity-70">
              {interpolate(TEXT.PERSONA_LOCALES_TARGET_DESCRIPTION, {
                max: 5,
                source: localeDisplayName(draft.defaultLocale),
              })}
            </p>
            <fieldset className="min-w-0 space-y-2">
              <legend className="text-sm font-medium">
                {TEXT.PERSONA_LOCALES_TARGET_LABEL}
              </legend>
              <div className="grid min-w-0 gap-1.5 sm:grid-cols-2">
                {targetCandidateLocales.map((code) => {
                  const checked = localizeTargets.includes(code);
                  const atLimit = !checked && localizeTargets.length >= 5;
                  const existing = existingTargetLocales.has(code);
                  return (
                    <label
                      key={code}
                      className="flex min-w-0 cursor-pointer items-center gap-2 rounded-[var(--as-radius-sm)] border border-[var(--as-border)] px-2 py-1.5"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={atLimit}
                        onChange={() => toggleLocalizeTarget(code)}
                      />
                      <span className="min-w-0 flex-1 truncate">{localeDisplayName(code)}</span>
                      <Badge variant={existing ? 'secondary' : 'outline'}>
                        {existing
                          ? TEXT.PERSONA_LOCALES_TARGET_EXISTING
                          : TEXT.PERSONA_LOCALES_TARGET_EMPTY}
                      </Badge>
                    </label>
                  );
                })}
              </div>
              <p className="text-xs opacity-60">
                {localizeTargets.length === 0
                  ? TEXT.PERSONA_LOCALES_TARGET_NONE
                  : localizeTargets.length >= 5
                    ? interpolate(TEXT.PERSONA_LOCALES_TARGET_LIMIT, { max: 5 })
                    : null}
              </p>
            </fieldset>
            {selectedOverwriteLocales.length > 0 && (
              <div
                role="alert"
                className="space-y-2 rounded-[var(--as-radius-sm)] border border-[var(--as-warning,#d97706)] bg-[var(--as-secondary)]/40 p-2 text-xs"
              >
                <p>
                  {interpolate(TEXT.PERSONA_LOCALES_OVERWRITE_WARNING, {
                    locales: selectedOverwriteLocales.map(localeDisplayName).join(', '),
                  })}
                </p>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={localizeOverwriteAck}
                    onChange={(event) => setLocalizeOverwriteAck(event.target.checked)}
                  />
                  <span>{TEXT.PERSONA_LOCALES_OVERWRITE_CONFIRM}</span>
                </label>
              </div>
            )}
          </ModalBody>
          <ModalFooter className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLocalizeOpen(false)}
            >
              {TEXT.PERSONA_LOCALES_GENERATE_CANCEL}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                localizeTargets.length === 0 ||
                (selectedOverwriteLocales.length > 0 && !localizeOverwriteAck)
              }
              onClick={() => void runLocalize()}
            >
              {TEXT.PERSONA_LOCALES_GENERATE_CONFIRM}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}

function personaIconForEditor(key: string) {
  return (
    PERSONA_ICONS[key as keyof typeof PERSONA_ICONS] ?? PERSONA_ICONS.sparkles
  );
}

function machineLocalesNeedingReviewAck(draft: Draft, detail: PersonaDetailView | null): string[] {
  const metaByLocale = new Map((detail?.locales ?? []).map((entry) => [entry.locale, entry]));
  const locales: string[] = [];
  for (const row of draft.locales) {
    if (row.locale === draft.defaultLocale || row.source !== 'machine') {
      continue;
    }
    const hasContent = Boolean(
      row.name.trim() || row.description.trim() || row.languageNotes.trim()
    );
    if (!hasContent) {
      continue;
    }
    const meta = metaByLocale.get(row.locale);
    const unreviewed =
      !meta ||
      meta.source !== 'machine' ||
      meta.needsReview ||
      row.name.trim() !== meta.name.trim() ||
      row.description.trim() !== meta.description.trim() ||
      row.languageNotes.trim() !== meta.languageNotes.trim();
    if (unreviewed) {
      locales.push(row.locale);
    }
  }
  return locales;
}

function localizeErrorMessage(error: PersonaLocalizeErrorCode): string {
  switch (error) {
    case 'localize_disabled':
      return TEXT.PERSONA_LOCALES_ERROR_DISABLED;
    case 'localize_unassigned':
      return TEXT.PERSONA_LOCALES_ERROR_UNASSIGNED;
    case 'localize_rate_limited':
      return TEXT.PERSONA_LOCALES_ERROR_RATE_LIMITED;
    case 'localize_budget_exceeded':
      return TEXT.PERSONA_LOCALES_ERROR_BUDGET;
    case 'localize_in_progress':
      return TEXT.PERSONA_LOCALES_ERROR_IN_PROGRESS;
    case 'localize_provider_error':
      return TEXT.PERSONA_LOCALES_ERROR_PROVIDER;
    case 'localize_invalid_output':
      return TEXT.PERSONA_LOCALES_ERROR_INVALID_OUTPUT;
    case 'localize_invalid_request':
      return TEXT.PERSONA_LOCALES_ERROR_INVALID_REQUEST;
    default:
      return TEXT.PERSONA_LOCALES_ERROR_UNKNOWN;
  }
}

function localeDisplayName(code: string): string {
  const label = localeLabel(code);
  return label ? `${label.label} (${label.code})` : code;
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
