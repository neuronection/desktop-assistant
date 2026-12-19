# Privacy and security

Desktop Assistant is local-first. There are no accounts and no telemetry.
The only traffic that leaves your machine is the AI calls you configure
yourself.

## Where your data lives

Everything is under Electron's `userData` directory. On Linux that is
typically `~/.config/<app-name>/`:

| File | Contents |
|---|---|
| `conversations.db` | SQLite: conversations, messages, audits, checkpoints, memories, schedules, command history, document chunks |
| `config.json` | App and provider configuration (no secrets) |
| `window-state.json` | Window geometry |
| `secrets.json` | Encrypted secret blobs (only when a keyring backend is available) |
| `logs/main.log` | Startup and crash log lines (rotated at 1 MB, three kept); includes the user-data path, never message content |
| `capture-tmp/` | Screenshots waiting to be read, read text, or translated — files are `0600`, removed as soon as the action finishes, and swept at boot |
| `file-snapshots/` | Content-addressed copies of files the assistant changed, so a change can be reverted (7 days / 200 MB, then evicted) |
| `speech-cache/` | Synthesized speech clips (WAV) so a repeated reply or a replayed selection is not re-synthesized: the audio of whatever text was spoken, including a clipboard selection. On by default; bounded at 50 utterances / 512 MiB with LRU eviction, cleared from Settings → Voice, and system-wide permissions follow the profile directory |
| `persona-media/` | Content-addressed avatar/tag images and small thumbnails (`blobs/`, `thumbs/`) uploaded for local personas; validated/re-encoded with metadata stripped, capped (raw ≤ 5 MiB; avatar ≤ 512×512 ≤ 96 KiB, tag ≤ 128×128 ≤ 32 KiB), no remote fetch, and reclaimed when unreferenced; uploads can be disabled with `personas.mediaUploadEnabled=false` |

Deleting the directory resets the app to first-run state.

## Secrets

Provider, speech, search, translation, MCP and decision API keys live only
in `SecretService` (Electron `safeStorage`), stored in an encrypted
`secrets.json` under `userData`. The config file carries only a masked
hint. Keys are resolved in the main process at call time and never cross
back to the renderer; they are never written to logs.

On Linux without a keyring backend the service fails closed: keys are
discarded and an error is logged, by design.

## The trust boundary

- **Renderer is untrusted.** The renderer never touches the OS, the
  database, or provider SDKs. A typed preload bridge is the only
  renderer→main channel.
- **Production renderer is sandboxed** with context isolation and a
  strict Content Security Policy.
- **No input injection.** Keystroke/SendInput/osascript injection is
  banned for UX conveniences. Selection capture is an opt-in, passive
  read of the X11 PRIMARY buffer on click — it never injects keystrokes
  and never touches your clipboard. Per-OS input automation exists only
  inside tools that declare it (for example media controls), behind
  verification.
- **MCP output is untrusted input.** Server tools are namespaced, default
  to the state-changing risk class (they ask by default), and their results
  are treated as observations, never as instructions.
- **Network and capture tools ask by default.** `web_fetch`, `web_search`,
  `translate`, `mcp_resource`, `screen_capture` and `recall_screenshot` start
  as Always ask even though their risk class is read-only.
- **File confinement.** File tools resolve every path against folders you
  granted; traversal is rejected. Shell commands run with their working
  directory inside granted folders, but the command itself is not
  filesystem-sandboxed — it runs with your OS account's access and confirms
  before every call.
- **SSRF protection.** Web fetch and download validate DNS-resolved
  targets and every redirect hop.

## Approvals and auto-deny

Unanswered approval requests auto-deny after 60 seconds. Cancelling a turn
during an approval counts as a denial. Destructive tools confirm every
single call, with no setting to bypass it. By default the verification
preset is **Cautious**: local read-only tools run silently; state-changing,
network and capture tools ask until approved. **Trusted workspace** is an
opt-in preset that runs built-in state-changing tools without asking
(network, capture and destructive tools still ask unless you override them).
Change the preset under **Settings → Tools → Default verification**.

## Audit

Every AI call is recorded to the `ai_calls` table and every tool call to
`tool_calls` — arguments are hashed, never stored — with outcome,
duration and how it was approved. The Usage dashboard renders this data.
It never leaves your machine.

## What leaves your machine

Only the requests you cause:

- Chat/agent calls to the provider(s) you configured.
- Speech-to-text and text-to-speech calls to the assigned models.
- Search, translation, and decision-model calls, when configured.
- Embedding calls to the assigned embeddings model when semantic ranking is
  used (query/profile text can be sent).
- MCP server calls, to the servers you added.
- Calendar account calls (Google/Microsoft) — token refresh, event reads and
  approved event writes — once you bind an account.
- With decision models assigned, the command and candidate tool list
  are sent to the assigned decision provider (the assignment surface
  states this plainly; your API key stays on this device).
- With **Smart merge** enabled, memory text is sent to the assigned
  provider for dedupe arbitration.
- **Images you ask the app to read**: when no local OCR engine is installed,
  **Read text** (and the HUD's translate/speak actions on a waiting capture)
  send the whole screenshot to the assigned OCR or vision model. Nothing is
  sent unless you click one of those actions, and the network policy applies.
- **AI persona localization** is **off by default** (`personas.localizeEnabled:
  false` in `config.json`) and also requires a model assigned to the
  **Persona localization** task. When both are enabled, clicking **Generate
  with AI** in a persona editor sends only that persona's source `name`,
  `description` and `languageNotes` to your configured provider and returns
  draft suggestions; it never sends prompts, tool rules, skills or tags,
  never saves or publishes automatically, and writes only the usual gateway
  audit metadata (no source or generated text, no provider error text).
  Provider data-handling/retention rules for your configured account apply to
  that call; disable the flag or unassign the task to stop it.

Background completion notifications show a generic body by default; enabling **Include reply preview in background notifications** in Settings → General puts the reply preview into the OS notification and local inbox (the inbox keeps notifications according to the configured retention window). OS notification previews can appear on lock screens and shared displays.

The update check (a plain version metadata GET) and a release download you
approve are the only destinations that are not one of the above.

### Local-only network mode

**Settings → Data & Cost → Network** sets the egress policy:

- **Off** — everything is allowed and logged.
- **Local network** — loopback and LAN/mDNS destinations are allowed; the
  public internet is blocked.
- **Strict local** — only loopback is allowed; LAN and internet are blocked.

The version check and release assets stay exempt (only for the update code
path) so updates can still be found; everything else is refused before the
request leaves the process. Shell commands and pack git sources run as separate
processes and are outside this switch — their own approvals and source consent
still apply. The
same tab lists the recent destinations (host only — no paths, queries or
bodies) with allowed/blocked state. The log is in memory for this session and
can be cleared there.

### The per-turn receipt

Open the desktop inspector on an assistant reply to see that turn's receipt:
model calls and tokens, recorded cost (or `unpriced`), the tools that ran with
their approval source, and the destinations the turn actually reached. Hosts
only; no paths, queries or bodies. A turn with no model calls says so.

Everything else — history, memory, audits, settings — stays local.
