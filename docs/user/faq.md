# FAQ

Short answers to common questions. For symptoms and fixes, see
[Troubleshooting](troubleshooting.md); for the full data inventory, see
[Privacy and security](privacy-and-security.md).

## Is Desktop Assistant free and open source?

Yes. Desktop Assistant is beta software licensed under Apache-2.0, with no
accounts, no telemetry and local-only history. See
[Getting started](getting-started.md) for install options.

## Do I need an account or cloud sync?

No. The OS user is the identity: there are no accounts, no user tables and
no sync service. Your conversations, memory, settings and audits live in
your local `userData` directory.

## Do I need an API key to use it?

Chat needs at least one configured AI provider. Local **Ollama** is keyless
and detected automatically when running; hosted providers need a key stored
in the OS keyring. Slash commands and built-ins still work without a model.
See [Getting started](getting-started.md).

## Where is my data stored?

Under Electron's `userData` directory (`~/.config/desktop-assistant/` on
Linux, `~/Library/Application Support/Desktop Assistant/` on macOS,
`%APPDATA%\Desktop Assistant\` on Windows). The file-by-file inventory is
in [Privacy and security](privacy-and-security.md#where-your-data-lives).

## Can I export or import my whole profile?

No. There is no whole-profile export/import. **Export Config** saves
settings plus the local persona media bundle; the desktop inspector
exports individual conversations as Markdown or JSON; and you can copy the
`userData` files directly while the app is closed. See
[Data and updates](data-and-updates.md#backups-and-exports).

## How do I back up and restore?

Quit the app, copy the `userData` directory (or the files you need), and
copy it back while the app is closed to restore. Schema upgrades also leave
a pre-upgrade `.bak` copy beside the database. See
[Data and updates](data-and-updates.md#backups-and-exports).

## How do updates work?

Open **Settings → About → Updates**, pick the stable or beta channel and
press **Check for updates**. Applying an update is always explicit: Linux
AppImage updates in place and restarts; Windows, macOS and deb installs
download a checksum-verified installer and open the normal wizard. See
[Data and updates](data-and-updates.md#updates).

## Can I downgrade after updating?

Only with the pre-upgrade copy. A build older than the database schema
refuses to open the newer database, so downgrading requires restoring the
pre-upgrade `.bak` copy or starting with a fresh profile. See
[Data and updates](data-and-updates.md#rollback-and-downgrade).

## What does an approval card mean?

It asks whether a tool call may run. By default local read-only tools run
silently; state-changing, network and capture tools ask until approved;
destructive tools confirm every single call. Unanswered cards auto-deny
after 60 seconds. See [Tools and approvals](tools-and-approvals.md).

## Is deleting data reversible?

No. Deleting a conversation, deleting the `userData` directory or emptying
a pack's quarantine is irreversible. The app does keep bounded file-change
snapshots for files the assistant edited and a quarantine for approved pack
moves, but those are not a backup. See
[Data and updates](data-and-updates.md#backups-and-exports).

## Does it send telemetry?

No telemetry. Outbound traffic is limited to the providers and services you
configure or trigger, plus the update check and other background refreshes
listed in
[Privacy and security](privacy-and-security.md#what-leaves-your-machine).

## Can I use it offline or only on my local network?

Yes. **Settings → Data & Cost → Network** offers **Local network** and
**Strict local** modes; the version check and release assets stay exempt so
updates can still be found. Shell commands, stdio MCP servers and pack git
sources run as separate processes outside this switch. Local Ollama keeps
chat local. See
[Privacy and security](privacy-and-security.md#local-only-network-mode).

## What is the difference between an MCP app and a mini-app pack?

An **MCP app** connects an external tool server (stdio, HTTP or SSE) and
exposes its tools to the assistant. A **mini-app pack** is a declarative
task app defined by a validated manifest and run by the host. See
[MCP servers](apps-and-mcp.md) and [Mini-apps](mini-apps.md).

## Can I run sandboxed code packs?

No. Sandboxed code packs (Tier 2) are blocked on every platform in this
build because the containment grade is `none`; declarative data packs
(Tier 0) work normally. See
[What a pack can never do](mini-apps-safety.md).

## How is cost calculated?

Token usage and estimated model cost are recorded locally in the usage
dashboard and per-turn receipt using your price table; a model with no
price entry is shown as `unpriced`, never as `$0`. Your provider's bill is
authoritative. See [Usage and cost](usage-and-cost.md).

## How do I uninstall and clean up?

Turn off **Launch Desktop Assistant on system startup** or remove the OS
autostart entry, remove any calendar OAuth grant in the provider's own
settings, delete the `userData` directory if you want a clean reset, and
uninstall the app through your OS. See
[Data and updates](data-and-updates.md#uninstalling-and-cleaning-up).

## Where do I report a bug or request a feature?

Open an issue at
[github.com/neuronection/desktop-assistant/issues](https://github.com/neuronection/desktop-assistant/issues).
Include your OS, the app version (**Settings → About**), what you did,
what you expected and what happened. Do not paste API keys, tokens or
personal data.

## See also

- [Features](features.md) — the task-oriented index of guides.
- [Glossary](glossary.md) — definitions of the terms used here.
- [Pack SDK overview](../dev/sdk/overview.md) — how packs are authored and
  secured.
- [Desktop Assistant extensions](https://neuronection.com/en/extensions/desktop/)
  — the family extension catalog.
