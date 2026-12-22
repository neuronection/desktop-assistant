# Architecture

Desktop Assistant is an Electron application in three isolated layers,
plus a local SQLite store. This document describes the process model,
security model, persistence, notifications, interface language and build
system; model access, agentic execution, decisions, speech, live
conversation and desktop awareness live in [AI runtime](ai-runtime.md),
and the per-window model is in [Windows](windows.md).

## Process model

```text
┌───────────────────────────── main process (Node) ─────────────────────────────┐
│ DesktopAssistant (src/main/DesktopAssistant.ts) — orchestrator                │
│ ├── WindowManager   frameless overlay + settings windows (src/main/window.ts) │
│ ├── TrayManager     tray icon + context menu (src/main/tray.ts)               │
│ ├── HotkeyService   global shortcuts (src/main/services/HotkeyService.ts)     │
│ ├── ipc-handlers    the IPC surface (src/main/ipc-handlers.ts)                │
│ └── services/                                                                │
│     ├── ConfigService        config.json + window-state.json (userData)       │
│     ├── DatabaseService      Prisma client (libsql adapter) + schema bootstrap   │
│     ├── ConversationService  conversation CRUD/listing                        │
│     ├── MessageService       messages + turn-trace persistence              │
│     ├── MemoryService        persistent assistant memory (Memory table)     │
│     ├── AIService            one-shot LLM chat + thin delegator to aiGateway
│     │                        (chat) and ai/catalog (provider model listing) │
│     ├── SttService           speech-to-text; resolves the `stt` task   │
│     │                        assignment (audio-capable registry model)  │
│     │                        to provider endpoint + keyring secret       │
│     └── AttachmentService    PDF parsing, screen captures                     │
└──────────────────────────────────────────────────────────────────────────────┘
        ▲ typed IPC (contextBridge)                          ▲
┌───────┴──────── renderer: chat overlay ─────────┐ ┌────────┴ renderer: settings ────────┐
│ src/renderer/index.html + chat-react/           │ │ src/renderer/settings.html          │
│ React 19 + Tailwind v4 + assistant-ui:          │ │ React 19 + Tailwind v4 +            │
│ ChatPanel (bubble) + ChatTranscript +           │ │ @neuronection/assistant-ui          │
│ MarkdownSurface + Composer; live turn via       │ │ (settings-react/: DesktopWindow,    │
│ chat-core useChatStream over the IPC transport  │ │ ProviderForm; theme via --as-*      │
│ (chat-react/ipcTransport.ts); sessions via      │ │ token re-maps)                      │
│ ChatSessionList; app glue: ConversationManager, │ │                                     │
│ RecordingManager, ThemeManager                  │ │                                     │
└─────────────────────────────────────────────────┘ └─────────────────────────────────────┘
```

## Layering

`src/shared/` is pure cross-process code: it must never import `@main` or
`@renderer` (types, zod envelopes, config defaults and the pack SDK only).
`tests/shared-layering.test.ts` enforces the rule; `PdfProcessingStrategy`
lives in `src/shared/types.ts` and the main attachment service imports it
from there.

Main-process service cohesion follows the family service-cohesion law:
band edge ~780 / trigger ~800 lines per
`src/main/**/*.ts` file. Over-band files carry dated accepts/declines in
`src/main/SIZES.md` (2026-10-25); a decline is re-proposed
on touch or >20% growth, and a split, when triggered, is a pure move
proven by `tsc` + build with an unchanged IPC surface.

## Security model

- Renderer processes run with `contextIsolation: true`,
  `nodeIntegration: false`; production adds `sandbox: true`
  (`src/shared/constants/window.ts`). `src/preload/preload.generated.ts`
  (generated from the IPC registry, see `docs/dev/ipc.md`) is the only
  bridge — it exposes a typed, enumerated API; channels are not
  free-form strings from the renderer. Because a sandboxed preload may
  only `require('electron')`, the bridge stays one self-contained file
  with no relative imports (`verify:preload-sandbox` + the packaged
  `--smoke` bridge probe keep it that way). Windows deny popups
  (`setWindowOpenHandler`) and out-of-origin navigation
  (`will-navigate` guard); every HTML entry carries a CSP meta
  (`default-src 'self'`, inline styles only). The chat entry and the speech
  HUD add `media-src 'self' data: speech-cache:` — the `speech-cache:`
  token admits the local content-addressed audio protocol beside base64
  data URLs (no network origins), and the two policies are otherwise
  identical. The launcher and settings `img-src` add `persona-media:`, the
  local content-addressed persona avatar/tag protocol (total-404 handler, no
  remote origins). The remaining entries play nothing and carry no `media-src`.
  In dev, Vite rewrites that
  meta to a relaxed variant (inline/eval scripts + HMR socket) via the
  `devCspRelax` plugin — the committed policy stays strict and is what
  production ships.
- **Secrets live only in OS-protected storage** (`SecretService`,
  Electron `safeStorage`: DPAPI / Keychain / libsecret). Encrypted
  values persist in `secrets.json` under userData; `config.json` and the
  SQLite DB never contain key material (providers keep only a masked
  `apiKeyHint`). Legacy plaintext keys migrate to the keyring on first
  load; if the OS backend is unavailable the service fails closed (new
  keys are discarded with an error, never written in plaintext). The
  renderer can write a key but can never read one back — it talks to
  STT/AI only through IPC, so no secret crosses into the untrusted
  process.
- Model output is treated as untrusted input: Markdown renders through the
  shared `MarkdownSurface` from `@neuronection/assistant-ui` (`react-markdown`
  with no raw HTML rendering; KaTeX output is library-generated), and
  DOMPurify is used only for custom SVG (`sanitizeSvg`).
- **Crash & permission posture:** every window root mounts a
  React window root (launcher/desktop, settings, result viewer, speech overlay,
  pack window) mounts a TEXT-keyed `ErrorBoundary` failure card with a reload
  action, and reports through the validated
  `system:renderer-error` IPC seam into the main-side logger. Main
  installs `uncaughtException`/`unhandledRejection` handlers (log +
  continue — the tray app never dies silently; `src/main/crash.ts`) and
  an app-level `child-process-gone` logger whose sandbox branch points
  at the run record (the authoritative crash settlement lives in
  `SandboxService`'s exit path, by run id). Persistent windows recover
  from `render-process-gone` via `src/main/windowCrash.ts` (destroy,
  recreate, one deduped `NotificationService` notice); transient windows
  (result viewer, pack windows) log only — their lifecycle owners stay
  authoritative. Permission requests pass the matrix in
  `src/main/security/permissions.ts`: microphone (audio-only `media`)
  on the app origin (`file://`, or the dev server in dev) is granted;
  camera-carrying media and every other permission are denied.
  `secrets.json` is written owner-only (`0600`).
- **No admin surface:** desktop is identity class L — the OS user
  is the identity, so it has no accounts, user tables, tenant/system menus or
  admin routes. `contracts/admin-routes.json` is the committed empty manifest
  (`schema: 1`, `product: "desktop-assistant"`, `routes: []`), and
  `tests/adminSurface.test.ts` proves there is no `/settings/users`, no admin
  nav entry, no admin user table and no fabricated admin route, while the
  shipped settings nav still equals the `settings-map` desktop tabs. Local
  settings remain the offline-capable surface. The same class-L exception
  covers AI settings (family AI scope policy): one local owner surface
  (`ai.providers`, `ai.models`, `ai.tasks`) with no personal/system split,
  where every assignable task resolves local `taskAssignments`.

## Persistence

- SQLite via Prisma 7 (driver-adapter mode, `@prisma/adapter-libsql`);
  the client is generated into `src/generated/prisma`
  (`npm run prisma:generate`) and is not committed.
- The database file lives in the OS user-data directory
  (`<userData>/conversations.db`); the datasource URL is set
  explicitly at runtime (`DatabaseService`) — the app never depends on
  `.env` at runtime (that file only serves Prisma CLI commands).
- Schema changes flow through `prisma/schema.prisma`; the runtime
  bootstrap uses the flattened `src/main/resources/schema.sql`
  (`npm run prisma:gensql`).
- **Memory** (`Memory` table): persistent assistant memory
  rows (content, `user|assistant` source, tags, optional conversation
  link) managed by `MemoryService`. Save-path dedupe is deterministic —
  normalized-content equality or char-trigram similarity ≥ 0.82 merges
  into the existing row (no model involvement). Search is keyword/LIKE
  with occurrence ranking; `recall()` caps injection at 3 memories /
  600 chars. Memory contents never enter logs, exports, or message
  rows.
- **Command history** (`CommandInvocation` table):
  every executed command (palette, agent, hotkey) is recorded in
  `CommandService` at execution time — `commandId`, `kind`, `source`,
  `outcome`, and argument values for read-only builtins only
  (state-changing tools record the command id + outcome, never argv —
  the `ToolCall` audit keeps its arg hashes). Boot-time retention
  prune (`commands.history.retentionDays`, default 90) mirrors the
  checkpointer prune; the table feeds recency/frequency ranking for
  the command palette.
- **App discovery**: `AppDiscoveryService` scans the
  per-OS app sources once lazily — XDG desktop entries + flatpak/snap
  (`gtk-launch`), macOS `.app` bundles (`open -a`), Windows Start-Menu
  `.lnk` trees (`cmd /c start` on the resolved target) — cached in
  memory with directory-mtime freshness and rescanned on demand.
  `NoDisplay`/`Hidden` entries never surface. Icons resolve lazily to
  raster-only data-URLs (SVG/XPM rejected — script-vector risk);
  everything else renders a deterministic monogram tile in the
  renderer.   `config.commands.apps.launchEnabled` is the master switch;
  `hiddenApps` removes individual entries; per-app agent scope rides
  the shared `agentCallable` map.
- **Custom commands & integration packs**: user-defined
  commands live in `commands.custom` (tool wrappers with `{{1}}`/`{{query}}`
  placeholder templates bound to a catalog tool, or named prompts) and
  third-party packs in `commands.integrations` — declarative
  `integration.json` manifests (version 1, zod-validated at import AND
  boot; a pack that fails re-validation self-disables with a surfaced
  reason and never blocks boot). Pack `http` commands substitute argv
  into URL/body templates and resolve `${secret:…}` header refs from
  the keyring at call time — secret values transit main→keyring only
  and never persist in config or logs. Tool wrappers always execute
  through the direct-tool turn path (approval cards apply); alias
  shadowing is deterministic — builtins outrank customs, and custom
  aliases colliding with reserved builtin names are rejected at save.
- **Agent bridge**: commands the user explicitly opts in
  (`commands.agentCallable`, default off) become LangChain tools via
  `src/main/ai/tools/command-tools.ts` — synthesized zod schemas,
  `command_*`-prefixed names, and descriptions from the command's
  title/use case/argument docs. They merge into the agent graph
  alongside native and MCP tools and flow through the same policy
  engine: risk maps at the seam (apps and http are `state-changing`;
  wrappers inherit their bound tool's risk; destructive and
  kill-switched entries never bridge; prompt and builtin kinds are
  not bridgeable), so approval cards fire before execution exactly as
  for native tools. Execution returns through `CommandService` so
  history records `source: 'agent'`; the model observes the same
  result text the palette would.

- **Mini-app packs**: importable declarative
  task apps — a validated manifest (typed run pipeline, report schema,
  config schema, i18n) with **no code execution in Tier 0** and `net`
  denied. The SDK lives pure in `src/shared/app-pack/` (types, builders,
  the ONE validator both SDK and runtime share, generated contract
  vocabularies from `contracts/mini-app-packs.json` — the family
  canonical sync with a drift gate); the runtime is
  `src/main/apps/registry.ts` (install/enable/disable/remove, sha256
  digest + origin, apiVersion negotiation, boot self-disable with
  path-precise reasons — the ToolAppService pattern) persisting to
  `config.miniApps`, plus the S2 **capability layer**
  (`src/main/apps/capabilities/`): fs with run-root validation and the
  symlink/mount-skipping walk, the decide bridge over the existing
  decision funnel (one audited `AiCall` per question batch, typed error
  mapping), the run bridge (start/progress/cancel, per-pack isolation),
  and `capabilitiesFor` gating every bridge on the declared capability
  set at registration. Settings → Integrations → Packs renders the pack list,
  capability badges and the config auto-form; the `app-pack` CLI
  (`npm run app-pack -- init | validate`) is author tooling over the
  same validator, and the contract publishes a generated JSON Schema
  (`contracts/mini-app-packs.manifest.schema.json`) as a cross-language
  structural gate that imports pass before the full validator. Since S3
  the app can RUN assessment packs:
  `src/main/apps/runner/` executes scan → classify → decide → compose
  with per-item checkpoints (`MiniAppRun`/`MiniAppRunItem`), a
  fingerprint verdict cache (resume and re-runs never re-decide), budget
  pre-flight with resumable `paused` exhaustion, boot reconciliation of
  orphaned runs, and the shared priority limiter at the decision funnel
  (`ai/decide/limiter.ts` — interactive traffic overtakes background
  runs). The decide loop runs a bounded parallel window
  (min funnel slots × 4) with an order-preserving drain — results,
  totals and progress are byte-identical to a sequential pass. Runs
  settle into persistent live result cards in the transcripts
  (`MiniAppRunCard`), scheduled fires are report-only
  (`disallowArm`), and per-pack run economics surface in the Usage
  dashboard. The card subscribes to the `miniapps:run-event` broadcast
  in a layout effect (live before its DOM is observable) and withholds
  the card until the pack's live-card spec resolves, so a burst arriving
  at mount is never dropped and labels cannot swap after commit. Model access binds to the decision registry /
  gateway only — a pack never names a provider or model. Full contract
  and chapter map: the [pack SDK doc set](sdk/overview.md).

## Notifications

One main-side `NotificationService` is the only notification creator. It
persists every informational notice to `Notification`, dedupes by
`dedupeKey` inside `behavior.notifyRate.dedupeWindowMs` (payload `count`
bumps), rate-limits per source inside `behavior.notifyRate.windowMs`,
renders the OS toast as a view of the stored row, and routes clicks
through the closed `clickAction` table (`open-conversation` /
`open-settings` / `open-pack-report` / `open-path` / `none`) with
`sourceRef`. Approval semantics never move here — verdicts stay on
`ApprovalCard`.

## Interface language (i18n)

- English is the source of truth in `src/shared/constants/text.ts`
  (`TEXT_EN`). `scripts/translations/extract-text.mjs` walks that object with
  the TypeScript parser (never transpile/evaluate) and writes the flat
  `src/shared/i18n/dictionaries/en.json`; `--verify` fails when it is stale.
  `npm run i18n` runs that check plus the family `check_translations.py` gate.
- `src/shared/i18n/index.ts` owns `setLocale`, `getLocale`, `t(key, vars)` and
  `pluralize`. Non-English dictionaries are lazy JSON imports with English
  fallback; unknown locale codes and not-yet-generated (empty) dictionaries
  keep `en` instead of joining a path or rendering a half-empty surface.
- The exported `TEXT` is a Proxy over `TEXT_EN`, so every existing
  `TEXT.KEY` read resolves in the active locale at call time. Module-scope
  label maps therefore must not freeze values at import: `speechHudMenu.ts`
  builds its maps per menu, and pack views resolve through `packStrings()`.
- `app.language` lives in `AppConfig` (validated against the shipped set) and
  persists through `ConfigService`. General → Appearance switches it; main
  activates the dictionary, refreshes the tray, and reloads every renderer.
  `docs/STATUS.md` records which dictionaries are complete.
- First-run detection (UX-3): `resolveInitialLocale()` picks a valid stored
  choice first, otherwise the OS locale (`app.getLocale()` in main, or the
  renderer's `navigator.languages`) exact tag then base, and English last.
  Picking a language in settings sets `app.languageExplicit`, so detection
  never overrides it afterwards.
- Language labels come from the family helper (`localeLabel`/`localeOptions`):
  the settings selector, the setup wizard and the pack launch language
  browser render the `flag nativeName` primary line with the faint English
  name. `renderer/shared/languageOptions.ts` owns the STT language codes,
  labels, options and localized search labels shared by Settings and the
  wizard; every wizard/settings dropdown is the searchable assistant-ui
  `Combobox`. The vendored
  `src/shared/catalogs/languages.json` is the byte-identical family catalog
  (`templateVersion` 3, base `languages` plus exact `variants`).
- `npm run check:zh-hans` is the H12 substitute gate (Traditional-only
  characters, 您/你 mixing, placeholders/markup, untranslated strings) with an
  offline `--self-test`.

## Build system

- `tsconfig.main.json` compiles main + preload to `dist/` (with
  `tsc-alias` path resolution), `vite.config.ts` builds the two renderer
  entries (React plugin + Tailwind v4 `@tailwindcss/vite`).
- `src/preload/preload.generated.ts` is emitted by
  `node scripts/generate-ipc.mjs` (with `docs/dev/ipc.md`) and is never
  hand-edited: `npm run verify:ipc-codegen` fails on drift, and
  `npm run verify:preload-sandbox` proves the compiled preload requires
  nothing but `electron` — the production sandbox drops any preload that
  does (2026-11-03: v0.10.0 shipped a preload importing the registry,
  every packaged window died on its error boundary).
- `npm run dev` runs Vite + tsc watch + Electron concurrently;
  `npm run dist` packages with electron-builder (AppImage/deb, NSIS, DMG).
