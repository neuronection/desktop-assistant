# Personas (plan 87d)

Desktop personas are local, versioned prompt overlays. They narrow tone,
role and behavior and can narrow the native tool set; they never grant a
tool, a model, a provider or a secret.

## Runtime path (T2)

`TurnManager` resolves a persona once per turn and freezes the snapshot:

1. pinned `Conversation.personaId`, else
2. the user default row (`PersonaDefault` scope `user`), else
3. `config.personas.defaultPersonaId`, else
4. the built-in default (`PersonaDefault` scope `built-in`, seeded to
   `desktop-general`).

A conversation with free-text `metadata.systemPrompt` and no pin stays on the
existing prompt path; there is no lazy import into a persona. Existing
imported persona rows (`importedFromConversationId`) remain readable and
read-only, and render their stored prompt literally rather than through the
restricted `{{variable}}` renderer — legacy instructions with `{{unknown}}`,
`{%`, `{#` or more than 8 KiB stay readable instead of falling back to the
base prompt. The flag `config.personas.enabled` defaults **on**; `false` is the
rollback kill-switch, where off is byte-identical to the previous prompt
composition and reads `metadata.systemPrompt` exactly as before. Config schema
v3 flips profiles that persisted the RC default `false` once; after v3 an
explicit `false` is respected and never overwritten.

`workspace.name` has no desktop workspace concept: a caller may pass a real
name through `PersonaResolveContext.workspaceName`; otherwise the documented
neutral fallback is `Desktop` (never `process.cwd()`).

## Composition

`src/main/ai/personas/compose.ts` builds **one** system message in this order:

```
BASE (clock + AGENT_GUIDANCE + tool surface + memory/recall guidance)
  ⊕ PROVIDER_PROMPT
  ⊕ APP_SKILL_AND_DIRECTIVES
  ⊕ PERSONA_OVERLAY (+ safety line)
  ⊕ ALWAYS_SKILLS
  ⊕ LANGUAGE_BLOCK
  ⊕ RUNTIME(memory)
```

The persona block says it applies only to tone/role/behavior and never
overrides the trust boundary, tool-result handling, file confinement or
approval rules. A proper-subset tool surface adds a generated honesty line.
The agent path and the non-agent stream path both use this composer.

## Rendering

Only the vendored restricted `{{variable}}` renderer is used
(`src/main/ai/personas/render.ts`, corpus at `contracts/personas/corpus.json`).
The production API is `renderPersona(version, context, codeAllowlist)` (and
`renderPersonaSafe` / `renderPersonaWithFallback`); the stored version is
adapted from `promptTemplate`/`variablesSchema` to the contract's
`prompt_template`/`variables_schema`. The allowed set is the pack schema ∩ the
desktop code allowlist, so a persona cannot widen the trusted variable surface;
missing required values and unpaired surrogates surface as typed results. The
engine is server-assigned: the desktop service refuses `jinja_sandboxed` and
unknown engines with `engine_unavailable` before rendering. Caps: 8 KiB
template, 16 KiB rendered, 100 substitutions. Unknown variables and unsafe
syntax are rejected at save; a render-time failure falls back to the same
persona's last published version, then the code base prompt — never an empty
prompt and never another persona.

## Tools

`NativeToolDefinition` carries `internal`, `personaSelectable`, `alwaysOn` and
`defaultEnabled` (defaults: false/true/false/true, so every existing native
chat tool is selectable and on). `resolvePersonaTools` is a deterministic
filter over the native registry; `ToolPolicyEngine` remains authoritative for
the kill switch, grants, risk and approvals. The frozen bound set is re-checked
at `ToolRegistry.buildTools`, `executeDirect` and the runner `toolFilter`.
MCP/command tools are not persona-selectable in v1: they stay governed by
Settings → Integrations → MCP apps and the existing command/app-layer policy. A persona never
narrows or widens them — the persona matrix only covers native chat tools, and
the always-on set is empty in v1 (Q2). This is a deliberate, recorded desktop
cut (D4), not a silent hole: the resolver intersects only native candidates and
the three execution sites re-check the same frozen native bound set.

## Attribution

Each turn records `personaId`, `personaVersionId`, `personaLocale`,
`personaName`, `promptHash`, `boundToolKeys` and `toolPolicyHash` in
`Message.metadata.persona`; the `AiCall` ledger carries the same ids/hashes
plus the resolved model. `promptHash` is SHA-256 over the ordered
`role\x1fcontent` message list the model receives (`persona-prompt-v1`); the
persona version content hash is stored separately as `personaContentHash`.
No prompt text is stored in either. Selection, denial and fallback emit a
bounded `[personas]` log line with ids/reasons only; a missing native catalog
emits a typed `catalog_unavailable` and binds the empty set (fail closed).

## Settings IPC and the feature flag (T3)

`config.personas` is `{ enabled: boolean; defaultPersonaId: string | null;
mediaUploadEnabled: boolean; localizeEnabled: boolean }` (plus derived
non-persisted `localizeAvailable`/`localizeDisabledReason` in the config
snapshot), default `{ enabled: true, defaultPersonaId: null,
mediaUploadEnabled: true, localizeEnabled: false }` (the flag-off rollback
path is covered below). The typed channels live in
`src/shared/ipc/registry.ts` and `src/main/ipc/personas.ts`; every request is
validated once by the registry's zod schema before a handler runs.

| Channel | Scope | Purpose |
|---|---|---|
| `personas:bootstrap` | launcher, desktop, settings | one-round-trip rows/default/pin/catalog |
| `personas:list` / `personas:get` | settings | list rows / full detail |
| `personas:create` / `:update` / `:delete` | settings | local user CRUD (new version per save) |
| `personas:review-locale` | settings | audited locale review (content-hash pinned; server sets reviewed fields) |
| `personas:localize` | settings | draft-only AI metadata localization (`persona_localize` task; no persona writes) |
| `personas:deleted` | event (all) | main→window push after a tombstone: `{ personaId }` |
| `personas:duplicate` | launcher, desktop, settings | copy a built-in/user persona |
| `personas:set-default` | launcher, desktop, settings | owner default row (including a built-in selection) |
| `personas:set-conversation` | launcher, desktop | switch the conversation pin |

Expected refusals are typed results (`read_only`, `duplicate_name`,
`copyable_false`, `tool_unavailable`, `persona_unavailable`,
`approval_pending`, `disabled`, `not_found`, `invalid_locale`,
`duplicate_locale`, `prompt_unsupported`), not stack traces. Locale rows accept
only the canonical set (`en/el/es/de/fr/zh-Hans`), are validated for BCP-47 and
field lengths in the main process, and are returned in both the detail view and
list rows. The flag off short-circuits before a persona read; `bootstrap`
returns `enabled: false` and the writes return `disabled`. The renderer previews
templates locally; there is no preview IPC channel.

## Avatar and tags (data layer)

`Persona.avatar` (nullable JSON `{ dataUrl }`) and `Persona.tags` (JSON array
`[{ label, icon?, imageUrl? }]`, default `[]`) are additive columns landed by
schema v9 (`009-persona-media-tags`; existing rows read `avatar: null`,
`tags: []`). Schema v10 (`010-persona-seed-icon-accent`) normalizes existing
built-in seed rows to their seed icon/accent and normalizes any other
out-of-vocabulary user/legacy row to the contract fallback (`sparkles` /
`neutral`). Types (`PersonaAvatar`, `PersonaTag`) appear on list and detail
views; create/update accept optional `avatar` and `tags`.

- **Icon/accent vocabulary**: create/update validate `icon` against
  `PERSONA_ICON_TOKENS` and `accent` against `PERSONA_ACCENT_TOKENS` and return
  typed `invalid_input` (`reason: 'icon' | 'accent'`) for unknown tokens; an
  update that omits them normalizes a legacy stored value to the fallback. The
  editor normalizes legacy tokens when loading a draft and always writes valid
  contract tokens.

- **Avatar**: `data:image/(png|jpeg|webp);base64,...`, decoded ≤ 96 KiB
  (`200000`-char ceiling at the IPC zod boundary), magic bytes must match the
  declared MIME. `update` with `avatar: null` clears it; omitting it leaves the
  current avatar.
- **Tags**: at most 8; `label` is trimmed to 1–32 chars and must be unique
  under Unicode NFKC case folding per persona; optional `icon` is trimmed ≤ 16
  (empty dropped); optional `imageUrl` uses the same data-URL/MIME/magic check
  with a decoded cap of 32 KiB (`80000`-char ceiling at IPC; empty dropped).
  Omitted `tags` leaves the current list; an array replaces it (`[]` clears).
- **Runtime hardening (`src/main/services/personaMedia.ts`, no native image
  dependency):** after the zod shape check, `PersonaService` enforces a
  pre-decode base64 length ceiling, canonical base64, decoded caps
  (avatar ≤ 96 KiB, tag image ≤ 32 KiB, effective avatar + tags ≤ 350 KiB per
  persona including media kept from an omitted update field), exact MIME/magic
  matching, dimension ≤ 4096 px and pixel ≤ 4,194,304 caps, rejection of
  animation (APNG/WebP), SVG/unsupported types and remote URLs, bounded zlib
  inflation (expected scanline bytes as `maxOutputLength`), metadata stripping
  and canonical re-encoding: non-interlaced PNG (color types 0/2/3/4/6, bit
  depths 1/2/4/8/16) is unfiltered and re-encoded as 8-bit RGB/RGBA through
  zlib; JPEG and WebP are parsed structurally, dimension/pixel checked,
  stripped of APPn/COM/EXIF/XMP/ICC and re-serialized in canonical form. The
  canonical output must still fit its decoded cap. The IPC zod schemas stay a
  coarse shape/length boundary (documented: schema `maxLength` alone does not
  enforce image rules).
- The zod boundary (`personaCreateSchema`/`personaUpdateSchema`) enforces shape,
  counts and length ceilings; `PersonaService` returns the typed `invalid_input`
  result shape (reasons `avatar_*`, `tag_*`, `tags`, `duplicate_tag`,
  `media_too_large`). `duplicate` copies both fields.

### Local media assets (plan 253, backend/main-process lane)

- **Contract extension:** vendored `contracts/personas/persona.schema.json` now
  accepts optional `asset_id` (64-char lowercase SHA-256 of canonical bytes) and
  optional same-origin `url` (`/api/v1/personas/media/<sha256>[/thumb]`, requires
  `asset_id`) alongside `data_url`/`image_url`. Desktop IPC media refs add
  `assetId` + optional contract `url`; views hydrate local runtime
  `mediaUrl`/`thumbUrl` (`persona-media://asset/<sha256>[/thumb]`). Portable
  export (`PersonaService.exportPortableMedia`) resolves asset refs back to
  `data_url`/`image_url`; imported/exported and legacy rows keep `data_url`.
- **Upload pipeline:** `personaMedia:upload` (settings scope, strict zod)
  accepts a png/jpeg/webp data URL ≤ 5 MiB raw plus an optional renderer
  `thumbDataUrl`, validates magic/MIME/dimensions/pixels/animation, strips
  EXIF/GPS via re-encode, rejects SVG/GIF-animation/decompression bombs and
  remote URLs, downscales PNG to avatar ≤ 512×512 / tag ≤ 128×128, enforces
  decoded caps (avatar ≤ 96 KiB, tag ≤ 32 KiB) and writes content-addressed
  blobs + bounded thumbnails (avatar ≤ 128×128 ≤ 32 KiB, tag ≤ 64×64 ≤ 16 KiB).
  JPEG/WebP thumbnails are real resized/re-encoded images: the renderer sends a
  separate bounded thumbnail (validated for magic/MIME/dimensions/cap), and
  main falls back to an injectable thumbnailer (`nativeImage` in Electron;
  tests inject a deterministic stub). An oversized JPEG/WebP without either a
  renderer thumbnail or generator is rejected with
  `avatar_thumbnail_required`/`tag_image_thumbnail_required` rather than
  reusing canonical bytes. Canonical bytes are SHA-256 addressed; the same
  upload dedupes.
- **Upload guards:** uploads are bounded per service session: 30 attempts per
  60 s window, at most 4 in-flight uploads, and aggregate store caps of 500
  asset rows / 64 MiB (`bytes + thumbBytes`). Refusals are typed
  `rate_limited` (`upload_rate_limited`, `upload_in_flight`) or `quota_exceeded`
  (`media_quota_assets`, `media_quota_bytes`); deduped uploads do not consume a
  new slot. Limits are injected via `PersonaMediaServiceOptions.limits` for
  tests.
- **Storage/cleanup:** `<userData>/persona-media/{blobs,thumbs}` holds the files
  per userData installation (desktop has no profiles concept);
  `PersonaMediaAsset` (schema v11, migration 011) holds per-`(sha256, kind)`
  metadata. `Persona.avatar`/`Persona.tags` store `{ assetId, url? }` refs;
  `PersonaService` validates the referenced asset exists with the matching kind
  (unknown/mismatch → typed `invalid_input`) and reclaims unreferenced blobs on
  replace/archive/tombstone/delete/create; a boot sweep runs at startup and
  also removes orphan blob/thumbnail files with no surviving metadata row.
  Duplicates share blobs and deleting one keeps them while referenced.
  `personaMedia:read` returns a portable data URL (even when uploads are
  disabled); `personaMedia:delete` removes only unreferenced assets (the
  editor calls it best-effort for discarded uploads).
  `PersonaMediaService.exportBundle`/`importBundle` backs up and restores
  metadata + blobs; import re-validates each asset and thumbnail (magic/MIME,
  canonical bytes, actual dimensions vs metadata, kind caps, SHA-256, duplicate
  pairs) before writing. The settings **Export Config** action writes a backup
  envelope `{ kind: 'desktop-assistant-backup', version: 1, config, personaMedia }`
  using `personaMedia:export-bundle`, and **Import Config** restores
  `personaMedia:import-bundle` before saving config (legacy plain-config files
  still import). The editor's **Export JSON** resolves persona media through
  `personas:export-portable-media` (`exportPortableMedia`) into portable
  `data_url`/`image_url` packs; Preview JSON stays contract-valid.
- **Renderer serving:** the privileged `persona-media:` scheme
  (`src/main/services/PersonaMediaProtocol.ts`, registered before
  `app.whenReady()` and bound at boot) serves original/thumb bytes with
  immutable private cache headers and `nosniff`. Only settings and launcher
  CSP `img-src` allow the scheme; traversal/query/unknown/cross-profile URLs
  return 404 without touching disk. No external/remote image fetch is allowed.
  Same canonical bytes uploaded as both avatar and tag share one SHA; since the
  protocol URL carries no kind, thumbnail reads deterministically resolve the
  conservative tag thumbnail (≤64×64/≤16 KiB, valid for the avatar cap too)
  when both kinds exist; typed kind lookups still serve the exact per-kind
  thumbnail.
- **Rollback flag:** `config.personas.mediaUploadEnabled` defaults `true`;
  `false` makes `personaMedia:upload` return typed
  `{ ok:false, error:'disabled', reason:'media_upload_disabled' }` while
  existing asset refs remain readable via protocol/IPC/read and `data_url`
  personas keep working.

## Locale provenance and audited review (plan 250 prep)

`PersonaLocale` already carries `source`, `sourceHash`, `reviewedBy` and
`reviewedAt` from schema v8; the service now uses those columns instead of
hard-coding `source = 'authored'`:

- Locale input accepts only `source?: 'machine'`; authored is the implicit
  default and an explicit `'authored'`, `sourceHash`, `reviewedBy` or
  `reviewedAt` is rejected by the strict IPC schema (clients cannot forge
  provenance or review state). The server computes `sourceHash` from the
  source locale's content (the `defaultLocale` row when present, else the
  persona's name/description/language notes) for machine rows; authored rows
  keep `sourceHash = contentHash` for compatibility.
- Locale views expose `sourceHash`, `reviewedBy`, `reviewedAt` and
  `needsReview` (machine row with no review, or whose `sourceHash` no longer
  matches the current source content). On update the server reconciles the
  submitted locale rows against the current version by locale identity:
  unchanged rows (same source and content, source hash unchanged) preserve
  `source`, `sourceHash`, `reviewedBy` and `reviewedAt` across the new version;
  changing a locale row's content or provenance clears review and flags
  `needsReview`; changing the source locale's content clears machine review
  while keeping the old `sourceHash` until re-review. The editor forwards
  `source: 'machine'` for existing machine rows so unrelated saves preserve the
  row, while clients still cannot send `reviewedBy`, `reviewedAt`, `sourceHash`
  or `source: 'authored'` (strict IPC schema plus a service-side rejection with
  `reason: 'locale_review'`).
- `personas:review-locale` takes `{ personaId, locale, contentHash }` (settings
  scope). It requires the current-version row and exact `contentHash`, sets
  `reviewedBy = 'local'` / `reviewedAt = now`, and emits a bounded
  `[personas]` `review` event (ids/locale/hash only, never locale text).
  Built-in/imported rows return `read_only`. Duplicate copies the locale
  fields. No new migration/schema version was needed.

## AI metadata localization (plan 250 / ADR-0087)

AI localization drafts localized `name`, `description` and `languageNotes`
only — never prompts, policies, tool rules, skill variables or tags. It is
default-off and draft-only: generation never writes a persona, locale or
version row and never auto-saves or publishes.

- **Flags and task:** `config.personas.localizeEnabled` defaults `false`;
  `AiTask.PERSONA_LOCALIZE = 'persona_localize'` is a dedicated text task
  assignment with **no chat fallback** (defaults unassigned). Both the flag
  and a resolved model (and key for a non-keyless remote provider) are
  required. The derived config snapshot carries
  `localizeAvailable` + `localizeDisabledReason: 'disabled' |
  'unassigned' | null` (also mirrored under `personas.`);
  `mergeWithDefaults`/`config:load` compute them and
  `sanitizeConfigForSave` strips them (never persisted). `config:save`
  persists `localizeEnabled` with the rest of `personas`.
- **IPC:** `personas:localize` is settings-scoped and strict-zod validated:
  `{ sourceLocale, source: { name, description, languageNotes },
  targetLocales: string[] }` (name ≤40, description ≤120, languageNotes
  ≤500, target count 1..5). Semantic validation (canonical shipped locale
  tags, distinct targets, target ≠ source, non-empty source name) returns
  typed `localize_invalid_request` results; shape/cap violations fail at the
  ipc boundary. Responses are `{ ok: true, localizations: [{ locale, name,
  description, languageNotes, source: 'machine', warnings? }] }` or
  `{ ok: false, error: PersonaLocalizeErrorCode, reason? }` with
  `localize_disabled`, `localize_unassigned`, `localize_rate_limited`,
  `localize_budget_exceeded`, `localize_in_progress`,
  `localize_provider_error`, `localize_invalid_output`,
  `localize_invalid_request`. Provider/model details never reach the
  renderer; no raw provider messages or source/output text appear in IPC
  errors, logs or `AiCall.error`.
- **Gateway/security:** `src/main/ai/personas/localize.ts` resolves the task
  with `resolveTaskModel`, checks the existing usage budget via
  `UsageService.checkBudget`, enforces a 30 s timeout/abort, an in-memory
  rate limit (10/min) plus 4 in-flight cap and a user+source-hash in-flight
  dedupe, and calls `aiGateway.chat` with `task: 'persona_localize'` and
  `redactErrors: true`. The code-owned system prompt receives the three
  source fields as JSON data only; output requires strict JSON, exact target
  locales and one strict object per locale, rejects extra fields, `<`/`>`,
  HTML/script and control characters, normalizes whitespace, enforces
  1..40/≤120/≤500 caps, and performs at most one repair retry. Every gateway
  call audits an `AiCall` row (`persona_localize`, provider/model, tokens,
  cost); one bounded `[personas]` `localize` event records request id,
  source/target locales, target count, outcome/error code and model/provider
  — never source or generated text.
- **Editor UX:** `PersonaLocalesEditor` receives `generateAction`,
  `generatingLocale`, `generationErrors` and `generateDisabledReason` from
  the config availability (disabled explanation when the flag is off or the
  task is unassigned). Generate opens an app-owned accessible modal listing
  shipped target locales excluding the source (max 5, active preselected);
  existing non-empty rows require an explicit overwrite checkbox. Requests
  run per target sequentially with per-locale progress/error/retry and a
  live status; results populate only draft rows with `source: 'machine'`
  (dirty, never auto-saved), leave the source row untouched, and preserve the
  existing review UI/`needsReview` badges. Saving/creating a persona with an
  unreviewed machine locale (new, changed, stale or `needsReview`) shows an
  explicit acknowledgement confirmation; it is not a hard block.
- **Tests:** `tests/persona-localize.test.ts` (gates, caps, hostile
  source/output, repair, timeout, budget/rate/dedupe, audit/log redaction),
  `tests/persona-localize-ipc.test.ts` (registry/zod/scope/preload, typed
  errors, no persona writes), `tests/persona-localize-editor.test.tsx`
  (disabled/unassigned, dialog, draft-only generation, overwrite
  confirmation, error/retry, save acknowledgement, axe),
  `tests/persona-config.test.ts`, `tests/ai-tasks.test.ts`.

## Tool policy corpus wiring

`resolvePersonaTools` is desktop's cut of the family resolver (native tools
only, no tenant/system scope policies, no admin infrastructure disable list and
no deferred-tool surface in v1). `tests/persona-tools.test.ts` executes every
applicable oracle row from the vendored `contracts/personas/policy-corpus.json`
and asserts the exact bound set, drop reasons and warnings; the scope-policy,
admin-disable and deferred-tool rows are explicitly listed as desktop n/a cuts.
`PersonaToolCandidate.available === false` now drops with `unavailable`, and
unknown-rule warnings use the contract wording.

## Settings UI (T5)

Settings → **Personas** is a `tools`-group tab, enabled only while
`config.personas.enabled` is true; off means no nav item, no route and no
persona read. The shipped nav and the vendored `contracts/settings-map.json`
declare the same `personas` tab and `tools.personas` domain.

- **Routes**: the settings renderer owns `#/settings/personas` hash routes
  (list, `/new`, `/:id`) and `settings:open` accepts `{ personaId }` /
  `{ personaNew }`; cards use `hrefFor` and the editor has Back-to-list. The
  settings window keeps exactly one `<nav>` (plan 251; no app sidebar).
- **List**: `PersonaCardGrid` over `personas:list` with avatar/icon, tags,
  scope/published-archived/default/imported/read-only badges, search, scope
  and tag filters, paging footer, and card actions routed through the shared
  `personaActionRules` (built-in/imported read-only, no delete). Loading,
  empty, no-results and error/Retry are explicit; a failed action reports
  inline without hiding the list.
- **Editor**: a full focused page (`PersonasTab` → `PersonaEditor`), not a
  modal, with the plan 253 editor polish:
  - **Identity block**: avatar picker tile + initials/icon/accent fallback,
    large name input (unique per user, 1–40), immutable key/ID subtitle shown
    read-only on edit (create shows `user-<slug>-xxxxxxxx` preview), description
    (≤120) with character counter and Source/Custom badge, icon/accent
    pickers, and tag editor with icon/logo upload.
  - **Context row**: read-only “Model & runtime” copy explaining the persona
    uses the configured chat model/task assignments plus an **Open AI settings**
    action (`settings:open` `{ tab: 'api', section: 'tasks' }`); a persona never
    selects an LLM. Header badges summarize scope/access/default/status/version/
    read-only/imported and expose permitted quick actions (Make default,
    Duplicate, Delete) via `personaActionRules`.
  - **Prompt**: prominent `TemplatePromptField` (variable chips, 4,000-byte
    soft warning, 8 KiB hard cap, unknown/unclosed tokens named, sample-only
    preview) plus a **View changes** toggle that opens a `TextDiffView` between
    the current version's prompt and the unsaved draft, and an explicit
    “Unsaved changes” badge.
  - **Summary rows**: compact `PersonaSectionRow` disclosures (native button,
    `aria-expanded`/`aria-controls`, Enter/Space toggle, trailing chevron,
    `?section=<id>` deep link updated with `history.replaceState`) for Languages
    & locales, Tools, Tool rules, Skills and Generation, each with a
    current-value summary and `+N` overflow list formatting. Languages & locales
    holds response language, language notes and `PersonaLocalesEditor` (locale
    dropdown with source/authored/machine/needs-review/not-localized badges, the
    source row included as a non-removable `source` row whose fields edit the
    persona's source metadata and provide inherited placeholders, add/remove
    rows with the source locale excluded from addable options, per-locale
    name/description/notes and source-language selector for `defaultLocale`,
    plus Custom/Inherited badge and **Reset to source** for the active locale;
    needs-review machine rows show the warning badge instead of being shadowed
    by the library's source-badge precedence), audited locale review controls,
    and read-only `PersonaVersionHistory` + `TextDiffView` compare. Tools shows
    the available selectable/entitled count and read-only tool list + manage
    link; Tool rules holds the restrict switch and native `ToolAccessMatrix`
    (the persona narrows `personaSelectable` tools; it never grants;
    destructive rows still approve); Skills holds the app-skill `Always`/`Off`
    Combobox per app; Generation is a read-only note that generation settings
    stay with the configured model/task assignments.
  - **Preview JSON**: collapsed row with Show/Hide, Copy (clipboard write with
    select/execCommand fallback and an announced copied/failed status) and the
    contract-valid `persona-pack` payload built by `persona-pack.ts` from the
    current draft/detail (snake_case media via `personaMediaToContract`, contract
    fields only — no ids/media runtime URLs/`isDefault`/internal fields;
    `content_hash` is the current version hash or zeros for an unsaved draft).
  - **Sticky footer**: `Save & Create` on create, `Save changes` on edit;
    disabled with a live field explanation while invalid or submitting;
    `Ctrl/Cmd+S`; Reset changes with confirmation; saving/saved/error/retry
    status and an `ErrorBanner` retry action on save failure; conflict/refusal
    errors keep the draft. Dirty guards on Back, `beforeunload`, hash/route,
    personaId and settings tab changes remain intact.
  - Editor actions use the shared `personaActionRules` (Delete is hidden for
    built-in/imported/archived rows; archived user rows keep Duplicate like the
    card grid).
- **History decision**: desktop has no restore API and version snapshots do
  not carry identity/media fields, so the history is explicitly read-only
  with a visible note and no Restore affordance (not a misleading dead
  button). Every save creates a new version.
- **Write path**: create/update through the typed `personas:*` IPC; built-in
  and imported rows are read-only; a save error keeps the draft; dirty edits
  guard Back, `beforeunload`, Ctrl/Cmd+S, settings tab switches, hash/route
  changes and persona-page changes with a discard confirmation (clean,
  read-only, and unedited drafts never prompt). `defaultLocale` is validated
  against the canonical shipped set (`en/el/es/de/fr/zh-Hans`) and stored on
  the persona version; `defaultLocale` changes update the locale source base.
  Media payloads map between desktop camelCase (`avatar.dataUrl`,
  `tags[].imageUrl`) and contract snake_case (`avatar.data_url`,
  `tags[].image_url`) through `personaMediaToContract` /
  `personaMediaFromContract`. Locale metadata is written with the persona
  version: `PersonaLocale` rows are immutable per version with
  `revision = 1` and a SHA-256 over `locale:name:description:languageNotes`.
  Instructions stay shared and English-only in v1; a localized prompt field is
  refused with the typed `prompt_unsupported` error.
- **List/bootstrap media budget**: avatar and tag images on list/bootstrap rows
  keep the bounded base64 data URLs for existing rows (avatar ≤ 96 KiB, tag
  image ≤ 32 KiB, avatar + tags ≤ 350 KiB); uploaded assets use local
  content-addressed refs + thumbnails. `PersonaList` cards and the
  `PersonaSwitcher`/picker/launcher adapters map `avatar.assetId` to
  `avatarThumbUrl` (`persona-media://asset/<sha256>/thumb`) and tag refs to
  `url`/`thumbUrl`, never putting uploaded base64 into renderer state; legacy
  `dataUrl`/`imageUrl` values still render, and remote URLs are dropped to the
  deterministic icon/initial fallback. No external image fetch is used.
- **Renderer upload UX (plan 253)**: `PersonaAvatarPicker`/`PersonaTagEditor`
  in `PersonaEditor` receive `onUpload` backed by
  `renderer/shared/personaMedia.ts`:
  - `uploadPersonaPickerFile` rejects files/context over the 5 MiB raw cap
    before encoding, calls the client encoder, then
    `personaMedia:upload({ kind, dataUrl, thumbDataUrl? })`; success maps the
    returned `assetId` to `{ asset_id, url: persona-media://asset/<sha256>,
    thumb_url: …/thumb }` for the library, and the editor stores authored
    `{ assetId, url: /api/v1/personas/media/<sha256> }` refs (no runtime URLs
    or base64 in draft state). Disabled/unavailable/rejected uploads throw the
    library's typed `upload` error so its `fallbackToEncode` path runs the
    existing local data-URL encode seamlessly; non-recoverable size/type/decode
    errors surface inline. Uploaded-but-unsaved asset ids are tracked and
    `personaMedia:delete` is called best-effort on reset/discard/unmount;
    referenced assets remain protected by the service.
  - `encodePersonaUploadFile` / `encodePersonaUploadAssets` crop/downscale
    square client-side before IPC (avatar ≤ 512×512, tag logo ≤ 128×128, no
    upscale), encode WebP/PNG/JPEG under the canonical decoded caps (96/32 KiB)
    and produce a separate bounded thumbnail (avatar ≤ 128×128 ≤ 32 KiB, tag
    ≤ 64×64 ≤ 16 KiB). Note: the library's custom crop modal (`cropImageFile`)
    emits a 128×128 avatar / 32×32 tag WebP before `onUpload`, so custom-crop
    uploads are intentionally capped by that source size and encode to 128/32
    rather than the uncropped 512/128 targets; the handler still re-encodes and
    bounds them. The main check stays authoritative for every caller.
  - **Description indicator:** the editor shows **Source** only for built-in
    rows (the seed-owned description) and **Custom** for user, imported and new
    personas, including after editing a user description.
  - **Portable export:** **Export JSON** writes the contract persona-pack with
    media resolved to `data_url`/`image_url` via
    `exportPersonaPortableMedia`/`readPersonaMedia`; **Preview JSON** remains
    the contract projection of the current draft.
  - Upload progress uses the library's `aria-busy` status/progress labels
    (`onProgress(null → 45 → 100)`), drag/drop/paste and the keyboard crop/zoom
    dialog come from the shared picker, and remove resets avatar/tag refs.
  - Local protocol support is built into `@neuronection/assistant-ui@0.99.4`:
    its URL validators accept the exact
    `persona-media://asset/<sha256>[/thumb]` scheme (still rejecting remote
    origins, credentials, queries, hashes, traversal and malformed ids) so
    picker previews and library avatars/tags render local protocol URLs with no
    in-repo patch-package fork. Contract mapping for desktop IPC/preview
    continues to use the shared `personaMediaToContract`/`personaMediaFromContract`.
- **A11y/i18n**: shared pickers use radio/combobox semantics and 44 px
  `max-sm` targets, fieldsets/legends for icon/accent/tool groups remain where
  the library renders them, labelled fields, `role=alert` inline errors, no
  colour-only signal, every string in `TEXT` across the six dictionaries, and
  persona names/descriptions rendered as data (never `t()`). Card grid and
  editor are in axe scans.
- **Picker actions**: picker rows (header popover, dialog, compact inline
  panel) are select-only. The adapters no longer declare or forward
  `onCreate`/`onDuplicate` props, so no per-row Duplicate or New persona footer
  renders; Manage personas remains exposed and opens Settings → Personas.
  Duplicate stays on the list cards and editor. The compact panel keeps its
  460 px max height.

## Legacy free-text prompt and imported rows

There is no lazy import of `metadata.systemPrompt`: conversations with free-text
instructions and no pin stay on the old prompt path, and the flag off is the
rollback kill-switch. Existing “Custom (imported)” rows (provenance
`importedFromConversationId`) remain readable and read-only for update/delete.

## Tests

- `tests/persona-media.test.ts` — media hardening: caps, pre-decode length,
  magic/corrupt/animation/dimension/pixel/decompression, metadata strip and
  canonical re-encode
- `tests/persona-media-upload.test.ts` / `persona-media-store.test.ts` — plan
  253 upload downscale/PNG shrink + JPEG/WebP thumbnail seam/thumb validation/
  5 MiB cap, content-addressed store, rate/in-flight/aggregate quota guards,
  create + boot/orphan cleanup, same-bytes kind thumbnail resolution, duplicate
  sharing, portable export, hardened bundle backup/restore, rollback flag
- `tests/persona-media-ipc.test.ts` / `persona-media-protocol.test.ts` — media
  IPC validation/scope/rollback/codegen and `persona-media:` protocol/CSP
  traversal/unknown/cross-profile security
- `tests/persona-render.test.ts` — corpus parity, malicious templates,
  `workspace.name` fallback
- `tests/persona-service.test.ts` — resolution chain, default precedence,
  locale/last-good, media round-trip/aggregate cap, locale provenance/review
- `tests/persona-composition.test.ts` — order, one message, flag-off identity
- `tests/persona-tools.test.ts` — resolver truth table, three re-checks,
  vendored policy-corpus applicable rows
- `tests/persona-lifecycle.test.ts` — archive/tombstone/cache
- `tests/persona-legacy-migration.test.ts` — flag-off/old-prompt no-op,
  read-only imported row compatibility and literal fallback for tricky prompts
- `tests/persona-switch.test.ts` — turn integration and attribution
- `tests/persona-ipc.test.ts` — real registry boundary: zod, scope, typed
  refusals, preload→registrar→handler contract, locale metadata
  validation/errors, flag-off inertness, switch persistence, no prompt in logs
- `tests/persona-config.test.ts` — `personas.enabled` default-on/merge/save and explicit off
- `tests/configVersion.test.ts` — schema v3 one-time persona flag migration
- `tests/personasSettings.test.tsx` — list states, search/filters, row actions
- `tests/personaEditor.test.tsx` — fields, validation, tools/skills/locale
  (source row, inherited fallbacks), dirty guards (Back, beforeunload, tab,
  hash/route/personaId), Ctrl/Cmd+S, save-error draft, axe
- `tests/personaEditorPolish.test.tsx` — identity/key-ID subtitle, description
  counter/source-custom, context row + AI settings link, unsaved-draft compare
  diff, summary rows aria-expanded/Enter/Space/`+N`/`?section=` deep link,
  Preview JSON contract validation/copy/no internal fields, sticky footer state
  matrix/Ctrl+S/reset confirmation, asset-ref save payloads, axe and six-locale
  key completeness
- `tests/personaMediaUi.test.tsx` — upload handler 5 MiB pre-check/success/
  disabled fallback/error, renderer canvas encode/crop dimensions and thumbnail
  send, picker upload wiring, protocol thumbnails in cards and picker, data-URL
  compatibility and remote-URL rejection
- `tests/persona-locale-roundtrip.test.tsx` — editor payload → real
  `PersonaService.update` provenance/review round trip
- `tests/e2e/persona-manage.spec.ts` — launcher Manage closes the picker, hides
  the launcher, opens settings and the editor input passes a hit test
- `tests/settings-map.test.ts` — `tools.personas` + the `personas` tab arrays
- `tests/adminSurface.test.ts` — empty route manifest, `n/a`, no persona admin config
