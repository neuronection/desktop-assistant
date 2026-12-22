# Developer overview

Desktop Assistant is an Electron application: a privileged Node **main**
process, one or two sandboxed **renderer** windows, and a typed **preload**
bridge between them, backed by local SQLite. Read this page for the map,
then jump into the page you need.

## Where to start

| If you are… | Read |
|---|---|
| New to the codebase | [architecture.md](architecture.md), then [development.md](development.md) |
| Contributing a change | [contributing.md](contributing.md), then [testing.md](testing.md) |
| Adding a renderer↔main operation | [ipc.md](ipc.md) and [adding-features.md](adding-features.md) |
| Touching models, providers or prompts | [ai-runtime.md](ai-runtime.md) and [ai-layer.md](ai-layer.md) |
| Touching tools, approvals or policy | [tools-and-policy.md](tools-and-policy.md) |
| Touching calendar connectors or the provider catalog | [cloud-connectors.md](cloud-connectors.md) |
| Changing the database | [data-model.md](data-model.md) |
| Building UI | [renderer-and-windows.md](renderer-and-windows.md) |
| Writing or fixing tests | [testing.md](testing.md) |
| Thinking about secrets or the trust boundary | [security-model.md](security-model.md) |
| Packaging or releasing | [packaging.md](packaging.md) |

## The pages

| Page | Covers |
|---|---|
| [architecture.md](architecture.md) | Process model, layering, security model, persistence, notifications, interface language, build system |
| [ai-runtime.md](ai-runtime.md) | AI access, agentic execution and approvals, prompt context and the decision fast path, node telemetry and research, desktop awareness, live conversation, speech bus and audio cache |
| [windows.md](windows.md) | The renderer window model: live host, speaking HUD, chat overlay, desktop workspace, Settings and autostart |
| [contributing.md](contributing.md) | Ground rules, development setup, verification gate and pull requests |
| [development.md](development.md) | Bootstrap, commands, verification gate, data locations, conventions, debugging |
| [ipc.md](ipc.md) | The full renderer↔main channel registry and the rules for changing it |
| [packaging.md](packaging.md) | electron-builder configs, tag-driven release workflow, data-dir conventions |
| [testing.md](testing.md) | Vitest setup, what to mock, the streaming/a11y test templates, verification gate |
| [data-model.md](data-model.md) | The Prisma schema, runtime bootstrap, retention/pruning, FTS tables |
| [ai-layer.md](ai-layer.md) | Gateway + factory, task assignments, audits, provider setup, STT/TTS/translation/decisions, the alignment gate |
| [model-pricing.md](model-pricing.md) | The vendored pricing contract, resolution truth table, call-time cost fields and the Data & Cost surface |
| [sdk/overview.md](sdk/overview.md) | Pack SDK — the ten-chapter doc set: [quickstart](sdk/quickstart.md) · [core concepts](sdk/core-concepts.md) · [install internals](sdk/installation-and-modes.md) · [authoring](sdk/authoring-and-configuration.md) · [examples](sdk/examples-and-use-cases.md) · [security](sdk/security-and-gotchas.md) · [reference](sdk/reference.md) · [versioning](sdk/versioning-and-migration.md) · [diagnostics](sdk/troubleshooting-and-faq.md) |
| [tools-and-policy.md](tools-and-policy.md) | Native catalog, risk classes, policy engine, HITL approvals, MCP and tool apps |
| [cloud-connectors.md](cloud-connectors.md) | The provider catalog as data, protocol adapters, OAuth bind, token custody, the calendar chat tools and the fixture wall |
| [renderer-and-windows.md](renderer-and-windows.md) | The two renderers, window geometry, drag/resize, themes, assistant-ui |
| [hub.md](hub.md) | The manifest-driven dock controls, quick-actions popover, wide dock geometry and Studio presets |
| [security-model.md](security-model.md) | Trust boundary, keyring secrets, CSP, input-automation ban, SSRF guard, test isolation |
| [adding-features.md](adding-features.md) | End-to-end recipes: a new IPC channel, native tool, setting, AI task, UI surface |
| [visual-tour.md](visual-tour.md) | Regenerating the README GIF, screenshot gallery and tour manifest from the running demo app |
| [personas.md](personas.md) | Local personas: schema and seeds, composition, restricted templates, tool narrowing, attribution, legacy import |

## Ground rules (short version)

1. **Never commit untested code** — run `npm run verify` before every commit.
2. **Docs ship with the change** — behavior, schema and IPC changes update
   the matching page here and `CHANGELOG.md` under `## [Unreleased]` in the
   same commit.
3. **Renderer talks to main only through the preload bridge** — enumerate
   the descriptor in `src/shared/ipc/registry.ts`, register its handler, and
   run `node scripts/generate-ipc.mjs` to regenerate the preload, typed
   projection and `ipc.md`.
4. **Model I/O goes through `src/main/ai/`** — `chat-models.ts` is the only
   file that may import `@langchain/openai`; the gateway is the only
   invocation path. Enforced by `scripts/check-ai-alignment.sh`.
5. **No comments in code** unless requested; mimic existing style.
6. **User-facing strings route through** `src/shared/constants/text.ts`.

The tracked `AGENTS.md` at the repo root is the authoritative rule list;
local agent configuration is not part of this repo.
