# Development

How to build, run, and debug Desktop Assistant. Architecture lives in
[architecture.md](architecture.md); the IPC surface in [ipc.md](ipc.md).

## Setup

```bash
./scripts/run-dev.sh      # bootstrap + verify-deps + dev group
                          # + prisma generate + the whole dev group
```

Under the hood (or step by step):

```bash
npm install
npm run prisma:generate   # required — src/generated/ is not committed
```

`./scripts/run-dev.sh` supports `--force` (free the dev port), `--force-stop`,
`--no-bootstrap`, `--smoke` (production build + packaged-style smoke boot in a
temp data dir) and `--help` — the same interface as the other family products.

Requires Node 26+ and a desktop environment (Electron). The Prisma CLI
reads `.env` (`DATABASE_URL`, see `.env.example`) for CLI commands only;
the app sets its datasource URL explicitly at runtime. `npm run verify`
regenerates the Prisma client, so a fresh clone works without a manual
generate step.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server (:3300) + tsc watch (main/preload) + Electron with inspector |
| `npm run lint` | ESLint (flat config, `src/`) |
| `npm run typecheck` | `tsc --noEmit` for renderer and main projects |
| `npm run test` | Vitest (`tests/`, no real Electron/keyring/network) |
| `npm run coverage` | Vitest with v8 coverage + per-directory thresholds (see [testing.md](testing.md)) |
| `npm run smoke:e2e` | Playwright smoke over the demo harness — real app, mocked providers (see [testing.md](testing.md)) |
| `npm run verify` | Prisma generate + lint + typecheck + named contract gates + coverage + Vitest + conformance + build + workflow/notices/preload checks — **the commit gate** (fresh-clone safe: it regenerates `src/generated/` itself) |
| `npm run verify:deps` | Production dependency audit (`npm audit --omit=dev --audit-level=high`), also a CI job |
| `npm run verify:workflows` | Workflow action pinning, job timeouts and the vendored assistant-ui drift script hash |
| `npm run verify:notices` | `THIRD-PARTY-NOTICES.md` freshness, LICENSE/packaging and release-asset checks |
| `npm run i18n` / `npm run check:zh-hans` | Translation completeness and the zh-Hans register gate (run when `TEXT` changes) |
| `npm run build` | Prisma generate + main/preload + renderer production builds |
| `npm run dist` | `build` + electron-builder packages (see [packaging.md](packaging.md)) |
| `npm run debug:main` | Electron with `--inspect=5858` for main-process debugging |
| `npm run app-pack -- init [dir] [--id x] [--title y]` | scaffold a valid mini-app pack manifest (`manifest.json`) |
| `npm run app-pack -- validate <file> [--bundled]` | validate a pack with the ONE shared validator; path-precise author-time errors (exit 1 on invalid) |

### AI wire debugging

Run the dev session with `DA_AI_DEBUG=1` (e.g.
`DA_AI_DEBUG=1 npm run dev`) and every agent model call logs a
`[ai-debug] llm start` line (resolved model + the bound tool names sent
to the provider) and an `[ai-debug] llm end` line (whether the response
carried `tool_calls`, plus a text preview). This separates "the model
never asked for tools" from "tool calls were lost in the stack" — e.g.
when a provider ignores function calling or a proxy strips tools.

### Verification gate

`npm run verify` — green before every commit. Tests for new behavior land
in the same commit (Vitest, `tests/`); UI changes additionally get a
manual smoke via `npm run dev`.

### Dependency patches (`patch-package`)

`npm install` re-applies `patches/*.patch` via the `postinstall` script —
keep that flow intact after dependency bumps. No patches are currently
carried: the Google chat integration runs on `@langchain/google`
(`ChatGoogle`), which emits ToolMessage images as sibling `inlineData`
parts beside the `functionResponse` natively — the hand-maintained patch
against the legacy `@langchain/google-genai` (upstream LangChainJS
#10297) was retired with the 2026-09-20 migration.
`tests/ai-gemini-tool-image.test.ts` pins the converter wire shape, so a
regression there fails the gate instead of surfacing as a model that
"cannot see" its screenshots.

## Data locations (runtime)

Everything lives under Electron's `userData` directory — Linux
`~/.config/desktop-assistant/`, macOS `~/Library/Application Support/Desktop Assistant/`,
Windows `%APPDATA%\Desktop Assistant\`:

- `conversations.db` (+ `-wal`/`-shm`, optional pre-lift `*.bak`) — SQLite via Prisma
- `config.json` — app + provider configuration (owner-only `0600`)
- `window-state.json` — overlay/desktop geometry
- `secrets.json` — encrypted keyring blobs and calendar OAuth tokens (only with an OS keyring)
- `logs/`, `tool-results/`, `file-snapshots/`, `mini-apps/`, `speech-cache/`, `persona-media/`, `capture-tmp/` — see [privacy and security](../user/privacy-and-security.md#where-your-data-lives)

Deleting the directory resets the app to first-run state; the autostart entry
lives outside it (turn off the autostart setting first). The directory name
follows the app identity.

## Reading traces: the `resumed` flag (checkpoint jumps)

When a turn pauses at a tool approval, its graph state is checkpointed
(`thread_id = <conversationId>:<tempMessageId>`, `Checkpoint` tables).
The resolver's decision resumes the run as a **new graph stream on the
same thread**: LangGraph replays the interrupted node (without
re-calling the model — the middleware caches the review) and continues.
Everything the replay emits is marked `resumed: true`:

- **Trace strips / timelines** (live): the replayed node's
  `node_started`/`node_finished` events carry `resumed: true` until the
  graph advances past it. The renderer trace store merges a resumed
  replay into the most recent non-resumed step of the same *phase* (not
  name — the replay node's name usually differs, e.g.
  `HumanInTheLoopMiddleware.after_model` vs the original
  `model_request`), so a replay renders once with a small "resumed"
  badge instead of a duplicate row. The FlowStatusCard never sees the
  flag (library type boundary — `turnEventsMap.ts`).
- **Persisted traces** (`metadata.nodeTimeline` on the assistant
  message, `GraphNodeRun.resumed` in the DB): `resumed: true` rows are
  checkpoint jumps, not extra work — when aggregating node durations or
  debugging "why did this node run twice", treat resumed rows as
  replays of the interrupt boundary, not independent executions.
- **Logs**: a resumed stream starts with the replay phase enabled, so
  the first `updates` entries of a resume run are replays; everything
  after the first processed update is fresh execution (`resumed: false`).

Duration semantics: a resumed node's `durationMs` covers only the
replay window (≈ 0 for cached reviews), not the wall time the turn
spent waiting for the user.

## Project conventions

- User-facing strings route through `src/shared/constants/text.ts`
  (`TEXT` + `interpolate`/`pluralize`); no display literals in
  components — i18n adoption stays mechanical.
- Accessibility is a family bar: axe scans (`tests/a11y-chat-app.test.tsx`,
  `tests/a11y-settings-app.test.tsx`) must stay violation- and
  exclusion-free — new UI surfaces ship with a scan; keyboard-map
  behavior (Escape ladder, Ctrl+E/Ctrl+D, Enter/Shift+Enter) is
  regression-tested in the same files.
- Renderer talks to main **only** through the preload bridge
  (`src/preload/preload.generated.ts`, emitted from
  `src/shared/ipc/registry.ts` by `scripts/generate-ipc.mjs`); adding an
  operation means a registry descriptor + handler + regenerated IPC docs
  (rules and registry: [ipc.md](ipc.md)).
- Main process owns all privileged work (fs, DB, AI, OS integration);
  renderer is untrusted and stays DOM-only.
- Schema changes: edit `prisma/schema.prisma`, regenerate the runtime
  bootstrap SQL (`npm run prisma:gensql`), bump the schema head
  (`SCHEMA_VERSION`) and append the matching ladder entry in the same
  change — existing profiles lift through it; a newer database is refused.
- Prisma 7: the generated client lives in `src/generated/prisma`
  (generator `prisma-client`, never committed). CLI config is
  `prisma.config.ts` (loads `.env` via dotenv — the CLI no longer reads
  `.env` itself; the `DATABASE_URL` datasource entry is conditional, so
  `prisma generate`/`gensql` work without one). The app talks to SQLite
  through `@prisma/adapter-libsql` (N-API — same binary serves Node
  tests and the Electron runtime; no engine binaries exist anymore).
- Window look: frameless + rounded corners is a product trait; keep
  window transparency + CSS radius working when touching `window.ts`.
  Transparency is config-driven (`window.transparent`, Settings →
  General → "Transparent window", applied live by recreating the main
  window; legacy seeds migrate to the glass default via
  `window.transparentSet`). Cinnamon still forces opaque unless config
  or `DESKTOP_ASSISTANT_OPAQUE=1|0` / `./scripts/run-dev.sh --opaque|
  --glass` says otherwise.
- GPU crash on a host with a broken system GL stack (`ld.so`
  `elf_machine_rela_relative` assertion → "GPU process isn't usable.
  Goodbye."): `DESKTOP_ASSISTANT_DISABLE_GPU=1` or
  `./scripts/run-dev.sh --no-gpu` boots with software rendering
  (`app.disableHardwareAcceleration()` in `main.ts`).
- Drag vs resize: the launcher/expanded overlay `.chat-drag-root` uses the
  JS pointer drag (`useWindowHeaderDrag` → `window:move-start`/`update`/
  `end` sends with absolute screen deltas captured in main), not CSS
  `-webkit-app-region: drag`; only real controls/overlays
  (buttons/inputs/textarea, menus, dialogs, `[data-no-drag]`) opt out.
  The expanded panel header keeps its grab cursor (`[data-as=
  'chat-panel-header']`) and draggable background. Never force a drag
  frame through `invoke` or window-relative `clientX`/`clientY` — both
  reintroduce stutter. The desktop window is a normal managed window:
  its title strip (`.da-desktop-shell [data-as='chat-panel-header']` and
  `.da-sidebar-header`) is a native `-webkit-app-region: drag` region
  with every control opted out `no-drag`, and `DesktopApp` does not call
  `useWindowHeaderDrag`; the WM handles moving, edge snapping/tiling,
  double-click maximize and edge resizing. The launcher window is
  `resizable: false` — no OS resize grips; manual resize happens through
  the in-app bottom corner handles (`ResizeHandle.tsx` →
  `window:resize-corner-*`, bounds math in `computeCornerResizeBounds`)
  which suspend the auto-resize until the next send/dismiss. X11 +
  `resizable: false`: `setSize` is a no-op (use `setBounds`) and
  `getMaximumSize()` reports the current size — never clamp resize
  targets against it. The desktop and settings windows keep native OS
  resizing.
- CSS box-shadows on full-window roots paint into the rounded-corner
  notches of a transparent frameless window (clipped haze) — the window
  edge is defined by the root `border`, not a shadow.
