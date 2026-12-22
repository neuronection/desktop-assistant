# AI layer

All model I/O goes through `src/main/ai/`. This is a family standard
enforced by CI, not a convention: **nothing outside
`src/main/ai/` may import a provider SDK or a LangChain chat class**, and
`chat-models.ts` is the only file that may import `@langchain/openai`.

The gate is `scripts/check-ai-alignment.sh --self --mode strict`. Run it
after touching anything here.

## Layout

```text
src/main/ai/
├── chat-models.ts      the model factory — the ONLY @langchain/openai importer
├── gateway.ts          the ONLY invocation path; audits every call
├── audit.ts            AiCall / ToolCall / GraphNodeRun sinks + usage stats
├── usage.ts            provider token-usage extraction + stream accumulation
├── catalog.ts          provider model-catalog fetching
├── stt.ts              sanctioned transcription exception
├── tts.ts              sanctioned speech synthesis
├── translate.ts        translation engines
├── personas/localize.ts  metadata localization (strict JSON, audit, guards)
├── embeddings.ts       sanctioned embeddings transport + EmbeddingService
├── semantic-ranking.ts `embed`-task resolution + `Embedding`-table store
├── utterance.ts        voice-endpoint verdict (auto-send judge; selectable vs the decision model)
├── checkpointer.ts     PrismaCheckpointSaver (app-DB LangGraph checkpoints)
├── tool-schema-guard.ts
├── providers/setup.ts  one-click BYOK setup orchestration
├── graphs/
│   ├── assistant.ts    the createAgent tool agent + HITL middleware
│   └── research.ts     the one custom StateGraph (plan → search/fetch/assess → synthesize)
├── decide/             the decision layer (decision:<cap> slots)
│   ├── index.ts, registry.ts, settings-controller.ts, tool-surface.ts, prompt.ts
│   ├── limiter.ts      the ONE priority concurrency limiter (interactive
│   │                   overtakes queued background runs)
│   ├── systemone/      the systemone transport (TypeSafe SDK behind a
│   │                   SystemOneClient seam + the decision probe)
│   └── points/         decision points (tool-dispatch, speak-intent,
│                       utterance-gate, live-intent)
└── tools/              native catalog, policy, MCP bridge, downloads (see tools-and-policy.md)
```

## The gateway

`AiGateway` (`gateway.ts`) is the only path to a model for chat and
streaming:

- `chat(request)` — one-shot completion.
- `chatStream(request)` — async generator of tokens.
- `embed(request)` — embeddings over the sanctioned `embeddings.ts`
  transport: same audit path, `embed` task label, typed
  unsupported providers throw before any request.

Every call records an `AiCall` row (task, provider, model, duration,
outcome, error, optional token usage). The gateway takes the model factory
and the audit sink as constructor dependencies, so tests inject a
`ScriptedChatModel` and a captured sink.

Do not call `model.invoke`/`stream` directly in feature code — route
through the gateway so the audit stays complete.

## The factory

`chat-models.ts` exports:

- `createChatModel` / `createAgentModel` — build a `ChatOpenAI`-compatible
  model for a provider + model id + key, with overrides.
- `createStructuredChatModel` — structured output via
  `withStructuredOutput`, with `wireSafeResponseSchema` pruning
  provider-incompatible JSON Schema keywords first.
- `supportsProviderToolSearch` — capability check used by tool-app
  deferred exposure.
- `wireSafeResponseSchema` — the schema pruner.
- `resolveMaxTokensParam` / `wireTokenParamFetch` — the token cap rides
  the endpoint's wire parameter: api.openai.com always gets
  `max_completion_tokens`, every other base URL keeps `max_tokens`; the
  normalizing `fetch` rewrites the outgoing body so the SDK's model-id
  regex can never misroute the cap, and a provider's `maxTokensParam`
  override wins over detection.
- `resolveChatTransport` — the model-scoped transport knob:
  `chatTransport: 'responses'` on a model row rides the Responses API
  (constructed store-less via `zdrEnabled`) — honored only on the
  OpenAI endpoint — so gpt-6-family models keep reasoning on tool
  tasks; the completions wire remains the default everywhere else, and
  is built as its own `ChatOpenAICompletions` client so the SDK's
  model-id auto-routing (gpt-5.x ids flip to `/responses` regardless of
  endpoint) can never override the endpoint decision.

Provider quirks are handled here, not in callers: reasoning families
(`/^(o\d|gpt-5)/`, matched on the bare id — gateway prefixes stripped)
omit `temperature`; Gemini rejects union types in function schemas (the
tool-schema guard warns at bind time).

## Tasks

`AiTask` (`src/shared/types.ts`) is the audit/task vocabulary:

`chat`, `titles`, `stt`, `voiceEndpoint`, `tts`, `translate`,
`persona_localize`, `plumbing`, `vision`, `embed`, plus `intent` — an
**audit label only** for decision-model calls (never an assignment slot; the
decision assignment surface is the `decision:<cap>` slots below).

Desktop Assistant is identity class-L: the OS user owns **one local AI
surface**, with no personal/system/admin scope split. Every assignable task
declares `local_owner` in `TASK_SCOPE_POLICIES` (`src/shared/types.ts`) and
resolves the same local `config.taskAssignments` map; config sanitization
keeps only `ASSIGNABLE_AI_TASKS` plus the decision slots. `embed` and
`plumbing` remain ordinary assignable local slots on that surface; `intent`
is listed in `AUDIT_ONLY_AI_TASKS` and is never an assignment key (family
AI scope policy; class-L single local AI surface exception).

`taskAssignments` in config maps each task to a model **selection**, and
the `decision:<capability>` slots (`decision:tool-dispatch`,
`decision:boolean-gate`, `decision:choice`, `decision:score`;
`taskFallbackAssignments` holds their fallbacks) map the decision
capabilities.

A selection is either a provider-qualified key
(`modelSelectionKey(providerId, modelId)` →
`provider-model:["<providerId>","<modelId>"]`) or a legacy bare model id.
Two providers can expose the same id, so the qualified form is what keeps
routing honest: `findModel` resolves it strictly inside that provider and
returns `null` when the provider no longer lists the model, and
`resolveTaskModel` then fails closed for that slot rather than silently
switching providers. Bare values remain valid input forever: a bare id
exposed by several providers resolves through `defaultProviderId`, and
`mergeWithDefaults` upgrades a bare slot to the qualified form when exactly
one provider exposes it (ambiguous, unresolvable and decision values stay
as written). Decision slots always hold bare model ids.

Resolution rules:

- Most tasks fall back to the chat model when unassigned.
- `translate` **never** falls back — unassigned means the LLM translation
  engine is off.
- `persona_localize` **never** falls back — unassigned (or the
  `personas.localizeEnabled` flag off) means AI persona localization is off.
  It is a text task with strict structured JSON output: source metadata
  (`name`, `description`, `languageNotes`) travels as untrusted JSON data
  inside a code-owned prompt, output is validated (locale membership, caps,
  plain text/no `<`/`>`/HTML/control chars) with at most one repair retry,
  and the call audits as `AiCall.task = 'persona_localize'`. Provider errors
  use `redactErrors` so provider text never reaches audit/log/IPC; token/cost
  accounting stays in the normal `AiCall` ledger.
- `vision` is resolved first for image/screen-capture turns, then falls
  back to `chat`.
- `plumbing` is the cheap internal helper (`resolveInternalModel`).
- `embed` **never** falls back — unassigned means semantic ranking is
  off and app selection keeps the lexical order.
- Decision slots never fall back to chat: an unassigned slot means the
  decision point does not run, and a `decision`-cap model never serves a
  text/vision/… task (slot separation).

## Provider setup

**Workflow.** `SetupWizard` is ordered connect → choose defaults →
task assignments; connecting binds nothing and the review step fills the
capability defaults. It binds the single decision default only — per-kind
and specialist overrides live on the Tasks surface under one collapsed
`Advanced` disclosure. The success panel's primary action closes the wizard
and switches the API section to `tasks` (`onContinueToTasks`); when the
provider yields no model it offers `Open models` (`onOpenModels`) and still
lets the user finish later.

`providers/setup.ts` orchestrates the BYOK wizard: fetch-first validation
(`AbortController` under the provider timeout), error classification via
`classifyProviderError`, append-only catalog writes (never replaces),
gap-filling of empty task slots, and idempotent `presetKey` adoption.
Preset **data** is generated: `contracts/ai-presets.json` (family
canonical) → `src/shared/ai/providerPresets.generated.ts` via
`scripts/sync-ai-presets.mjs`. Never hand-edit the generated file;
`scripts/check-byok-contract.sh` gates drift.

## Keyless local providers

One policy, `isKeylessProvider(provider)` in `src/shared/ai/local.ts`: an
`ollama` provider never needs a key, and any provider whose `apiBase` is
loopback, `host.docker.internal`, an mDNS `*.local` host, or RFC1918
(`127/8`, `10/8`, `172.16/12`, `192.168/16`) does not either. Chat, the
routed-decision hand-off, transcription, speech and translation all consult
it; a remote provider without a stored key fails closed with a named error
instead of sending a placeholder key. Do not add a second host list or a
`type !== OLLAMA` check at a call site.

## Model labels

The renderer never assembles a model label: `src/shared/ai/modelLabel.ts`
(`formatModelLabel`, `providerDisplayNames`) owns the `Provider · Model`
form and appends the endpoint host when two providers share a display name.
`ModelPicker` values are the qualified selections above; a picker whose
ids are bare model ids cannot represent the choice. Decision pickers are
the deliberate exception: decision slots store bare model ids, so their
catalogs stay bare too.

## Decision models

`ai/decide/` resolves the `decision:<cap>` slot → model row → provider
row → invokes → audits (`intent` label + resolved model version) → bands
(act/confirm/refuse). Every non-decided status falls through to the agent
path. One transport ships (`systemone` — the TypeSafe SDK behind a
`SystemOneClient` seam, `decision-only` providers validated by the
decision probe in `systemone/probe.ts`); the registry holds one
registration per transport, capability routing is enforced, and
resolution is cached per config revision (voice hot path). See
[tools-and-policy.md](tools-and-policy.md) and the user's
[decisions guide](../user/decisions.md).

Decision points (`ai/decide/points/`) reuse the assigned model for
non-dispatch decisions: `tool-dispatch.ts` (the fast path),
`speak-intent.ts` (prompt-armed auto-speak — non-blocking, the model
reply can never arm it), and `utterance-gate.ts` (voice auto-send —
fail-closed). The auto-send gate's judge is selectable via
`config.voice.autoSendEngine`: the decision model, or `task` mode which
skips the decision path and uses the assigned `voiceEndpoint` model
(chat fallback).

## Semantic ranking

When the tool budget overflows, the hard-filtered app candidates are
ranked by meaning. `EmbeddingService` (`embeddings.ts`) caches one
packed-float vector per app profile in the `Embedding` table, keyed by
content hash (`profileTextOf` = name + description + enabled tool names
+ keyword tags, NFKD, capped) and pruned on model change.
`semantic-ranking.ts` resolves the `embed` task per call and delegates
to `AiGateway.embed`; `graphs/assistant.ts` computes a query vector and
per-app cosine scores, then `selectApps` fuses them with the lexical
ranking via RRF (0.6 lexical / 0.4 semantic, k=60) — **only when an
embedder is assigned**. Unassigned, failing, or dim-mismatched calls
degrade to today's lexical order, byte-for-byte (the zero-drift
golden is the invariant).

## MCP content

`ai/tools/mcp.ts` is the only MCP client: `listResources` / `readResource`
/ `listPrompts` / `getPrompt` ride the same per-server runtime and
health/backoff discipline as `getTools`, and surface typed
`McpContentError`s. The `mcp_resource` native tool
(`ai/tools/native/mcp-resource.ts`) is read-only and opt-in per app; its
content is untrusted and flows like a tool result. Prompt templates are
palette rows expanded main-side into normal turns. See
[tools-and-policy.md](tools-and-policy.md).

## Graphs

- `graphs/assistant.ts` — `createAgent` with tool-calling, token/step/
  wall-clock caps, HITL approval middleware, and node telemetry derived
  from the LangGraph stream. Node names are stream keys, never hardcoded.
- `graphs/research.ts` — the only custom `StateGraph`:
  `plan → (search → fetch → assess)* → synthesize`, bounded, with explicit
  policy consults and batched `interrupt()` for approvals.

Graphs live under `ai/graphs/` (enforced by the gate, R3).

## Checkpointing

`checkpointer.ts` is a custom `PrismaCheckpointSaver` (LangGraph
`BaseCheckpointSaver` over the app DB — deliberately not
`@langchain/langgraph-checkpoint-sqlite`, which would drag in
better-sqlite3). `setup()` creates the tables, `prune()` removes rows
older than 7 days at boot. Resume replays the interrupted node without
re-calling the model; everything replayed is marked `resumed: true`.

## Debugging the wire

Run with `DA_AI_DEBUG=1` to log each agent model call: `[ai-debug] llm
start` (resolved model + bound tool names) and `[ai-debug] llm end`
(whether the response carried tool calls, plus a text preview). This
separates "the model never asked for tools" from "tool calls were lost in
the stack".
