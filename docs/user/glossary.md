# Glossary

Plain-language definitions of the terms used across the user guide.

## The app and its data

- **Desktop Assistant** — the local-first Electron assistant that lives in
  your system tray and is summoned with a global hotkey.
- **Profile / `userData`** — the per-OS user-data directory holding the
  database, configuration, logs, caches and other local files. See
  [Privacy and security](privacy-and-security.md#where-your-data-lives).
- **OS keyring** — the operating system's protected secret store (DPAPI,
  Keychain or libsecret), used through Electron `safeStorage`. Encrypted
  values live in `secrets.json`; if no keyring backend is available on
  Linux, the app fails closed.
- **`.bak` copy** — `conversations.db.v<version>.bak`, the database copy
  written before a schema upgrade. See
  [Data and updates](data-and-updates.md#pre-upgrade-copies).
- **Egress policy / local-only network mode** — the **Settings → Data &
  Cost → Network** switch (`Off`, `Local network`, `Strict local`) that
  blocks or allows outbound destinations before a request leaves the app.
  Update checks and release assets stay exempt.

## AI models and turns

- **AI provider** — a configured model endpoint and key: a hosted provider
  (OpenAI, Google Gemini, Anthropic and others) or a local server such as
  Ollama or any OpenAI-compatible endpoint.
- **Model** — a provider entry with capabilities such as Text, Vision,
  Tools, Transcription, Speech and Embeddings. Capabilities gate which
  tasks a model can serve.
- **Task assignment** — the model chosen for a task such as Text, Vision,
  OCR, Conversation titles, Transcription, Voice post-processing, Speech,
  Embeddings, Internal plumbing, Translation or Persona localization. Most
  tasks fall back to the chat model; translation and persona localization
  do not.
- **Turn** — one user message and the assistant's reply, owned by the main
  process and streamed to every open window. A turn may call tools, pause
  for approvals or run a multi-step research flow.
- **Agent** — the tool-calling turn loop that decides which tools to call
  and asks for approvals before state-changing or destructive actions.
- **Prompt context** — the layered system prompt assembled for each turn:
  clock, provider prompt, app skill and directives, persona overlay,
  language and memory, plus app context digests.
- **Decision model** — an optional model assigned to answer typed
  questions quickly (tool dispatch, gates, choice, score). It is off until
  assigned and scoped; an unassigned slot means the decision point does not
  run.
- **Route tool** — a decision-model choice that hands the input to a
  normal chat or agent turn pinned to another model.

## Windows and interaction

- **Launcher** — the compact frameless overlay opened by the summon
  hotkey. It can expand to the full transcript in place.
- **Desktop window** — the full-size workspace with a conversation sidebar
  and inspector.
- **Hub / HUD** — the always-available dock, card or dot surface with
  quick actions, results and speech controls.
- **Command palette** — the `Ctrl+K` launcher for commands, apps, custom
  commands and integration packs. Slash commands type `/` directly.
- **Notifications inbox** — the local list of background outcomes with
  click routing and a tray unread badge. It is not an approval surface.

## Tools, approvals and memory

- **Tool** — a capability the assistant can invoke: a native tool, an MCP
  or tool-app tool, or a direct command tool.
- **Risk class** — read-only, state-changing or destructive. Read-only
  tools run by default; state-changing, network and capture tools ask
  unless granted; destructive tools confirm every single call.
- **Approval card** — the in-flow card that asks you to allow, edit or
  reject a tool call. Unanswered cards auto-deny after 60 seconds.
- **Granted folder** — a folder you allow file tools to read or write.
  Paths outside granted roots raise an access request; symlinks and
  traversal are rejected.
- **Kill switch** — the per-tool disable setting (`config.tools.disabledTools`)
  or a pack's master enable switch.
- **File snapshot** — a content-addressed copy of a file the assistant
  changed, kept for undo (7 days / 200 MB).
- **Persona** — a behavior preset for a conversation (prompt, language,
  tool rules, skills). Built-in personas are read-only; your local
  personas are editable.
- **Memory** — a saved fact the assistant can recall at turn start. Recall
  is capped at 3 memories / 600 characters; **Smart merge** is an opt-in
  model-assisted dedupe path.

## Integrations, packs and speech

- **MCP app / tool app** — a configured MCP server with its connection,
  tools, exposure and device scope. MCP tools default to state-changing
  and ask before running; app context digests provide compact live context.
- **Mini-app pack** — a declarative task app defined by a validated JSON
  manifest. Tier 0 data packs work; sandboxed code packs (Tier 2) are
  blocked on every platform while the containment grade is `none`.
- **Pack source** — a git repository or local folder you subscribe to for
  pack updates. Every install or meaningful update asks for consent and is
  pinned to a content digest.
- **Quarantine** — the app-managed folder where an approved pack action
  moves files so they can be restored later. Nothing is permanently
  deleted except by your own "empty quarantine" action.
- **Run and report** — a persisted execution of an assessment pack with
  checkpoints, a verdict cache and an evidence-carrying report.
- **Speech bus** — the main-owned sequencer for spoken selections,
  replies, replays and clipboard text. One utterance plays at a time; the
  speech overlay plays what main hands it.
- **Dictation** — one shared microphone session across windows, owned by
  the window that started it.
- **Live conversation** — the hands-free voice loop with a hidden audio
  host, interruption support and an automatic half-duplex downgrade when
  echo control is inadequate.
- **Speech cache** — synthesized speech clips under
  `<userData>/speech-cache`, bounded at 50 utterances / 512 MiB with LRU
  eviction and cleared from Settings → Voice → Selection speech.

## Usage and cost

- **Usage dashboard** — the local view of recorded token usage, estimated
  model cost and the price table for the current month.
- **Per-turn receipt** — the desktop inspector view of a turn's model
  calls, tokens, recorded cost (or `unpriced`), tools and destinations.
- **Unpriced** — a model or call with no matching price-table entry; it is
  shown as `unpriced`, never as `$0`.

## See also

- [Features](features.md) — the task-oriented index of guides.
- [Pack SDK overview](../dev/sdk/overview.md) — the pack authoring
  contract.
- [Desktop Assistant extensions](https://neuronection.com/en/extensions/desktop/)
  — the family extension catalog.
