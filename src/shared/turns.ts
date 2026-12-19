import type { Attachment } from './types';
import type { FileArtifact } from './artifacts';

export type TurnPhase =
  | 'queued'
  | 'thinking'
  | 'tool_call'
  | 'tool_result'
  | 'interrupt'
  | 'streaming'
  | 'finished'
  | 'failed'
  | 'cancelled';

/**
 * Why a turn ended with a partial answer instead of completing
 * (plan 17 S1): a budget bound mid-turn and the turn degraded to the
 * best available synthesis. User-facing copy never exposes these names.
 */
export type TurnLimitKind = 'step-budget' | 'token-budget' | 'time-budget';

export type ToolRiskClass = 'read-only' | 'state-changing' | 'destructive';

/** Functional grouping shown in the Tools settings (filter + icon). */
export type ToolCategory = 'files' | 'system' | 'desktop' | 'network' | 'power' | 'memory' | 'integrations';

/**
 * Class-level default verification (Tools settings). Applies to every
 * tool of that risk class without a per-tool override. Destructive
 * tools are intentionally not configurable — they always confirm.
 */
export interface ToolClassDefaults {
  readOnly?: 'run' | 'always_ask';
  stateChanging?: 'standard' | 'never' | 'always_ask';
}

/** Per-tool verification override (Settings → Tools). */
export type ToolVerificationMode = 'standard' | 'always_ask' | 'conditions' | 'never';

/**
 * One scenario row of a `conditions` verification rule: approval is
 * required only when ANY condition matches the call arguments.
 */
export interface ToolVerificationCondition {
  param: string;
  operator: 'present' | 'absent' | 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt' | 'matches';
  value?: string;
}

export interface ToolVerificationSettings {
  mode: ToolVerificationMode;
  conditions?: ToolVerificationCondition[];
}

export const DEFAULT_VERIFICATION: ToolVerificationSettings = { mode: 'standard' };

/** Flattened parameter metadata for the settings UI (from the zod schema). */
export interface ToolParameterInfo {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  enumValues?: string[];
  defaultValue?: string;
}

/** Scope of a user grant for a state-changing/destructive tool. */
export type ToolGrantScope = 'once' | 'session' | 'always';

export type ApprovalDecisionType = 'approve' | 'edit' | 'reject';

export interface ApprovalRequest {
  /** Renderer key; matches the order index of the request in the batch. */
  id: string;
  toolName: string;
  args: unknown;
  summary: string;
  risk: ToolRiskClass;
  allowedDecisions: ApprovalDecisionType[];
}

/** One decision, aligned by index with the `ApprovalRequest` batch. */
export type ApprovalDecision =
  | { type: 'approve' }
  | { type: 'edit'; name: string; args: unknown }
  | { type: 'reject'; message?: string };

export interface ApprovalResolution {
  decisions: ApprovalDecision[];
  /** Grant scope applied to approved tools (session lives in memory, always persists). */
  grant?: ToolGrantScope;
}

export interface TurnInterruptPayload {
  requests: ApprovalRequest[];
  /** Absolute epoch ms when main auto-denies the batch. */
  deadline: number;
}

/** Settings-facing catalog row (native tools; MCP tools live in `McpToolInfo`). */
export interface ToolCatalogEntry {
  name: string;
  description: string;
  risk: ToolRiskClass;
  category: ToolCategory;
  editableArgs: boolean;
  enabled: boolean;
  /** Persistent "always allow" grant is active. */
  granted: boolean;
  source: 'native' | 'mcp';
  parameters: ToolParameterInfo[];
  /** Effective verification settings (override, else class default, else standard). */
  verification: ToolVerificationSettings;
  /** True when `verification` comes from a per-tool override. */
  verificationCustom: boolean;
  /** Owning tool app (plan 15) — inspector catalog groups by app. */
  appName?: string;
}

export type TurnStepPhase = 'thinking' | 'tool_call' | 'tool_result';

/** Live byte progress for a long-running transfer (plan 12 §3 downloads). */
export interface TurnStepProgress {
  downloadId: string;
  destination: string;
  loadedBytes: number;
  totalBytes: number | null;
  status: 'active' | 'done' | 'cancelled' | 'failed';
}

export interface TurnTraceStep {
  id: string;
  phase: TurnStepPhase;
  label: string;
  toolName?: string;
  startedAt: number;
  endedAt?: number;
  summary?: string;
  detail?: unknown;
  /** Stable hash of the tool arguments (persisted/broadcast traces never carry raw args). */
  argsHash?: string;
  /** Tool execution outcome (tool_result steps). */
  status?: 'ok' | 'error';
  /** Full, untruncated tool response text (tool_result steps). */
  response?: string;
  /** The stored result carries images the renderer can open (tool_result steps). */
  hasImages?: boolean;
  /** Graph node this step belongs to (plan 13 node telemetry). */
  node?: string;
  /** True when this step replays a checkpointed node after resume. */
  resumed?: boolean;
  /** In-flight transfer progress (open `download_file` steps). */
  progress?: TurnStepProgress;
}

export type NodeOutcome = 'done' | 'failed' | 'interrupted';

/** One finished graph-node execution, persisted with the turn (plan 13 S5). */
export interface TurnNodeRunSummary {
  node: string;
  outcome: NodeOutcome;
  durationMs: number;
  resumed: boolean;
  /** Tool calls that executed while this node was open. */
  toolCount?: number;
}

/** Node-level telemetry payload riding the turn envelope (plan 13 D2). */
export interface TurnNodeEvent {
  node: string;
  label: string;
  /** Present on node_finished; absent on node_started. */
  outcome?: NodeOutcome;
  durationMs?: number;
  resumed: boolean;
}

export interface DirectToolRequest {
  name: string;
  args: Record<string, unknown>;
  /** Palette command id when the direct call originated from the command palette (history attribution). */
  commandId?: string;
  /**
   * Decision-engine 'confirm' band (plan 20 D4): raise the approval
   * card even when the policy alone would auto-run.
   */
  forceApproval?: boolean;
}

/** Payload behind the on-demand tool-result viewer (`tools:get-result`). */
export interface ToolResultView {
  /** Trace-step id the result belongs to (`tool_<callId>`). */
  callId: string;
  tool: string;
  status: 'ok' | 'error';
  text: string;
  /** Data URLs (`data:image/…;base64,…`) rendered as images only. */
  images: string[];
}

export type TurnBranchRequest =
  | {
      kind: 'edit';
      /** The already-persisted edited user sibling (assistant parents here). */
      userMessageId: string;
      /** The message the edited sibling branched from. */
      branchedFrom: string;
    }
  | {
      kind: 'regenerate';
      /** The user message whose reply is re-rolled (assistant parents here). */
      userMessageId: string;
      /** The assistant variant being replaced (or the user anchor when none). */
      branchedFrom: string;
    };

export interface TurnStartRequest {
  conversationId: string;
  content: string;
  attachments?: Attachment[];
  /** Per-conversation override; empty → main resolves the chat-task model. */
  modelId?: string;
  providerId?: string;
  /** Slash-command direct tool invocation (same policy path, no model call). */
  directTool?: DirectToolRequest;
  /** Named multi-step flow (plan 13 §6); absent → standard chat turn. */
  flow?: 'research';
  /** Edit/regenerate intents pre-create the anchor; a plain send creates its own user row. */
  branch?: TurnBranchRequest;
}

/** Renderer watchdog: above the main agent wall clock + approval waits + salvage grace. */
export const TURN_RENDERER_TIMEOUT_MS = 420_000;

export interface TurnStartResult {
  tempMessageId: string;
  /** True when the turn is waiting behind the active turn of this conversation. */
  queued: boolean;
}

export interface UtteranceEvaluateRequest {
  text: string;
  /** Whether the voice gate may correct/format the transcript (auto-fix/formatting on). */
  wantsText: boolean;
  /** Which engine judges the phrase (plan 24 S6 follow-up); default `decision`. */
  engine?: 'decision' | 'task';
  recentExchange?: string;
}

export type { TurnMetadata } from './schema/turnMetadata';

export interface TurnEvent {
  tempMessageId: string;
  conversationId: string;
  seq: number;
  phase: TurnPhase;
  delta?: string;
  step?: TurnTraceStep;
  steps?: TurnTraceStep[];
  error?: string;
  model?: string;
  durationMs?: number;
  interrupt?: TurnInterruptPayload;
  node?: TurnNodeEvent;
  /** Files/folders produced by this turn (finished events). */
  artifacts?: FileArtifact[];
  /** Present on `finished` when the turn ended on a partial answer (plan 17 S1). */
  limitNotice?: TurnLimitKind;
  /** Present on `finished` when the user's prompt asked for the reply to be spoken (plan 24 S5). */
  speak?: boolean;
  /** A fixed line to speak instead of the reply (plan 24 S7 rule). */
  speakText?: string;
  /** Standing voice mode to persist/clear on the conversation (plan 24 S5 follow-up). */
  speakMode?: 'on' | 'off';
}

export type TurnOutcome =
  | { phase: 'finished'; conversationId: string; speak?: boolean; speakText?: string; speakMode?: 'on' | 'off' }
  | { phase: 'failed'; conversationId: string; error: string }
  | { phase: 'cancelled'; conversationId: string };
