import { useEffect, useState, type JSX } from 'react';
import { Badge } from '@neuronection/assistant-ui/badge';
import { Button } from '@neuronection/assistant-ui/button';
import { SegmentedTabs } from '@neuronection/assistant-ui/segmented-tabs';
import { PersonaScopeBadge } from '@neuronection/assistant-ui/persona-switcher';
import type { ModelPickerProvider } from '@neuronection/assistant-ui/model-picker';
import { ChatToolsCatalog, type ChatToolCatalogEntry } from '@neuronection/assistant-ui/chat-tools-catalog';
import { ChatBranchTree } from '@neuronection/assistant-ui/chat-branch-tree';
import {
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Wrench,
  X,
} from 'lucide-react';
import type { BranchTree, ChatMessageView, LiveTurnState } from '@neuronection/assistant-ui/chat-core';
import type { InspectorTab } from '@shared/types';
import type { TurnPhase, TurnTraceStep } from '@shared/turns';
import type { TurnMetadata } from '@shared/schema/turnMetadata';
import { TurnReceipt } from './TurnReceipt';
import { formatDuration, phaseLabel } from './launcherState';
import { formatModelLabel } from '@shared/ai/modelLabel';
import { TEXT, interpolate } from '@shared/constants/text';

export interface InspectorProps {
  live: LiveTurnState | null;
  liveTrace: { phase: TurnPhase | null; startedAt: number | null; steps: TurnTraceStep[] };
  lastAssistant: ChatMessageView | null;
  lastUserAttachments: { name: string; isImage: boolean }[];
  activeModel: string | null;
  activeModelLabel?: string | null;
  /** Saved per-conversation model id; unresolved means a stale override. */
  savedModelId?: string | null;
  modelProviders: ModelPickerProvider[];
  onModelChange?: (modelId: string | null) => void;
  /** Flag off: keep the pre-persona free-text editor byte-identical. */
  persona?: string;
  /** Changes when the active conversation switches — resets the draft. */
  personaKey?: string;
  onPersonaChange?: (persona: string) => void;
  /** Flag on: read-only persona status, never prompt text. */
  personaEnabled?: boolean;
  personaCurrent?: import('@shared/types').PersonaView | null;
  personaPending?: import('@shared/types').PersonaView | null;
  personaPinnedMissing?: boolean;
  personaUsingDefault?: boolean;
  onOpenPersonaPicker?: () => void;
  onEditPersona?: () => void;
  speak?: boolean;
  onSpeakChange?: (speak: boolean | null) => void;
  onExport: (format: 'md' | 'json') => void;
  catalog?: ChatToolCatalogEntry[];
  branchTree?: BranchTree | null;
  onSelectBranch?: (messageId: string) => void;
  /** Closes the panel from its header (same chrome as the history rail). */
  onClose?: () => void;
  /** Conversation title shown in the Session summary. */
  title?: string | null;
  tab?: InspectorTab;
  onTabChange?: (tab: InspectorTab) => void;
  onFocusModel?: () => void;
  onFocusPersona?: () => void;
  onOpenToolsSettings?: () => void;
}

const PHASE_GLYPH: Record<string, string> = {
  thinking: '…',
  tool_call: '⚙',
  tool_result: '✓',
};

function StepRow({ step }: { step: TurnTraceStep }): JSX.Element {
  const [open, setOpen] = useState(false);
  const hasDetail = step.detail !== undefined && step.detail !== null;
  return (
    <li className="rounded-md border border-[var(--as-border)] bg-[var(--as-surface)]/50">
      <button
        type="button"
        className={`flex w-full items-center gap-2 px-2 py-1 text-left text-xs ${hasDetail ? 'hover:bg-[var(--as-muted)]' : 'cursor-default'}`}
        onClick={() => hasDetail && setOpen((prev) => !prev)}
        aria-expanded={open}
      >
        <span className="w-4 shrink-0 text-center text-[var(--as-muted-fg)]" aria-hidden>
          {step.endedAt !== undefined ? PHASE_GLYPH[step.phase] ?? '·' : '…'}
        </span>
        <span className="min-w-0 flex-1 truncate">{step.label}</span>
        <span className="shrink-0 tabular-nums text-[var(--as-muted-fg)]">
          {step.endedAt !== undefined ? formatDuration(step.endedAt - step.startedAt) : ''}
        </span>
      </button>
      {open && hasDetail && (
        <div className="border-t border-[var(--as-border)] px-2 py-1">
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all text-[10px] leading-snug text-[var(--as-muted-fg)]">
            {typeof step.detail === 'string' ? step.detail : JSON.stringify(step.detail, null, 2)}
          </pre>
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 h-6 px-1 text-[10px]"
            title={TEXT.INSPECTOR_COPY_STEP}
            onClick={() => void navigator.clipboard.writeText(typeof step.detail === 'string' ? step.detail : JSON.stringify(step.detail, null, 2))}
          >
            <Copy className="mr-1 h-3 w-3" aria-hidden /> {TEXT.COPY_BUTTON}
          </Button>
        </div>
      )}
    </li>
  );
}

function SessionPanel(props: InspectorProps): JSX.Element {
  const [personaDraft, setPersonaDraft] = useState(props.persona ?? '');
  useEffect(() => {
    setPersonaDraft(props.persona ?? '');
  }, [props.persona, props.personaKey]);
  const staleModel = Boolean(props.savedModelId) && props.activeModel === null;
  const modelValue = props.activeModelLabel ?? props.activeModel ?? null;

  return (
    <div role="tabpanel" aria-label={TEXT.INSPECTOR_TAB_SESSION} className="space-y-4">
      <section className="space-y-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_CONVERSATION}</h3>
        <p className="truncate text-xs font-medium">{props.title || TEXT.DESKTOP_APP_TITLE}</p>
        <p className="text-[11px] text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_LOCAL_WORKSPACE}</p>
        {props.branchTree && (
          <div className="pt-1">
            <ChatBranchTree
              tree={props.branchTree}
              onSelect={props.onSelectBranch}
              labels={{
                tree: TEXT.CHAT_TREE_TITLE,
                user: TEXT.CHAT_TREE_USER,
                assistant: TEXT.CHAT_TREE_ASSISTANT,
                forked: (count) => interpolate(TEXT.CHAT_TREE_FORKED, { count }),
              }}
            />
          </div>
        )}
      </section>

      <section className="space-y-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_MODEL}</h3>
        <p className="text-xs">{modelValue ?? TEXT.INSPECTOR_CLEAR_MODEL_LABEL}</p>
        {staleModel && (
          <p role="status" className="text-[11px] text-[var(--as-warning)]" data-testid="inspector-stale-model">
            {TEXT.INSPECTOR_MODEL_STALE}
          </p>
        )}
        {props.onFocusModel && (
          <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={props.onFocusModel}>
            {TEXT.INSPECTOR_CHANGE_MODEL}
          </Button>
        )}
      </section>

      <section className="space-y-1" aria-labelledby="inspector-persona-heading">
        <h3 id="inspector-persona-heading" className="text-[10px] font-semibold uppercase tracking-wider text-[var(--as-muted-fg)]">
          {TEXT.INSPECTOR_PERSONA}
        </h3>
        {props.personaEnabled ? (
          <>
            {props.personaCurrent ? (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <bdi className="min-w-0 truncate text-xs font-medium">{props.personaCurrent.name}</bdi>
                  <PersonaScopeBadge
                    scope={props.personaCurrent.scope === 'built-in' ? 'builtin' : 'user'}
                    label={props.personaCurrent.scope === 'built-in' ? TEXT.PERSONA_SCOPE_BUILTIN : TEXT.PERSONA_SCOPE_USER}
                  />
                  {props.personaCurrent.version !== null && (
                    <span className="text-[10px] text-[var(--as-muted-fg)]">
                      {interpolate(TEXT.PERSONA_INSPECTOR_VERSION, { version: props.personaCurrent.version })}
                    </span>
                  )}
                </div>
                {props.personaUsingDefault && props.personaCurrent.scope === 'built-in' && (
                  <p className="text-[10px] text-[var(--as-muted-fg)]">{TEXT.PERSONA_INSPECTOR_DEFAULT}</p>
                )}
                {props.personaCurrent.status === 'archived' && (
                  <p role="status" className="text-[10px] text-[var(--as-warning)]">{TEXT.PERSONA_INSPECTOR_ARCHIVED}</p>
                )}
                {props.personaCurrent.imported && (
                  <button
                    type="button"
                    className="text-[10px] font-medium text-[var(--as-primary)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--as-focus-ring)]"
                    onClick={props.onEditPersona}
                  >
                    {TEXT.PERSONA_IMPORTED_BADGE}
                  </button>
                )}
                {props.personaPending && (
                  <p role="status" className="text-[10px] text-[var(--as-muted-fg)]">
                    {interpolate(TEXT.PERSONA_PENDING_STRIP, { name: props.personaPending.name })}
                  </p>
                )}
                <div className="flex flex-wrap gap-1">
                  <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={props.onEditPersona}>
                    {TEXT.PERSONA_INSPECTOR_EDIT}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px]"
                    onClick={props.onFocusPersona ?? props.onOpenPersonaPicker}
                  >
                    {TEXT.PERSONA_INSPECTOR_CHANGE}
                  </Button>
                </div>
              </div>
            ) : props.personaPinnedMissing ? (
              <p role="status" className="text-[10px] text-[var(--as-danger)]">{TEXT.PERSONA_SEND_BLOCKED_DELETED}</p>
            ) : (
              <p className="text-[10px] text-[var(--as-muted-fg)]">{TEXT.PERSONA_INSPECTOR_LOADING}</p>
            )}
            <p className="text-[10px] text-[var(--as-muted-fg)]">{TEXT.PERSONA_INSPECTOR_HINT}</p>
          </>
        ) : (
          <>
            <textarea
              id="inspector-persona"
              rows={3}
              className="w-full resize-y rounded-md border border-[var(--as-border)] bg-transparent p-2 text-xs outline-none focus:border-[var(--as-primary)]"
              placeholder={TEXT.INSPECTOR_PERSONA_PLACEHOLDER}
              value={personaDraft}
              onChange={(event) => setPersonaDraft(event.target.value)}
              onBlur={() => {
                if (personaDraft !== (props.persona ?? '')) {
                  props.onPersonaChange?.(personaDraft);
                }
              }}
            />
            <p className="text-[10px] text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_PERSONA_HINT}</p>
          </>
        )}
      </section>

      <section className="space-y-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_ATTACHMENTS}</h3>
        {props.lastUserAttachments.length === 0 ? (
          <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_NO_ATTACHMENTS}</p>
        ) : (
          <ul className="space-y-1">
            {props.lastUserAttachments.map((att, index) => (
              <li key={index} className="flex items-center gap-1.5 text-xs">
                {att.isImage ? <ImageIcon className="h-3 w-3 text-[var(--as-muted-fg)]" aria-hidden /> : <FileText className="h-3 w-3 text-[var(--as-muted-fg)]" aria-hidden />}
                <span className="truncate">{att.name}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_EXPORT}</h3>
        <div className="flex gap-1">
          <Button variant="outline" size="sm" onClick={() => props.onExport('md')}>
            <Download className="mr-1 h-3.5 w-3.5" aria-hidden /> {TEXT.EXPORT_FORMAT_MARKDOWN}
          </Button>
          <Button variant="outline" size="sm" onClick={() => props.onExport('json')}>
            <Download className="mr-1 h-3.5 w-3.5" aria-hidden /> {TEXT.EXPORT_FORMAT_JSON}
          </Button>
        </div>
      </section>
    </div>
  );
}

function ActivityPanel(props: InspectorProps): JSX.Element {
  const liveTurn = props.live && (props.live.status === 'pending' || props.live.status === 'streaming');
  const steps = liveTurn
    ? props.liveTrace.steps
    : props.lastAssistant?.meta
      ? ((props.lastAssistant.meta as unknown as TurnMetadata).steps ?? [])
      : [];
  const turnMetadata = liveTurn ? null : (props.lastAssistant?.meta as unknown as TurnMetadata | undefined);
  const modelProvider = props.modelProviders.find((provider) => provider.id === turnMetadata?.modelProviderId);
  const model = turnMetadata?.model && modelProvider
    ? formatModelLabel(modelProvider.name, turnMetadata.model)
    : turnMetadata?.model;
  const nextModel = props.activeModelLabel ?? props.activeModel;
  const durationMs = liveTurn ? null : props.lastAssistant?.meta ? ((props.lastAssistant.meta as unknown as TurnMetadata).durationMs ?? null) : null;
  const outcome = liveTurn ? 'running' : props.lastAssistant?.meta ? ((props.lastAssistant.meta as unknown as TurnMetadata).outcome ?? null) : null;

  return (
    <div role="tabpanel" aria-label={TEXT.INSPECTOR_TAB_ACTIVITY} className="space-y-4">
      <section className="space-y-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_TURN}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="text-[10px] font-normal">
            {liveTurn ? phaseLabel(props.liveTrace.phase, props.liveTrace.steps) : outcome ?? TEXT.INSPECTOR_OUTCOME_IDLE}
          </Badge>
          {model && <Badge variant="secondary" className="text-[10px] font-normal">{model}</Badge>}
          {durationMs !== null && <Badge variant="secondary" className="text-[10px] font-normal">{formatDuration(durationMs)}</Badge>}
        </div>
        {nextModel && (
          <p className="text-[10px] text-[var(--as-muted-fg)]">{interpolate(TEXT.INSPECTOR_NEXT_TURN, { model: nextModel })}</p>
        )}
      </section>

      {props.lastAssistant && <TurnReceipt messageId={props.lastAssistant.id} />}

      <section className="space-y-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_TRACE}</h3>
        {steps.length === 0 ? (
          <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_NO_STEPS}</p>
        ) : (
          <ol className="space-y-1">
            {steps.map((step) => (
              <StepRow key={step.id} step={step} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function ToolsPanel(props: InspectorProps): JSX.Element {
  return (
    <div role="tabpanel" aria-label={TEXT.INSPECTOR_TAB_TOOLS} className="space-y-3">
      {props.catalog && props.catalog.length > 0 ? (
        <ChatToolsCatalog tools={props.catalog} searchable={true} className="text-xs" />
      ) : (
        <p className="text-xs text-[var(--as-muted-fg)]">{TEXT.INSPECTOR_NO_TOOLS}</p>
      )}
      {props.onOpenToolsSettings && (
        <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={props.onOpenToolsSettings}>
          <Wrench className="mr-1 h-3.5 w-3.5" aria-hidden />
          {TEXT.INSPECTOR_TOOL_PERMISSIONS}
        </Button>
      )}
    </div>
  );
}

export function Inspector(props: InspectorProps): JSX.Element {
  const [internalTab, setInternalTab] = useState<InspectorTab>('session');
  const tab = props.tab ?? internalTab;
  const setTab = (next: InspectorTab): void => {
    if (props.tab === undefined) {
      setInternalTab(next);
    }
    props.onTabChange?.(next);
  };
  return (
    <div data-no-drag className="flex h-full min-h-0 flex-col text-sm">
      <div className="flex items-center justify-between px-3 pt-3">
        <h2 className="text-[13px] font-semibold">{TEXT.DESKTOP_INSPECTOR_TITLE}</h2>
        {props.onClose && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            data-testid="inspector-close"
            title={TEXT.DESKTOP_INSPECTOR_CLOSE}
            aria-label={TEXT.DESKTOP_INSPECTOR_CLOSE}
            onClick={props.onClose}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        )}
      </div>
      <div className="px-3 pt-2">
        <SegmentedTabs
          ariaLabel={TEXT.DESKTOP_INSPECTOR_TITLE}
          items={[
            { value: 'session', label: TEXT.INSPECTOR_TAB_SESSION },
            { value: 'activity', label: TEXT.INSPECTOR_TAB_ACTIVITY },
            { value: 'tools', label: TEXT.INSPECTOR_TAB_TOOLS },
          ]}
          value={tab}
          onValueChange={(next) => setTab(next as InspectorTab)}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {tab === 'session' && <SessionPanel {...props} />}
        {tab === 'activity' && <ActivityPanel {...props} />}
        {tab === 'tools' && <ToolsPanel {...props} />}
      </div>
    </div>
  );
}
