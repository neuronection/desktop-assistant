# Personas (plan 87d)

Desktop personas are local, versioned prompt overlays. They narrow tone,
role and behavior and can narrow the native tool set; they never grant a
tool, a model, a provider or a secret.

## Runtime path (T2)

`TurnManager` resolves a persona once per turn and freezes the snapshot:

1. pinned `Conversation.personaId`, else
2. the user default (`PersonaDefault` scope `user`, or
   `config.personas.defaultPersonaId`), else
3. the built-in default (`desktop-general`).

A conversation with free-text `metadata.systemPrompt` and no pin is imported
once into the private “Custom (imported)” persona on first enabled use (T3;
`personas:ensure-conversation`, the settings/IPC chapter below). Without
import it would stay on the existing prompt path. The flag
`config.personas.enabled` defaults **on**; `false` is the rollback kill-switch,
where off is byte-identical to the previous prompt composition and reads
`metadata.systemPrompt` exactly as before. Config schema v3 flips profiles
that persisted the RC default `false` once; after v3 an explicit `false` is
respected and never overwritten.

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
the Apps tab and the existing command/app-layer policy. A persona never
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

`config.personas` is `{ enabled: boolean; defaultPersonaId: string | null }`,
default `{ enabled: false, defaultPersonaId: null }`. The typed channels live in
`src/shared/ipc/registry.ts` and `src/main/ipc/personas.ts`; every request is
validated once by the registry's zod schema before a handler runs.

| Channel | Scope | Purpose |
|---|---|---|
| `personas:bootstrap` | launcher, desktop, settings | one-round-trip rows/default/pin/catalog |
| `personas:list` / `personas:get` | settings | list rows / full detail |
| `personas:create` / `:update` / `:delete` / `:duplicate` | settings | local user CRUD (new version per save) |
| `personas:set-default` | settings | owner default, else built-in fallback |
| `personas:preview` | settings | render with sample values only |
| `personas:ensure-conversation` | launcher, desktop | lazy legacy import |
| `personas:set-conversation` | launcher, desktop | switch the conversation pin |

Expected refusals are typed results (`read_only`, `duplicate_name`,
`copyable_false`, `tool_unavailable`, `persona_unavailable`,
`approval_pending`, `disabled`, `not_found`, `invalid_locale`,
`duplicate_locale`, `prompt_unsupported`), not stack traces. Locale rows accept
only the canonical set (`en/el/es/de/fr/zh-Hans`), are validated for BCP-47 and
field lengths in the main process, and are returned in both the detail view and
list rows. The flag off short-circuits before a persona read; `bootstrap`
returns `enabled: false` and the writes return `disabled`.

## Avatar and tags (data layer)

`Persona.avatar` (nullable JSON `{ dataUrl }`) and `Persona.tags` (JSON array
`[{ label, icon?, imageUrl? }]`, default `[]`) are additive columns landed by
schema v9 (`009-persona-media-tags`; existing rows read `avatar: null`,
`tags: []`). Types (`PersonaAvatar`, `PersonaTag`) appear on list and detail
views; create/update accept optional `avatar` and `tags`.

- **Avatar**: `data:image/(png|jpeg|webp);base64,...`, decoded ≤ 96 KiB
  (`200000`-char ceiling at the IPC zod boundary), magic bytes must match the
  declared MIME. `update` with `avatar: null` clears it; omitting it leaves the
  current avatar.
- **Tags**: at most 8; `label` is trimmed to 1–32 chars and must be unique
  case-insensitively per persona; optional `icon` is trimmed ≤ 16 (empty
  dropped); optional `imageUrl` uses the same data-URL/MIME/magic check with a
  decoded cap of 32 KiB (`80000`-char ceiling at IPC; empty dropped). Omitted
  `tags` leaves the current list; an array replaces it (`[]` clears).
- The zod boundary (`personaCreateSchema`/`personaUpdateSchema`) enforces shape,
  counts and length ceilings; `PersonaService` enforces MIME/base64/magic,
  decoded size, trimming, uniqueness and length limits, returning the typed
  `invalid_input` result shape (reasons `avatar_*`, `tag_*`, `tags`,
  `duplicate_tag`). `duplicate` copies both fields.

## Settings UI (T5)

Settings → **Personas** is a `tools`-group tab, enabled only while
`config.personas.enabled` is true; off means no nav item, no route and no
persona read. The shipped nav and the vendored `contracts/settings-map.json`
declare the same `personas` tab and `tools.personas` domain.

- **List**: `SettingsPageHeader` + `AdminResourceTable` over
  `personas:list`, with name/description/reply-language search, scope/status
  filters, default/scope/archived badges and Edit, Duplicate, Make default and
  Delete row actions. Loading, empty, filter-empty and load-error/Retry are
  explicit states; a failed action reports inline without hiding the list.
- **Editor**: a full page (`PersonasTab` → `PersonaEditor`), not a modal:
  name (unique per user, 1–40), description (≤120), curated icon + token accent,
  `TemplatePromptField` instructions (variable chips, 4,000-byte soft warning,
  8 KiB hard cap, unknown/unclosed tokens named, sample-only preview),
  reply language (`Auto` + the six shipped locales), language notes (≤500),
  native `ToolAccessMatrix` (the persona narrows `personaSelectable` tools; it
  never grants; destructive rows still approve), app-skill `Always`/`Off`,
  six locale-metadata rows (editable name/description/language notes for
  `en/el/es/de/fr/zh-Hans`; an empty row inherits the source text and an empty
  name with content is blocked), personal default switch and version history
  with `TextDiffView`.
- **Write path**: create/update through the typed `personas:*` IPC; built-in
  and imported rows are read-only; a save error keeps the draft; dirty edits
  guard Back, `beforeunload` and Ctrl/Cmd+S. Locale metadata is written with
  the persona version: `PersonaLocale` rows are immutable per version with
  `revision = 1` and a SHA-256 over `locale:name:description:languageNotes`.
  Instructions stay shared and English-only in v1; a localized prompt field is
  refused with the typed `prompt_unsupported` error.
- **A11y/i18n**: fieldsets/legends for icon, accent and tool groups, labelled
  fields, `role=alert` inline errors, no colour-only signal, every string in
  `TEXT` across the six dictionaries, and persona names/descriptions rendered
  as data (never `t()`).

## Legacy prompt import (§6.6)

On the first enabled use of a conversation whose `metadata.systemPrompt` is
non-empty and whose `personaId`/`promptImportedAt` are NULL, one transaction
creates a `scope='user'`, `ownerId='local'`, `copyable=true` persona named
“Custom (imported)” (suffixed if a prior import holds that name), one immutable
version carrying the exact legacy text, and pins the conversation with
`promptImportedAt`. The unique `importedFromConversationId` index makes two
windows converge on one persona/version; the metadata copy stays readable and
unchanged and is never composed alongside the persona. Imported rows are
read-only for update/delete until the later cleanup release. A conversation
without a prompt is untouched; the flag off is a no-op.

## Tests

- `tests/persona-render.test.ts` — corpus parity, malicious templates
- `tests/persona-service.test.ts` — resolution chain, locale/last-good
- `tests/persona-composition.test.ts` — order, one message, flag-off identity
- `tests/persona-tools.test.ts` — resolver truth table, three re-checks
- `tests/persona-lifecycle.test.ts` — archive/tombstone/cache
- `tests/persona-legacy-migration.test.ts` — one-time import, idempotency,
  two-window race, read-only imported row, untouched no-prompt conversation
- `tests/persona-switch.test.ts` — turn integration and attribution
- `tests/persona-ipc.test.ts` — real registry boundary: zod, scope, typed
  refusals, locale metadata validation/errors, flag-off inertness, switch
  persistence, no prompt in logs
- `tests/persona-config.test.ts` — `personas.enabled` default-on/merge/save and explicit off
- `tests/configVersion.test.ts` — schema v3 one-time persona flag migration
- `tests/personasSettings.test.tsx` — list states, search/filters, row actions
- `tests/personaEditor.test.tsx` — fields, validation, tools/skills/locale,
  dirty guard, Ctrl/Cmd+S, save-error draft, axe
- `tests/settings-map.test.ts` — `tools.personas` + the `personas` tab arrays
- `tests/adminSurface.test.ts` — empty route manifest, `n/a`, no persona admin config
