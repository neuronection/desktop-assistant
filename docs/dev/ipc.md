# IPC surface (generated)

> Generated from `src/shared/ipc/registry.ts`. Do not hand-edit:
> run `node scripts/generate-ipc.mjs` and commit the diff
> (`npm run verify:ipc-codegen` fails on drift).

The preload bridge (`src/preload/preload.generated.ts`, exposed as
`window.electronAPI`) is the **only** renderer→main channel. Every
channel is a descriptor in the registry; the bridge surface, the main
registration wrapper and this document are projections of that one
source.

## Registry descriptors

`src/shared/ipc/registry.ts` is the single source of truth for every IPC
channel. One descriptor declares:

- `channel` — the exact wire name;
- `direction` — `invoke` (`ipcMain.handle`), `send` (`ipcMain.on`),
  or `event` (main→renderer push);
- `scope` — which windows may call it (`all`, `launcher`, `desktop`,
  `settings`, `pack`, `result`, `overlay`, `live-host`, `hub`,
  `transport`);
- `request` — a zod tuple parsed by the wrapper before the handler runs;
- `response` — the typed result;
- `bridge` — the generated preload method (invoke/send/on);
- `summary` — the generated documentation row.

`src/main/ipc/register.ts` owns the one registration pattern:

```ts
register(IPC['channel'], async (event, ...args) => result);
```

The wrapper validates args through the descriptor, enforces window scope
from the sender URL at invoke time, and uses the one typed error
vocabulary `ipc:<code>: message` (`invalid_args`, `scope_denied`,
`unknown_channel`, `handler_error`).

Registrars under `src/main/ipc/` and `src/main/apps/ipc.ts` contain no
`ipcMain` calls and no hand-rolled argument validation.
`src/preload/preload.generated.ts` and `docs/dev/ipc.md` are projections
of the registry; regenerate them with:

```bash
node scripts/generate-ipc.mjs
```

## Sandbox rule for the bridge

Production windows run with `sandbox: true` (dev does not), and a
sandboxed preload may only `require('electron')` — a relative import
there fails with `module not found`, leaving `window.electronAPI`
undefined and every renderer surface on its error boundary. The
generated preload therefore stays ONE self-contained file: it inlines
the channel/method/direction table and keeps validation main-side.
`npm run verify:preload-sandbox` checks the compiled artifact, and the
packaged `--smoke` run asserts the bridge exists in a real renderer.

## One pattern

1. Add a descriptor in `src/shared/ipc/registry.ts` (channel, direction,
   window scope, zod request tuple, response type, preload bridge,
   summary).
2. Register the handler with `register(IPC['channel'], handler)` from
   the domain registrar under `src/main/ipc/` (mini-apps:
   `src/main/apps/ipc.ts`).
3. The wrapper validates args through the descriptor, enforces window
   scope at invoke time and shapes errors with the one
   `ipc:<code>: message` vocabulary.
4. Run `node scripts/generate-ipc.mjs` to regenerate this document and
   the preload bridge.

`invoke` is `ipcMain.handle` (request/response); `send` is
`ipcMain.on` (fire-and-forget renderer→main); `event` is a
main→renderer push exposed as an `on*` bridge subscription.

## Local schemes

Privileged custom schemes are declared before `app.whenReady()` and bound to
content-addressed local readers after boot. `speech-cache:` serves synthesized
speech chunks to the launcher/speech HUD. `persona-media:` serves persona
avatar/tag blobs (`persona-media://asset/<sha256>` and
`persona-media://asset/<sha256>/thumb`) only to entries whose `img-src`
carries the scheme (settings + launcher); traversal, unknown assets, queries and
foreign URLs are total 404s. Persona asset IPC (`personaMedia:upload`,
`personaMedia:read`, `personaMedia:delete`) is settings-scoped; uploads honor
`personas.mediaUploadEnabled` (`false` → typed `disabled`, existing refs stay
readable).

## Registry

### ai

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `ai:audio-cancel` | invoke | all | `[string]` | `unknown` | cancelAudioOp (invoke) | aborts an in-flight audio op (`ai:tts-synthesize` / `stt:transcribe`) by the `requestId` the caller passed — the abort reaches the provider fetch (audioOps seam, the `tools:cancel-download` shape); true when a live op was cancelled |
| `ai:fetch-models` | invoke | settings, desktop | `[unknown]` | `unknown` | fetchAvailableModels (invoke) | ai IPC channel. |
| `ai:test-provider` | invoke | settings, desktop | `[unknown]` | `unknown` | testProvider (invoke) | ai IPC channel. |
| `ai:tts-synthesize` | invoke | all | `[string, boolean?, string?]` | `unknown` | synthesizeTts (invoke) | synthesizes speech for a finished reply via the `tts` task assignment (OpenAI-compatible `/audio/speech` — WAV —, native Gemini `generateContent` for GOOGLE providers — sanctioned `src/main/ai/tts.ts`, audited); an optional `requestId` names the op on the audioOps seam so `ai:audio-cancel` can abort it (cancelled → `null`, silent); returns `{ audioBase64, mime }`, `null` when the toggle is off / no model is assigned / cancelled, or rejects with a compact error (status-mapped, `compactTtsError`) that the renderer shows as a notice |
| `ai:turn-cancel` | invoke | launcher, desktop, overlay, live-host | `[]` | `unknown` | cancelTurn (invoke) | cancel the in-flight turn (partial text is kept; during an approval the pending calls are denied) |
| `ai:turn-resume` | invoke | launcher, desktop, overlay | `[object]` | `unknown` | resumeTurn (invoke) | resolve the pending tool approval (`decisions` aligned with the interrupt batch + optional grant scope); false when nothing is pending (second responder = no-op) |
| `ai:turn-start` | invoke | launcher, desktop, overlay, live-host | `[object]` | `unknown` | startTurn (invoke) | start a main-owned chat turn (persists the user message, streams through the gateway); optional `flow: 'research'` routes the turn through the research flow graph instead of the standard chat/agent path; `branch` carries an edit/regenerate anchor whose user row was already persisted by `messages:edit`/`messages:regenerate`. Returns `{ tempMessageId, queued }` — a same-conversation send behind an active turn waits instead of streaming concurrently |
| `stt:transcribe` | invoke | all | `[custom, string?]` | `unknown` | sttTranscribe (invoke) | speech-to-text (the assigned `stt` task model; honors `voice.language`); an optional `requestId` names the op on the audioOps seam so `ai:audio-cancel` can abort it (cancelled → `null`, silent) |
| `voice:evaluate-utterance` | invoke | all | `[string, string?]` | `unknown` | evaluateUtterance (invoke) | voice-endpoint verdict `{ complete }` for a dictated phrase (fails closed on unassigned model, `voice.autoSend` off, errors, or timeout); the auto-send judge is selectable (`voice.autoSendEngine` — the assigned boolean-gate decision model, or this assigned `voiceEndpoint` model in `task` mode) |

### apps

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `apps:context-digest-stats` | invoke | settings | `[]` | `unknown` | getToolAppDigestStats (invoke) | cached digest stats per enabled app (`{ entities, ageMinutes }`, raw pre-scope-filter rows; cache-only — never triggers a fetch). Empty when `behavior.appContext` is off |
| `apps:get-content` | invoke | settings | `[string]` | `unknown` | getToolAppContent (invoke) | on-demand MCP resource + prompt listing for one app's detail view: `{ resources, prompts, error? }` — read-only, malformed entries dropped, oversized fields capped; resource/prompt text is UNTRUSTED server content shown verbatim, never executed |
| `apps:get-state` | invoke | settings | `[]` | `unknown` | getToolApps (invoke) | tool-app list: spec + health + masked secret key names + known-tool rows (`state: null` = new tool pending surfacing), plus `deferredSupported` for the active chat model (S3); fetches also kick the stale-snapshot TTL refresh (5-min, background, fail-soft). Each view carries `resourceCount`/`promptCount` (last-known MCP content) |
| `apps:list-presets` | invoke | settings | `[]` | `unknown` | listToolAppPresets (invoke) | bundled, reviewed tool-app presets (Home Assistant first) for the add-flow permission preview; preset-authored data is applied main-side on save |
| `apps:preview-scope` | invoke | settings | `[string, object[]]` | `unknown` | previewToolAppScope (invoke) | runs the app's first discovery tool and returns its discovered entity ids split by the draft scope rules (same matcher as bridge enforcement) — seeds the Apps-tab device-scope preview |
| `apps:remove-app` | invoke | settings | `[string]` | `unknown` | removeToolApp (invoke) | remove an app, its backing server config, and all of its keyring blobs |
| `apps:save-app` | invoke | settings | `[object]` | `unknown` | saveToolApp (invoke) | main-validated create/update of a `ToolAppSpec` (zod + uniqueness + native-name resolution + tighten-only risk); `env`/`headers` values are stripped into the keyring (`app:<id>:*`) on receipt; an optional `authToken` is merged into the stored headers blob as `Authorization: Bearer …` main-side (sibling headers preserved — the renderer never sees stored secret values, so it cannot merge client-side); renderer-authored `baseRisk`/entity-role and `promptNotes` values are stripped — preset id + stored data own the authored layer |
| `apps:set-enabled` | invoke | settings | `[string | null, boolean]` | `unknown` | setToolAppEnabled (invoke) | master switch (`appId: null`) or per-app enable; re-enabling a validation-disabled app is rejected with the surfaced error |
| `apps:set-entity-scope` | invoke | settings | `[string, object | null]` | `unknown` | setToolAppEntityScope (invoke) | ordered allow/deny entity-pattern rules (MCP-backed apps only) |
| `apps:set-tool-state` | invoke | settings | `[string, string, object | null]` | `unknown` | setToolAppState (invoke) | per-tool curation inside an app (enabled / keyword tags / tighten-only risk override; `null` resets to default-enabled) |
| `apps:test-connection` | invoke | settings | `[string]` | `unknown` | testToolApp (invoke) | force a connection (latency + tool count) and reconcile `toolState` against the live tool list |
| `apps:usage-stats` | invoke | settings | `[unknown]` | `unknown` | getAppUsageStats (invoke) | read-only per-app aggregation of the `tool_calls` audit over a 7/30-day or all-time window; rows attributed via ToolAppService (MCP server name/namespaced tool or native-group membership), unattributed calls excluded |

### calendar

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `calendar:accounts` | invoke | settings | `[]` | `unknown` | listCalendarAccounts (invoke) | bound calendar accounts: metadata-only `ConnectorAccount` projections — provider, label, family status vocabulary (`ok/degraded/failing/stale` + `needs-auth/needs-secret/needs-config`), advisory expiry, stored scopes, in-memory consecutive failures; never a token-shaped field |
| `calendar:bind-cancel` | invoke | settings | `[string]` | `unknown` | cancelCalendarBind (invoke) | cancel an in-flight bind: tears the one-shot loopback listener down and removes the never-bound account row |
| `calendar:bind-start` | invoke | settings | `[string, string?, string?]` | `unknown` | startCalendarBind (invoke) | start the OAuth bind for a provider: main opens the system browser (`shell.openExternal`) against the PKCE + loopback flow and returns STATUS ONLY (`{ ok, accountId }` or a typed failure `needs-config`/`needs-secret`/`in-flight`) — the renderer never receives a code or token; an optional label names the account; an optional `accountId` reuses that account for a reconnect instead of creating a duplicate |
| `calendar:bind-status` | invoke | settings | `[string]` | `unknown` | getCalendarBindStatus (invoke) | poll a bind flow (`idle | waiting | completed | failed` + typed code on failure); the Settings tab polls while its consent sheet is open — completion is also visible through `calendar:accounts` |
| `calendar:get-catalog` | invoke | settings | `[]` | `unknown` | getCalendarCatalog (invoke) | family provider catalog rendered from the vendored `contracts/cloud-providers.json` (providers are data, never app copy): calendar rows with verbatim read/write scope strings, verbatim destination domains, and per-provider `clientIdConfigured` (the provider-id-derived `DESKTOP_<ID>_CLIENT_ID` env/config convention); protocols without an adapter land in `upcoming` — never a hand-curated list |
| `calendar:test` | invoke | settings | `[string]` | `unknown` | testCalendarAccount (invoke) | "test connection": refresh if due and read one page of events; returns `{ ok, latencyMs, error? }` and reconciles the stored status |
| `calendar:unbind` | invoke | settings | `[string]` | `unknown` | unbindCalendarAccount (invoke) | disconnect an account: revoke at the provider best-effort, delete every secret slot (`connector:<id>:access|refresh|expires|extra`), delete the row — tool data and conversations survive |

### capture

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `capture:begin` | invoke | launcher, desktop, hub | `[object]` | `unknown` | beginCapture (invoke) | run one capture session: `auto` (the pointer's window, then the window behind the assistant, then the display), `region` (the OS's own region tool — no custom full-screen surface), `display` (one display), `source` (a row from `capture:sources`, captured from that source's own pixels); resolves with the JPEG data URL + capture meta, or `{ ok: false, reason: cancelled | unavailable | failed }` |
| `capture:capabilities` | invoke | launcher, desktop, hub | `[]` | `unknown` | getCaptureCapabilities (invoke) | the cheap half of the capture capability report: native region tool, display count (Electron's screen module, no capture), the OCR engines with the resolved provider/model and the egress mode that shaped them — the mode grid paints from this on the frame it opens; window/screen lists stay lazy in `capture:sources` |
| `capture:result` | event | launcher, desktop | `[]` | `unknown` | onCaptureResult (on) | main → chat window: a capture started outside the composer (HUD knob, global hotkey, agent tool) finished and should attach to the open draft |
| `capture:sources` | invoke | launcher, desktop, hub | `[]` | `unknown` | getCaptureSources (invoke) | the capture picker's rows: screens, windows (this app's own windows filtered out, 32 px icons when the OS provides them) and whether a native region tool exists on this machine |
| `image:copy` | invoke | launcher, desktop, result | `[string]` | `unknown` | copyImage (invoke) | copy any image (capture, upload, transcript or tool result) to the clipboard as an image (main-side `clipboard.writeImage`, the renderer never touches the clipboard) |
| `image:ocr` | invoke | launcher, desktop, result | `[string, object?]` | `unknown` | runImageOcr (invoke) | read text out of any image (capture, upload, transcript or tool result): local `tesseract` when installed, otherwise the assigned `ocr` model (ocr → vision → chat) through the gateway, audited as `AiCall.task = 'ocr'`; returns the text + engine, or a typed failure (`no_engine` | `blocked` | `empty` | `failed`) so the card can explain itself |
| `image:text-action` | invoke | launcher, desktop, result | `[object]` | `unknown` | runImageTextAction (invoke) | act on extracted text: copy (clipboard), insert (append to the composer draft), search (open the launcher with `/web <condensed query>` prefilled — never a silent web call), translate (the translation service); returns `{ ok, text?, error? }` |

### clipboard

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `clipboard:clear` | invoke | settings | `[]` | `unknown` | clearClipboardHistory (invoke) | delete every clipboard entry (database and session) |
| `clipboard:copy` | invoke | settings | `[string]` | `unknown` | copyClipboardEntry (invoke) | write one history entry back to the OS clipboard without re-capturing it |
| `clipboard:list` | invoke | settings | `[string?]` | `unknown` | listClipboardEntries (invoke) | decrypted clipboard history (`{ id, text, pinned, createdAt, sessionOnly }[]`) filtered by a case-insensitive substring; encrypted rows are decrypted in main only, and keyring-unavailable entries are session-only |
| `clipboard:pin` | invoke | settings | `[string, boolean]` | `unknown` | pinClipboardEntry (invoke) | pin or unpin one clipboard entry |
| `clipboard:remove` | invoke | settings | `[string]` | `unknown` | removeClipboardEntry (invoke) | delete one clipboard entry |
| `clipboard:status` | invoke | settings | `[]` | `unknown` | getClipboardStatus (invoke) | clipboard history status (`{ encryptionAvailable, enabled, paused, count, sessionOnly, unreadable }`) |

### commands

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `commands:clear-history` | invoke | settings | `[]` | `unknown` | clearCommandHistory (invoke) | wipe the `CommandInvocation` table (Settings → Integrations → Commands history card) |
| `commands:delete-custom` | invoke | settings | `[string]` | `unknown` | deleteCustomCommand (invoke) | remove a custom command by id |
| `commands:execute` | invoke | launcher, desktop, settings | `[string, string[], literal | literal | undefined]` | `unknown` | executeCommand (invoke) | user-initiated execution of builtin/web/app commands in main (`{ status: 'done' / 'turn' / 'error' }`); tool-backed entries return `turn` — they ride `ai:turn-start` with `directTool.commandId` so the policy path is unchanged; builtins may return `turn` with a `prompt` and a named `flow` (`'research'`) to start a flow turn; records `CommandInvocation` (args stored for read-only builtins only); the four `system:*` verbs are accepted only from the launcher/desktop surface (`/` or `index.html`) |
| `commands:get-app-icon` | invoke | all | `[string]` | `unknown` | getAppIcon (invoke) | lazily resolve an app's icon to a raster-only data-URL (PNG/JPEG/WebP — SVG/XPM rejected at this seam); `null` → renderer monogram tile |
| `commands:get-catalog` | invoke | all | `[]` | `unknown` | getCommandCatalog (invoke) | assembled catalog snapshot (`CommandCatalogSnapshot`): entries from native tools (destructive/kill-switched excluded) + builtins (nav set, calculator, file search), recent ids from `CommandInvocation`, pins from `commands.pins`; `commands.hidden` and the `commands.enabled` kill switch applied |
| `commands:import-integration` | invoke | settings | `[string, Record<string, string>]` | `unknown` | importIntegration (invoke) | validate a declarative `integration.json` manifest (version 1, zod) and install it; `${secret:name}` header refs are stored to the keyring at import and only the refs persist in config — values never round-trip |
| `commands:refresh-apps` | invoke | settings | `[]` | `unknown` | refreshApps (invoke) | force an app-discovery rescan; returns `{ count }` — otherwise the scan is cached and refreshed by directory mtimes |
| `commands:remove-integration` | invoke | settings | `[string]` | `unknown` | removeIntegration (invoke) | remove an installed pack and delete its keyring secrets |
| `commands:save-custom` | invoke | settings | `[object]` | `unknown` | saveCustomCommand (invoke) | create/update a user-defined command (tool wrapper or prompt) — main validates tool binding, template arity and reserved aliases before writing `commands.custom` |

### config

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `config:export` | invoke | settings | `[]` | `unknown` | exportConfig (invoke) | config IPC channel. |
| `config:import` | invoke | settings | `[string]` | `unknown` | importConfig (invoke) | config IPC channel. |
| `config:load` | invoke | all | `[]` | `unknown` | loadConfig (invoke) | config IPC channel. |
| `config:reset` | invoke | settings | `[]` | `unknown` | resetConfig (invoke) | config IPC channel. |
| `config:save` | invoke | launcher, desktop, settings | `[object]` | `unknown` | saveConfig (invoke) | config IPC channel. |
| `settings:open` | invoke | all | `[object?]` | `unknown` | onSettingsOpen (invoke) | open/focus the settings window; accepts a `{ tab, section, commandId, miniAppsReportPackId, miniAppsReportRunId, personaId, personaNew }` deep-link (`section` selects an API sub-tab: providers/models/tasks — used by the actionable "no model" banner and first-run entries; the mini-app fields route to the pack's runs page and pre-open that run's report — used by the launcher's live card and its run-finished banner; `personaId`/`personaNew` open the persona page editor or create route under Settings → Personas) |
| `settings:save` | invoke | settings | `[object]` | `unknown` | saveSettings (invoke) | persist settings |
| `settings:take-pending-nav` | invoke | settings | `[]` | `unknown` | takePendingSettingsNav (invoke) | one-shot pull for the deep link that opened this settings window (`{ tab, section, … }` or `null`): the `settings:navigate` push is delivered on `ready-to-show`, which can precede the renderer's subscription on a cold open — the settings app pulls the pending target on mount so a cold deep link can never land on the default tab |

### conversations

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `conversations:tree` | invoke | all | `[string]` | `unknown` | getConversationTree (invoke) | read-only branch projection `{ activeRootId, nodes }`; every node carries `parentId`, `activeChildId`, `childIds`, `variantIndex`, `variantCount`, `siblingIds` — feeds the desktop tree rail via the library `ChatBranchTree` |
| `db:conversations:clear-all` | invoke | all | `[]` | `unknown` | clearAllConversations (invoke) | conversations IPC channel. |
| `db:conversations:create` | invoke | all | `[string]` | `unknown` | createConversation (invoke) | conversations IPC channel. |
| `db:conversations:delete` | invoke | all | `[string]` | `unknown` | deleteConversation (invoke) | conversations IPC channel. |
| `db:conversations:duplicate` | invoke | all | `[string, string?]` | `unknown` | duplicateConversation (invoke) | copy a conversation (messages included) under a new title — the history rail's Duplicate action and the /duplicate command |
| `db:conversations:get-all` | invoke | all | `[]` | `unknown` | getAllConversations (invoke) | conversations IPC channel. |
| `db:conversations:get-by-id` | invoke | all | `[string]` | `unknown` | getConversationById (invoke) | conversations IPC channel. |
| `db:conversations:set-metadata` | invoke | all | `[string, unknown]` | `unknown` | setConversationMetadata (invoke) | per-conversation metadata (model override) |
| `db:conversations:update` | invoke | all | `[string, string]` | `unknown` | updateConversation (invoke) | conversations IPC channel. |

### decisions

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `decisions:get-state` | invoke | settings | `[]` | `unknown` | getDecisionState (invoke) | decision-model settings surface: per-slot readiness over the shared resolver (`slots[]` — assigned/fallback model ids + readiness) |
| `decisions:test` | invoke | settings | `[string]` | `unknown` | testDecision (invoke) | run the assigned decision model on a short input against a demo tool set — no execution; returns model/confidence/band/calls + duration |

### dictation

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `dictation:begin` | invoke | all | `[object]` | `unknown` | beginDictation (invoke) | start a dictation session from a window; the sender becomes the owner and a second window is refused while one is live (one mic, one session) |
| `dictation:end` | invoke | all | `[]` | `unknown` | endDictation (invoke) | owner-only: close the session (send, cancel or a finished auto-stop) and broadcast idle |
| `dictation:report` | invoke | all | `[object]` | `unknown` | reportDictation (invoke) | owner-only: publish the session's phase/interim/transcript/level; main broadcasts it as `dictation:state` so the HUD and the launcher never disagree |
| `dictation:request-stop` | event | all | `[]` | `unknown` | onDictationStopRequest (on) | main → the session owner: commit and stop now (the owner keeps its transcript; a HUD returns to ready, a composer drops the text into the input) |
| `dictation:snapshot` | invoke | all | `[]` | `unknown` | getDictation (invoke) | the one dictation session (`{ phase, origin, interim, transcript, level, error }`) — every surface renders this instead of its own recorder state |
| `dictation:state` | event | all | `[]` | `unknown` | onDictationState (on) | main → every window: the dictation snapshot changed (phase, origin, interim, transcript, level, error) |
| `dictation:stop` | invoke | all | `[]` | `unknown` | stopDictation (invoke) | any window: ask the owner to stop — the launcher's mic button while the HUD is dictating, or the reverse; main forwards `dictation:request-stop` only to the owner |

### docs

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `docs:get-status` | invoke | settings | `[]` | `unknown` | getDocsStatus (invoke) | per granted root: `indexed` flag + indexed file/chunk counts |
| `docs:re-index` | invoke | settings | `[string | null]` | `unknown` | reindexDocs (invoke) | mtime-delta re-index of one root (or all indexed roots with `null`); returns `{ files, chunks, truncated }` |
| `docs:set-indexed` | invoke | settings | `[string, boolean]` | `unknown` | setDocsIndexed (invoke) | opts a granted root into (or out of) the local-docs FTS index; turning on walks + chunks the folder immediately, turning off removes its chunks |

### egress

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `egress:clear` | invoke | settings | `[]` | `unknown` | clearEgressLog (invoke) | clear the in-memory egress log (session only) |
| `egress:log` | invoke | settings | `[]` | `unknown` | getEgressLog (invoke) | recent outbound destinations from the fetch chokepoint (`{ id, at, host, classification, mode, allowed, method }[]`, newest first, cap 200); host only — no path, query or body is recorded |

### events

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `ai:turn-event` | event | all | `[]` | `unknown` | onTurnEvent (on) | events IPC channel. |
| `config-updated` | event | all | `[]` | `unknown` | onConfigUpdate (on) | events IPC channel. |
| `focus-input` | event | all | `[]` | `unknown` | onFocusInput (on) | events IPC channel. |
| `hotkey:start-live` | event | all | `[]` | `unknown` | onStartLive (on) | events IPC channel. |
| `hotkey:stop-speaking` | event | all | `[]` | `unknown` | onStopSpeaking (on) | events IPC channel. |
| `launcher:compose-text` | event | launcher | `[]` | `unknown` | onLauncherComposeText (on) | main → launcher: place text in the composer — `append` keeps the draft (OCR insert), `replace` starts a new one (search prefill), then focus the input |
| `launcher:new-conversation` | event | all | `[]` | `unknown` | onLauncherNewConversation (on) | events IPC channel. |
| `launcher:open-conversation` | event | launcher | `[]` | `unknown` | onLauncherOpenConversation (on) | main → launcher: open a conversation and switch the launcher to expanded mode (`{ id?, expanded }`); used by the HUD's home button and the grid's Open assistant so the reply lands in the chat, not a toast |
| `launcher:open-palette` | event | all | `[]` | `unknown` | onLauncherOpenPalette (on) | events IPC channel. |
| `launcher:open-with-text` | event | launcher | `[string]` | `unknown` | onLauncherOpenWithText (on) | main → launcher: put a hub translation result into the composer when the dock text or the result Open button is clicked |
| `launcher:ready` | invoke | launcher, desktop | `[]` | `unknown` | launcherReady (invoke) | launcher → main: the chat renderer's listeners are mounted (first paint or reload), so queued hand-offs (capture, compose text, open-with-text, open-conversation) are delivered instead of racing the first paint |
| `launcher:set-mode` | event | all | `[]` | `unknown` | onLauncherSetMode (on) | events IPC channel. |
| `launcher:start-dictation` | event | launcher | `[]` | `unknown` | onStartDictation (on) | main → launcher: open the composer and start dictation (the hub Dictate action); the launcher starts its own recorder |
| `launcher:toggle-expand` | event | all | `[]` | `unknown` | onLauncherToggleExpand (on) | events IPC channel. |
| `live:event` | event | all | `[]` | `unknown` | onLiveEvent (on) | events IPC channel. |
| `session-sync` | event | all | `[]` | `unknown` | onSessionSync (on) | events IPC channel. |
| `settings:navigate` | event | all | `[]` | `unknown` | onSettingsNavigate (on) | events IPC channel. |
| `setup:open` | event | all | `[]` | `unknown` | onSetupOpen (on) | main → desktop/settings window: open the setup guide at `{ step? }` |

### files

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `files:snapshots:list` | invoke | settings | `[]` | `unknown` | listFileSnapshots (invoke) | recent file snapshots (`{ id, path, size, existed, createdAt, available, allowed }[]`, newest first, cap 50); `allowed` is false when the path is no longer inside a granted root, so the UI can explain instead of failing on revert |
| `files:snapshots:revert` | invoke | settings | `[string]` | `unknown` | revertFileSnapshot (invoke) | restore a snapshot (or delete a file that did not exist when it was captured); refuses paths outside the current granted roots, and captures the current content first so the revert itself can be undone |

### hotkeys

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `hotkeys:get-settings` | invoke | settings | `[]` | `unknown` | getHotkeySettings (invoke) | hotkeys IPC channel. |
| `hotkeys:recheck` | invoke | settings | `[]` | `unknown` | recheckHotkeys (invoke) | re-registers every global accelerator and returns the fresh `HotkeyRegistrationStatus[]` (Settings → Hotkeys → Recheck) |
| `hotkeys:register-all` | invoke | settings | `[]` | `unknown` | registerHotkeys (invoke) | hotkeys IPC channel. |
| `hotkeys:save-settings` | invoke | settings | `[object]` | `unknown` | saveHotkeySettings (invoke) | hotkeys IPC channel. |
| `hotkeys:shortcuts` | invoke | launcher | `[]` | `unknown` | getShortcuts (invoke) | read-only cheat-sheet data for the launcher's Shortcuts sheet: `{ builtIns: [{ action, label, accelerator }], commands: [{ action: commandId, label, accelerator }] }` — assembled by HotkeyService (command titles resolved through CommandService at the IPC root), read LIVE on every open so edits in Settings show up on the next open; an unbound built-in carries `accelerator: null` instead of disappearing |
| `hotkeys:start-recording` | invoke | settings | `[]` | `unknown` | startHotkeyRecording (invoke) | hotkeys IPC channel. |
| `hotkeys:status` | invoke | settings | `[]` | `unknown` | getHotkeyStatus (invoke) | every configured global accelerator with whether main registered it (`HotkeyRegistrationStatus[]`); unbound actions are omitted, a failed registration stays visible instead of living only in a toast |
| `hotkeys:stop-recording` | invoke | settings | `[]` | `unknown` | stopHotkeyRecording (invoke) | hotkeys IPC channel. |

### hub

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `hub:activate-result` | send | overlay, hub | `[]` | `unknown` | activateHubResult (send) | overlay/popover → main: open the launcher with the last translation result in the composer (the dock text click and the result Open button) |
| `hub:busy` | event | overlay, hub | `[]` | `unknown` | onHubBusy (on) | main → overlay/hub: a curated action started or finished (`{ id, active }`) so the dock border and the popover can show a translating/preparing state |
| `hub:capture` | send | hub | `[enum]` | `unknown` | runHubCapture (send) | hub popover → main: one capture mode from the popover grid — `window` (the pointer's window ladder), `region` (the OS tool), `display`, or `text` (region + the viewer opened with OCR already running); the result lands in the HUD draft either way |
| `hub:check-selection` | send | overlay | `[]` | `unknown` | checkHubSelection (send) | overlay → main: re-check the primary selection and clipboard so the dock can reveal translate/speak only when text is available |
| `hub:close` | send | overlay, hub | `[]` | `unknown` | closeHub (send) | overlay/hub → main: close the hub popover |
| `hub:copy` | send | hub | `[string]` | `unknown` | copyHubText (send) | hub → main: copy a result to the clipboard (the renderer never touches the clipboard) |
| `hub:get-actions` | invoke | hub | `[]` | `unknown` | getHubActions (invoke) | the ordered enabled hub actions with availability (selection present, live active); labels come from TEXT |
| `hub:open` | send | overlay | `[]` | `unknown` | openHub (send) | overlay → main: toggle the hub popover beside the dock (the dock chevron); the popover is a separate never-focusable window |
| `hub:open-settings` | send | hub | `[]` | `unknown` | openHubSettings (send) | hub → main: open Settings → Hub |
| `hub:result` | event | overlay, hub | `[]` | `unknown` | onHubResult (on) | main → overlay/hub: a transient hub result (`{ id, kind, title, text, retryable }`) for the popover and the dock text preview |
| `hub:run` | invoke | hub | `[string]` | `unknown` | runHubAction (invoke) | run one curated hub action (translate/speak/dictate/live-toggle/open-assistant/hide-hub or a fixed speech/live control) in main; results are pushed as `hub:result`, never provider calls from the renderer |
| `hub:run-quick` | send | overlay | `[string]` | `unknown` | runQuickHubAction (send) | overlay dock → main: run a configured dock quick action or live toggle through the same curated service (no provider access in the overlay) |
| `hub:selection` | event | overlay | `[]` | `unknown` | onHubSelection (on) | main → overlay: `{ available }` for the current selection/clipboard target |
| `hud:draft` | event | overlay | `[]` | `unknown` | onHudDraft (on) | main → HUD: the draft summary changed (capture taken/consumed) |
| `hud:draft-clear` | invoke | overlay | `[]` | `unknown` | clearHudDraft (invoke) | HUD draft → discard the waiting capture (the attached image is dropped, nothing is sent) |
| `hud:draft-image` | invoke | overlay, hub | `[]` | `unknown` | getHudDraftImage (invoke) | hub popover / HUD → main: the waiting HUD capture itself (`{ dataUrl, meta }` or `null`), so a surface can show it or attach it without consuming it; peek only — `hud:take-draft` consumes |
| `hud:draft-speak` | invoke | overlay | `[]` | `unknown` | speakHudDraft (invoke) | HUD draft → OCR the waiting capture and speak the text through the speech bus (source `selection`), returning `{ ok, error? }` |
| `hud:draft-state` | invoke | overlay | `[]` | `unknown` | getHudDraft (invoke) | HUD → main: the capture waiting in the HUD draft (`{ count, hasImage, label }`), so the knob can say an attachment is attached without opening the launcher |
| `hud:draft-translate` | invoke | overlay | `[]` | `unknown` | translateHudDraft (invoke) | HUD draft → OCR the waiting capture, translate the text (translation service, the configured target) and post the result to the hub result area; returns `{ ok, text?, error? }` |
| `hud:edge-preview` | event | overlay | `[]` | `unknown` | onHudEdgePreview (on) | main → overlay: the target edge during a cross-edge drag (`{ side: left|right|top|bottom|null }`); the face previews that edge while the fixed window envelope moves |
| `hud:open-draft` | invoke | overlay, hub | `[object?]` | `unknown` | openHudDraft (invoke) | HUD → launcher hand-off: attach the waiting capture **and** carry the dictated/reply text into the composer (append), so the image and what was said about it arrive together |
| `hud:start-dictation` | event | overlay | `[]` | `unknown` | onStartHudDictation (on) | main → overlay: start dictation inside the HUD (the curated Dictate action while the HUD is up); the overlay owns its recorder, send/cancel controls and reply, so the launcher never opens |
| `hud:take-draft` | invoke | overlay | `[]` | `unknown` | takeHudDraft (invoke) | HUD → main: consume the draft capture for the question being asked (dictation includes it as an attachment; `null` when nothing is waiting) |
| `hud:view-draft` | invoke | overlay | `[]` | `unknown` | viewHudDraft (invoke) | HUD text area → show the waiting capture full-size in the image viewer (view + read text; the draft stays in main, so the launcher hand-off remains a separate action) |

### live

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `live-host:ready` | send | live-host | `[]` | `unknown` | liveHostReady (send) | host → main: the hidden live host mounted and registered its listeners; main replays a pending start/speak instead of dropping it (mount-resync law, same as the overlay) |
| `live-host:speak` | event | live-host | `[]` | `unknown` | onLiveHostSpeak (on) | main → live host: synthesize and play the live reply `{ session, generation, text }`; the host applies the spoken-character cap and the long-reply notice |
| `live-host:start` | event | live-host | `[]` | `unknown` | onLiveHostStart (on) | main → live host: open the mic with `{ bargeInOnSpeakers, spokenMaxChars }`; the host reports `mic_ready` when listening |
| `live-host:stop` | event | live-host | `[]` | `unknown` | onLiveHostStop (on) | main → live host: close the mic and stop playback (session ended/suspended) |
| `live:caption` | event | overlay | `[]` | `unknown` | onLiveCaption (on) | main → overlay: bounded live reply caption `{ session, seq, text, final }` for the card (streamed deltas, then the final text); the overlay drops a foreign session, nothing is persisted |
| `live:downgrade` | send | live-host | `[]` | `unknown` | liveDowngrade (send) | live IPC channel. |
| `live:fail` | send | live-host | `[string]` | `unknown` | liveFail (send) | renderer → main: a typed terminal failure code (`mic_denied`, `mic_lost`, …); session → `error` |
| `live:get-state` | invoke | launcher, desktop, overlay, live-host, hub, transport | `[]` | `unknown` | getLiveState (invoke) | resync on mount/reload: the authoritative `LiveSnapshot` (`state`, derived `capture`, `downgraded`, `turns`, `session`); the overlay pulls it too so the HUD presence surface can mirror a live session (read-only — live controls stay launcher/desktop only) |
| `live:interrupt` | send | launcher, desktop | `[]` | `unknown` | liveInterrupt (send) | renderer → main: user-initiated stop of the current reply (button/Escape) |
| `live:level` | send | live-host | `[number]` | `unknown` | liveLevel (send) | live host → main: normalized mic RMS while the capture is open, for the HUD level animation |
| `live:mic-level` | event | overlay | `[]` | `unknown` | onLiveMicLevel (on) | main → overlay: the live host's normalized mic level (0–1); the dock border and live meter follow it |
| `live:mic-ready` | send | live-host | `[]` | `unknown` | liveMicReady (send) | renderer → main: the mic is open (`arming → listening`) |
| `live:phrase-committed` | send | live-host | `[string]` | `unknown` | livePhraseCommitted (send) | renderer → main: a VAD-committed phrase transcript; main runs the fail-closed utterance gate, then starts a turn or keeps listening |
| `live:playback-ended` | send | live-host | `[]` | `unknown` | livePlaybackEnded (send) | live IPC channel. |
| `live:playback-started` | send | live-host | `[]` | `unknown` | livePlaybackStarted (send) | live IPC channel. |
| `live:set-duplex` | send | launcher, desktop | `[boolean]` | `unknown` | liveSetFullDuplex (send) | live IPC channel. |
| `live:speech-detected` | send | live-host | `[object]` | `unknown` | liveSpeechDetected (send) | renderer → main: a barge-in candidate (`{ transcript, currentSentence }`); main runs the deterministic ladder + `live-intent` and emits `duck`/`intent` |
| `live:start` | invoke | launcher, desktop | `[string]` | `unknown` | startLive (invoke) | start (or resume) the live session for a conversation id; idempotent — returns the current `LiveSnapshot`; main stops the speech bus first (reverse arbitration: live owns speaking while it is active) |
| `live:stop` | invoke | launcher, desktop | `[]` | `unknown` | stopLive (invoke) | stop the live session (reason `user`); returns the final snapshot |
| `live:warning` | send | live-host | `[string]` | `unknown` | liveWarning (send) | live IPC channel. |

### memory

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `memory:consolidate` | invoke | settings | `[]` | `unknown` | consolidateMemories (invoke) | on-demand smart-merge pass over gray-zone near-duplicates; `plumbing`-task arbitration, ≤ 20 pairs per run with a 60 s cooldown; merges record provenance so manager undo restores both sides; returns `{ checked, merged, kept, skipped }` |
| `memory:delete` | invoke | settings | `[string]` | `unknown` | deleteMemory (invoke) | forget by id; returns whether a row was removed |
| `memory:list` | invoke | settings | `[number?, number?]` | `unknown` | listMemories (invoke) | stored memories (`MemoryView[]`), most recent first, capped |
| `memory:restore` | invoke | settings | `[object]` | `unknown` | restoreMemory (invoke) | re-create a deleted memory (undo path) through the normal save/dedupe rules |
| `memory:search` | invoke | settings | `[string, number?]` | `unknown` | searchMemories (invoke) | full-text search over memory contents (FTS5, bm25-ranked with exact-match boost; LIKE fallback) |

### messages

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `db:messages:clear-by-conversation` | invoke | all | `[string]` | `unknown` | clearMessagesByConversation (invoke) | messages IPC channel. |
| `db:messages:create` | invoke | all | `[unknown]` | `unknown` | createMessage (invoke) | messages IPC channel. |
| `db:messages:delete` | invoke | all | `[string]` | `unknown` | deleteMessage (invoke) | messages IPC channel. |
| `db:messages:get-by-conversation` | invoke | all | `[string]` | `unknown` | getMessagesByConversation (invoke) | messages IPC channel. |
| `db:messages:search` | invoke | desktop | `[string, string?]` | `unknown` | searchMessagesByContent (invoke) | message content search over the local FTS5 index (`{ id, conversationId, conversationTitle, role, snippet, createdAt }[]`, rank order, cap 50); falls back to a local substring scan when FTS is unavailable; optional conversationId scopes it |
| `db:messages:update` | invoke | all | `[string, string]` | `unknown` | updateMessage (invoke) | messages IPC channel. |
| `messages:edit` | invoke | all | `[unknown]` | `unknown` | editMessage (invoke) | family branching edit intent: creates a new USER sibling under the edited message's parent, flips that level's pointer, records `metadata.branchedFrom`, and starts a fresh turn on the new branch; returns `{ conversationId, messages, tempMessageId, queued }` with the re-walked decorated active path. The old subtree stays switchable |
| `messages:regenerate` | invoke | all | `[unknown]` | `unknown` | regenerateMessage (invoke) | re-rolls the assistant reply under a USER message: activates the path to that user row when off-path, starts a turn whose new assistant row is a sibling under it, and records `metadata.branchedFrom` (the replaced reply, or the user anchor when none); returns the same mutation envelope |
| `messages:select` | invoke | all | `[string]` | `unknown` | selectMessage (invoke) | level-flip exactly ONE pointer (parent `activeChildId`, or `activeRootId` for a root variant), then returns `{ conversationId, messages }` with the re-walked decorated active path |

### miniapps

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `miniapps:abort-proposal` | invoke | all | `[string]` | `unknown` | abortMiniAppProposal (invoke) | the arming kill switch: not-yet-moved items return to `ask`; already-moved items stay restorable |
| `miniapps:arm-run` | invoke | all | `[string]` | `unknown` | armMiniAppRun (invoke) | HITL Class-B arming: re-runs the fail-closed gate (candidate ∧ confidence ≥ the pack threshold ∧ not sensitive) over the run's items and creates a `MiniAppProposal` (pending) — no side effects yet; grouped payload with per-item evidence |
| `miniapps:command-execute` | invoke | all | `[string, string, string[]?]` | `unknown` | executeMiniAppCommand (invoke) | Tier-2 contribution dispatch: `(packId, commandId, argv?)` runs ONE sandboxed invoke of the command id the pack's `contributions.commands` declares — validated main-side (runnable + sandboxed + declared), the result crosses as data (JSON), pack code never reaches the renderer; palette entries for sandboxed commands ride `miniapp:cmd:<packId>:<commandId>` through the same bridge |
| `miniapps:docs-page` | invoke | all | `[string, string]` | `unknown` | getMiniAppDocPage (invoke) | miniapps IPC channel. |
| `miniapps:docs-tree` | invoke | all | `[string]` | `unknown` | getMiniAppDocs (invoke) | miniapps IPC channel. |
| `miniapps:draft-rules` | invoke | all | `[string, string]` | `unknown` | draftMiniAppRules (invoke) | natural-language rule drafting: `(packId, intent ≤ 500 chars)` → candidate globs from one plumbing-task model call — toggle-gated by the pack's `ruleDrafting` config, zod-validated, PROPOSALS ONLY: the renderer verifies them through the simulator/impact preview and nothing persists until the user accepts through the normal save path |
| `miniapps:empty-quarantine` | invoke | settings | `[string]` | `unknown` | emptyMiniAppQuarantine (invoke) | the user-armed purge — the ONLY permanent deletion the app offers (retention prunes stale quarantine copies on boot, 30 days) |
| `miniapps:exclude-item` | invoke | all | `[string, string]` | `unknown` | excludeMiniAppItem (invoke) | mark an item excluded (feedback `keep`/`exclude`) — same persistence semantics |
| `miniapps:feedback-clear` | invoke | all | `[string, string?]` | `unknown` | clearMiniAppFeedback (invoke) | miniapps IPC channel. |
| `miniapps:feedback-list` | invoke | all | `[string]` | `unknown` | listMiniAppFeedback (invoke) | miniapps IPC channel. |
| `miniapps:get-state` | invoke | all | `[]` | `unknown` | getMiniApps (invoke) | mini-app pack list: `MiniAppsState` — per-pack view (id/version/kind, i18n-resolved title, capabilities, enabled, self-disable reason, origin, flattened config fields + stored values) + the master switch; validation is the ONE shared validator (`src/shared/app-pack/`), never re-implemented in main |
| `miniapps:host-profile` | invoke | all | `[]` | `unknown` | getMiniAppHostProfile (invoke) | the author-visible host profile (charter-derived kinds/tiers/honors/surfaces, entry extensions, T2 isolation grade) |
| `miniapps:import` | invoke | settings | `[string, string?]` | `unknown` | importMiniApp (invoke) | import a pack manifest from its file **content** (renderer reads it via `fs:open-file`); validates → digest → install with origin; rejects invalid content (path-precise issues) and re-imports that don't raise the version |
| `miniapps:learn-rules` | invoke | all | `[string]` | `unknown` | learnMiniAppRules (invoke) | rule learning from stored overrides: deterministic pattern inference first (common name suffixes / shared directory prefixes among the user's keep overrides); one plumbing-task model call only when that pass is ambiguous — toggle-gated by `learnRules`, user-initiated from the overrides manager, never automatic |
| `miniapps:live-card` | invoke | all | `[string]` | `unknown` | getMiniAppLiveCard (invoke) | the host-resolved live-card spec for a pack: `liveCard` manifest nodes or the SDK `DEFAULT_LIVE_CARD`, plus `live.<id>` i18n labels — the transcript's `MiniAppRunCard` renders from this (cached per pack) + the `miniapps:run-event` overlay; null for unknown/non-assessment packs |
| `miniapps:open-item` | invoke | all | `[string, string]` | `unknown` | openMiniAppItem (invoke) | miniapps IPC channel. |
| `miniapps:override-item` | invoke | all | `[string, string, literal | literal | literal]` | `unknown` | overrideMiniAppItem (invoke) | review-queue verdict override `(runId, relPath, keep/ask/candidate)` — persists a `MiniAppFeedback` row AND rewrites the run item; later runs of the same pack+root apply it over rules and the model |
| `miniapps:override-items` | invoke | all | `[string, string[], literal | literal | literal, literal | literal?]` | `unknown` | overrideMiniAppItems (invoke) | batch verdict override: `(runId, relPaths ≤ 500, keep/ask/candidate, source?)` — main loops the single-item logic (feedback row + item rewrite + tree delta) fail-soft per item and returns the per-item status; source defaults to `override` (`exclude` pins the established keep/exclude semantics) |
| `miniapps:override-prefix` | invoke | all | `[string, string, literal | literal | literal, literal | literal, number]` | `unknown` | overrideMiniAppPrefix (invoke) | directory-scoped decisions: `(runId, prefix, verdict, source, maxItems ≤ 2000)` — main-side bounded loop applying the single-item override logic to every item under the prefix; returns `{ applied, remaining }` so large subtrees continue honestly; null for an unknown run |
| `miniapps:pick-root` | invoke | launcher, desktop, settings, pack | `[]` | `unknown` | pickMiniAppRoot (invoke) | OS folder picker for a run root (directories only) — the raw pick; `run-start` re-validates against the root rules |
| `miniapps:proposal-event` | event | all | `[]` | `unknown` | onMiniAppProposalEvent (on) | miniapps IPC channel. |
| `miniapps:quarantine-list` | invoke | all | `[string]` | `unknown` | listMiniAppQuarantine (invoke) | miniapps IPC channel. |
| `miniapps:quarantine-status` | invoke | all | `[string?]` | `unknown` | miniAppQuarantineStatus (invoke) | miniapps IPC channel. |
| `miniapps:remove` | invoke | settings | `[string]` | `unknown` | removeMiniApp (invoke) | remove an installed pack by id (runs/reports — once they exist — stay in history) |
| `miniapps:resolve-proposal` | invoke | all | `[string, boolean]` | `unknown` | resolveMiniAppProposal (invoke) | user resolution of the pending proposal (approve/reject); IDEMPOTENT (second responder = no-op). Approval executes revalidate-and-move: each item's fingerprint is re-computed from the live file in the same main-side operation that moves it — changed items drop back to `ask`; the batch is sequential + fail-soft (an io failure stops it, earlier moves stay restorable, the rest skip to `ask`); a batch manifest lands beside the quarantined files |
| `miniapps:restore-batch` | invoke | all | `[string]` | `unknown` | restoreMiniAppBatch (invoke) | miniapps IPC channel. |
| `miniapps:restore-bundled` | invoke | settings | `[]` | `unknown` | restoreBundledMiniApps (invoke) | restores removed bundled packs (clears the `removedBundled` tombstones and reinstalls) — removal of a pre-installed pack is sticky across boots by design |
| `miniapps:restore-item` | invoke | all | `[string, string]` | `unknown` | restoreMiniAppItem (invoke) | miniapps IPC channel. |
| `miniapps:restore-quarantine-record` | invoke | all | `[string]` | `unknown` | restoreMiniAppQuarantineRecord (invoke) | restore one quarantined item by record id (works even after its run row was retention-pruned) |
| `miniapps:reveal-item` | invoke | all | `[string, string]` | `unknown` | revealMiniAppItem (invoke) | miniapps IPC channel. |
| `miniapps:rule-impact` | invoke | all | `[string, object]` | `unknown` | ruleImpactPreview (invoke) | rule-impact preview: `(packId, draft { keep, review, junk })` replays the DRAFT rule lists over the latest run's stored items with the shared policy core — per list, how many stored verdicts would flip + up to 10 sample paths per direction; overridden and host-sensitive items never flip, items without stored age metadata count as unverifiable for `:days` entries; null when the pack has no runs |
| `miniapps:run-cancel` | invoke | all | `[string]` | `unknown` | cancelMiniAppRun (invoke) | miniapps IPC channel. |
| `miniapps:run-diff` | invoke | all | `[string]` | `unknown` | diffMiniAppRun (invoke) | "changed since last run" for the run's pack+root: new/removed/changed/verdict-flip entries vs the most recent earlier run |
| `miniapps:run-digest` | invoke | all | `[string]` | `unknown` | getMiniAppRunDigest (invoke) | the AI-generated run digest — one bounded plumbing-task call after a done run (aggregates + ≤ 50 sample paths, never content), descriptive-only, zod-validated, toggle-gated by the pack's `runDigest` config; null when none was produced |
| `miniapps:run-directory` | invoke | all | `[string, string, number, literal | literal | literal?]` | `unknown` | getMiniAppRunDirectory (invoke) | items under one directory prefix, paged: 200 per page in stable relPath order with the report view's row shape, optional verdict filter, honest pageCount/totalMatching so page walks never duplicate or drop rows; null for an unknown run |
| `miniapps:run-event` | event | all | `[]` | `unknown` | onMiniAppRunEvent (on) | miniapps IPC channel. |
| `miniapps:run-export` | invoke | all | `[string, string]` | `unknown` | exportMiniAppRun (invoke) | export a run as markdown/JSON/CSV (text + suggested filename; the renderer saves via the standard save dialog) |
| `miniapps:run-report` | invoke | all | `[string]` | `unknown` | miniAppRunReport (invoke) | the full report view (run row + per-item verdicts with evidence) by run id |
| `miniapps:run-resume` | invoke | all | `[string]` | `unknown` | resumeMiniAppRun (invoke) | miniapps IPC channel. |
| `miniapps:run-start` | invoke | launcher, desktop, settings, pack | `[string, string, object?]` | `unknown` | startMiniAppRun (invoke) | start a main-owned assessment run `(packId, rootPath, { maxModelCalls? })`: creates a dedicated conversation (schedules precedent), validates the root + engine, returns `{ runId }` or a typed error string; progress streams over `miniapps:run-event` |
| `miniapps:run-stats` | invoke | all | `[number | null]` | `unknown` | getMiniAppRunStats (invoke) | per-pack run aggregates for the Usage dashboard: runs, items scanned, model calls, token sums, cache-hit ratio, paused/canceled/failed counts, last run — windowed 7/30/all (same convention as the tool stats); read-only over retained run rows, reduced main-side |
| `miniapps:run-tree` | invoke | all | `[string]` | `unknown` | getMiniAppRunTree (invoke) | the run's directory index: one main-side reduce over the FULL item set (not the capped report view), cached per run and delta-adjusted on overrides — per directory, direct + total file counts by verdict and size sums aggregated bottom-up; size buckets are null where any contributing item predates stored metadata (honest '—' rather than a wrong number); null for an unknown run |
| `miniapps:runs-list` | invoke | all | `[string?]` | `unknown` | listMiniAppRuns (invoke) | recent runs (per pack or all, newest first, capped): status, totals, estimate/actual calls, token usage, conversation link |
| `miniapps:save-config` | invoke | settings | `[string, Record<string, unknown>]` | `unknown` | saveMiniAppConfig (invoke) | persist per-pack config values, validated against the pack's declared config schema subset (defaults fill unset fields) |
| `miniapps:set-enabled` | invoke | settings | `[string | null, boolean]` | `unknown` | setMiniAppEnabled (invoke) | master switch (`id: null`) or per-pack enable; re-enabling a validation-disabled pack is rejected with the surfaced reason |
| `miniapps:source-add` | invoke | settings | `[string | object, Record<string, string>?]` | `unknown` | addMiniAppSource (invoke) | validate a source descriptor against the VENDORED `extension-sources.schema.json` (https-only root, or the structurally distinct local variant: absolute path, no `..` segments) and persist it — no fetch happens here (a failed fetch is a status, never a failed add); optional slot→value map lands in the keyring (`ext-source:<slot>`), slot REFERENCES ride the descriptor, never values |
| `miniapps:source-apply-update` | invoke | settings | `[string, string, nullable]` | `unknown` | applyMiniAppExtensionUpdate (invoke) | the ONLY apply path: `(sourceId, extensionId, consent: ConsentEcho \/ null)` — null is refused whenever the canonical manifest differs (version, i18n labels, report/liveCard nodes, data, provenance, capabilities, configSchema) or the tier is T2; a re-consent echo is verified against the re-derived content exactly like an install; a byte-identical-manifest content change (the ONLY auto-apply window; desktop imports only T0 data packs — there is NO code auto-apply path at all) applies with null and no dialog; every consented apply appends a `reconsent` consent record |
| `miniapps:source-install` | invoke | settings | `[string, string, object]` | `unknown` | installMiniAppExtension (invoke) | consent-verified install `(sourceId, extensionId, consent: ConsentEcho)` — the echo restates the digest + capabilities the consent surface DISPLAYED; main re-derives both from the refetched content at land time and refuses on mismatch (a renderer-asserted boolean is not consent), re-fetches and refuses when the content no longer matches the digest the consent was shown for, projects the family envelope onto the pack manifest (unhonored capability/kind ⇒ typed rejection, never half-install), lands content-addressed under `<userData>/mini-apps/<id>/<digest>/` and installs DISABLED (the desktop default-off host policy); local file-path sources are gated off in packaged (production) boots AND confined to allowlisted roots (`DA_EXTENSION_LOCAL_SOURCE_ROOTS`, resolved paths — symlinks and traversal cannot escape), both fail-closed at add/sync/install/apply (the vendored sources schema's MUST clause) |
| `miniapps:source-remove` | invoke | settings | `[string]` | `unknown` | removeMiniAppSource (invoke) | remove a source: its installs PARK (disabled + flagged, data + consent records intact, tombstone-able) — nothing is deleted; removal of bundled-pack tombstones is untouched |
| `miniapps:source-restore` | invoke | settings | `[string]` | `unknown` | restoreMiniAppExtension (invoke) | unpark an imported extension (source-removal parking) — stays disabled; enabling is the user's next explicit act |
| `miniapps:source-sync` | invoke | settings | `[string]` | `unknown` | syncMiniAppSource (invoke) | resolve → shallow fetch → manifest discovery (root + one level) → envelope schema validation (vendored `extension-manifest.schema.json` through the draft-2020-12 interpreter) → host-profile mapping/compat → per-candidate digest; a failed fetch marks the source `failing` and leaves every pin untouched; runs the update check for its installs (ref move + digest change + manifest diff) |
| `miniapps:sources-list` | invoke | settings, launcher, desktop | `[]` | `unknown` | getMiniAppSources (invoke) | the extension-sources state: sources with their validated candidates (each carrying the consent payload — capabilities, tier, provenance verbatim, digest, the charter T0 disclosure verbatim) and the imported-install sidecars (pin, consent history, park state, update state) |
| `miniapps:window-open` | invoke | settings, launcher, desktop | `[string, string]` | `unknown` | openMiniAppWindow (invoke) | `ui:window` host surface: open the constrained host-owned BrowserWindow rendering the run report for `(packId, runId)`; user-initiated by default (no `ui:window` requirement — viewing stored run data is host behavior) while pack-initiated opens keep the capability gate; validated main-side (master switch + unknown pack/run + run⇔pack match), per-pack cap 1 — a second open RE-TARGETS the live window to the requested run (audit row swapped with `retarget`), every open/close audited as a `MiniAppWindow` row; closed automatically on pack disable, removal, kill switch and app shutdown |

### notifications

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `notifications:changed` | event | all | `[]` | `unknown` | onNotificationsChanged (on) | main→renderer push after any create/dedupe/read/clear: `{ reason, record }` — the inbox re-lists and the launcher renders a severity-matched notice |
| `notifications:clear` | invoke | settings | `[]` | `unknown` | clearNotifications (invoke) | delete the whole inbox history; returns the removed count; broadcasts `notifications:changed` and clears the tray badge |
| `notifications:click` | invoke | settings | `[string]` | `unknown` | clickNotification (invoke) | the ONE click router: routes a record's closed `clickAction` (`open-conversation`/`open-settings`/`open-pack-report`/`open-path`/`none`) through the existing rails (desktop window, settings deep-link, validated `system:open-path`) and marks the record read; the tray/toast click and the inbox row share it |
| `notifications:list` | invoke | settings | `[number?]` | `unknown` | listNotifications (invoke) | persisted notification records, newest first — the `Notification` rows reduced to `NotificationRecordView` (severity/kind/click-action/sourceRef/readAt); local-only content, never sent anywhere |
| `notifications:mark-all-read` | invoke | settings | `[]` | `unknown` | markAllNotificationsRead (invoke) | mark every unread record read; returns the count; broadcasts `notifications:changed` and clears the tray badge |
| `notifications:mark-read` | invoke | settings | `[string]` | `unknown` | markNotificationRead (invoke) | mark one record read (idempotent); returns whether a row flipped; broadcasts `notifications:changed` and refreshes the tray badge |

### onboarding

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `onboarding:complete` | invoke | launcher, desktop, settings | `[]` | `unknown` | completeOnboarding (invoke) | mark the first-run card done (persisted in config.onboarding) |
| `onboarding:open-settings` | invoke | settings | `[enum]` | `unknown` | openOnboardingPermissionSettings (invoke) | open the OS privacy pane for a permission (macOS/Windows; false on Linux) |
| `onboarding:request` | invoke | settings | `[enum]` | `unknown` | requestOnboardingPermission (invoke) | ask the OS for a permission (microphone via askForMediaAccess, accessibility prompt, screen capture prompt) and return the refreshed status |
| `onboarding:reset` | invoke | settings | `[]` | `unknown` | resetOnboarding (invoke) | show the first-run card again |
| `onboarding:status` | invoke | all | `[]` | `unknown` | getOnboardingStatus (invoke) | first-run status (`{ platform, hotkey, permissions, clipboardEnabled, providerConfigured, completed }`): hotkey, OS permission states, clipboard opt-in and provider setup; no file paths or secrets |

### personas

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `personaMedia:delete` | invoke | settings | `[object]` | `unknown` | deletePersonaMedia (invoke) | delete an unreferenced local persona media asset (referenced assets → typed `invalid_input` reason `asset_referenced`; blobs shared by duplicates survive while referenced) |
| `personaMedia:export-bundle` | invoke | settings | `[]` | `unknown` | exportPersonaMediaBundle (invoke) | export the local persona media store as a portable backup bundle (metadata + base64 blobs/thumbnails for every asset row); used by Settings → Export Config |
| `personaMedia:import-bundle` | invoke | settings | `[object]` | `unknown` | importPersonaMediaBundle (invoke) | restore a persona media backup bundle: validates each asset/thumbnail magic, canonical bytes, dimensions, kind caps and SHA-256 before writing files/rows; used by Settings → Import Config |
| `personaMedia:read` | invoke | settings | `[object]` | `unknown` | readPersonaMedia (invoke) | read an existing local persona media asset as a portable data URL (works even when uploads are disabled; unknown asset → typed `not_found`) |
| `personaMedia:upload` | invoke | settings | `[object]` | `unknown` | uploadPersonaMedia (invoke) | validate/re-encode a raw avatar or tag media upload (png/jpeg/webp data URL, raw ≤ 5 MiB, metadata stripped, avatar ≤ 512×512 ≤ 96 KiB, tag ≤ 128×128 ≤ 32 KiB, bounded thumbnail), store content-addressed local blobs and return `{ assetId, sha256, kind, width, height, bytes, contentType, thumbWidth, thumbHeight, thumbBytes, thumbContentType, url, thumbUrl }`; `personas.mediaUploadEnabled=false` → typed `disabled` |
| `personas:bootstrap` | invoke | launcher, desktop, settings | `[string?]` | `unknown` | getPersonaBootstrap (invoke) | one-round-trip persona view for a header: `{ enabled, personas[], defaultPersonaId, pinned, toolCatalog[], unavailableTools[] }`; `enabled:false` with empty rows when `personas.enabled` is off (no persona read) |
| `personas:create` | invoke | settings | `[object]` | `unknown` | createPersona (invoke) | create a local user persona (scope `user`, owner `local`) with optional source language (`defaultLocale`, canonical `en/el/es/de/fr/zh-Hans`) and locale metadata; zod checks shape only and `PersonaService` validates icon/accent against the contract vocabulary and canonicalizes bounded media (PNG/JPEG/WebP magic/MIME/dimension/pixel/decoded caps, metadata stripped, aggregate persona cap) and computes server-side locale provenance; duplicate names → typed `duplicate_name`, invalid icon/accent/source locale → `invalid_input`/`invalid_locale`, localized prompts → `prompt_unsupported`; tool rules may only narrow the current catalog |
| `personas:delete` | invoke | settings | `[string]` | `unknown` | deletePersona (invoke) | tombstone a user persona (`status='archived'`, `deletedAt` set); conversations keep the pin; built-in/imported → `read_only`; broadcasts `personas:deleted` to every window |
| `personas:deleted` | event | all | `[]` | `unknown` | onPersonaDeleted (on) | main → every window: a user persona was tombstoned (`{ personaId }`) so chat windows refresh their persona bootstrap and show the unavailable pre-send block |
| `personas:duplicate` | invoke | launcher, desktop, settings | `[string, object?]` | `unknown` | duplicatePersona (invoke) | copy a built-in/user persona (prompt, locales, rules); unavailable tools are dropped and named, `copyable=false` → typed `copyable_false`, duplicate name → `duplicate_name` |
| `personas:export-portable-media` | invoke | settings | `[string]` | `unknown` | exportPersonaPortableMedia (invoke) | resolve a persona's avatar/tag asset refs to portable data URLs for the persona-pack JSON export (`exportPortableMedia`); unknown persona → typed `not_found` |
| `personas:get` | invoke | settings | `[string]` | `unknown` | getPersona (invoke) | full persona detail (versions, locales, tool rules, skill defaults); unknown/deleted → typed `not_found`, flag off → typed `disabled` |
| `personas:list` | invoke | settings | `[]` | `unknown` | listPersonas (invoke) | built-in + user persona list rows (prompt text omitted), archived/tombstoned state included as a badge; empty when the flag is off |
| `personas:localize` | invoke | settings | `[object]` | `unknown` | localizePersonaLocale (invoke) | draft-only AI metadata localization: strict `{ sourceLocale, source:{name,description,languageNotes}, targetLocales[<=5] }` → `{ ok, localizations:[{ locale, name, description, languageNotes, source:'machine' }] }` or a typed `localize_*` error; requires `personas.localizeEnabled` and an assigned `persona_localize` model; sends only the three metadata fields through the audited gateway, validates strict JSON with ≤1 repair, and never writes persona/locale/version state or exposes provider/model details to the renderer |
| `personas:review-locale` | invoke | settings | `[string, object]` | `unknown` | reviewPersonaLocale (invoke) | audited review of a current-version locale row: pins the review to the exact `contentHash`, sets server-controlled `reviewedBy`/`reviewedAt` and emits a bounded `[personas]` review event; clients cannot write reviewed fields on create/update |
| `personas:set-conversation` | invoke | launcher, desktop | `[string, object]` | `unknown` | setConversationPersonaId (invoke) | switch the conversation pin (a conversation write; the next turn applies it): `{ ok, pin }` or typed `persona_unavailable` / `approval_pending` / `not_found`; the in-flight turn keeps its frozen snapshot |
| `personas:set-default` | invoke | launcher, desktop, settings | `[object]` | `unknown` | setPersonaDefault (invoke) | set the owner default (user row, including a built-in selection); returns the effective `defaultPersonaId` |
| `personas:update` | invoke | settings | `[string, object]` | `unknown` | updatePersona (invoke) | save a new immutable persona version including source language (`defaultLocale`) and canonical locale metadata (empty rows clear a variant); built-in and imported rows → typed `read_only`, duplicate name → `duplicate_name`, invalid icon/accent → `invalid_input`, invalid/duplicate locale → `invalid_locale`/`duplicate_locale`, unavailable tool key → `tool_unavailable`; media is revalidated/canonicalized and locale provenance is server-computed (unchanged rows preserve source/review fields; changing content/source clears review; forged reviewed fields rejected) |

### providers

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `provider:add` | invoke | settings | `[object]` | `unknown` | addProvider (invoke) | providers IPC channel. |
| `provider:delete` | invoke | settings | `[string]` | `unknown` | deleteProvider (invoke) | providers IPC channel. |
| `provider:set-default` | invoke | settings | `[string]` | `unknown` | setDefaultProvider (invoke) | providers IPC channel. |
| `provider:set-default-model` | invoke | settings | `[string, string, string?]` | `unknown` | setDefaultModel (invoke) | `(providerId, modelId, task?)` → upsert the model onto that provider (`customModels`), bind `taskAssignments[task ?? 'chat']` (`task` ∈ chat/vision/stt; vision and stt bindings require the matching capability) as the provider-qualified `provider-model:[…]` selection (decision slots stay bare), set `defaultProviderId`; cross-provider ids rejected |
| `provider:setup-preset` | invoke | settings | `[string, string, string?, object?]` | `unknown` | setupProviderFromPreset (invoke) | one-click BYOK setup: `(presetKey, apiKey, name?, options?)` — `name` (optional, ≤80 chars) applies to newly created rows only; adopted rows keep their name; an empty `apiKey` resolves the existing row's stored keyring key (on-demand re-setup); `options` (`SetupPresetOptions`: `curatedIds`/`bindChat`/`bindVision`/`bindStt`/`bindEmbeddings`/`bindDecision`) rides the editable review modal — omitted = preset defaults. Fetch-first: the catalog is fetched with the key under an `AbortController` (provider timeout); failure classifies via `classifyProviderError` (`src/shared/ai/providerErrors.ts`) and persists nothing. Success **appends** the curated catalog into `availableModels` (`curatedModels` allowlist matched against exact ids and dated-snapshot suffixes; full-catalog fallback + `curatedMissed` flag on preset-list drift; inferred caps persisted, existing rows healed), gap-fills the empty `taskAssignments` slots — CHAT/VISION from the preferred or first curated match, STT from the preset's `sttModel` (openai: `whisper-1`) — and adopts existing rows idempotently via `presetKey` (manual rows with the same `type + apiBase` are adopted, earliest first). Broadcasts `config-updated` on success |
| `provider:update` | invoke | settings | `[object]` | `unknown` | updateProvider (invoke) | providers IPC channel. |

### schedules

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `schedules:create` | invoke | settings | `[object]` | `unknown` | createSchedule (invoke) | schedules IPC channel. |
| `schedules:delete` | invoke | settings | `[string]` | `unknown` | deleteSchedule (invoke) | schedules IPC channel. |
| `schedules:list` | invoke | settings | `[]` | `unknown` | listSchedules (invoke) | schedules IPC channel. |
| `schedules:run-now` | invoke | settings | `[string]` | `unknown` | runScheduleNow (invoke) | schedules IPC channel. |
| `schedules:update` | invoke | settings | `[string, object]` | `unknown` | updateSchedule (invoke) | schedules IPC channel. |

### search

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `search:delete-provider` | invoke | settings | `[string]` | `unknown` | deleteSearchProvider (invoke) | remove an instance and its stored key |
| `search:get-providers` | invoke | settings | `[]` | `unknown` | getSearchProviders (invoke) | ordered web-search provider instances (masked: `hasKey` + `keyHint` only, never key material) |
| `search:move-provider` | invoke | settings | `[string, literal | literal]` | `unknown` | moveSearchProvider (invoke) | reorder instances (`up`/`down`); array order is failover priority |
| `search:save-provider` | invoke | settings | `[object]` | `unknown` | saveSearchProvider (invoke) | create/update an instance; `key` is stripped into the keyring on receipt (`''` clears it) |
| `search:set-provider-enabled` | invoke | settings | `[string, boolean]` | `unknown` | setSearchProviderEnabled (invoke) | enable/disable an instance without deleting it |
| `search:test-provider` | invoke | settings | `[string]` | `unknown` | testSearchProvider (invoke) | run a 1-result query through the instance; returns latency + result count or error |

### setup

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `setup:complete` | invoke | desktop, settings | `[object?]` | `unknown` | completeSetupWizard (invoke) | apply the staged setup patch once through main-validated config save and mark `config.onboarding.setupWizard.completedAt` (versioned); main preserves unrelated onboarding state and broadcasts config |
| `setup:dismiss` | invoke | desktop, settings | `[]` | `unknown` | dismissSetupWizard (invoke) | record `setupWizard.dismissedAt` for the current wizard version so first-run auto-open does not nag while CTAs stay visible |
| `setup:request-open` | invoke | all | `[enum?]` | `unknown` | requestSetupWizard (invoke) | open the desktop window and launch the setup guide at an optional step (`welcome | provider | models | voice | safety | extras | review`); used by launcher CTAs and tray |

### speech

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `speech:cache-clear` | invoke | settings | `[]` | `unknown` | clearSpeechCache (invoke) | deletes every cached speech chunk and the utterance index; playback is unaffected — the speech bus always falls back to ephemeral in-memory audio |
| `speech:cache-stats` | invoke | settings | `[]` | `unknown` | getSpeechCacheStats (invoke) | content-addressed speech-cache usage for Settings → Voice: `{ enabled, available, utterances, bytes }` — `available: false` means persistence is off for this session (read-only userData, full disk), which Settings must show as "unavailable", never as 0 items |
| `speech:control` | invoke | launcher, desktop, settings, overlay, transport | `[enum]` | `unknown` | controlSpeech (invoke) | pause/resume/stop/dismiss — one owner (the HUD, SpeechBar, tray and hotkeys all project the same `speech:state`); pause during synthesis latches, stop cancels the in-flight provider op in main and clears the queue |
| `speech:current-chunk` | invoke | overlay | `[]` | `unknown` | getSpeechChunk (invoke) | the chunk a recreated overlay must resume: `{ utteranceId, chunkIndex, url }` or `null` (crash recovery — the cache file survives, so playback resumes at the current chunk instead of skipping) |
| `speech:history` | invoke | launcher, desktop, settings | `[]` | `unknown` | getSpeechHistory (invoke) | session-only ring of the last 20 utterances (source, collapsed preview, time, chunk count, cached count, synthesis-call count) — no plaintext is persisted or sent over IPC |
| `speech:hud-busy` | send | overlay | `[boolean]` | `unknown` | setHudBusy (send) | overlay → main: the HUD owns an active dictation or HUD-initiated turn, so visibility keeps the surface up instead of fading it |
| `speech:hud-drag-cancel` | send | overlay | `[]` | `unknown` | cancelSpeechHudDrag (send) | overlay → main: Escape during a drag restores the original bounds/side without persisting |
| `speech:hud-drag-end` | send | overlay | `[]` | `unknown` | endSpeechHudDrag (send) | overlay → main: the drop — the bar snaps to the nearest corner, the knob snaps to a landmark ratio and the dot keeps its free fraction; the result persists through the normal config write path |
| `speech:hud-drag-move` | send | overlay | `[number, number]` | `unknown` | moveSpeechHudDrag (send) | overlay → main: the absolute screen point; the knob follows its edge, card/dot move inside the work area, and the text dock may preview another edge |
| `speech:hud-drag-start` | send | overlay | `[number, number]` | `unknown` | beginSpeechHudDrag (send) | overlay → main: the pointer grabbed the HUD — the absolute screen point plus the current bounds seed the drag and cross-edge intent |
| `speech:hud-hit-regions` | send | overlay | `[object[]]` | `unknown` | setHudHitRegions (send) | overlay → main: the visible/interactive HUD rectangles in window coordinates (face, controls, open dot strip) so the click-through poll lets every transparent glow/shadow pixel fall through to the window behind |
| `speech:hud-menu` | invoke | overlay | `[]` | `unknown` | openSpeechHudMenu (invoke) | overlay-only: the textless HUD's right-click menu (mini, dock tab, orb) — Open assistant, Speech settings…, HUD style and Keep on screen; the native menu is built in main so it can extend beyond the 28 px window |
| `speech:hud-open` | invoke | overlay | `[object?]` | `unknown` | openHudAssistant (invoke) | overlay-only: the HUD's home — shows and focuses the launcher, optionally expanded, on the HUD's own voice conversation, and carrying an unsent transcript into the composer, so the HUD hands control back to the chat instead of the tray |
| `speech:live-end` | invoke | overlay, transport | `[]` | `unknown` | endLiveSession (invoke) | overlay-only: end the live conversation (the tray's End live conversation) — the knob/mini square and the dot's click while live |
| `speech:live-interrupt` | invoke | overlay, transport | `[]` | `unknown` | interruptLiveReply (invoke) | overlay-only: interrupt the live reply that is playing or being prepared (the Stop-Speaking chord's live branch, without its end-the-session fallback) — the knob/mini body click. A no-op when nothing is being said, so a presence click never ends a listening session by accident |
| `speech:play` | event | overlay | `[]` | `unknown` | onSpeechPlay (on) | main → overlay: play this chunk (`{ utteranceId, chunkIndex, url }` — a `speech-cache://` hit or an ephemeral `data:` miss); the URL tier is invisible to every other surface |
| `speech:playback-fact` | send | overlay | `[object]` | `unknown` | reportSpeechFact (send) | overlay → main playback facts (`chunk_started` / `ended` / `error`); the reducer drops any fact whose utterance id is not the current one, so a late arrival after stop or recreate can never advance state |
| `speech:preview` | invoke | settings | `[object]` | `unknown` | previewSpeech (invoke) | Settings voice audition: speaks a short sample through the SAME speech bus with the DRAFT voice/speed, so nothing is saved just to listen; settings-only (no other window may mint a preview), refused during a live session, and excluded from the recent-speech ring |
| `speech:replay` | invoke | launcher, desktop, settings | `[number]` | `unknown` | replaySpeech (invoke) | replay a ring entry by utterance id: main re-speaks the RAM-held text as source `replay` through the normal chunk pipeline, so a cached utterance is served from disk with ZERO synthesis calls |
| `speech:snapshot` | invoke | launcher, desktop, settings, overlay, hub, transport | `[]` | `unknown` | getSpeechSnapshot (invoke) | resync on mount/reload/crash: the authoritative `SpeechSnapshot` (state, source, monotonic utterance id, chunk n/total + current chunk text, resume target, dismiss flag, last error flash) |
| `speech:speak` | invoke | launcher, desktop, settings, overlay | `[object]` | `unknown` | speakText (invoke) | hand speakable text to the ONE main-owned speech bus: source-weighted preemption (selection/clipboard/preview preempt reply/replay, never the reverse), depth-1 queue + inaudible replace, live-busy refusal, and a `dedupeKey` 2 s window so two mounted windows speaking one reply collapse into one utterance; returns `started | queued | replaced | duplicate | live_busy | ignored`. NOT `all`: pack-window and result-viewer renderers must never gain a speak-jacking primitive |
| `speech:state` | event | all | `[]` | `unknown` | onSpeechState (on) | main → every window (overlay included while hidden): the authoritative `SpeechSnapshot`, emitted on state transitions and chunk boundaries only |
| `speech:stop` | event | overlay | `[]` | `unknown` | onSpeechStop (on) | main → overlay: hard stop the current audio element (preemption, stop, suspend, quit) |

### system

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `clipboard:read-text` | invoke | all | `[]` | `unknown` | readFromClipboard (invoke) | system IPC channel. |
| `clipboard:write-text` | invoke | all | `[string]` | `unknown` | writeToClipboard (invoke) | system IPC channel. |
| `download-attachment` | invoke | all | `[object]` | `unknown` | downloadAttachment (invoke) | save an attachment data URL through the native save dialog |
| `fs:open-file` | invoke | all | `[object?]` | `unknown` | openFile (invoke) | system IPC channel. |
| `fs:save-file` | invoke | all | `[object]` | `unknown` | saveFile (invoke) | system IPC channel. |
| `notification:show` | invoke | all | `[string, string]` | `unknown` | showNotification (invoke) | OS notification |
| `process-pdf-attachment` | invoke | all | `[string]` | `unknown` | processPdfAttachment (invoke) | parse a PDF into content |
| `system:autostart-status` | invoke | all | `[]` | `unknown` | autostartStatus (invoke) | real per-OS login-item state — `{ supported, enabled }`; `supported` is false in dev builds (the settings toggle disables itself), `enabled` reads the OS truth (XDG file on Linux, login item on Windows/macOS) |
| `system:get-app-version` | invoke | all | `[]` | `unknown` | getAppVersion (invoke) | the running app version (`app.getVersion()`), shown in Settings → About |
| `system:get-platform` | invoke | all | `[]` | `unknown` | getPlatform (invoke) | the OS platform string (`process.platform`), used by Settings to label per-platform paths |
| `system:open-external` | invoke | launcher, desktop, settings | `[string]` | `unknown` | openExternal (invoke) | system IPC channel. |
| `system:open-logs` | invoke | settings | `[]` | `unknown` | openLogsFolder (invoke) | opens the main-process log folder (`<dataDir>/logs`) in the OS file manager; returns an error string or `null` |
| `system:open-path` | invoke | launcher, desktop, settings, result | `[string]` | `unknown` | openPath (invoke) | opens a file-artifact with its default application on explicit user click; main-side re-validates (exists, non-executable, files confined to granted roots — same rails as the `open_path` tool); returns an error string or `null` |
| `system:renderer-error` | invoke | all | `[object]` | `unknown` | reportRendererError (invoke) | renderer crash report: `window.onerror`/`unhandledrejection` and the per-window `ErrorBoundary` forward `{ message, stack?, source }` here; main logs through its logger (never silent), no user-facing prompt |
| `system:show-context-menu` | invoke | all | `[]` | `unknown` | showContextMenu (invoke) | native context menu (renderer-driven template) |
| `system:show-item-in-folder` | invoke | launcher, desktop, settings, result | `[string]` | `unknown` | showItemInFolder (invoke) | system IPC channel. |

### tools

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `tools:cancel-download` | invoke | all | `[string]` | `unknown` | cancelDownload (invoke) | aborts an in-flight `download_file` transfer by `downloadId` (from the trace step's `progress`); the tool removes the partial file and returns a cancelled result |
| `tools:get-catalog` | invoke | all | `[]` | `unknown` | getToolCatalog (invoke) | native tool catalog rows: name, description, risk, `category` (files/system/desktop/network/power), editableArgs, enabled, granted, source, `parameters` (flattened from the zod schema: type/required/description/enum/default) and the effective `verification` settings (`verificationCustom` = per-tool override decides). The catalog also carries enabled app tools (source `mcp`, `appName` set, `enabled` reflects connection state) — the Tools tab keeps native rows; the inspector groups by `appName` |
| `tools:get-result` | invoke | all | `[string]` | `unknown` | getToolResult (invoke) | on-demand fetch of a stored tool result (`ToolResultView / null`) by trace-step id — full text + data-URL images; backed by the durable `ToolResult` table + image files (`ToolResultService`), so results survive restarts until age-pruned |
| `tools:open-result-viewer` | invoke | all | `[string]` | `unknown` | openToolResultViewer (invoke) | opens (or reloads) the frameless result-viewer window for a stored call id; `false` when the result is unknown or pruned |
| `tools:pick-root` | invoke | settings, desktop | `[]` | `unknown` | pickGrantedRoot (invoke) | OS folder picker; grants a filesystem root for file tools (persisted in `config.tools.grantedRoots`) |
| `tools:remove-root` | invoke | settings, desktop | `[string]` | `unknown` | removeGrantedRoot (invoke) | revoke a granted root |
| `tools:revoke-tool-grant` | invoke | settings, desktop | `[string]` | `unknown` | revokeToolGrant (invoke) | revoke a persistent "always allow" grant |
| `tools:set-class-defaults` | invoke | settings, desktop | `[unknown]` | `unknown` | setToolClassDefaults (invoke) | class-level default verification (`readOnly`: `run`/`always_ask`, `stateChanging`: `standard`/`never`/`always_ask`) persisted in `config.tools.classDefaults`; built-in tools only — MCP tools are never affected |
| `tools:set-tool-enabled` | invoke | settings, desktop | `[string, boolean]` | `unknown` | setToolEnabled (invoke) | per-tool kill switch (persisted in `config.tools.disabledTools`) |
| `tools:set-tool-grant` | invoke | settings, desktop | `[string, boolean]` | `unknown` | setToolGrant (invoke) | set/clear the persistent "always allow" grant (Tools tab detail modal) |
| `tools:set-verification` | invoke | settings, desktop | `[string, unknown]` | `unknown` | setToolVerification (invoke) | per-tool verification override (`standard`/`always_ask`/`conditions`/`never` + rules; `null` or `standard` clears) persisted in `config.tools.toolSettings` |
| `tools:usage-stats` | invoke | all | `[unknown]` | `unknown` | getToolUsageStats (invoke) | read-only aggregation of the `tool_calls` audit over a 7/30-day or all-time window: per-tool counts, outcomes, approval-source ratios, average durations, recent failures |

### translation

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `translation:add-custom-language` | invoke | launcher, desktop, settings | `[string]` | `unknown` | addTranslationCustomLanguage (invoke) | append a typed language code to `translation.customLanguages` (the translate pad's custom-code path); main owns the read-modify-write and broadcasts the fresh config |
| `translation:delete-provider` | invoke | settings | `[string]` | `unknown` | deleteTranslationProvider (invoke) | remove an instance and its stored key |
| `translation:get-providers` | invoke | settings | `[]` | `unknown` | getTranslationProviders (invoke) | ordered translation service instances (masked: `hasKey` + `keyHint` only, never key material) |
| `translation:move-provider` | invoke | settings | `[string, literal | literal]` | `unknown` | moveTranslationProvider (invoke) | reorder instances (`up`/`down`); array order is failover priority |
| `translation:save-provider` | invoke | settings | `[object]` | `unknown` | saveTranslationProvider (invoke) | create/update an instance; `key` is stripped into the keyring on receipt (`''` clears it); LibreTranslate requires a server URL, DeepL a key |
| `translation:set-provider-enabled` | invoke | settings | `[string, boolean]` | `unknown` | setTranslationProviderEnabled (invoke) | enable/disable an instance without deleting it |
| `translation:test-provider` | invoke | settings | `[string]` | `unknown` | testTranslationProvider (invoke) | translate a tiny "hello" probe through the instance (target = `translation.defaultTarget` or `en`); returns latency + translation or error |
| `translation:translate` | invoke | all | `[object]` | `unknown` | translateText (invoke) | direct one-shot translation for the launcher translate pad — no turn, no persistence; `mode` overrides `translation.mode` for this call only; same `TranslateService` funnel (engines, failover, `AiCall` audit, typed errors) |

### updates

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `updates:apply` | invoke | settings | `[]` | `unknown` | applyUpdate (invoke) | explicit-consent apply: cross-checks the GitHub feed against the version API's offer (disagreement ⇒ nobody updates), then downloads; AppImage only today — deb/unsigned platforms and dev builds answer `{ ok: false, reason }` so the UI links out |
| `updates:check` | invoke | settings, launcher, desktop | `[]` | `unknown` | checkForUpdates (invoke) | force an immediate version-API check (10 s timeout, schema-validated against the vendored contract); channel rides config `updates.channel`; returns the refreshed state |
| `updates:install` | invoke | settings | `[]` | `unknown` | installUpdate (invoke) | second consent step after a completed download: quit and install the staged update (AppImage); no-op unless the download finished |
| `updates:open-release` | invoke | settings, launcher, desktop | `[]` | `unknown` | openReleasePage (invoke) | open the offered release's GitHub page via `shell.openExternal`; `{ success: false }` when nothing is offered |
| `updates:progress` | event | settings | `[]` | `unknown` | onUpdateProgress (on) | download progress push `{ percent }` while an apply is in flight |
| `updates:state` | event | all | `[]` | `unknown` | onUpdateState (on) | main→renderer push after any update-state change: the full `UpdateState` — launcher/desktop read it for the update indicator, Settings keeps its section live |
| `updates:status` | invoke | settings, launcher, desktop | `[]` | `unknown` | getUpdateStatus (invoke) | current update-check state `{ status, channel, currentVersion, release?, lastCheckedAt, nextCheckAt, error?, apply }` — check-only surface: nothing here installs anything; launcher/desktop read it for the update indicator |

### usage

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `usage:report` | invoke | settings | `[]` | `unknown` | getUsageReport (invoke) | this month's AI usage from `AiCall` (`{ today, month, byModel, recent }`): call counts, input/output tokens, the cost recorded at call time in micro-USD (`costMicros`), and the recent calls; later price edits never rewrite history, and calls recorded unpriced stay unpriced, never fabricated |
| `usage:turn` | invoke | launcher, desktop | `[string]` | `unknown` | getTurnReceipt (invoke) | per-turn receipt by assistant message id: model calls with tokens and recorded cost, tool calls with approval source, and the egress destinations correlated to that turn (hosts only). Only the caller's own message ids exist in practice; the query is local |

### viewer

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `viewer:applied` | event | launcher, desktop | `[]` | `unknown` | onViewerApplied (on) | main → chat window: an edit finished for the image it opened (`{ token, dataUrl, width, height }`), so the draft attachment can be replaced in place |
| `viewer:apply` | invoke | result | `[string, object]` | `unknown` | applyViewerEdit (invoke) | image viewer → main: the composited crop/redact. Refused for a read-only image (a sent message is history); on success the parked payload is replaced and `viewer:applied` reaches the window that opened it |
| `viewer:image` | invoke | result | `[string]` | `unknown` | getViewerImage (invoke) | image viewer → main: fetch the parked payload for its token (`{ dataUrl, title, editable }` or `null` after eviction) |
| `viewer:open` | invoke | launcher, desktop | `[object]` | `unknown` | openImageViewer (invoke) | open an image full-size in the image viewer window (the same window the tool-result viewer uses): the payload is parked under a token main-side, so drafts (which have no stored ToolResult row) render and survive a reload; `editable` marks a draft capture the viewer may crop/redact; refuses anything that is not a `data:image/…` URL |

### window

| Channel | Direction | Scope | Request | Response | Bridge | Summary |
|---|---|---|---|---|---|---|
| `desktop:capture-selection` | invoke | all | `[]` | `unknown` | captureSelection (invoke) | explicit user action only: passive read of the X11 PRIMARY selection (Electron `clipboard.selection`, then a constrained `wl-paste --primary --no-newline` fallback with a 300 ms timeout when it exists) — never a simulated copy keystroke; returns `{ ok, text?, error?, reason? }` with `reason: unsupported | no_selection` |
| `desktop:clipboard-changed` | invoke | all | `[]` | `unknown` | clipboardChanged (invoke) | opt-in (`behavior.clipboardWatcher`) poll-on-summon: hash-compare only, returns text + preview when changed |
| `desktop:open` | invoke | all | `[string?]` | `unknown` | openDesktop (invoke) | open/focus the desktop-mode window, optionally synced to a conversation |
| `desktop:open-launcher` | invoke | all | `[unknown?, string?]` | `unknown` | openLauncher (invoke) | desktop → launcher handoff: hides the desktop window, shows/focuses the launcher, optionally `session-sync`s the desktop's active conversation and pushes `launcher:set-mode` (`compact`/`expanded`) |
| `desktop:selection-supported` | invoke | all | `[]` | `unknown` | selectionSupported (invoke) | whether selection capture can work on this OS/session: X11 linux natively, Wayland only when `wl-paste` exists (best-effort), unsupported elsewhere |
| `window:close` | invoke | all | `[]` | `unknown` | closeWindow (invoke) | window IPC channel. |
| `window:fullscreen` | invoke | all | `[]` | `unknown` | toggleFullScreenWindow (invoke) | toggle full screen on the calling window; returns the state the window ended up in |
| `window:hide` | invoke | all | `[]` | `unknown` | hideWindow (invoke) | window IPC channel. |
| `window:maximize` | invoke | all | `[]` | `unknown` | toggleMaximizeWindow (invoke) | toggle maximize on the calling window |
| `window:minimize` | invoke | all | `[]` | `unknown` | minimizeWindow (invoke) | window IPC channel. |
| `window:move-end` | send | all | `[]` | `unknown` | endWindowMove (send) | finish dragging the calling window |
| `window:move-start` | send | all | `[]` | `unknown` | beginWindowMove (send) | begin dragging the calling window; captures its origin bounds |
| `window:move-update` | send | all | `[number, number]` | `unknown` | updateWindowMove (send) | window drag frame: total screen delta from drag start |
| `window:resize` | invoke | all | `[unknown, unknown]` | `unknown` | resizeWindow (invoke) | window IPC channel. |
| `window:resize-corner-end` | invoke | all | `[]` | `unknown` | resizeCornerEnd (invoke) | window IPC channel. |
| `window:resize-corner-start` | invoke | all | `[unknown]` | `unknown` | resizeCornerStart (invoke) | window IPC channel. |
| `window:resize-corner-update` | invoke | all | `[number, number]` | `unknown` | resizeCornerUpdate (invoke) | window IPC channel. |
| `window:show` | invoke | all | `[]` | `unknown` | showWindow (invoke) | window IPC channel. |
| `window:ui-state` | invoke | all | `[]` | `unknown` | getUiState (invoke) | chrome visibility persisted in the window-state file (history rail, inspector) — state, not a settings knob |
| `window:ui-state-save` | invoke | all | `[object]` | `unknown` | saveUiState (invoke) | persist the desktop/launcher chrome patch (history rail, collapsed sidebar, inspector visibility and tab) |

**Channels:** 361 (290 invoke, 30 send, 41 event).
