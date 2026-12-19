<div align="center">

<img src="assets/icons/icon.png" width="120" height="120" alt="Desktop Assistant logo">

# Desktop Assistant
### The AI launcher that lives in your system tray

[![Release](https://img.shields.io/github/v/release/neuronection/desktop-assistant?include_prereleases)](https://github.com/neuronection/desktop-assistant/releases)
[![Status](https://img.shields.io/badge/status-beta-yellow.svg)](docs/STATUS.md)
[![License](https://img.shields.io/badge/license-Apache--2.0-green.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-lightgrey.svg)](#quick-start)
[![Electron](https://img.shields.io/badge/Electron-47848F?style=flat&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat&logo=sqlite&logoColor=white)](https://sqlite.org/)

<br>

<a href="docs/SCREENSHOTS.md">
  <img src="docs/images/visual-tour.gif" width="800" alt="Desktop Assistant visual tour">
</a>

<br>

  <p>
    <small>Part of</small><br>
    <img src="https://neuronection.com/logos/neuronection.png?v=4" height="30" alt="">&nbsp;&nbsp;&nbsp;<img src="https://neuronection.com/logos/neuronection-wordmark.png?v=4" height="30" alt="Neuronection — one ecosystem, four guides">
  </p>

**Website**: [neuronection.com](https://neuronection.com) · **Repository**: [neuronection/desktop-assistant](https://github.com/neuronection/desktop-assistant)

</div>

> **Your history stays on your machine.** One local SQLite database, keys in your OS
> keyring, no accounts and no telemetry. Outbound traffic is limited to the
> providers/services you configure (AI, search, translation, calendar, MCP, packs) and
> the update check/download you trigger — see
> [Privacy and security](docs/user/privacy-and-security.md) for the full list.

---

## Table of contents

- [What is Desktop Assistant?](#what-is-desktop-assistant)
- [What's different](#whats-different)
- [Decisions](#decisions)
- [Features](#features)
- [Languages](#languages)
- [Agentic tools, safely](#agentic-tools-safely)
- [Quick start](#quick-start)
  - [Install from the latest release](#install-from-the-latest-release)
  - [Run from source (developers)](#run-from-source-developers)
  - [Build executables](#build-executables)
  - [Connect an AI provider](#connect-an-ai-provider)
- [Architecture at a glance](#architecture-at-a-glance)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Supported providers](#supported-providers)
- [Documentation](#documentation)
- [Tech stack](#tech-stack)
- [Scope & limitations](#scope--limitations)
- [Status & roadmap](#status--roadmap)
- [Community & support](#community--support)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

---

## What is Desktop Assistant?

A desktop AI assistant that lives in your system tray and is summoned from anywhere
with a global hotkey — ask something, paste a screenshot, dictate a thought, or let it
act on your computer with your approval. Two windows, one codebase: a compact
**launcher bar** for quick asks (a few pixels, no response area until the answer
starts) and a full **desktop window** with docked history, a trace inspector, and
export — with live handoff between them, even mid-response.

Under the hood it is an **agentic assistant with a trust boundary**: a LangGraph tool
agent (screen capture, shell, files, apps, web, MCP servers) where every tool declares
a risk class. By default (Cautious) state-changing, network and capture tools pause
for your approval on an in-window card, and destructive tools confirm every single
time; the Trusted workspace preset (built-in state-changing tools run without asking)
is an explicit opt-in. Every call is audited locally.

It is **beta** software (formerly known as *AI Launcher*).

## What's different

- **Launcher-first, not chat-app-first.** Summon with a hotkey, ask, dismiss — the
  window is a few pixels tall until the answer streams in, then grows only as far as
  it needs. Slash commands (`/screenshot`, `/shell`, `/open`) run tools instantly,
  no model round-trip.
- **Tools that ask first.** Risk-classed tools (read-only / state-changing /
  destructive) with per-tool grants (once / this session / always) — and destructive
  tools are *confirmed every single time*, no setting can bypass it.
- **MCP built in.** Connect Model Context Protocol servers over stdio, streamable
  HTTP, or SSE; their tools join the agent with the same approval gates (state-changing by default). A bundled
  **Home Assistant** preset wires a smart home in one step, and any other MCP server
  connects the same way. Per-server tools, scopes and budgets; secrets live in the
  OS keyring, never in config files.
- **Bring your own LLM — including local.** OpenAI, Google Gemini, Anthropic, OpenRouter,
  Groq, Mistral, DeepSeek, Together, Fireworks,
  any OpenAI-compatible endpoint, or fully local via Ollama. Pick a model per
  conversation, or set a default for everything.
- **Two windows, live handoff.** Start a turn in the launcher, press `Ctrl+D`, and
  keep watching it in the desktop window — streaming survives window hides and
  approvals resolve from either window.
- **Resumable turns.** Agent state checkpoints into the local database, so a turn
  paused at an approval survives even an app restart.
- **Multi-step flows.** `/research <topic>` runs a bounded research graph — plan,
  search, read, assess, synthesize — narrated live as node steps in both windows
  and ending in a cited report. Web reads inside it follow the same approval gates.


- **Decisions, not just chat.** An optional decision layer runs *before* the chat
  model: short commands dispatch straight to tools, and the same layer powers voice
  auto-send, prompt-armed auto-speak, custom rules, and live-conversation
  interruption. Assign a decision model in Settings → API Settings → Task Assignments — see
  [Decisions](#decisions).

## Decisions

Chat models are great at conversation and wasteful at "dim the lights". Desktop
Assistant adds an optional **decision layer** that runs *before* the chat model:
short commands are classified and dispatched straight to a tool — no full chat
round-trip — and the same layer powers voice auto-send, prompt-armed auto-speak,
custom rules, and live-conversation interruption.

**A decision model is an ordinary provider model.** Assign one per capability slot
(tool dispatch, boolean gate, choice, score) with a fallback; the registry resolves
slot → model → provider and enforces capability routing. A purpose-built decision
transport (TypeSafe System One, via OpenRouter or a compatible endpoint) and ordinary
chat models both work. There is no engine enum and no per-engine branching in the
turn path.

**What the decision layer does** — all optional, all audited:

- **Tool dispatch** — the fast path: a confident command runs the tool. Risk policy
  and approvals are unchanged, so destructive calls still confirm every time.
- **Prompt-armed auto-speak** — say "read that to me" and *that* reply is spoken. The
  model's own output can never arm a side effect.
- **Voice auto-send** — a dictated phrase is sent only on a positive verdict
  (**fail-closed**); an unfinished thought keeps listening.
- **Custom rules** — "when it picks X, do Y": run, route, notify, speak, or tag.
- **Live interruption** — the barge-in classifier for the live voice loop.

**Grounded and scoped by you.** Cloud picks can be grounded in a tool app's live
context so entity/area arguments come from real ids, not guesses. Nothing is in scope
until you choose which tool apps the engine may see (and whether built-ins are
included), and **route tools** turn the layer into a router — a picked route tool
hands the input to a normal chat turn on a model you choose. Confidence-gated:
confident calls act, uncertain ones ask or fall through to the normal answer. **Off by
default.**

Deep dive: [Decisions](docs/user/decisions.md) and the
[decision models spotlight](docs/user/decision-models.md).

## Features

### Summon & answer

- **Global hotkey** — summon/dismiss from anywhere (configurable), tray icon with
  quick actions always a click away.
- **Launcher state machine** — idle composer → thinking trace strip (phase, elapsed,
  step chips) → streaming response → done, with a full expanded transcript one
  `Ctrl+E` away.
- **Live turn trace** — every thinking/tool/streaming step as a compact chip strip in
  the launcher and a full expandable timeline in the desktop inspector.
- **Real-time streaming** — token-level rendering with markdown, code highlighting,
  math (KaTeX) and diagrams.
- **Voice input** — dictate through the speech-to-text model you assign in
  Settings → API Settings → Task Assignments.
- **Spoken replies** — optional text-to-speech through any OpenAI-compatible
  `/audio/speech` endpoint, with a stop control and per-reply "speak" buttons.
- **Always-available HUD (the hub)** — an edge knob (or now-playing card or
  action dot) with mode-aware controls: speech Pause/Stop, dock
  dictation that records in place and sends to a dedicated **Voice
  questions** thread (Send/Stop — the launcher never opens), live
  Interrupt/End, and selection **Translate/Speak** when desktop text is
  available. The dot opens a hover strip of glass buttons (Speak the
  selection, Dictate, Start/stop live), the card shows only while audio or
  live is active, and the dock answers with Copy-on-hover, a right-click
  menu (quick actions, HUD settings, sizes), drag along or between edges,
  and hide-from-tray.
- **Attachments** — PDFs, images, or a live screen capture; drag files onto either
  window.
- **Command palette** — `Ctrl+K` fuzzy search over native tools, apps, web searches,
  built-ins and your own custom commands with arguments, aliases and pins.
- **Translation** — `/tr [language] <text>` translates via a dedicated service
  (DeepL, self-hosted LibreTranslate) or your assigned LLM, with ordered failover.
  Bare `/tr` opens a live translate pad: type and it translates as you go
  (debounce configurable), Enter copies, and custom language codes you define in
  Settings work like built-ins. Service keys stay in the OS keyring.
- **Decisions (optional)** — short commands dispatch straight to a tool without a
  full chat turn, and the same layer powers voice auto-send, prompt-armed
  auto-speak, custom rules, and live interruption. Assign a decision model per
  capability slot — off by default. See [Decisions](#decisions).
- **Command hotkeys** — bind any custom command to a spare global key combination;
  it runs as a normal turn with all approvals intact.
- **Scheduled prompts** — run a prompt on a rhythm (interval, daily, weekdays, cron)
  in its own conversation, with DST-safe scheduling in your timezone.
- **Conversation history** — persisted locally in SQLite with search, per-conversation
  model override and persona, and Markdown/JSON export.

### Act on your computer

- **Native tools** — screen capture with region/window modes (feeds vision models),
  system info, clipboard, running apps and windows, media controls, web fetch
  (robots-aware), **file downloads into granted folders** with live progress and
  cancel, file browse/read/write/move/delete inside folders you explicitly grant,
  open URLs/paths/apps, notifications, volume and brightness, and more.
- **Shell with guardrails** — batch-only commands, working directory confined to
  granted folders, scrubbed environment, hard timeout and output caps.
- **Document search** — opt-in indexing of granted folders (markdown, text, PDF);
  the assistant finds passages across your local documents via full-text search.
- **MCP servers & presets** — bring your own tools over stdio/HTTP/SSE; per-server
  and per-tool kill switches, allowlists, health checks and reconnection. A bundled
  **Home Assistant** preset connects a smart home in one step (endpoint, tool risk,
  entity scope and grounding pre-configured), and manually connecting any other MCP
  server is the same flow.
- **Command palette** — `/`-style slash muscle memory over the full tool catalog,
  apps, web searches, calculator and your own commands.
- **Full audit + usage dashboard** — every tool call (executed or denied) recorded
  locally with outcome, duration and how it was approved; Settings renders per-tool
  stats, approval ratios and recent failures.

### Desktop mode

- **Docked session sidebar**, full-height transcript, drag-and-drop attachments.
- **Inspector** — live/persisted trace timeline with step details, turn meta,
  last-message attachments, a searchable tool catalog, per-conversation model
  override and persona, and Markdown/JSON export.
- **Remembered geometry** — bounds and maximized state persist; the window hides
  instead of closing.

### Persistent memory

- **"Remember that…"** — facts you share survive conversations and restarts; relevant
  memories are recalled into the context of new turns automatically.
- **Inspectable** — every stored memory is visible in Settings → Tools → Memories with
  search, delete and undo.
- **Smart merge (opt-in)** — a helper model can arbitrate near-duplicates so your
  memory stays clean over time; deterministic dedupe always runs first, merges keep
  provenance so undo restores everything, and your own memories are never
  auto-deleted.

### Private by default

- **Keys in the OS keyring** — provider, STT and MCP secrets never touch
  `config.json`, the database, or logs; masked everywhere in the UI.
- **Local-only history** — SQLite in your user-data directory; see [Uninstall and data cleanup](#uninstall-and-data-cleanup).
- **Default-deny approvals** — unanswered approval requests auto-deny after 60 s;
  cancelling during an approval counts as a denial; everything is audited.
- **Hardened renderer** — context isolation, sandboxed production renderer, strict
  CSP, and a typed IPC bridge as the only boundary.

<!-- NEURONECTION:LANGUAGES:START -->
## Languages

The interface ships in 6 languages; choose one in Settings → General.

| Language | Native name | Locale |
| --- | --- | --- |
| English | English | `en` |
| Greek | Ελληνικά | `el` |
| Spanish | español | `es` |
| German | Deutsch | `de` |
| French | français | `fr` |
| Chinese (Simplified) | 简体中文 | `zh-Hans` |
<!-- NEURONECTION:LANGUAGES:END -->

## Agentic tools, safely

Execution capability is designed around a trust boundary rather than bolted on:

- **Risk classes are mandatory.** Every tool declares `read-only`,
  `state-changing`, or `destructive`. Local read-only tools run; network and
  capture tools ask by default even though read-only; state-changing tools ask
  until approved (Trusted workspace is an opt-in preset that lets built-in
  state-changing tools run without asking); destructive tools ask **every
  time** — grants never bypass the class.
- **Approvals are human-in-the-loop pauses**, not best-effort prompts. The agent
  interrupts; both windows show a card (compact in the launcher, rich with editable
  arguments on desktop); resolution is idempotent across windows and auto-denies
  after 60 s.
- **Destructive calls serialize.** Even when the model batches several calls, they
  run one at a time, each approved individually.
- **Granted roots confine file tools.** File tools resolve every path against
  folders you picked via the OS folder picker; traversal is rejected. Shell
  commands run with a granted working directory but are not filesystem-sandboxed;
  they confirm every call.
- **MCP output is untrusted input.** Server tools join namespaced
  (`mcp__server__tool`), default to the state-changing class, and their results are
  treated as observations — never as instructions.
- **Everything is audited** — LLM calls to `ai_calls`, tool calls to `tool_calls`
  (args hash, outcome, duration, `approved_by`), all local.

## Quick start

### Install from the latest release

Download the installer for your platform — the links always fetch the
latest build:

| Platform | File | Link |
|---|---|---|
| Windows | `Desktop-Assistant-windows-setup.exe` | [download](https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-windows-setup.exe) |
| Linux (AppImage) | `Desktop-Assistant-linux.AppImage` | [download](https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-linux.AppImage) |
| Linux (deb) | `Desktop-Assistant-linux.deb` | [download](https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-linux.deb) |
| macOS (Intel) | `Desktop-Assistant-macos.dmg` | [download](https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-macos.dmg) |
| macOS (Apple Silicon) | `Desktop-Assistant-macos-arm64.dmg` | [download](https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-macos-arm64.dmg) |

Verify downloads against the `SHA256SUMS.txt` published with each release
(each release also attaches `LICENSE`, `THIRD-PARTY-NOTICES.md` and
`sbom.cdx.json`). Builds are currently **unsigned**: Windows SmartScreen and
macOS Gatekeeper will warn, and macOS builds are not notarized yet. Only
download from the releases page and check the checksum; on macOS you may need
to allow the app in **System Settings → Privacy & Security** after the first
launch attempt. All installers and older versions:
[Releases](https://github.com/neuronection/desktop-assistant/releases/latest).

### Run from source (developers)

Prerequisites: **Node 26+** (and on first install, network access for the Prisma
engine).

```bash
git clone https://github.com/neuronection/desktop-assistant.git
cd desktop-assistant
npm install
npm run prisma:generate
npm run dev
```

### Build executables

```bash
npm run dist
```

Distributables land in `release/` (Linux AppImage/deb, Windows NSIS, macOS DMG).
Prebuilt binaries are published on the releases page with each tagged release.

### Connect an AI provider

First run shows a **Set up AI** card in Settings → API Settings (also reachable from the
chat empty state and the tray menu). Pick a provider card — OpenAI, Google
Gemini, OpenRouter, Anthropic, Groq, Mistral, DeepSeek, or local Ollama
(detected automatically when running) — paste your API key (it goes into your
OS keyring), and press **Set up automatically**: the key is validated against
the vendor, the curated models are added, and the default text, vision and
transcription models are bound. Later, **Add provider** reopens the same
wizard; a *Custom / manual* card covers any other OpenAI-compatible endpoint,
and every provider row can re-run setup on demand (with an editable review of
what will change).

## Architecture at a glance

```mermaid
flowchart LR
    subgraph Windows["Renderer windows (React 19 + Tailwind 4 + assistant-ui)"]
        L[Launcher overlay<br/>state machine · trace strip]
        D[Desktop window<br/>transcript · inspector]
        S[Settings window<br/>providers · tools · MCP]
    end
    subgraph Main["Electron main process"]
        IPC[Typed IPC bridge<br/>the only boundary]
        TM[TurnManager<br/>owns every turn]
        GW[AI gateway<br/>LangChain models + audit]
        AG[Agent graph<br/>createAgent + checkpointer]
        TO[Tools<br/>registry · policy · MCP]
        DB[(SQLite<br/>Prisma: history, audits,<br/>checkpoints)]
    end
    LLM[Your AI providers<br/>OpenAI-compatible / Ollama]
    MCP[MCP servers<br/>stdio / HTTP / SSE]

    L & D & S --> IPC
    IPC --> TM
    TM --> GW
    TM --> AG
    AG --> TO
    TO --> MCP
    GW --> LLM
    AG --> LLM
    TM & AG & TO --> DB
```

Renderers never touch the OS, the database, or provider SDKs — the typed preload
bridge is the only boundary. The main process owns the entire turn lifecycle,
broadcasts phase events to every window, and runs the tool agent behind the policy
engine; secrets resolve in main at call time and never cross back. Deep dive:
[docs/dev/architecture.md](docs/dev/architecture.md).

## Keyboard shortcuts

| Shortcut | Action |
|----------|--------|
| **Global hotkey** (default `Control+Space`) | Summon/hide from anywhere (configurable) |
| **Escape** | Escape ladder: exit mini app → collapse → hide to tray |
| **Ctrl+E** | Expand/collapse the full transcript (launcher) |
| **Ctrl+D** | Open desktop mode (launcher) |
| **Ctrl+K** | Open the command palette |
| **Ctrl+/** | Open the shortcuts sheet (every configured accelerator) |
| **Ctrl+,** | Open settings (default global hotkey) |
| **Ctrl+F** | Search conversations (desktop window) |
| **Ctrl+N** | New conversation (desktop window) |
| **Ctrl+B** | Toggle the sidebar (desktop window) |
| **Enter** | Send message |
| **Shift+Enter** | New line |
| **Hold Control** | Push-to-talk while the launcher is focused (voice enabled) |
| **Ctrl/Cmd+Alt+Space** | Start a live conversation (default, editable) |
| **Ctrl/Cmd+Shift+Space** | Stop speaking / interrupt live mode (default, editable) |
| **Ctrl/Cmd+Shift+S** | Speak the selected text (default, editable) |

Other global actions (Start Voice Recording, screen/region capture, Pause
Speaking, Expand, Open Desktop, command palette) can be bound in
**Settings → Hotkeys**; the **Start Voice Recording** hotkey has no default
binding. The shortcuts sheet (`Ctrl+/`) lists every configured chord.

## Supported providers

| Provider | API URL | Docs |
|----------|---------|------|
| OpenAI | `https://api.openai.com/v1` | [Docs](https://platform.openai.com/docs/quickstart) |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | [Docs](https://ai.google.dev/gemini-api/docs) |
| OpenRouter | `https://openrouter.ai/api/v1` | [Docs](https://openrouter.ai/docs) |
| Anthropic | `https://api.anthropic.com` | [Docs](https://docs.anthropic.com) |
| Groq | `https://api.groq.com/openai/v1` | [Docs](https://console.groq.com/docs/quickstart) |
| Mistral | `https://api.mistral.ai/v1` | [Docs](https://docs.mistral.ai) |
| DeepSeek | `https://api.deepseek.com/v1` | [Docs](https://api-docs.deepseek.com) |
| Ollama (local) | `http://localhost:11434/v1` | [Docs](https://github.com/ollama/ollama#quickstart) |

A decision-model card (TypeSafe System One via OpenRouter or a compatible
endpoint) is also offered in setup; the OpenRouter provider card carries the
preset decision models. Any other OpenAI-compatible endpoint works — add it
with its base URL and key in settings.

For the optional decision layer, see [Decisions](#decisions): assign a decision model
per capability slot (a purpose-built decision transport or an ordinary chat model).

## Documentation

Full documentation index: [docs/README.md](docs/README.md).

**For users**

- [User guide](docs/user/README.md) — install, the launcher and desktop windows,
  voice, tools and approvals, memory, decisions, automation, settings, privacy.
- [Privacy and security](docs/user/privacy-and-security.md) — data locations,
  uninstall/cleanup, secrets, trust boundary and outbound destinations.

**For developers**

- [Developer guide](docs/dev/README.md) — architecture, development, IPC, testing,
  data model, AI layer, tools & policy, security, packaging.
- [Current status](docs/STATUS.md) — single source of truth for what exists
- [Changelog](CHANGELOG.md) — every user-visible change

## Tech stack

| Layer | Technology |
|---|---|
| Shell | Electron (main/preload in TypeScript strict) |
| Renderer | React 19 + Vite + Tailwind 4 + [`@neuronection/assistant-ui`](https://github.com/neuronection/assistant-ui) |
| AI | LangChain + LangGraph behind one gateway (`createAgent` tool agent, HITL approvals, persistent checkpointer) |
| Decisions | Decision-model slots resolved through one registry (TypeSafe System One or an assigned chat model) behind one decision-point contract |
| Tools | Native catalog + MCP (`@langchain/mcp-adapters`), zod-validated, risk-classed |
| Storage | SQLite via Prisma (history, `ai_calls`/`tool_calls` audits, agent checkpoints) |
| Secrets | OS keyring via Electron `safeStorage` |
| Packaging | electron-builder (AppImage/deb, NSIS, DMG), tag-driven release workflow |
| Tooling | ESLint flat + TypeScript + Vitest, `npm run verify` gate |

## Scope & limitations

Honest boundaries — not every limitation is a bug:

- **In development.** Single maintainer velocity — expect rough edges; releases are
  tagged from CI, but the app moves fast.
- **Single user, single machine.** Local profile, no accounts, no sync, no remote
  access.
- **AI features need a provider.** Without a configured model the launcher still
  works — tool commands run without one — but chat needs at least one provider.
- **Tool results need the right model.** Screenshot results reach the model as
  images and need a vision-capable backend; models without tool-calling fall back to
  plain streaming chat automatically.
- **Destructive tools confirm every time.** By design there is no setting to
  auto-approve them.
- **MCP servers are user-configured.** Nothing connects or installs without your
  action: bundled reviewed presets only pre-fill an endpoint/auth form, and stdio
  servers run local commands you configure, with their secrets in the keyring.
- **Manual verification pending.** The automated gate (`npm run verify`: lint,
  typecheck, the full Vitest suite, build) is green; accessibility (axe) and
  per-desktop-environment visual passes are tracked in
  [docs/STATUS.md](docs/STATUS.md).

## Status & roadmap

`docs/STATUS.md` is the single source of truth for phase, module status and the
pending on-target matrix. Documentation starts at [docs/README.md](docs/README.md):
user guides under `docs/user/`, architecture and engineering guides under
`docs/dev/`.

## Community & support

Questions: [Discord](https://discord.com/invite/SZCXNTwv) ·
Bugs & feature requests: [Issues](https://github.com/neuronection/desktop-assistant/issues) ·
Privacy policy: [Privacy and security](docs/user/privacy-and-security.md) ·
Accessibility: [Accessibility](#accessibility) ·
Support development: [Buy Me a Coffee](https://buymeacoffee.com/neuronection)

## Contributing

Contributions are welcome. Set up a dev environment via
[Quick start](#quick-start), then run the verification gate before every commit:

```bash
npm run verify   # prisma generate + lint + typecheck + named contract gates + vitest + conformance + build
```

Docs are part of the change: behavior updates land together with their docs and a
CHANGELOG entry (see `AGENTS.md` for the workflow). See
[CONTRIBUTING.md](CONTRIBUTING.md) for the ground rules and
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community expectations.

## Accessibility

Desktop Assistant targets the family accessibility bar: keyboard-operable
dialogs, menus, approval cards and settings (with `Escape` ladders and focus
return), visible focus rings, semantic labels and live regions, reduced-motion
respect for HUD/stream animations, and automated axe scans across the main
surfaces that stay violation- and exclusion-free in CI. A manual
keyboard/screen-reader and OS-scaling pass is tracked in
[docs/STATUS.md](docs/STATUS.md#pending-on-target-verification). Report
accessibility issues through GitHub Issues with the hardware/OS and step
details.

## Uninstall and data cleanup

Your data lives in the OS `userData` directory — Linux
`~/.config/desktop-assistant/`, macOS `~/Library/Application Support/Desktop Assistant/`,
Windows `%APPDATA%\Desktop Assistant\`. Deleting that directory resets the
app to first-run state. Turn off **Launch Desktop Assistant on system startup**
(General) or remove its login/autostart entry, remove any calendar OAuth grant
in the provider's own settings if connected, and uninstall the application
through your OS. Full inventory, retention and cleanup details are in
[Privacy and security](docs/user/privacy-and-security.md#uninstalling-and-cleaning-up).

## Security

Found a vulnerability? Do not open a public issue — see
[SECURITY.md](SECURITY.md) for the private disclosure process. Release builds
are currently unsigned; see [Install from the latest release](#install-from-the-latest-release)
and [Build outputs and releases](SECURITY.md#build-outputs-and-releases).

<!-- NEURONECTION:ECOSYSTEM:START -->
---

<div align="center">

### Part of the Neuronection family

**Desktop Assistant** is one of four connected, open-source (Apache-2.0) AI assistants
for life's big decisions — structured data instead of text dumps, AI that explains
its reasoning, and you in control of your information.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://neuronection.com/logos/health.png?v=4" height="34" alt="Health Assistant">
      <br>
      <a href="https://neuronection.com/en/health/"><strong>Health Assistant</strong></a>
      <br><sub>Self-hosted, privacy-first health records — lab results, biomarkers, documents and AI-powered insights into your own data.</sub>
      <br><sub><a href="https://github.com/health-assistant-io/health-assistant">GitHub</a> · <a href="https://health-assistant.io">health-assistant.io</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://neuronection.com/logos/career.png?v=4" height="34" alt="Career Assistant">
      <br>
      <a href="https://neuronection.com/en/career/"><strong>Career Assistant</strong></a>
      <br><sub>A mapped universe of jobs — family tree + relation graph, AI match scoring and university pathways, built for students deciding their future.</sub>
      <br><sub><a href="https://github.com/neuronection/career-assistant">GitHub</a> · <a href="https://github.com/neuronection/career-assistant/tree/main/docs">Docs</a></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://neuronection.com/logos/study.png?v=4" height="34" alt="Study Assistant">
      <br>
      <a href="https://neuronection.com/en/study/"><strong>Study Assistant</strong></a>
      <br><sub>A local-first study workbench, in browser or on desktop — AI-powered course library, handwriting, chat and practice; math-first, subject-agnostic.</sub>
      <br><sub><a href="https://github.com/neuronection/study-assistant">GitHub</a> · <a href="https://github.com/neuronection/study-assistant/tree/main/docs">Docs</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://neuronection.com/logos/desktop.png?v=4" height="34" alt="Desktop Assistant">
      <br>
      <a href="https://neuronection.com/en/desktop/"><strong>Desktop Assistant</strong> <sub>· this repo</sub></a>
      <br><sub>A system-tray AI launcher for Windows, Linux and macOS — global hotkey, streaming chat, voice input, attachments; local-only history.</sub>
      <br><sub><a href="https://github.com/neuronection/desktop-assistant">GitHub</a> · <a href="https://github.com/neuronection/desktop-assistant/tree/main/docs">Docs</a></sub>
    </td>
  </tr>
</table>

Created and maintained by [Ilias Chatzopoulos](https://github.com/constLiakos)
· [LinkedIn](https://www.linkedin.com/in/ilias-chatzopoulos-aabb22163/)
· [info@neuronection.com](mailto:info@neuronection.com)

[neuronection.com](https://neuronection.com) — one ecosystem, four guides
· [♥ Support development](https://buymeacoffee.com/neuronection) · star what you use

</div>
<!-- NEURONECTION:ECOSYSTEM:END -->

## License

Apache-2.0 — see [LICENSE](LICENSE) for details.

## Acknowledgments

Open-source acknowledgments: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

