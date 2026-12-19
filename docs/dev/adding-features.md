# Adding features

This page is a set of recipes. Each one lists the files that must change
together — the repo's rule is that a unit of work updates its docs and
tests in the **same commit**.

Before starting, run the verification gate once so you know the baseline
is green:

```bash
npm run verify
```

## Module placement

| Work | Goes in |
|---|---|
| Privileged logic (fs, DB, OS) | `src/main/services/` |
| Model I/O | `src/main/ai/` (gateway + factory only) |
| New renderer↔main operation | `src/shared/ipc/registry.ts` descriptor + handler registrar + `npm run generate-ipc` |
| Settings UI | `src/renderer/settings-react/` |
| Chat overlay UI | `src/renderer/chat-react/` |
| Turns / streaming | `src/main/turns/` (TurnManager) |
| Behavior / hotkeys | `config.behavior` + `HotkeyAction` |
| Cross-process constants/types | `src/shared/` |
| User-facing strings | `src/shared/constants/text.ts` |

## Recipe: a new IPC operation

1. Add a descriptor to `src/shared/ipc/registry.ts` (channel, direction,
   role scope, zod request schema, bridge method, summary) and, when it drives
   a new typed API shape, extend `ElectronAPI` in `src/shared/types.ts`.
2. Register the handler in the matching `src/main/ipc/<domain>.ts` module (or
   `ipc-handlers.ts`; keep domain grouping); the validating wrapper enforces
   the descriptor schema and window role.
3. Run `node scripts/generate-ipc.mjs` to regenerate
   `src/preload/preload.generated.ts` and the row in [ipc.md](ipc.md).
4. Test the handler (mocked Electron) and, if it drives UI, the
   event-driven renderer path (see [testing.md](testing.md)).

For main → renderer pushes, register the listener method in preload
(never raw `ipcRenderer.on` in feature code) and document the channel.

## Recipe: a new native tool

1. Create `src/main/ai/tools/native/<name>.ts` with a
   `NativeToolDefinition` (name, description, zod `schema`, `risk`,
   `category`, `summarize`, `exec`; `pathArgs` for filesystem paths).
2. Register it in `native/index.ts`.
3. Test exec behavior and the policy/risk expectation.
4. If it writes files, append the `[artifact]` marker
   (`src/shared/artifacts.ts`).
5. Update the user [tools guide](../user/tools-and-approvals.md).

Full details: [tools-and-policy.md](tools-and-policy.md).

## Recipe: a new setting

1. Add the field to the relevant interface in
   `src/shared/config/AppConfig.ts` and to `DEFAULT_CONFIG`.
2. Merge it in `mergeWithDefaults` (deep-merge the section; add a
   migration if a legacy shape must be upgraded).
3. Add strings to `src/shared/constants/text.ts`.
4. Add the control to the right settings tab; use the library components
   (`SegmentedTabs`, `Card`, form primitives) and `--as-*` tokens.
5. Persist through the existing `config:save` path — settings write the
   whole config, so after any provider write the settings window must
   `adoptMainConfig()` or a later Save clobbers it with a stale draft.
6. Add a config-merge test and a settings-render test.
7. Update the user [settings reference](../user/settings.md).

## Recipe: a new AI task

1. Add the value to `AiTask` (`src/shared/types.ts`) and to
   `DEFAULT_CONFIG.taskAssignments`.
2. Define its fallback rule (most tasks fall back to chat; translation
   does not).
3. Route the call through the gateway with `task: AiTask.X` so it is
   audited.
4. Add the assignment row to the API tab (`API_TASK_*` strings).
5. Test resolution and audit.

See [ai-layer.md](ai-layer.md).

## Recipe: a new settings panel or chat surface

1. Build the component with `@neuronection/assistant-ui` primitives; check
   the family UI guidelines and the local assistant-ui notes first.
2. Route all strings through `text.ts`.
3. Use `SegmentedTabs` for sub-navigation; single-section panels render
   flat.
4. Add an axe scan (`tests/a11y-settings-app.test.tsx` or
   `tests/a11y-chat-app.test.tsx`) — exclusion-free.
5. If it is event-driven, add the end-to-end jsdom event test.

See [renderer-and-windows.md](renderer-and-windows.md).

## Recipe: a schema change

1. Edit `prisma/schema.prisma`.
2. `npm run prisma:gensql` (regenerate `src/main/resources/schema.sql`).
3. Bump `SCHEMA_VERSION` in `src/main/db/migrations/index.ts` and append
   the matching `Migration` for existing profiles (`statements` for plain
   DDL, `run` when the lift must inspect PRAGMA first). The ladder is
   additive and forward-only; a database above the head is still refused.
4. Add database tests: fresh boot stamps the head, a below-head profile
   lifts with its data intact, a newer database is refused.
5. Update [data-model.md](data-model.md).

See [data-model.md](data-model.md).

## Vocabularies & typing

Two shapes, by domain — pick by where the value lives, not by taste:

- **Contract vocabularies** — anything that crosses a wire or mirrors
  the family contract (pack verdicts, run statuses, override actions,
  launch-option types): a **string-literal union type** derived from the
  contract-generated vocabulary, one named type per vocabulary
  (`type PackVerdict = (typeof PACK_VERDICTS)[number]`), referenced
  everywhere — no inline copies at call sites, no TS `enum`. Runtime
  safety lives at the boundary: IPC requests are zod-validated and JSON
  columns carry a zod envelope (`src/shared/schema/`) with a lenient
  `parse*` reader.
- **App-internal vocabularies** — nothing on the wire: a TS `enum`
  (`AiTask`, `LLMProviderType`, `ThemeType`).

## Recipe: a new global hotkey

1. Add the value to `HotkeyAction` (`src/shared/types.ts`).
2. Add a `DEFAULT_HOTKEYS` / `DEFAULT_CONFIG.hotkeys` entry.
3. Add the `executeAction` case in `HotkeyService`.
4. Add the renderer listener through the preload bridge if it targets the
   launcher.
5. Surface it in the Hotkeys tab and test registration.

## Before committing

```bash
npm run verify   # prisma generate + lint + typecheck + contract gates + coverage + vitest + conformance + build + workflow/notices/preload checks
```

Then:

- Run `npm run i18n` and `npm run check:zh-hans` when `TEXT`/dictionaries change.
- Update the matching docs page(s) here and `docs/user/` if user-visible.
- Add a `CHANGELOG.md` entry under `## [Unreleased]`.
- Update `docs/STATUS.md` if the change moves a tracked area.
- Commit only what you intend; never commit secrets.
- Do not push unless explicitly asked.

For concurrent work, use git worktrees and follow the repository
development workflow for the bootstrap and ff-only merge-back protocol.
