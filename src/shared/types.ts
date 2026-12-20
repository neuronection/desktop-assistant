// src/shared/types.ts

import { AppConfig } from '@shared/config/AppConfig';
import { MessageCreate } from "@shared/database-types";
import type { ApprovalResolution, ToolCatalogEntry, ToolClassDefaults, ToolResultView, ToolVerificationSettings, TurnEvent, TurnStartRequest } from '@shared/turns';
import type { TurnMetadata } from '@shared/schema/turnMetadata';
import type {
  PersonaScope,
  PersonaStatus,
  PersonaTemplateEngine,
  PersonaLocaleStatus,
  PersonaLocaleSource,
} from '@shared/schema/vocab';
import type { BranchMutationResult, BranchSelectionResult, ConversationTreeView, MessageEditInput, MessageRegenerateInput } from './branching';
import type {
  CaptureAttachmentMeta,
  CaptureStyle,
  CaptureOutcome,
  CaptureRequest,
  CaptureSourceList,
} from './capture';
import type { LiveEvent, LiveNoticeCode, LiveSnapshot } from '@shared/live';
import type {
  SpeechCacheStats,
  SpeechControl,
  SpeechHistoryEntry,
  SpeechHudCorner,
  SpeechHudPosture,
  SpeechPlaybackFact,
  SpeechPlayInstruction,
  SpeechPreviewRequest,
  SpeechRequest,
  SpeechSnapshot,
  SpeechSpeakOutcome,
} from '@shared/speech';
import type { HudCustomSize, HudHitRegion, HudSizeMode, SpeechHudEdgeSide, SpeechHudStyle } from '@shared/speechHud';
import type { DictationOrigin, DictationSnapshot } from './dictation';
import type { CommandCatalogSnapshot, CommandOutcome } from './commands';
import type { McpTestResult } from '@shared/mcp';
import type { EntityScope, ToolAppSaveInput, ToolAppView } from '@shared/apps';
import type {
  AddSourceResult,
  ApplyUpdateResult,
  ImportMiniAppResult,
  ConsentEcho,
  InstallExtensionResult,
  MiniAppExportFormat,
  MiniAppLiveCardView,
  MiniAppRunDiffView,
  MiniAppRunEventPayload,
  MiniAppRunReportView,
  MiniAppRunStats,
  MiniAppRunView,
  MiniAppSaveConfigResult,
  MiniAppSetEnabledResult,
  MiniAppSourcesState,
  MiniAppsState,
  PackDocPageResult,
  PackDocsResult,
  RestoreExtensionResult,
  SourceSyncResult,
} from '@shared/app-pack';
import type { ToolAppPreset } from '@shared/app-presets';
import type { SearchProviderSaveInput, SearchProviderTestResult, SearchProviderView } from '@shared/search';
import type {
  TranslationProviderSaveInput,
  TranslationProviderTestResult,
  TranslationProviderView,
  TranslationRunResult,
} from '@shared/translation';
import type { MemoryRestoreInput, MemoryView } from '@shared/memory';

// =============================================================================
// ENUMS
// =============================================================================

export interface Preferences {
  autostart: boolean;
  showDockIcon: boolean;
  confirmOnQuit: boolean;
  confirmOnDelete: boolean;
}

export interface AutostartStatus {
  supported: boolean;
  enabled: boolean;
}

export type ModelCapability = 'text' | 'vision' | 'tools' | 'stt' | 'tts' | 'embeddings' | 'decision';

export const DEFAULT_MODEL_CAPS: ModelCapability[] = ['text'];

export interface Model {
  id: string; // e.g., 'gpt-4o-mini'
  name: string; // e.g., 'GPT-4o Mini'
  providerType: LLMProviderType; // e.g., 'openai'
  providerId: string; // ID του provider instance
  caps?: ModelCapability[];
  /**
   * Decision transport seam (plan 26 D2/ADR-0032): present only on
   * `decision`-cap model rows. Never a caller-side branch — the registry
   * resolves slot → model → provider through it.
   */
  decisionTransport?: 'systemone';
  /**
   * OpenAI API surface for this model's chat requests (ADR-0039).
   * `auto` (default) = chat completions; `responses` opts the row into
   * the Responses API — honored only when the base URL rides
   * api.openai.com (compatible servers don't implement /responses) and
   * always constructed store-less. The remedy for model families that
   * reject function tools + reasoning_effort on chat completions
   * (gpt-6): keep reasoning_effort and set `responses`, or set
   * reasoningEffort to 'none'.
   */
  chatTransport?: 'auto' | 'completions' | 'responses';
  reasoningEffort?: string;
  temperature?: number;
  maxTokens?: number;
}

export enum AiTask {
  CHAT = 'chat',
  TITLES = 'titles',
  STT = 'stt',
  VOICE_ENDPOINT = 'voiceEndpoint',
  TTS = 'tts',
  /** LLM-backed translation engine (plan 19); no fallback to CHAT. */
  TRANSLATE = 'translate',
  /** Plan 250 / ADR-0087 persona metadata localization drafts; no fallback to CHAT. */
  PERSONA_LOCALIZE = 'persona_localize',
  /** Internal helper calls (memory dedupe, title-ish work). Falls back to CHAT. */
  PLUMBING = 'plumbing',
  /**
   * Embeddings (plan 26): vector text representations served by an
   * `embeddings`-cap model row. Unlike the INTENT label below, EMBED is a
   * REAL assignment slot — it owns a `taskAssignments.embed` entry that
   * setup gap-fills from the preset's `embeddingsModel`.
   */
  EMBED = 'embed',
  /**
   * Audit label for decision-model calls (plan 26): `AiCall.task` value
   * only — never an assignment slot (the `decision:*` slots in
   * `taskAssignments` are the decision assignment surface).
   */
  INTENT = 'intent',
  /** Default model for image/screen-capture turns (plan 21 D14). Falls back to CHAT. */
  VISION = 'vision',
  /**
   * Text extraction from a capture (plan 82): its own slot so OCR can be
   * pointed at a cheap/fast vision model. Resolves ocr → vision → chat.
   */
  OCR = 'ocr',
}

/** Tasks that own an assignment slot (everything except the INTENT audit label). */
export type AssignableAiTask = Exclude<AiTask, AiTask.INTENT>;

/**
 * Desktop Assistant is identity class-L (the OS user is the identity): it
 * has one local owner AI surface and no personal/system/admin scope split
 * (family ADR-0069; plan 260 T5 exception). Every assignable task resolves
 * the same local config.
 */
export type TaskScopePolicy = 'local_owner';

export const TASK_SCOPE_POLICIES: Record<AssignableAiTask, TaskScopePolicy> = {
  [AiTask.CHAT]: 'local_owner',
  [AiTask.TITLES]: 'local_owner',
  [AiTask.STT]: 'local_owner',
  [AiTask.VOICE_ENDPOINT]: 'local_owner',
  [AiTask.TTS]: 'local_owner',
  [AiTask.TRANSLATE]: 'local_owner',
  [AiTask.PERSONA_LOCALIZE]: 'local_owner',
  [AiTask.PLUMBING]: 'local_owner',
  [AiTask.EMBED]: 'local_owner',
  [AiTask.VISION]: 'local_owner',
  [AiTask.OCR]: 'local_owner',
};

export const ASSIGNABLE_AI_TASKS: readonly AssignableAiTask[] = Object.keys(
  TASK_SCOPE_POLICIES
) as AssignableAiTask[];

/** Assignment-excluded task ids that appear only as audit labels. */
export const AUDIT_ONLY_AI_TASKS: readonly AiTask[] = [AiTask.INTENT];

/** The task-assignment mirror map: task ids plus `decision:<cap>` slots (plan 26 D3). */
export type TaskAssignmentMap = Record<AssignableAiTask, string | null> &
  Partial<Record<string, string | null>>;

/** Fallback (secondary) assignments; decision slots support primary + fallback (D3). */
export type TaskFallbackMap = Partial<Record<string, string | null>>;

export interface VoiceSettings {
  enabled: boolean;
  /** ISO-639-1 code or 'auto' (model-side language detection). */
  language: string;
  /** Transcribe each paused phrase while recording (interim results). */
  liveTranscript: boolean;
  /** Silence that closes a phrase before it is transcribed. */
  phraseGapMs: number;
  /** Force-commit a segment after this much continuous speech (0 = off). */
  maxSegmentMs: number;
  /** Input multiplier for silence detection and the live level bars. */
  gain: number;
  /** Auto-send a dictation when the voice-endpoint task judges it complete. */
  autoSend: boolean;
  /**
   * Which engine judges a dictated phrase for auto-send (plan 24 S6 follow-up):
   * `decision` = the assigned decision model (`decision:boolean-gate` slot),
   * `task` = the assigned Voice (voiceEndpoint) / chat model.
   */
  autoSendEngine: 'decision' | 'task';
  /** Apply the model's corrected transcript (punctuation, capitals, fillers). */
  autoFix: boolean;
  /** Ask the model for paragraph/structure cleanup of the transcript. */
  formatting: boolean;
  /** Free-form instructions appended to the post-processing prompt. */
  customPrompt: string;
  /** Give the post-processing model the last exchange for terminology continuity. */
  attachContext: boolean;
  /** Speak finished assistant replies aloud (plan 12 §6; off by default). */
  speakReplies: boolean;
  /** Also speak a reply when the user's own prompt asks for it (plan 24 S5; on by default). */
  speakOnRequest: boolean;
  /**
   * Attempt full-duplex barge-in when the output is a speaker rather than a
   * headset (plan 25 D3). Off by default: without echo control a speaker
   * session runs half-duplex.
   */
  bargeInOnSpeakers: boolean;
  /**
   * Show a transient hint of utterances the live loop ignored (echo, noise,
   * backchannel) — off by default (plan 25).
   */
  liveShowIgnored: boolean;
  /**
   * Stop a live session after this many turns (plan 25 D14); 0 = unlimited.
   * A soft guard against runaway STT/turn/TTS spend.
   */
  liveTurnCap: number;
  /**
   * Acoustic phrase gap in live mode (plan 25 S3) — shorter than
   * `phraseGapMs` so turns feel snappier. Milliseconds.
   */
  livePhraseGapMs: number;
  /** End a live session after this long with no speech; 0 = never (plan 25 D9). */
  liveIdleTimeoutMs: number;
  /** Spoken-text cap for one live reply before the "shown on screen" notice; 0 = unlimited. */
  liveSpokenMaxChars: number;
  /** Keep synthesized speech audio in the content-addressed cache (plan 58 D5; on by default). */
  speechCache: boolean;
  /** Cache budget in whole utterances (plan 58 D5). */
  speechCacheMaxUtterances: number;
  /** Cache budget in bytes; whole utterances are evicted until both budgets hold. */
  speechCacheMaxBytes: number;
  /** Playback rate for synthesized speech; omitted where the profile says it is unsupported. */
  speechSpeed: number;
  /** Voice wire name; empty = the assigned provider/model profile default. */
  speechVoice: string;
  /** Upper bound on a selection read for speech; longer text is refused (plan 58 §4.5). */
  selectionMaxChars: number;
  /** Speaking HUD posture (plan 58 D12). */
  speechHudPosture: SpeechHudPosture;
  /** Screen corner the speaking HUD shows in. */
  speechHudCorner: SpeechHudCorner;
  /** HUD presentation style (plan 58 addendum): card, mini bar, edge knob or dot. */
  speechHudStyle: SpeechHudStyle;
  /** Screen edge the edge knob docks to. */
  speechHudEdgeSide: SpeechHudEdgeSide;
  /** Knob position along the docked edge (0 = top, 1 = bottom). */
  speechHudEdgeRatio: number;
  /** Dot position as fractions of the work area travel. */
  speechHudDotXRatio: number;
  speechHudDotYRatio: number;
  /** Display id the HUD was last placed on; null = pick by cursor/primary. */
  speechHudDisplayId: number | null;
  /** Exclude the HUD from screen capture (off by default — also hides it from magnifiers). */
  hudContentProtection: boolean;
  /** Show the latest line inside the wide dock (off/latest). */
  hubDockText: 'off' | 'latest';
  /** Dock width: auto picks 96/128 by the tab actions; 30 is compact. */
  hubDockWidth: 'auto' | 30 | 96 | 128 | 160;
  /** Ordered quick actions in the hub popover. */
  hubQuickActions: import('./hub').HubActionId[];
  /** Up to two icon quick actions on the wide dock. */
  hubTabActions: import('./hub').HubActionId[];
  /** Ordered action buttons on the dot orb (Speak selection / Dictate / Live). */
  hubDotActions: import('./hub').HubActionId[];
  /** Show the live toggle on the dock. */
  hubLiveOnTab: boolean;
  /** How long the dock line keeps a result (ms). */
  hubResultAutoHideMs: number;
  /** Visual preset (plan 66). */
  hudPreset: import('./hub').HudPreset;
  /** Pause/stop visibility: auto hides while idle, always keeps them. */
  hudControls: import('./hub').HudControlMode;
  /** Allow decorative motion (OS reduced motion still wins). */
  hudMotion: boolean;
  /** HUD text scale (0.9–1.2); previous control, superseded by hudSizePreset. */
  hudTextScale: number;
  /** Coherent HUD size preset, or Custom for the three fine-tune values. */
  hudSizePreset: HudSizeMode;
  /** Fine-tune values used only by the Custom preset. */
  hudCustomSize: HudCustomSize;
}

export interface ProviderTestResult {
  ok: boolean;
  latencyMs: number;
  modelCount: number;
  error: string | null;
}

export interface SetupPresetOptions {
  /** Curated model ids to append (D21 review modal); omitted = the preset's curated list. */
  curatedIds?: string[];
  /** Gap-fill the empty CHAT default (default true). */
  bindChat?: boolean;
  /** Gap-fill the empty VISION default (default true). */
  bindVision?: boolean;
  /** Gap-fill the empty STT default (default true). */
  bindStt?: boolean;
  /**
   * Gap-fill the empty `embed` slot from the preset's `embeddingsModel`
   * (plan 26); resolved against the fetched catalog like `bindStt`.
   * Default true.
   */
  bindEmbeddings?: boolean;
  /**
   * Gap-fill empty `decision:<cap>` slots the transport declares (plan 26
   * D14); never `open-args`, never a live slot. Default true for presets
   * that declare `decision_models`.
   */
  bindDecision?: boolean;
}

export interface SetupProviderResult {
  ok: boolean;
  provider?: LLMProvider;
  assignedModelId: string | null;
  assignedVisionModelId?: string | null;
  assignedSttModelId?: string | null;
  /** Embeddings model gap-filled by `bindEmbeddings` (plan 26). */
  assignedEmbeddingsModel?: string | null;
  /** Decision slots gap-filled by `bind_decision` (plan 26 D14): slot → model id. */
  assignedDecisionSlots?: Record<string, string>;
  catalogCount: number;
  /** True when the preset has a curated list but none of its ids matched the fetched catalog (D17 drift). */
  curatedMissed?: boolean;
  errorCode?: import('./ai/providerErrors').SetupProviderErrorCode;
  vendorMessage?: string | null;
  suspectedVendor?: string | null;
}

export enum LLMProviderType {
  OPENAI = 'openai',
  ANTHROPIC = 'anthropic',
  GOOGLE = 'google',
  GROQ = 'groq',
  TOGETHER = 'together',
  FIREWORKS = 'fireworks',
  OLLAMA = 'ollama',
  /** Decision-only provider type (ADR-0032 §7b, wire `systemone`): serves decision slots only. */
  DECISION = 'decision',
}

export interface LLMProvider {
  id: string;
  name: string;
  type: LLMProviderType;
  apiKey: string;
  apiKeyHint?: string;
  apiBase: string;
  timeout: number;
  /**
   * Sampling temperature. Optional by contract (ADR-0038 temperature
   * addendum): unset means "send nothing" — the provider's default
   * applies, which is the only value reasoning families accept. A value
   * is carried on the wire only when the user explicitly set one.
   */
  temperature?: number;
  maxTokens: number;
  systemPrompt: string;
  availableModels?: Model[];
  customModels?: Model[];
  /** Setup-wizard provenance (plan 21); absent = manually configured row. */
  presetKey?: string;
  /**
   * Wire parameter that carries the output-token cap on the OpenAI chat
   * completions wire (ADR-0038). Modern OpenAI models reject `max_tokens`
   * ("use max_completion_tokens instead") while many OpenAI-compatible
   * servers reject the newer name — 'auto' (default) routes by endpoint:
   * api.openai.com → max_completion_tokens, anything else → max_tokens.
   * The explicit values are the escape hatch for gateways that deviate.
   */
  maxTokensParam?: 'auto' | 'max_tokens' | 'max_completion_tokens' | 'none';
}

export type PdfProcessingStrategy = 'extractText';

export interface ConversationSettings {
  historyLimit: number;
  clearHistoryOnMinimize: boolean;
  clearLastResponseOnMinimize: boolean;
  pdfProcessingStrategy: PdfProcessingStrategy
}

export interface NotifyRateSettings {
  windowMs: number;
  maxPerWindow: number;
  dedupeWindowMs: number;
}

export interface RetentionSettings {
  /** LangGraph checkpoint age cap; null = keep. */
  checkpointsDays: number | null;
  /** Node-telemetry age cap; null = keep. */
  graphNodeRunsDays: number | null;
  /** Notification inbox age cap; null = keep. */
  notificationsDays: number | null;
  /** Durable tool-result age cap (files + rows); null = keep. */
  toolResultsDays: number | null;
  /** Audit-table windows; null = keep all until the owner sets one. */
  aiCallsDays: number | null;
  toolCallsDays: number | null;
  commandInvocationsDays: number | null;
}

export interface BehaviorSettings {
  /** Which window the summon hotkey opens. */
  defaultMode: 'launcher' | 'desktop';
  /** Pin transcripts to the newest message while a response streams. Off = manual scroll. */
  autoScroll: boolean;
  /** Notify (system notification) when a turn finishes while no chat window is visible. */
  notifyOnComplete: boolean;
  /** Include reply/error preview text in background notifications (default off = generic body). */
  notifyPreview: boolean;
  /** Hide the launcher when it loses focus. */
  hideOnBlur: boolean;
  /** Show per-turn trace timelines (phases, tool calls, durations). */
  traceDetails: boolean;
  /** Inject recalled memories at turn start and let the model bind memory_save. */
  memoryContext: boolean;
  /** Opt-in: show an "insert selection" button in the composer toolbar (X11 Linux only). */
  selectionCapture: boolean;
  /** Opt-in: flag clipboard changes on summon with an "ask about clipboard" chip. */
  clipboardWatcher: boolean;
  /** What a capture press does when the pointer means something (plan 80). */
  captureStyle: CaptureStyle;
  /** Inject enabled apps' context digests + skill packs into prompts (plan 23, D12). */
  appContext: boolean;
  /** Per-read budget for the `mcp_resource` tool (plan 43 D2; bytes, default 8 KB). */
  mcpResourceMaxBytes: number;
  /** Explicit retention windows for the boot prune pass (plan 36 D6). */
  retention: RetentionSettings;
  /** Notification dedupe + per-source rate windows (plan 42 D3). */
  notifyRate: NotifyRateSettings;
}

export interface WindowSettings {
  dimensions: WindowDimensions;
  alwaysOnTop: boolean;
  startMinimized: boolean;
  frame: boolean;
  transparent: boolean;
  /** Set once the user explicitly changed `transparent`; stored `false` seeds migrate to the new default until then. */
  transparentSet?: boolean;
  resizable: boolean;
}

export interface WindowStateData {
  position: { x: number; y: number } | null;
  rememberedBounds: { x: number; y: number; width: number; height: number } | null;
  desktopBounds: { x: number; y: number; width: number; height: number } | null;
  desktopMaximized: boolean;
  /** Chrome visibility (plan 78 phase 3) — state, not a setting; absent = the app default. */
  launcherHistoryVisible?: boolean;
  desktopHistoryVisible?: boolean;
  desktopSidebarCollapsed?: boolean;
  inspectorVisible?: boolean;
  inspectorTab?: InspectorTab;
}

export type InspectorTab = 'session' | 'activity' | 'tools';

/** The chrome-visibility subset of the window state (read/written by the renderers). */
export interface UiState {
  launcherHistoryVisible?: boolean;
  desktopHistoryVisible?: boolean;
  desktopSidebarCollapsed?: boolean;
  inspectorVisible?: boolean;
  inspectorTab?: InspectorTab;
}

export enum InputMode {
  SINGLE_LINE = 'single',
  MULTI_LINE = 'multi'
}

export enum RecordingState {
  IDLE = 'idle',
  RECORDING = 'recording',
  PROCESSING = 'processing'
}

export enum WindowState {
  COMPACT = 'compact',
  EXPANDED = 'expanded'
}

export enum MessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system'
}

// =============================================================================
// HOTKEY TYPES
// =============================================================================

/**
 * Defines the available actions that can be triggered by a hotkey.
 */
export enum HotkeyAction {
  ToggleWindow = 'toggle-window',
  OpenSettings = 'open-settings',
  StartRecording = 'start-recording',
  ToggleExpand = 'toggle-expand',
  OpenDesktop = 'open-desktop',
  OpenCommandPalette = 'open-command-palette',
  StopSpeaking = 'stop-speaking',
  SpeakSelection = 'speak-selection',
  PauseSpeaking = 'pause-speaking',
  StartLiveConversation = 'start-live-conversation',
  /** Plan 80: grab what the pointer is over (one press, no UI). */
  CaptureScreen = 'capture-screen',
  /** Plan 80: open the frozen-frame overlay for a region. */
  CaptureRegion = 'capture-region',
}

/**
 * Represents a single hotkey configuration.
 */
export interface HotkeyConfig {
  /** A unique identifier for the hotkey action. */
  action: HotkeyAction;
  /** The key combination (e.g., 'CommandOrControl+Shift+A'). Can be null if not set. */
  accelerator: string | null;
  /** A user-friendly description of the hotkey's function. */
  label: string;
  /** Whether the hotkey can be modified by the user. */
  isEditable: boolean;
}

/** One configured accelerator and whether main could register it. */
export interface HotkeyRegistrationStatus {
  action: string;
  label: string;
  accelerator: string;
  available: boolean;
}

export type HotkeySettings = {
  [key in HotkeyAction]: HotkeyConfig;
};

/**
 * Represents the complete set of hotkey settings for the application.
 * It's a dictionary-like type where each key is a HotkeyAction,
 * and the value is the corresponding HotkeyConfig.
 */


// =============================================================================
// INTERFACES
// =============================================================================

export interface AppState {
  inputMode: InputMode;
  recordingState: RecordingState;
  windowState: WindowState;
  isConversationVisible: boolean;
}

export interface WindowDimensions {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
}

export interface ImageAttachment {
  type: 'image';
  data: string;
}

export interface PDFAttachment {
  type: 'pdf';
  data: string;
  filename: string;
  extractedText?: string;
}

export interface ScreenCaptureAttachment {
  type: 'screen-capture';
  data: string;
  /** `desktopCapturer` source id when one was used (plan-80 captures leave it empty). */
  sourceId?: string;
  /** What was grabbed (chip label + Adjust), plan 80. */
  capture?: CaptureAttachmentMeta;
}


export type Attachment = ImageAttachment | ScreenCaptureAttachment | PDFAttachment;

// =============================================================================
// DATABASE TYPES (ΕΝΗΜΕΡΩΜΕΝΟ)
// =============================================================================

export interface Message {
  id: string;
  content: string;
  attachments?: Attachment[];
  metadata?: TurnMetadata;
  error?: string;
  role: MessageRole;
  conversationId: string;
  createdAt: Date;
  /** Branch parent (`null` = root). */
  parentId?: string | null;
  /** Selected child at this level (`null` = tip). */
  activeChildId?: string | null;
  /** Every child at this level, oldest first. */
  childIds?: string[];
  /** Zero-based position among siblings sharing `parentId`. */
  variantIndex?: number;
  /** Number of siblings sharing `parentId` (including this message). */
  variantCount?: number;
  /** Every sibling id at this level, oldest first (includes this message). */
  siblingIds?: string[];
}

export interface ConversationMetadata {
  /** Per-conversation model override; falls back to `defaultChatModelId`. */
  modelId?: string;
  modelProviderId?: string;
  /** Per-conversation persona (system-prompt override; composes with the provider prompt). */
  systemPrompt?: string;
  /** Last custom decision-rule tag that fired on this conversation (plan 24 S7). */
  decisionTag?: string;
  /** Speak every finished reply in this conversation (plan 24 S5 follow-up). */
  speakReplies?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  messages: Message[];
  isArchived: boolean;
  metadata?: ConversationMetadata;
  /** Plan 87d conversation pin (NULL = no persona). */
  personaId?: string | null;
  personaLocale?: string | null;
}

// =============================================================================
// PLAN 87d — LOCAL PERSONAS (typed IPC contract)
// =============================================================================

export type PersonaErrorCode =
  | 'disabled'
  | 'not_found'
  | 'read_only'
  | 'duplicate_name'
  | 'copyable_false'
  | 'tool_unavailable'
  | 'activation_unsupported'
  | 'approval_pending'
  | 'persona_unavailable'
  | 'invalid_input'
  | 'invalid_locale'
  | 'duplicate_locale'
  | 'prompt_unsupported'
  | 'rate_limited'
  | 'quota_exceeded';

export interface PersonaToolRuleView {
  toolKey: string;
  mode: 'allow' | 'deny';
}

export interface PersonaSkillDefaultView {
  skillKey: string;
  activation: 'always' | 'off';
  priority: number;
}

export type PersonaMediaKind = 'avatar' | 'tag';

/** Optional custom avatar: portable data URL or local content-addressed asset ref (plan 253). */
export interface PersonaAvatar {
  dataUrl?: string;
  assetId?: string;
  /** Optional same-origin contract media path (`/api/v1/personas/media/<sha256>[/thumb]`). */
  url?: string;
  /** Local runtime protocol URL (`persona-media://asset/<sha256>`), view-only. */
  mediaUrl?: string;
  thumbUrl?: string;
}

/** Authored, untranslated filter tag (max 8 per persona; labels unique case-insensitively). */
export interface PersonaTag {
  label: string;
  icon?: string;
  imageUrl?: string;
  assetId?: string;
  url?: string;
  mediaUrl?: string;
  thumbUrl?: string;
}

export interface PersonaMediaAssetView {
  assetId: string;
  sha256: string;
  kind: PersonaMediaKind;
  width: number;
  height: number;
  bytes: number;
  contentType: string;
  thumbWidth: number;
  thumbHeight: number;
  thumbBytes: number;
  thumbContentType: string;
  url: string;
  thumbUrl: string;
  createdAt?: string;
}

export interface PersonaMediaUploadInput {
  kind: PersonaMediaKind;
  dataUrl: string;
  /** Optional renderer-encoded bounded thumbnail (validated/re-encoded in main). */
  thumbDataUrl?: string;
}

export type PersonaMediaUploadResult =
  | { ok: true; asset: PersonaMediaAssetView }
  | { ok: false; error: PersonaErrorCode; reason?: string };

export type PersonaMediaReadResult =
  | { ok: true; asset: PersonaMediaAssetView; dataUrl: string }
  | { ok: false; error: PersonaErrorCode; reason?: string };

export type PersonaMediaDeleteResult =
  | { ok: true; removed: number }
  | { ok: false; error: PersonaErrorCode; reason?: string };

export interface PersonaMediaBundleAsset {
  sha256: string;
  kind: PersonaMediaKind;
  contentType: string;
  width: number;
  height: number;
  bytes: number;
  thumbWidth: number;
  thumbHeight: number;
  thumbBytes: number;
  thumbContentType: string;
  dataBase64: string;
  thumbBase64: string;
}

export interface PersonaMediaBundle {
  version: 1;
  assets: PersonaMediaBundleAsset[];
}

export type PersonaMediaBundleImportResult =
  | { ok: true; imported: number }
  | { ok: false; error: PersonaErrorCode; reason: string };

export interface PersonaVersionView {
  id: string;
  version: number;
  promptTemplate: string;
  variablesSchema: Record<string, { required?: boolean }>;
  defaultLocale: string;
  templateEngine: PersonaTemplateEngine;
  responseLanguage: string;
  languageNotes: string;
  contentHash: string;
  publishedAt: string | null;
  createdAt: string;
}

export interface PersonaLocaleView {
  id: string;
  locale: string;
  revision: number;
  name: string;
  description: string;
  languageNotes: string;
  status: PersonaLocaleStatus;
  source: PersonaLocaleSource;
  /** Server-computed hash of the source-locale content (machine rows); authored rows mirror contentHash. */
  sourceHash: string | null;
  /** Audited review actor (`local` on desktop); set only through `personas:review-locale`. */
  reviewedBy: string | null;
  reviewedAt: string | null;
  /** True for a machine row with no review or whose source-locale content changed. */
  needsReview: boolean;
  contentHash: string;
}

/**
 * Locale metadata editable in v1. Prompts stay English-only; a localized
 * prompt field is refused with the typed `prompt_unsupported` error.
 *
 * Machine provenance is a server-validated declaration: only `'machine'` is
 * accepted (authored is the implicit default; an explicit `'authored'`,
 * `sourceHash` or any reviewed/audited field is rejected by the strict IPC
 * schema — clients cannot forge provenance or review state).
 */
export interface PersonaLocaleInput {
  locale: string;
  name?: string;
  description?: string;
  languageNotes?: string;
  /** Reserved: localized prompt forks are not authored in v1. */
  promptTemplate?: string;
  source?: 'machine';
}

/**
 * Plan 250 / ADR-0087 — draft-only persona metadata localization.
 *
 * The request carries only the three source metadata fields; no prompt,
 * tool rule, skill or tag is ever sent or generated. The response is
 * draft-only: main never writes persona/locale/version rows.
 */
export interface PersonaLocalizeSource {
  name: string;
  description: string;
  languageNotes: string;
}

export interface PersonaLocalizeRequest {
  sourceLocale: string;
  source: PersonaLocalizeSource;
  targetLocales: string[];
}

export interface PersonaLocalizedLocale {
  locale: string;
  name: string;
  description: string;
  languageNotes: string;
  source: 'machine';
  warnings?: string[];
}

export type PersonaLocalizeErrorCode =
  | 'localize_disabled'
  | 'localize_unassigned'
  | 'localize_rate_limited'
  | 'localize_budget_exceeded'
  | 'localize_in_progress'
  | 'localize_provider_error'
  | 'localize_invalid_output'
  | 'localize_invalid_request';

export type PersonaLocalizeResult =
  | { ok: true; localizations: PersonaLocalizedLocale[] }
  | { ok: false; error: PersonaLocalizeErrorCode; reason?: string };

export type PersonaLocalizeDisabledReason = 'disabled' | 'unassigned' | null;

export interface PersonaLocalizeAvailability {
  available: boolean;
  disabledReason: PersonaLocalizeDisabledReason;
}

/** List-row projection; prompt text lives only in `PersonaDetailView`. */
export interface PersonaView {
  id: string;
  key: string;
  scope: PersonaScope;
  name: string;
  description: string;
  icon: string;
  accent: string;
  avatar: PersonaAvatar | null;
  tags: PersonaTag[];
  status: PersonaStatus;
  copyable: boolean;
  /** Lazy-import provenance: the “Custom (imported)” row. */
  imported: boolean;
  isDefault: boolean;
  currentVersionId: string | null;
  version: number | null;
  responseLanguage: string;
  /** Latest locale metadata rows for the current version (list + detail). */
  locales: PersonaLocaleView[];
  createdAt: string;
  updatedAt: string;
}

export interface PersonaDetailView extends PersonaView {
  promptTemplate: string;
  defaultLocale: string;
  languageNotes: string;
  versions: PersonaVersionView[];
  toolRules: PersonaToolRuleView[];
  skillDefaults: PersonaSkillDefaultView[];
}

export interface PersonaToolCatalogEntry {
  key: string;
  category: string;
  risk: string;
  personaSelectable: boolean;
  alwaysOn: boolean;
  defaultEnabled: boolean;
  entitled: boolean;
}

export interface PersonaBootstrapView {
  enabled: boolean;
  personas: PersonaView[];
  defaultPersonaId: string | null;
  pinned: { personaId: string | null; locale: string | null };
  toolCatalog: PersonaToolCatalogEntry[];
  unavailableTools: { key: string; reason: string }[];
}

export interface PersonaCreateInput {
  name: string;
  description?: string;
  icon?: string;
  accent?: string;
  /** `null` clears an avatar on update; omitted leaves it unchanged. */
  avatar?: PersonaAvatar | null;
  tags?: PersonaTag[];
  promptTemplate: string;
  /** Pack-declared template variables; the renderer intersects this with the code allowlist. */
  variablesSchema?: Record<string, { required?: boolean }>;
  responseLanguage?: string;
  languageNotes?: string;
  /** Source language for the persona's authored metadata (defaults to `en`). */
  defaultLocale?: string;
  /** Localized name/description/notes rows for the canonical locale set. */
  locales?: PersonaLocaleInput[];
  toolRules?: PersonaToolRuleView[];
  skillDefaults?: PersonaSkillDefaultView[];
}

export type PersonaUpdateInput = Partial<PersonaCreateInput>;

export type PersonaOperationResult<T> =
  | { ok: true; persona: T; droppedTools?: string[] }
  | { ok: false; error: PersonaErrorCode; key?: string; reason?: string };

export interface PersonaDefaultResult {
  ok: boolean;
  defaultPersonaId: string | null;
  error?: PersonaErrorCode;
}

export interface PersonaConversationPin {
  conversationId: string;
  personaId: string;
  locale: string | null;
}

export type PersonaSwitchResult =
  | { ok: true; pin: PersonaConversationPin }
  | { ok: false; error: PersonaErrorCode };

/** Deep-link payload for `settings:open` / the `settings:navigate` push (plan 27 S2). */
export interface SettingsOpenTarget {
  tab?: string;
  section?: string;
  commandId?: string;
  /** Route to the pack card's runs area and pre-open this run's report. */
  miniAppsReportPackId?: string;
  miniAppsReportRunId?: string;
  /** Route to the pack's own settings page (plan 53 launch menu's Configure). */
  miniAppsConfigurePackId?: string;
  /** Deep link to a persona page editor inside Settings → Personas. */
  personaId?: string;
  /** Deep link to the persona creation page. */
  personaNew?: boolean;
}

export type UpdateChannel = 'stable' | 'beta';

export interface UpdateRelease {
  version: string;
  tag: string;
  channel: UpdateChannel;
  publishedAt: string;
  url: string;
  notes?: string;
  excerpt?: string;
  /** platform → artifact-kind → download URL (version API assetMap). */
  assets?: Record<string, Record<string, string>>;
}

export type UpdateStatusKind = 'idle' | 'checking' | 'up-to-date' | 'available' | 'error';

export interface UpdateState {
  status: UpdateStatusKind;
  channel: UpdateChannel;
  currentVersion: string;
  release: UpdateRelease | null;
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  error: string | null;
  apply: UpdateApplyState;
}

export interface UpdateSettings {
  channel: UpdateChannel;
}

export interface UpdateApplyState {
  supported: boolean;
  reason: string | null;
  mode: 'in-place' | 'wizard' | null;
  phase: 'idle' | 'downloading' | 'downloaded' | 'opened' | 'error';
  progress: number | null;
  error: string | null;
}

export interface DatabaseStats {
  conversationCount: number;
  messageCount: number;
  databaseSize: string;
  lastModified: Date | null;
}

export interface DatabaseHealthCheck {
  connected: boolean;
  tablesExist: boolean;
  canWrite: boolean;
  errors: string[];
}

// =============================================================================
// IPC TYPES
// =============================================================================

export interface IPCResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
}

// =============================================================================
// AI SERVICE TYPES
// =============================================================================

export interface AIMessage {
  role: 'user' | 'assistant' | 'system';
  content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
  attachments?: Attachment[];
}

export interface PdfProcessSuccessResponse {
  success: true;
  data: {
    extractedText: string | null;
  };
}

export interface PdfProcessErrorResponse {
  success: false;
  error: string;
}

export type PdfProcessResponse = PdfProcessSuccessResponse | PdfProcessErrorResponse;

// =============================================================================
// CONFIGURATION TYPES
// =============================================================================

export type Settings = Partial<AppConfig>;

// =============================================================================
// UTILITY TYPES
// =============================================================================

export type MessageContent = string;
export type ConversationID = string;
export type MessageID = string;

// =============================================================================
// EVENT TYPES
// =============================================================================

// export interface AppEvents {
//   'conversation-created': Conversation;
//   'conversation-updated': Conversation;
//   'conversation-deleted': string;
//   'message-created': Message;
//   'message-updated': Message;
//   'message-deleted': string;
//   'window-state-changed': WindowState;
//   'recording-state-changed': RecordingState;
//   'input-mode-changed': InputMode;
// }

// =============================================================================
// ELECTRON API TYPES
// =============================================================================

export type ResizeCorner = 'bottom-left' | 'bottom-right';

export function isResizeCorner(value: unknown): value is ResizeCorner {
  return value === 'bottom-left' || value === 'bottom-right';
}

export interface ElectronAPI {
  loadConfig: () => Promise<AppConfig>;
  saveConfig: (config: any) => Promise<void>;
  saveSettings: (settings: Settings) => Promise<IPCResponse<void>>;
  resetConfig: () => Promise<IPCResponse<void>>;
  exportConfig: () => Promise<IPCResponse<{ path: string }>>;
  importConfig: (configJson: string) => Promise<IPCResponse<void>>;
  onConfigUpdate: (callback: (config: Partial<AppConfig>) => void) => void;

  startTurn: (request: TurnStartRequest) => Promise<import('./turns').TurnStartResult>;
  cancelTurn: () => Promise<boolean>;
  setHudBusy: (active: boolean) => void;
  setHudHitRegions: (regions: HudHitRegion[]) => void;
  cancelDownload: (downloadId: string) => Promise<boolean>;
  resumeTurn: (resolution: ApprovalResolution) => Promise<boolean>;
  onTurnEvent: (callback: (event: TurnEvent) => void) => () => void;
  getToolCatalog: () => Promise<ToolCatalogEntry[]>;
  getCommandCatalog: () => Promise<CommandCatalogSnapshot>;
  executeCommand: (commandId: string, argv: string[], source?: 'palette' | 'hotkey') => Promise<CommandOutcome>;
  clearCommandHistory: () => Promise<boolean>;
  refreshApps: () => Promise<{ count: number }>;
  getAppIcon: (appId: string) => Promise<string | null>;
  saveCustomCommand: (def: unknown) => Promise<{ ok: boolean; error?: string }>;
  deleteCustomCommand: (id: string) => Promise<boolean>;
  importIntegration: (json: string, secrets: Record<string, string>) => Promise<{ ok: boolean; error?: string; packId?: string }>;
  removeIntegration: (packId: string) => Promise<boolean>;
  getToolResult: (callId: string) => Promise<ToolResultView | null>;
  openToolResultViewer: (callId: string) => Promise<boolean>;
  setToolEnabled: (name: string, enabled: boolean) => Promise<boolean>;
  revokeToolGrant: (name: string) => Promise<boolean>;
  setToolVerification: (name: string, settings: ToolVerificationSettings | null) => Promise<boolean>;
  setToolGrant: (name: string, granted: boolean) => Promise<boolean>;
  setToolClassDefaults: (defaults: ToolClassDefaults) => Promise<boolean>;
  pickGrantedRoot: () => Promise<string | null>;
  removeGrantedRoot: (root: string) => Promise<boolean>;
  getToolApps: () => Promise<{ apps: ToolAppView[]; deferredSupported: boolean; nativeToolCount: number }>;
  getToolAppContent: (appId: string) => Promise<{
    resources: import('./mcp').McpResourceInfo[];
    prompts: import('./mcp').McpPromptInfo[];
    error?: string;
  }>;
  getToolAppDigestStats: () => Promise<Record<string, { entities: number; ageMinutes: number }>>;
  listToolAppPresets: () => Promise<ToolAppPreset[]>;
  saveToolApp: (input: ToolAppSaveInput) => Promise<{ ok: true; view: ToolAppView } | { ok: false; error: string }>;
  removeToolApp: (appId: string) => Promise<boolean>;
  setToolAppEnabled: (appId: string | null, enabled: boolean) => Promise<boolean>;
  setToolAppState: (
    appId: string,
    toolName: string,
    patch: { enabled?: boolean; keywordTags?: string[]; riskOverride?: string } | null
  ) => Promise<boolean>;
  setToolAppEntityScope: (appId: string, scope: EntityScope | null) => Promise<boolean>;
  testToolApp: (appId: string) => Promise<McpTestResult | { ok: false; error: string }>;
  previewToolAppScope: (appId: string, rules: EntityScope['rules']) => Promise<{ entities: { id: string; allowed: boolean }[] }>;
  getMiniApps: () => Promise<MiniAppsState>;
  getMiniAppDocs: (id: string) => Promise<PackDocsResult>;
  getMiniAppDocPage: (id: string, file: string) => Promise<PackDocPageResult>;
  importMiniApp: (json: string, path?: string) => Promise<ImportMiniAppResult>;
  removeMiniApp: (id: string) => Promise<boolean>;
  setMiniAppEnabled: (id: string | null, enabled: boolean) => Promise<MiniAppSetEnabledResult>;
  saveMiniAppConfig: (id: string, values: Record<string, unknown>) => Promise<MiniAppSaveConfigResult>;
  pickMiniAppRoot: () => Promise<{ ok: true; root: string } | { ok: false; error: string }>;
  startMiniAppRun: (packId: string, rootPath: string, options?: { maxModelCalls?: number }) => Promise<{ ok: true; runId: string } | { ok: false; error: string }>;
  cancelMiniAppRun: (runId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  resumeMiniAppRun: (runId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  listMiniAppRuns: (packId?: string) => Promise<MiniAppRunView[]>;
  miniAppRunReport: (runId: string) => Promise<MiniAppRunReportView | null>;
  getMiniAppLiveCard: (packId: string) => Promise<MiniAppLiveCardView | null>;
  getMiniAppRunStats: (windowDays: number | null) => Promise<MiniAppRunStats>;
  exportMiniAppRun: (runId: string, format: MiniAppExportFormat) => Promise<{ ok: true; text: string; fileName: string } | { ok: false; error: string }>;
  diffMiniAppRun: (runId: string) => Promise<MiniAppRunDiffView | null>;
  overrideMiniAppItem: (runId: string, relPath: string, verdict: 'keep' | 'ask' | 'candidate') => Promise<{ ok: true } | { ok: false; error: string }>;
  excludeMiniAppItem: (runId: string, relPath: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  revealMiniAppItem: (runId: string, relPath: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  openMiniAppItem: (runId: string, relPath: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  armMiniAppRun: (runId: string) => Promise<{ ok: true; proposal: unknown } | { ok: false; error: string }>;
  resolveMiniAppProposal: (proposalId: string, approve: boolean) => Promise<{ ok: true; outcome: unknown } | { ok: false; error: string }>;
  abortMiniAppProposal: (proposalId: string) => Promise<boolean>;
  restoreMiniAppItem: (runId: string, relPath: string) => Promise<{ ok: true; restoredPath: string } | { ok: false; error: string }>;
  restoreMiniAppBatch: (proposalId: string) => Promise<{ ok: true; restored: number } | { ok: false; error: string }>;
  miniAppQuarantineStatus: (packId?: string) => Promise<{ total: number; restorable: number; bytes: number }>;
  emptyMiniAppQuarantine: (packId: string) => Promise<{ ok: true; removed: number } | { ok: false; error: string }>;
  restoreBundledMiniApps: () => Promise<{ ok: true; installed: string[] } | { ok: false; error: string }>;
  listMiniAppQuarantine: (packId: string) => Promise<{ packId: string; records: { id: string; relPath: string; originPath: string; movedAt: number; restoredAt: number | null; destination?: 'app-store' | 'system-trash' }[] } | null>;
  restoreMiniAppQuarantineRecord: (recordId: string) => Promise<{ ok: true; restoredPath: string } | { ok: false; error: string }>;
  listMiniAppFeedback: (packId: string) => Promise<{ packId: string; rootPath: string; relPath: string; verdict: string; source: string }[]>;
  clearMiniAppFeedback: (packId: string, relPath?: string) => Promise<number>;
  openMiniAppWindow: (packId: string, runId: string) => Promise<{ ok: true; opened: boolean } | { ok: false; error: string }>;
  getMiniAppSources: () => Promise<MiniAppSourcesState>;
  getMiniAppHostProfile: () => Promise<Record<string, unknown>>;
  addMiniAppSource: (descriptor: unknown, secretValues?: Record<string, string>) => Promise<AddSourceResult>;
  removeMiniAppSource: (sourceId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  syncMiniAppSource: (sourceId: string) => Promise<SourceSyncResult>;
  installMiniAppExtension: (sourceId: string, extensionId: string, consent: ConsentEcho) => Promise<InstallExtensionResult>;
  applyMiniAppExtensionUpdate: (sourceId: string, extensionId: string, consent: ConsentEcho | null) => Promise<ApplyUpdateResult>;
  restoreMiniAppExtension: (extensionId: string) => Promise<RestoreExtensionResult>;
  executeMiniAppCommand: (packId: string, commandId: string, argv?: string[]) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
  ruleImpactPreview: (packId: string, draft: { keep: string[]; review: string[]; junk: string[] }) => Promise<import('./app-pack').MiniAppRuleImpactView | null>;
  getMiniAppRunTree: (runId: string) => Promise<import('./app-pack').MiniAppRunTreeView | null>;
  getMiniAppRunDirectory: (runId: string, prefix: string, page: number, verdict?: 'keep' | 'ask' | 'candidate') => Promise<import('./app-pack').MiniAppRunDirectoryView | null>;
  overrideMiniAppItems: (runId: string, relPaths: string[], verdict: 'keep' | 'ask' | 'candidate', source?: 'override' | 'exclude') => Promise<{ results: import('./app-pack').MiniAppOverrideStatus[]; applied: number }>;
  overrideMiniAppPrefix: (runId: string, prefix: string, verdict: 'keep' | 'ask' | 'candidate', source: 'override' | 'exclude', maxItems: number) => Promise<{ applied: number; remaining: number } | null>;
  getMiniAppRunDigest: (runId: string) => Promise<string | null>;
  draftMiniAppRules: (packId: string, intent: string) => Promise<{ ok: true; globs: string[]; source: 'model' } | { ok: false; error: string }>;
  learnMiniAppRules: (packId: string) => Promise<{ ok: true; globs: string[]; source: 'pattern' | 'model' } | { ok: false; error: string }>;
  onMiniAppProposalEvent: (callback: (event: { type: string; proposalId: string; runId?: string; packId?: string }) => void) => () => void;
  onMiniAppRunEvent: (callback: (event: MiniAppRunEventPayload) => void) => () => void;
  getSearchProviders: () => Promise<SearchProviderView[]>;
  saveSearchProvider: (input: SearchProviderSaveInput) => Promise<SearchProviderView>;
  deleteSearchProvider: (providerId: string) => Promise<boolean>;
  setSearchProviderEnabled: (providerId: string, enabled: boolean) => Promise<boolean>;
  moveSearchProvider: (providerId: string, direction: 'up' | 'down') => Promise<boolean>;
  testSearchProvider: (providerId: string) => Promise<SearchProviderTestResult>;
  getTranslationProviders: () => Promise<TranslationProviderView[]>;
  saveTranslationProvider: (input: TranslationProviderSaveInput) => Promise<TranslationProviderView>;
  deleteTranslationProvider: (providerId: string) => Promise<boolean>;
  setTranslationProviderEnabled: (providerId: string, enabled: boolean) => Promise<boolean>;
  moveTranslationProvider: (providerId: string, direction: 'up' | 'down') => Promise<boolean>;
  testTranslationProvider: (providerId: string) => Promise<TranslationProviderTestResult>;
  translateText: (request: { text: string; target?: string; source?: string; mode?: import('./translation').TranslationMode }) => Promise<TranslationRunResult>;
  addTranslationCustomLanguage: (code: string) => Promise<import('./languages').CustomLanguageEntry | null>;
  getDecisionState: () => Promise<import('./ai/decisions').DecisionSettingsState>;
  testDecision: (input: string) => Promise<import('./ai/decisions').DecisionTestRun>;
  listMemories: (limit?: number, offset?: number) => Promise<MemoryView[]>;
  searchMemories: (query: string, limit?: number) => Promise<MemoryView[]>;
  deleteMemory: (id: string) => Promise<boolean>;
  restoreMemory: (input: MemoryRestoreInput) => Promise<MemoryView>;
  consolidateMemories: () => Promise<{ checked: number; merged: number; kept: number; skipped: boolean }>;
  selectionSupported: () => Promise<boolean>;
  autostartStatus: () => Promise<AutostartStatus>;
  clipboardChanged: () => Promise<{ changed: boolean; text?: string; preview?: string }>;
  captureSelection: () => Promise<{ ok: boolean; text?: string; error?: string }>;
  openDesktop: (conversationId?: string) => Promise<void>;
  openLauncher: (mode?: 'compact' | 'expanded', conversationId?: string) => Promise<void>;
  onSessionSync: (callback: (conversationId: string) => void) => () => void;
  onLauncherSetMode: (callback: (mode: 'compact' | 'expanded') => void) => () => void;
  toggleMaximizeWindow: () => Promise<void>;
  onLauncherToggleExpand: (callback: () => void) => () => void;
  onLauncherNewConversation: (callback: () => void) => () => void;
  onLauncherOpenPalette: (callback: () => void) => () => void;
  onStopSpeaking: (callback: () => void) => () => void;
  onStartLive: (callback: () => void) => () => void;
  clearMessagesByConversation: (conversationId: string) => Promise<void>;
  clearAllConversations: () => Promise<void>; 
  fetchAvailableModels: (provider: LLMProvider) => Promise<IPCResponse<Model[]>>;
  testProvider: (provider: LLMProvider) => Promise<ProviderTestResult>;
  sttTranscribe: (audioData: Uint8Array, requestId?: string) => Promise<string | null>;

  /** Aborts an in-flight audio op (tts synthesis / stt transcription) by requestId. */
  cancelAudioOp: (requestId: string) => Promise<boolean>;
  evaluateUtterance: (text: string, conversationId?: string) => Promise<{ complete: boolean; text?: string }>;

  startLive: (conversationId: string) => Promise<LiveSnapshot>;
  stopLive: () => Promise<LiveSnapshot>;
  getLiveState: () => Promise<LiveSnapshot>;
  onLiveEvent: (callback: (event: LiveEvent) => void) => () => void;
  liveMicReady: () => void;
  livePhraseCommitted: (transcript: string) => void;
  liveSpeechDetected: (input: { transcript: string; currentSentence: string }) => void;
  livePlaybackStarted: () => void;
  livePlaybackEnded: () => void;
  liveInterrupt: () => void;
  liveFail: (code: LiveNoticeCode) => void;
  liveWarning: (code: LiveNoticeCode) => void;
  liveDowngrade: () => void;
  liveSetFullDuplex: (fullDuplex: boolean) => void;

  addProvider: (providerData: Omit<LLMProvider, 'id'>) => Promise<IPCResponse<LLMProvider>>;
  updateProvider: (provider: LLMProvider) => Promise<IPCResponse<void>>;
  deleteProvider: (providerId: string) => Promise<IPCResponse<void>>;
  setDefaultProvider: (providerId: string) => Promise<IPCResponse<void>>;
  setupProviderFromPreset: (presetKey: string, apiKey: string, name?: string, options?: SetupPresetOptions) => Promise<SetupProviderResult>;
  setDefaultModel: (providerId: string, modelId: string, task?: string) => Promise<IPCResponse<void>>;
  onFocusInput: (callback: () => void) => () => void;
  resizeWindow: (width: number|null, height: number|null) => void;
  resizeCornerStart: (corner: ResizeCorner) => Promise<void>;
  resizeCornerUpdate: (dx: number, dy: number) => Promise<void>;
  beginWindowMove: () => void;
  updateWindowMove: (dx: number, dy: number) => void;
  endWindowMove: () => void;
  resizeCornerEnd: () => Promise<void>;
  hideWindow: () => void;
  showWindow: () => void;
  minimizeWindow: () => Promise<void>;
  getUiState: () => Promise<import('./types').UiState>;
  saveUiState: (patch: import('./types').UiState) => Promise<void>;
  toggleFullScreenWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  getAppVersion: () => Promise<string>;
  getPlatform?: () => Promise<string>;
  getUpdateStatus: () => Promise<UpdateState>;
  checkForUpdates: () => Promise<UpdateState>;
  applyUpdate: () => Promise<{ ok: boolean; reason?: string }>;
  installUpdate: () => Promise<{ ok: boolean }>;
  onUpdateProgress: (listener: (progress: { percent: number }) => void) => () => void;
  onUpdateState: (listener: (state: UpdateState) => void) => () => void;
  openReleasePage: () => Promise<{ success: boolean }>;

  createConversation: (title: string) => Promise<any>;
  getAllConversations: () => Promise<import('./types').Conversation[]>;
  getConversationById: (id: string) => Promise<any | null>;
  updateConversation: (id: string, title: string) => Promise<any>;
  duplicateConversation: (id: string, title?: string) => Promise<any>;
  setConversationMetadata: (id: string, metadata: ConversationMetadata) => Promise<Conversation | null>;
  getPersonaBootstrap: (conversationId?: string) => Promise<PersonaBootstrapView>;
  listPersonas: () => Promise<PersonaView[]>;
  getPersona: (id: string) => Promise<PersonaOperationResult<PersonaDetailView>>;
  createPersona: (input: PersonaCreateInput) => Promise<PersonaOperationResult<PersonaDetailView>>;
  updatePersona: (id: string, input: PersonaUpdateInput) => Promise<PersonaOperationResult<PersonaDetailView>>;
  deletePersona: (id: string) => Promise<{ ok: true } | { ok: false; error: PersonaErrorCode }>;
  duplicatePersona: (
    id: string,
    input?: { name?: string }
  ) => Promise<PersonaOperationResult<PersonaDetailView>>;
  setPersonaDefault: (input: { personaId: string }) => Promise<PersonaDefaultResult>;
  reviewPersonaLocale: (
    id: string,
    input: { locale: string; contentHash: string }
  ) => Promise<PersonaOperationResult<PersonaDetailView>>;
  localizePersonaLocale: (request: PersonaLocalizeRequest) => Promise<PersonaLocalizeResult>;
  uploadPersonaMedia: (input: PersonaMediaUploadInput) => Promise<PersonaMediaUploadResult>;
  readPersonaMedia: (input: { assetId: string }) => Promise<PersonaMediaReadResult>;
  deletePersonaMedia: (input: {
    assetId: string;
    kind?: PersonaMediaKind;
  }) => Promise<PersonaMediaDeleteResult>;
  exportPersonaMediaBundle: () => Promise<PersonaMediaBundle>;
  importPersonaMediaBundle: (bundle: PersonaMediaBundle) => Promise<PersonaMediaBundleImportResult>;
  exportPersonaPortableMedia: (
    id: string
  ) => Promise<
    | { ok: true; media: import('./personas').ContractPersonaMedia }
    | { ok: false; error: PersonaErrorCode }
  >;
  onPersonaDeleted: (listener: (payload: { personaId: string }) => void) => () => void;
  setConversationPersonaId: (
    conversationId: string,
    input: { personaId: string; locale?: string | null }
  ) => Promise<PersonaSwitchResult>;
  deleteConversation: (id: string) => Promise<void>;
  createMessage: (payload: MessageCreate) => Promise<any>;
  getMessagesByConversation: (conversationId: string) => Promise<any[]>;
  updateMessage: (id: string, content: string) => Promise<any>;
  editMessage: (input: MessageEditInput) => Promise<BranchMutationResult>;
  regenerateMessage: (input: MessageRegenerateInput) => Promise<BranchMutationResult>;
  selectMessage: (messageId: string) => Promise<BranchSelectionResult>;
  getConversationTree: (conversationId: string) => Promise<ConversationTreeView>;
  deleteMessage: (id: string) => Promise<void>;
  downloadAttachment: (args: { dataUrl: string, filename: string }) => Promise<void>;
  processPdfAttachment: (dataUrl: string) => Promise<PdfProcessResponse>;
  takePendingSettingsNav: () => Promise<import('./types').SettingsOpenTarget | null>;
  getHotkeySettings: () => Promise<HotkeySettings>;
  getShortcuts: () => Promise<import('./shortcuts').ShortcutsView>;
  saveHotkeySettings: (settings: Partial<HotkeySettings>) => Promise<IPCResponse<void>>;
  registerHotkeys: () => Promise<void>;
  getHotkeyStatus: () => Promise<HotkeyRegistrationStatus[]>;
  recheckHotkeys: () => Promise<HotkeyRegistrationStatus[]>;
  getUsageReport: () => Promise<import('./usage').UsageReport>;
  getTurnReceipt: (messageId: string) => Promise<import('./usage').TurnReceipt>;
  getEgressLog: () => Promise<import('./egress').EgressEntry[]>;
  searchMessagesByContent: (query: string, conversationId?: string) => Promise<import('./messageSearch').MessageSearchHit[]>;
  getOnboardingStatus: () => Promise<import('./onboarding').OnboardingStatus>;
  requestOnboardingPermission: (kind: import('./onboarding').OnboardingPermissionKind) => Promise<import('./onboarding').OnboardingStatus>;
  openOnboardingPermissionSettings: (kind: import('./onboarding').OnboardingPermissionKind) => Promise<boolean>;
  completeOnboarding: () => Promise<boolean>;
  resetOnboarding: () => Promise<boolean>;
  listClipboardEntries: (query?: string) => Promise<import('./clipboard').ClipboardEntryView[]>;
  getClipboardStatus: () => Promise<import('./clipboard').ClipboardStatus>;
  pinClipboardEntry: (id: string, pinned: boolean) => Promise<boolean>;
  removeClipboardEntry: (id: string) => Promise<boolean>;
  clearClipboardHistory: () => Promise<boolean>;
  copyClipboardEntry: (id: string) => Promise<boolean>;
  clearEgressLog: () => Promise<boolean>;
  listFileSnapshots: () => Promise<import('./files').FileSnapshotListEntry[]>;
  revertFileSnapshot: (id: string) => Promise<import('./files').FileRevertResult>;
  startHotkeyRecording: () => Promise<string | null>;
  stopHotkeyRecording: () => void;
  beginCapture: (request: CaptureRequest) => Promise<CaptureOutcome>;
  getCaptureSources: () => Promise<CaptureSourceList>;
  getCaptureCapabilities: () => Promise<import('./capture').CaptureCapabilitiesLike>;
  runImageOcr: (dataUrl: string, options?: { language?: string }) => Promise<{
    ok: boolean;
    text?: string;
    engine?: 'local' | 'model';
    provider?: string;
    model?: string;
    chars?: number;
    reason?: 'no_engine' | 'blocked' | 'empty' | 'failed';
    message?: string;
  }>;
  copyImage: (dataUrl: string) => Promise<boolean>;
  runImageTextAction: (input: {
    action: 'copy' | 'insert' | 'search' | 'translate';
    text: string;
  }) => Promise<{ ok: boolean; text?: string; error?: string }>;
  onLauncherComposeText: (callback: (payload: { text: string; mode: 'append' | 'replace' }) => void) => () => void;
  openImageViewer: (input: {
    dataUrl: string;
    title: string;
    editable?: boolean;
  }) => Promise<{ ok: boolean; token: string | null }>;
  applyViewerEdit: (token: string, payload: { dataUrl: string; width: number; height: number }) => Promise<boolean>;
  onViewerApplied: (callback: (payload: { token: string; dataUrl: string; width: number; height: number }) => void) => () => void;
  getHudDraft: () => Promise<{ count: number; hasImage: boolean; label: string | null }>;
  takeHudDraft: () => Promise<{ dataUrl: string; meta: CaptureAttachmentMeta } | null>;
  getHudDraftImage: () => Promise<{ dataUrl: string; meta: CaptureAttachmentMeta } | null>;
  openHudDraft: (payload?: { text?: string }) => Promise<boolean>;
  launcherReady: () => Promise<boolean>;
  runHubCapture: (mode: 'window' | 'region' | 'display' | 'text') => void;
  viewHudDraft: () => Promise<boolean>;
  translateHudDraft: () => Promise<{ ok: boolean; text?: string; error?: string }>;
  speakHudDraft: () => Promise<{ ok: boolean; error?: string }>;
  clearHudDraft: () => Promise<boolean>;
  onHudDraft: (callback: (summary: { count: number; hasImage: boolean; label: string | null }) => void) => () => void;
  getViewerImage: (token: string) => Promise<{ token: string; dataUrl: string; title: string } | null>;
  onCaptureResult: (callback: (outcome: CaptureOutcome) => void) => () => void;


  showContextMenu: () => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  openLogsFolder?: () => Promise<string | null>;
  openPath: (path: string) => Promise<string | null>;
  showItemInFolder: (path: string) => Promise<void>;
  reportRendererError: (payload: { message: string; stack?: string; source: 'error' | 'unhandledrejection' | 'boundary' }) => Promise<void>;
  listSchedules: () => Promise<import('./schedules').ScheduleView[]>;
  createSchedule: (input: import('./schedules').ScheduleInput) => Promise<import('./schedules').ScheduleView>;
  updateSchedule: (
    id: string,
    patch: Partial<import('./schedules').ScheduleInput> & { enabled?: boolean }
  ) => Promise<import('./schedules').ScheduleView>;
  deleteSchedule: (id: string) => Promise<boolean>;
  runScheduleNow: (id: string) => Promise<boolean>;
  getDocsStatus: () => Promise<import('./docs').DocsRootView[]>;
  setDocsIndexed: (
    root: string,
    on: boolean
  ) => Promise<{ indexed: boolean; files: number; chunks: number }>;
  reindexDocs: (root: string | null) => Promise<{ files: number; chunks: number; truncated: boolean }>;
  synthesizeTts: (text: string, requireToggle?: boolean, requestId?: string) => Promise<{ audioBase64: string; mime: string } | null>;
  getSpeechCacheStats: () => Promise<SpeechCacheStats>;
  clearSpeechCache: () => Promise<boolean>;
  speakText: (request: SpeechRequest) => Promise<SpeechSpeakOutcome>;
  previewSpeech: (request: SpeechPreviewRequest) => Promise<SpeechSpeakOutcome>;
  controlSpeech: (action: SpeechControl) => Promise<SpeechSnapshot>;
  getSpeechSnapshot: () => Promise<SpeechSnapshot>;
  getSpeechHistory: () => Promise<SpeechHistoryEntry[]>;
  replaySpeech: (utteranceId: number) => Promise<SpeechSpeakOutcome>;
  getSpeechChunk: () => Promise<SpeechPlayInstruction | null>;
  beginSpeechHudDrag: (x: number, y: number) => void;
  moveSpeechHudDrag: (x: number, y: number) => void;
  endSpeechHudDrag: () => void;
  cancelSpeechHudDrag: () => void;
  onHudEdgePreview: (callback: (state: { side: 'left' | 'right' | 'top' | 'bottom' | null }) => void) => () => void;
  interruptLiveReply: () => Promise<void>;
  endLiveSession: () => Promise<void>;
  openSpeechHudMenu: () => Promise<void>;
  openHudAssistant: (options?: { expanded?: boolean; conversationId?: string; text?: string }) => Promise<void>;
  getDictation: () => Promise<DictationSnapshot>;
  beginDictation: (origin: DictationOrigin) => Promise<{ ok: boolean; snapshot: DictationSnapshot }>;
  reportDictation: (patch: Partial<DictationSnapshot>) => Promise<DictationSnapshot>;
  endDictation: () => Promise<DictationSnapshot>;
  stopDictation: () => Promise<boolean>;
  onDictationState: (callback: (snapshot: DictationSnapshot) => void) => () => void;
  onDictationStopRequest: (callback: () => void) => () => void;
  onLauncherOpenConversation: (
    callback: (payload: { id?: string; expanded?: boolean }) => void
  ) => () => void;
  liveHostReady: () => void;
  onLiveHostStart: (callback: (payload: { bargeInOnSpeakers: boolean; spokenMaxChars: number; failure?: 'mic_denied' }) => void) => () => void;
  onLiveHostStop: (callback: () => void) => () => void;
  onLiveHostSpeak: (callback: (payload: { session: number; generation: number; text: string }) => void) => () => void;
  onLiveCaption: (callback: (payload: { session: number; seq: number; text: string; final: boolean }) => void) => () => void;
  liveLevel: (level: number) => void;
  onLiveMicLevel: (callback: (level: number) => void) => () => void;
  openHub: () => void;
  closeHub: () => void;
  getHubActions: () => Promise<import('./hub').HubActionView[]>;
  runHubAction: (id: string) => Promise<{ ok: boolean; error?: string }>;
  runQuickHubAction: (id: string) => void;
  activateHubResult: () => void;
  checkHubSelection: () => void;
  onHubSelection: (callback: (state: { available: boolean }) => void) => () => void;
  copyHubText: (text: string) => void;
  openHubSettings: () => void;
  onHubResult: (callback: (result: import('./hub').HubResult) => void) => () => void;
  onHubBusy: (callback: (busy: import('./hub').HubBusy) => void) => () => void;
  onStartDictation: (callback: () => void) => () => void;
  onStartHudDictation: (callback: () => void) => () => void;
  onLauncherOpenWithText: (callback: (text: string) => void) => () => void;
  reportSpeechFact: (fact: SpeechPlaybackFact) => void;
  onSpeechState: (callback: (snapshot: SpeechSnapshot) => void) => () => void;
  onSpeechPlay: (callback: (instruction: SpeechPlayInstruction) => void) => () => void;
  onSpeechStop: (callback: () => void) => () => void;
  getToolUsageStats: (windowDays: number | null) => Promise<import('./toolUsage').ToolUsageStats>;
  getAppUsageStats: (windowDays: number | null) => Promise<import('./toolUsage').AppUsageStats>;
  showNotification: (title: string, body: string) => Promise<void>;
  listNotifications: (limit?: number) => Promise<import('./notifications').NotificationRecordView[]>;
  markNotificationRead: (id: string) => Promise<boolean>;
  markAllNotificationsRead: () => Promise<number>;
  clearNotifications: () => Promise<number>;
  clickNotification: (id: string) => Promise<boolean>;
  onNotificationsChanged: (
    callback: (change: { reason: 'created' | 'deduped' | 'read' | 'cleared'; record: import('./notifications').NotificationRecordView | null }) => void
  ) => () => void;
  writeToClipboard: (text: string) => Promise<boolean>;
  readFromClipboard: () => Promise<string>;
  
  saveFile: (options: {
    title?: string;
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
    content: string;
  }) => Promise<string | null>;

  openFile: (options?: {
    title?: string;
    filters?: { name: string; extensions: string[] }[];
    properties?: ('openFile' | 'multiSelections')[];
  }) => Promise<{ filePath: string; content: string } | null>;

  onSettingsOpen: (target?: SettingsOpenTarget) => Promise<void>;
  onSettingsNavigate: (callback: (target: SettingsOpenTarget) => void) => () => void;
  onSetupOpen: (callback: (payload: { step?: import('./onboarding').SetupWizardStepId }) => void) => () => void;
  requestSetupWizard: (step?: import('./onboarding').SetupWizardStepId) => Promise<boolean>;
  completeSetupWizard: (patch?: Partial<import('./config/AppConfig').AppConfig>) => Promise<boolean>;
  dismissSetupWizard: () => Promise<boolean>;

  getCalendarCatalog: () => Promise<import('./connectors').CalendarCatalogView>;
  listCalendarAccounts: () => Promise<import('./connectors').ConnectorAccountView[]>;
  startCalendarBind: (providerId: string, label?: string, accountId?: string) => Promise<{ ok: true; accountId: string } | { ok: false; code: string; error: string }>;
  cancelCalendarBind: (providerId: string) => Promise<boolean>;
  getCalendarBindStatus: (providerId: string) => Promise<import('./connectors').ConnectorBindStatusView>;
  unbindCalendarAccount: (accountId: string) => Promise<boolean>;
  testCalendarAccount: (accountId: string) => Promise<import('./connectors').ConnectorTestResult>;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
