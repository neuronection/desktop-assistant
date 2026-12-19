# Data model

Desktop Assistant stores everything in one local SQLite database,
`<userData>/conversations.db`, accessed through Prisma 7 in
driver-adapter mode (`@prisma/adapter-libsql`). The datasource URL is set
at runtime by `DatabaseService`; the app never depends on `.env` at
runtime (that file only serves Prisma CLI commands).

## One source, one boot path

`prisma/schema.prisma` is the **only** schema source. Two generated
artifacts derive from it:

- `src/generated/prisma` — the Prisma client (never committed).
- `src/main/resources/schema.sql` — the flattened fresh-boot DDL
  (`npm run prisma:gensql`, never edited by hand). The pipeline appends the
  SQLite-only remainder Prisma cannot express — partial unique indexes and
  CHECK constraints (`scripts/generate-schema.mjs`) — so the fresh DDL and the
  migration ladder converge; `008-personas.ts` mirrors it.

`src/main/db/` owns boot:

| Path | What happens |
|---|---|
| **Fresh boot** (`Conversation` absent) | `schema.sql` runs in one transaction, then `PRAGMA user_version = <head>` |
| **Existing head** (`user_version == head`) | Opens; the schema is already at head |
| **Older database** (`user_version < head`) | Lifted through the ladder (versions `current+1 … head`, in order); refused with `TEXT.DB_SCHEMA_UNSUPPORTED` only when the ladder cannot cover the gap |
| **Newer database** (`user_version > head`) | Refused with `TEXT.DB_SCHEMA_TOO_NEW` (never downgrade) |

A migration is a `Migration` (`version`, `name`, `statements` or `run`,
optional `notes`). The ladder is **forward-only**: exactly-once, additive,
no down migrations. Additive means `CREATE TABLE`, `CREATE INDEX`,
`ALTER TABLE … ADD COLUMN`; never rename, re-type or drop outside a flatten.
A `run` migration is for a lift that must inspect the database first
(`PRAGMA table_info`) and stay idempotent — `001-baseline-lift` is the
worked example.

**Legacy profiles:** the pre-head v0.9.0 shape (`user_version = 0`) and the
v0.10.0 shape (`user_version = 1`) both lift to head `10`. The v0 lift is the
additive v0.9→v0.10 delta followed by the v1→v2→v3→v4→v5→v6→v7→v8→v9→v10 ladder;
it never rewrites or drops user data.

**Pre-lift backup.** Before the first pending step (and before refusing an
uncrossable gap) boot copies the profile to `conversations.db.v<current>.bak`
beside it — the ladder mutates the user's only database, so a disk-full or
interrupted lift must be recoverable. The copy is taken once per version and
never overwritten. `TEXT.DB_SCHEMA_UNSUPPORTED` names it.

**`007-message-chain` (v6 → v7, data only).** Pre-branching conversations
have every message as a root (`parentId` NULL) and no `activeRootId`, so the
visible-path walk starts at the newest root and shows one message. The
migration chains each such conversation's roots in `createdAt, rowid` order,
stamps `activeChildId` down the chain, and rewrites `Conversation.activeRootId`
to the chain head (a mixed conversation — legacy roots plus a post-upgrade
message that is itself a root — is the reason the head is rewritten, not just
`parentId`). After it runs, **one root per conversation** is an invariant
(`tests/database-migration.test.ts` asserts it), and a second run is a no-op.
Fresh profiles never run it: they are created at head from `schema.sql`. A v0 database with an unrecognized shape fails
the lift and aborts initialization with the underlying error (the log names
the profile path), never silently replaced.

**Flatten policy:** folding the ladder into `schema.sql` and re-baselining
the head is only safe when every profile below the new head can still be
lifted (or the owner explicitly accepts refusing them). The flatten
re-baselined to head `1`; later additive heads are `2` (MiniAppRun.execution),
`3` (FileSnapshot), `4` (AiCall cost provenance), `5` (AiCall turn context),
`6` (ClipboardEntry), `7` (message-chain backfill, no schema change), `8`
(local personas: six tables, conversation pin, AiCall attribution, partial
uniques and built-in seeds), `9` (`Persona.avatar`/`Persona.tags`), `10`
(built-in seed icon/accent normalization, data only) and `11`
(`PersonaMediaAsset` metadata for local content-addressed persona media).
`tests/fixtures/schema-v0.9.0.sql` and the
pre-flatten schema snapshot are historical snapshots used by the lift tests.

**`008-personas` (v7 → v8).** `Persona` (scoped identity + tombstone),
`PersonaVersion`/`PersonaLocale` (immutable content), `PersonaToolRule`,
`PersonaSkillDefault`, `PersonaDefault`; `Conversation.personaId`,
`personaLocale`, `promptImportedAt`; `AiCall` persona/version/locale,
prompt hash, skill versions, bound tools, policy hash and fallback columns.
(The design's `legacySourceConversationId`/`legacyPromptMigratedAt` names are
spelled `importedFromConversationId`/`promptImportedAt`: the source
marker gate bans the marker word in `src`, and the semantics are identical.)
The legacy `Conversation.metadata.systemPrompt` is **not** migrated here (the
import is lazy in T2). Partial uniques are scope-scoped and ignore tombstones;
the built-in seeds are insert-only and idempotent by `seedKey`. The lifecycle
and JSONB inventories live in `contracts/data-model.*.txt`.

**`009-persona-media-tags` (v8 → v9).** Adds `Persona.avatar` (nullable
`JSONB`, stored as `{ dataUrl }`, png/jpeg/webp data URL ≤ 96 KiB decoded) and
`Persona.tags` (`JSONB NOT NULL DEFAULT '[]'`, array of `{ label, icon?,
imageUrl? }`, max 8, labels trimmed 1–32 and unique case-insensitively, `icon`
≤ 16, `imageUrl` png/jpeg/webp ≤ 32 KiB decoded). Existing rows read as
`avatar = null` and `tags = []`; the migration is additive and idempotent.

**`010-persona-seed-icon-accent` (v9 → v10, data only).** Normalizes existing
built-in seed rows (`seedKey` in `desktop-general`, `desktop-research`,
`desktop-focus`) to the contract icon/accent tokens; user rows are untouched.
Because it is data-only it has no in-place down step: rollback is restoring the
pre-lift `conversations.db.v9.bak` written by boot (tested upgrade → restore →
re-upgrade in `tests/persona-migration.test.ts`) or re-running the ladder
(idempotent).

**`011-persona-media-assets` (v10 → v11).** Adds `PersonaMediaAsset` (`sha256`,
`kind` avatar/tag, content-type/width/height/bytes, thumbnail metadata; unique
per `(sha256, kind)` with a kind CHECK and 64-char sha256 CHECK) for local
persona media blobs stored under `userData/persona-media/`. Additive and
idempotent; rollback restores the pre-lift `conversations.db.v10.bak` written by
boot or drops the table (`downMigration011`, test-only round-trip helper). The
existing `Persona.avatar`/`tags` JSON now also carries `{ assetId, url? }` refs
alongside `data_url`/`imageUrl`.

`PersonaLocale.source`, `sourceHash`, `reviewedBy` and `reviewedAt` (created in
v8) now back machine provenance and audited locale review; no new columns or
schema version were required. `PersonaVersion.defaultLocale` is the editable
source-language column (validated against the canonical shipped locales on
create/update); changing it updates the locale source base and review staleness
without a migration.

**Convergence guarantee:** `tests/database-migration.test.ts` boots a
fresh DB and an existing head DB and asserts identical table, column and
index sets, plus data survival. The schema drift wall separately compares
the parsed `schema.sql` against runtime `PRAGMA` introspection; it accepts
the partial-index `WHERE` predicates added by `scripts/generate-schema.mjs`.

## SQLite runtime (D5)

`openDatabase` applies the runtime contract once at open:

```
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
```

The app never writes raw `PRAGMA` statements elsewhere; runtime
behaviour belongs to the open path.

## Conventions law

### D1 — IDs and timestamps

- Every `id` is `String @id @default(cuid())` except join/identity tables
  whose natural key is the primary key (`AppInstanceStatus(appId, kind)`,
  `MiniAppSandboxState(packId, key)`, the checkpoint tables).
- Timestamps are `DateTime @default(now())` (a UTC instant). `updatedAt`
  exists only on mutable rows (`@updatedAt`).
- No string dates. Never compare a Prisma `DateTime` against SQLite
  `datetime()` TEXT output in raw SQL — Prisma binds it as an epoch
  integer.

### D2 — Closed vocabularies

Every new `status`/`kind` column is `String` plus a zod enum exported
from `src/shared/schema/vocab.ts`. Never introduce a new Prisma enum
(SQLite charges nothing for the string; the vocab module is the gate).
The existing `MessageRole` and `MemorySource` Prisma enums stay as they
are.

| Column | Vocabulary |
|---|---|
| `Embedding.kind` | `message`, `memory`, `doc-chunk` |
| `Notification.kind` | `system`, `schedule`, `pack-run`, `download`, `memory`, `tool` |
| `Notification.severity` | `info`, `success`, `warn`, `error` |
| `Notification.clickAction` | `none`, `open-conversation`, `open-settings`, `open-pack-report`, `open-path` |
| `AppInstanceStatus.kind` | `tool`, `mcp`, `pack` |
| `AppInstanceStatus.status`, `ConnectorAccount.status` | `ok`, `degraded`, `failing`, `stale` |
| `Automation.lastOutcome` | `ok`, `failed`, `skipped` |
| `ConnectorAccount.connectorKind` | `google-calendar`, `nextcloud`, `email`, `generic` |
| `ConnectorAccount.authKind` | `oauth2`, `app-password`, `token` |

`Schedule.kind` (`prompt` / `mini-app`) is a legacy column; its
vocabulary is owned by the schedule model in `src/shared/schedules.ts`.

### D3 — JSON envelope registry

Every `Json` column has a zod schema in `src/shared/schema/<name>.ts`
with a matching exported type (`src/shared/schema/index.ts` is the
registry barrel), and the write path validates before storing. Rules:

- `passthrough()` — unknown fields round-trip, never crash.
- Fields are added additively; no shape-breaking edits.
- A `v: number` field only on envelopes expected to revolve
  (`MiniAppProposal.payload` already qualifies).
- Read paths parse leniently with defaults; a malformed row degrades, it
  never bricks a surface.

The columns covered by the convention:

| Column | Envelope |
|---|---|
| `Message.metadata` | `turnMetadata` (turn trace, artifacts, node timeline, provenance) |
| `Message.attachments` | `attachmentList` |
| `Conversation.metadata` | `conversationMetadata` (model override, per-conversation speak) |
| `Schedule.spec` | `scheduleSpec` |
| `Memory.tags`, `Memory.mergedFrom` | `memoryTags`, `memoryProvenance` |
| `MiniAppRun.totals` | `miniAppRunTotals` |
| `MiniAppRun.execution` | `miniAppRunExecution` (decision/LLM provider+model resolved at start) |
| `MiniAppRunItem.evidence` | `miniAppItemEvidence` |
| `MiniAppProposal.payload` / `outcome` | `miniAppProposalPayload` (v1) / `miniAppProposalOutcome` |
| `Notification.payload` | `notificationPayload` |
| `Automation.trigger` / `action` | `automationTrigger` / `automationAction` |
| `ConnectorAccount.scopes` | `connectorScopes` |
| `ToolResult.imagePaths` | `imagePathList` |
| `CommandInvocation.args` | `commandArgs` (`{ argv: string[] }`) |
| `MiniAppSandboxState.value` | `sandboxStateValue` |

`TurnMetadata` is defined in
`src/shared/schema/turnMetadata.ts` (re-exported by
`src/shared/turns.ts` for turn-layer imports); all other envelope types
stay with their domain modules and their schemas are typed against
them. `MiniAppProposal.payload` carries `v` (currently `1`); every other
envelope is additive-only without a version field. Writers validate
(`validate*` / `validateX`), readers parse leniently
(`parse*` / `parseX`, defaults on malformed rows).

### D4 — Config versioning

`config.json` carries `schemaVersion` (currently `4`,
`src/shared/config/configVersion.ts`; v2 stores price rows as integer
micros and drops the v1 float keys on load; v3 enables `personas.enabled`
once for profiles persisted before personas were on by default; v4 flips
the old persisted Trusted-workspace default `stateChanging: 'never'` to
`standard` once for the Cautious default). Load = parse → run pending
upgrade functions (transient) → strip unknown keys → serve → persist the
normalized config. Save = `sanitizeConfigForSave` (zod envelope parse +
shape strip) only; unknown keys never reach disk. Upgrade functions live
in `CONFIG_UPGRADES` and are deleted at each flatten, exactly like the
DB ladder.

### D6 — Retention is explicit

One boot prune pass owns every table that can grow:
`runRetentionPrune` (`src/main/db/retention.ts`) reads
`AppConfig.behavior.retention`. Every window is explicit; `null` means
**keep all**, never silent deletion. Each table fails soft so one bad
query cannot block boot.

| What | Default |
|---|---|
| LangGraph checkpoints + writes | 7 days |
| `GraphNodeRun` rows | 7 days |
| `Notification` rows | 30 days |
| `ToolResult` rows + image files | 7 days |
| `AiCall` rows | keep all (`null`) |
| `ToolCall` rows | keep all (`null`) |
| `FileSnapshot` rows + blobs | 7 days or 200 MB (oldest first) — `FileSnapshotService.prune()` at boot |
| `ClipboardEntry` rows | unpinned: 24 h or 200 entries (pinned exempt) — sweeps at boot, every 10 min and after capture |
| `CommandInvocation` rows | keep all (`null`) |
| `MiniAppRun` rows | newest 50 finished per pack (paused/interrupted kept) — separate run-retention domain |
| `MiniAppQuarantine` | 30 days, plus the user-armed empty — separate quarantine domain |

The drift wall (`tests/schema-drift.test.ts`) parses `schema.sql` and
compares tables, columns/types and indexes against a booted database with
`PRAGMA` introspection.

### D7 — Indexes are query-backed

Every index names the query it serves in the migration's `notes` (or the
schema comment for legacy indexes). No speculative indexes.

| Index | Query |
|---|---|
| `Message(conversationId)` | transcript load for one conversation |
| `Message(conversationId, parentId)` | branch tree: children of a message |
| `Message(createdAt)` | recency scans |
| `Embedding(kind, refId, model)` unique | embedding upsert/lookup for one subject |
| `Notification.dedupeKey` unique | dedupe upsert by stable event key |
| `Notification(createdAt)` | inbox list newest-first |
| `AppInstanceStatus(appId, kind)` PK | instance status lookup |
| `Automation(enabled)` | enabled-rule scan by the automation runner |
| `Schedule(enabled)` | timer-wheel load |
| `DocChunk(path, chunkIndex)` unique, `DocChunk(root)` | docs re-index and per-root search |
| `MiniAppRun(packId, updatedAt)` | per-pack run history + retention |
| `MiniAppRunItem(runId)` / cache key | report load / fingerprint checkpoint lookup |
| `MiniAppProposal(packId, updatedAt)` | proposal list + retention |
| `MiniAppQuarantine(packId, movedAt)` / `(runId)` | quarantine manager / run-scoped restore |

## Conversation branching

The family branching contract is pointer-based (ai-features §8):

- `Message.parentId` — the branch parent (`NULL` = root).
- `Message.activeChildId` — the selected child at this level.
- `Conversation.activeRootId` — the root of the visible path.

Creation writes the invariant: the first message in a conversation becomes
`activeRootId`; every later message is created under the current active
tip and the tip's `activeChildId` points at it. Edit creates a new USER
sibling under the edited message's parent and flips that level; regenerate
creates a new assistant sibling under the target USER and flips that
parent; select flips exactly one pointer. The old subtree is retained and
switchable. A late assistant write activates only when its parent is still
the childless active tip (or, for regenerate, the explicitly selected
target), so an edit/select made during a turn never gets overwritten.
Existing legacy rows are roots (`parentId = NULL`); there is no
legacy back-chain.

The **visible conversation is the active-path walk** from
`activeRootId` following `activeChildId` (newest-sibling fallback,
cycle-safe). `MessageService.getMessagesByConversation` returns that path;
`getMessageTree` returns every node. Every returned message is decorated
with `parentId`, `activeChildId`, `childIds`, `variantIndex` (0-based
sibling position), `variantCount` and `siblingIds` (oldest first). Branch
subtrees stay persisted and out of the visible list/context until selected.
`ConversationService` applies the same active-path walk, so the renderer's
conversation payload never carries hidden variants.

Branch writes carry `metadata.branchedFrom` (the source USER for an edit;
the replaced assistant or target USER for a regenerate).

### Per-branch LangGraph threads (health H2 ruling)

A turn's checkpoint thread is derived from its anchor before the model
runs (`src/main/turns/branchThreads.ts`):

- original spine → bare `conversationId`;
- deepest non-first-born USER variant on the anchor chain → `conversationId:editedUserId`;
- otherwise root-most non-first-born assistant variant → `conversationId:parentUserId`;
- a regenerate under a user that already has replies → `conversationId:userId`.

A fresh turn deletes any abandoned pause on its derived thread before
running (a stray send supersedes it); an approval that is still open keeps
running on its own branch. Checkpoint retention (`runRetentionPrune` and
`PrismaCheckpointSaver.prune`) derives the owning conversation from both
thread forms (`id` and `id:branchTip`) and treats owner-less threads as
orphans; row age remains a fallback.

### Single-flight

`TurnManager` locks one streaming turn per conversation. A second send on
the same conversation (including a branch intent) is queued and returns
`{ queued: true }`; it starts after the active turn settles. A turn for a
different conversation is still rejected while one is active (the existing
cross-conversation behavior is unchanged).

## Tables

| Model | Purpose | Notes |
|---|---|---|
| `Conversation` | Chat sessions | `title`, `isArchived`, `metadata` (model override, per-conversation speak), `activeRootId` (branching pointer) |
| `Message` | Messages | `role` (user/assistant/system), `attachments`, `metadata` (turn trace, artifacts, node timeline), `error`, `parentId`/`activeChildId` (branch tree) |
| `AiCall` | AI audit | `task`, `providerId`, `model`, `resolvedModel`, `durationMs`, `outcome`, optional `inputTokens`/`outputTokens`, and the call-time cost provenance (`costMicros`, `usageSource`, `estimateMethod`, `priceSource`, `priceVersion`) |
| `ToolCall` | Tool audit | `tool`, `argsHash` (args are hashed, never stored), `outcome`, `durationMs`, `approvedBy`, `mcpServer` |
| `ToolResult` | Durable tool results | Full `text` + `imagePaths`; survives restarts until age-pruned |
| `Message_fts` | FTS5 index over `Message.content` | External-content table + insert/delete/update triggers; `rebuild` at boot; message content search falls back to LIKE if unavailable |
| `ClipboardEntry` | Encrypted clipboard history | `ciphertext` (base64 of `safeStorage.encryptString`, never plaintext), `pinned`, `createdAt`; unpinned rows pruned at 24 h / 200 entries, pinned rows survive until unpinned |
| `FileSnapshot` | Pre-write file states (undo) | `path`, `sha256` (content-addressed blob under `userData/file-snapshots`), `size`, `existed` (false = the write created the file; revert deletes it) |
| `Checkpoint` / `CheckpointWrite` | LangGraph checkpoints | `threadId` = bare `conversationId` on the spine or `<conversationId>:<branchTipId>` on a branch; schema-locked to LangGraph's contract |
| `Memory` | Persistent memory | `source` (user/assistant), `tags`, `mergedFrom` provenance |
| `GraphNodeRun` | Node telemetry | `flow`, `threadId`, `node`, `outcome`, `durationMs`, `resumed` |
| `CommandInvocation` | Command history | `commandId`, `kind`, `source`, `outcome`; args for read-only builtins only |
| `Schedule` | Scheduled prompts + scheduled mini-app runs | `spec` JSON, IANA `timezone`, `lastRunAt`/`lastOutcome`, dedicated `conversationId`; `kind` (`prompt` / `mini-app` with `packId` + `rootPath`) |
| `DocChunk` | Local docs index | `root`, `path`, `mtimeMs` (float), `chunkIndex`, `text`; unique on `(path, chunkIndex)` |
| `MiniAppRun` | Mini-app assessment runs | `packId`/`packVersion`/`rootPath`/`configHash`/`engineId` fingerprint, `status`, `totals` JSON, token/call counters; `disallowArm` marks scheduled report-only runs |
| `MiniAppRunItem` | Per-item verdict checkpoints + cache | cache key `(packId, packVersion, configHash, engineId, fingerprint)`; `decidedBy`, `evidence` JSON |
| `MiniAppFeedback` | User overrides | unique per `(packId, rootPath, relPath)` |
| `MiniAppProposal` | HITL Class-B arming | `pending → approved/rejected → executed/failed/aborted`; payload/outcome JSON |
| `MiniAppQuarantine` | Quarantine records | origin/quarantine paths, `movedAt`/`restoredAt`; the only automatic deletion |
| `MiniAppWindow` | Declarative report windows | one per pack, closed by disable/remove/kill-switch/quit |
| `MiniAppSandboxRun` / `MiniAppSandboxCall` | T2 sandbox audit | process lifecycle + one row per capability call |
| `MiniAppSandboxState` | T2 pack state | `(packId, key)` → JSON value |
| `Embedding` | Semantic ranking store | `kind`/`refId`/`model`, `dims`, `contentHash`, `vector` bytes; unique per `(kind, refId, model)` |
| `Notification` | Persisted notification inbox | `kind`, `severity`, `title`, `body`, `payload` (carries `count` for dedupe bumps), `sourceRef`, closed `clickAction`, unique `dedupeKey`, `readAt`; written only by `NotificationService` and pruned by the boot retention pass |
| `AppInstanceStatus` | Per-instance health | PK `(appId, kind)`, shared status vocabulary, last success/failure + consecutive failures + `lastError`; written by `AppInstanceStatusService` from MCP health, pack reconcile/self-disable and run outcomes. `needs-config` / `needs-secret` are derived at read time, never stored. |
| `Automation` | Event automations | `trigger`/`action` JSON envelopes, `enabled`, `lastFiredAt`, `lastOutcome` |
| `ConnectorAccount` | Connector metadata | `connectorKind`, `label`, `authKind`, `keyringRef` (a reference, never a token), `expiresAt`, `scopes` JSON, `status` |

## Full-text search

Three external-content FTS5 indexes are bootstrapped outside Prisma (they
are not in the schema file):

- **`Memory_fts`** — over `Memory`, porter/unicode61, kept in sync by
  insert/update/delete triggers created in `MemoryService.setup()`; a `rebuild`
  runs on first use each boot.
- **`DocChunk_fts`** — over `DocChunk` in `DocsIndexService`, same trigger-sync
  pattern.
- **`Message_fts`** — over `Message.content` in `MessageService.setup()`, same
  triggers; rebuilt at boot. Message search reads it with a recursive active-path CTE so
  superseded edit branches are not returned.

Search prefers FTS5 MATCH with rank/snippet and falls back to a local `instr` substring scan when an
index is unavailable. The shared MATCH-query builder is
`buildFtsQuery` (`src/main/services/fts.ts`). New full-text needs must reuse
this external-content pattern; never add a parallel design.

## Do not break

- `Checkpoint`/`CheckpointWrite` are LangGraph's contract — additive
  columns only.
- `MiniAppRun*` fingerprint identity (`packId, packVersion, configHash,
  engineId, fingerprint`) — run resume depends on it byte-identically.
- The `Memory_fts`, `DocChunk_fts`, `Message_fts` / `DocChunk_fts` external-content + trigger pattern.
- Keyring is the ONLY secret store: no schema column ever holds secret
  material (`ConnectorAccount.keyringRef` holds a reference).

## Adapter notes

- SQLite runs through `@prisma/adapter-libsql` (N-API). One prebuilt
  binary serves both Node/vitest and the Electron runtime — do not swap in
  `better-sqlite3`, whose V8-ABI builds cannot serve both runtimes.
- There are no query-engine binaries in Prisma 7; the old
  `PRISMA_QUERY_ENGINE_LIBRARY` discovery is gone.
- The CLI config is `prisma.config.ts` (loads `.env` via dotenv).
