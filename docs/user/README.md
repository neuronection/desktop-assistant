# Desktop Assistant — user guide

Desktop Assistant is an AI assistant that lives in your system tray. A
global hotkey summons it from anywhere; ask a question, paste a
screenshot, dictate a thought, or let it act on your computer (destructive
actions always confirm). Your conversation history, memory and settings
stay on your machine. Outbound traffic is limited to the providers and
services you configure plus the update check/download you trigger — see
[Privacy and security](privacy-and-security.md) for the full list.

New here? Read **[Getting started](getting-started.md)** first.

## Guides

| Guide | What you will learn |
|---|---|
| [Features](features.md) | A task-oriented index of what the assistant can do, linking each guide |
| [Getting started](getting-started.md) | Install, first run, connect an AI provider, summon the assistant |
| [The launcher and desktop windows](launcher-and-desktop.md) | The two windows, the launcher state machine, handoff, shortcuts |
| [Chat and attachments](chat-and-attachments.md) | Streaming replies, markdown, PDFs, images, screen capture, history, export |
| [Voice](voice.md) | Dictation, auto-send, spoken replies, live conversation |
| [The hub](hub.md) | The always-available HUD: mode-aware controls, text mode, response Copy, quick actions, sizes and Studio presets |
| [Clipboard history](clipboard.md) | Opt-in, encrypted text history: capture, search, pins, retention, pause and clear |
| [Notifications](notifications.md) | The local notifications inbox, unread filter, tray badge and click routing |
| [Commands and the palette](commands.md) | `/` commands, the command palette, custom commands, app launcher, web search, mini apps |
| [Mini-apps](mini-apps.md) | Bundled packs, reports, launching and managing mini-apps |
| [Mini-app safety](mini-apps-safety.md) | What a pack can never do: validation, consent, capability limits and quarantine |
| [Mini-app sources](mini-apps-sources.md) | Extension sources: git/local pipelines, consent and updates |
| [Mini-app troubleshooting](mini-apps-troubleshooting.md) | Fixing common pack, import and run problems |
| [Usage and cost](usage-and-cost.md) | Token usage, cost ledger, budgets and the per-turn receipt |
| [Tools and approvals](tools-and-approvals.md) | What the assistant can do, risk classes, approval cards, folders, downloads, audit |
| [Calendar accounts](calendar.md) | Connect Google or Microsoft 365 calendars; the chat tools, consent, and disconnecting |
| [MCP servers](apps-and-mcp.md) | Connect MCP servers and reviewed presets (Home Assistant), scope and budgets |
| [Memory](memory.md) | "Remember that…", recall, the memory manager, document search |
| [Decisions](decisions.md) | Route short commands straight to tools: assigning decision models, confidence bands, scope, route tools, rules |
| [Decision models](decision-models.md) | What a decision model is, the System One transport, providers, slots and safety |
| [Translation](translation.md) | `/tr`, the translate pad, service engines, custom languages |
| [Automation](automation.md) | Scheduled prompts and command hotkeys |
| [Settings reference](settings.md) | Every tab and option explained |
| [Data and updates](data-and-updates.md) | Backups and exports, pre-upgrade copies, updates, rollback and uninstall cleanup |
| [Privacy and security](privacy-and-security.md) | Where your data lives, how keys are stored, the trust boundary |
| [Troubleshooting](troubleshooting.md) | Common problems and fixes |
| [Glossary](glossary.md) | Plain-language definitions of the terms used in the guides |
| [FAQ](faq.md) | Short answers to common questions |
| [Visual tour](../SCREENSHOTS.md) | The storyboard tour — chapters from launcher to settings, generated from the demo instance |

## In one paragraph

Summon with a hotkey (default `Control+Space`), type, press Enter. The
window stays a few pixels tall until the answer starts, then grows as far
as it needs. Press `Ctrl+E` for the full transcript or `Ctrl+D` to keep
watching in the desktop window. Type `/` for commands, `Ctrl+K` for the
palette. By default local read-only tools run silently; state-changing,
network and capture tools ask until approved; destructive tools confirm every
single time. **Trusted workspace** (built-in state-changing tools run without
asking) is an opt-in preset — change this under
**Settings → Tools → Default verification**.

## Where to get help

- Bugs and feature requests:
  [GitHub Issues](https://github.com/neuronection/desktop-assistant/issues)
- Questions: [Discord](https://discord.com/invite/SZCXNTwv)
- Project status and known limitations: [STATUS.md](../STATUS.md)
