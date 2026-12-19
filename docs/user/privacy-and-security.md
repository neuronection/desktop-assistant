# Privacy and security

Desktop Assistant is local-first. There are no accounts and no telemetry.
Outbound traffic stays limited to the AI, search, translation, calendar,
MCP, pack and web requests you configure or trigger, plus the background
update check, periodic calendar token refresh for accounts you connected,
MCP content/cache refreshes for enabled HTTP servers, and scheduled turns
you created. The full destination list is below.

## Where your data lives

Everything lives under Electron's `userData` directory:

- **Linux:** `~/.config/desktop-assistant/`
- **macOS:** `~/Library/Application Support/Desktop Assistant/`
- **Windows:** `%APPDATA%\Desktop Assistant\`

`DESKTOP_ASSISTANT_DATA_DIR` overrides the directory for dev/test runs; the
content-only demo launch (`--demo`) always uses `<userData>/demo/`.

| File / directory | Contents |
|---|---|
| `conversations.db` (plus `-wal` / `-shm`) | SQLite: conversations, messages, `ai_calls` / `tool_calls` audits, checkpoints, memories, schedules, command history, document chunks, notifications, mini-app runs and audit tables |
| `*.bak` | Pre-upgrade copies of `conversations.db.v<n>.bak` written before a schema lift; keep them if you want to roll back, delete them to reclaim space and discard the old history copy |
| `config.json` | App and provider configuration (no secrets) |
| `window-state.json` | Window geometry and remembered bounds |
| `secrets.json` | Encrypted secret blobs and calendar OAuth tokens (only when a keyring backend is available) |
| `.env` | Optional BYO calendar OAuth client values (packaged builds read `<userData>/.env`; dev/source runs read the repo-root `.env`); never logged |
| `logs/main.log` | Startup, crash and update-failure log lines (rotated at 1 MB, three kept); includes the user-data path, never message content |
| `tool-results/` | Persisted tool-result text and images referenced by traces; removed when a conversation is deleted and pruned by age |
| `mini-apps/` | Source-installed pack content, work directories and quarantine copies (with per-batch manifests) |
| `capture-tmp/` | Screenshots waiting to be read, read text, translated captures and speech-to-text audio — private directories (`0700`) with files `0600`, removed as soon as the action finishes, and swept at boot |
| `file-snapshots/` | Content-addressed copies of files the assistant changed, so a change can be reverted (7 days / 200 MB, then evicted) |
| `speech-cache/` | Synthesized speech clips (WAV) so a repeated reply or a replayed selection is not re-synthesized: the audio of whatever text was spoken, including a clipboard selection. On by default; bounded at 50 utterances / 512 MiB with LRU eviction, cleared from Settings → Voice → Selection speech, and system-wide permissions follow the profile directory |
| `persona-media/` | Content-addressed avatar/tag images and small thumbnails (`blobs/`, `thumbs/`) uploaded for local personas; validated/re-encoded with metadata stripped, capped (raw ≤ 5 MiB; avatar ≤ 512×512 ≤ 96 KiB, tag ≤ 128×128 ≤ 32 KiB), no remote fetch, and reclaimed when unreferenced; uploads can be disabled with `personas.mediaUploadEnabled=false` |

`userData` directories and files are created owner-only where the platform
supports it (`0700` directories, `0600` files for config, secrets, logs,
database, snapshots, caches and temp files). The packaged download directory
is created under the OS temp folder for the wizard hand-off and removed after
a short delay.

### Uninstalling and cleaning up

Deleting the `userData` directory resets the app to first-run state. Two
things live outside it: the **autostart/login item** written when **Launch
Desktop Assistant on system startup** is on (turn the setting off before
removing the app, or remove the OS login/autostart entry) and the **OS
keyring** entries (`SecretService` stores encrypted blobs in `secrets.json`
rather than per-key OS entries, so deleting `secrets.json` or the whole
directory removes them; also remove any calendar OAuth grant in the
provider's own security settings if you connected one). Installed app files
are removed by your OS package manager/uninstaller.

## Secrets

Provider, speech, search, translation, MCP and decision API keys plus
calendar OAuth access/refresh tokens live only in `SecretService` (Electron
`safeStorage`), stored in an encrypted `secrets.json` under `userData`. The
config file carries only a masked hint. Keys are resolved in the main
process at call time and never cross back to the renderer; they are never
written to logs.

On Linux without a keyring backend the service fails closed: keys are
discarded and an error is logged, by design.

## The trust boundary

- **Renderer is untrusted.** The renderer never touches the OS, the
  database, or provider SDKs. A typed preload bridge generated from the IPC
  registry is the only renderer→main channel; main records each window's
  role and denies unregistered senders.
- **Production renderer is sandboxed** with context isolation and a strict
  Content Security Policy on every HTML entry.
- **No input injection.** Keystroke/SendInput/osascript injection is banned
  for UX conveniences. Selection capture is an opt-in, passive read of the
  Linux primary selection (X11 PRIMARY, or Wayland `wl-paste` when
  `wl-clipboard` is installed) on click — it never injects keystrokes and
  never touches your clipboard. Per-OS input automation exists only inside
  tools that declare it (for example media controls), behind verification.
- **MCP output is untrusted input.** Server tools are namespaced, default
  to the state-changing risk class (they ask by default), and their results
  are treated as observations, never as instructions.
- **Network and capture tools ask by default.** `web_fetch`, `web_search`,
  `translate`, `mcp_resource`, `screen_capture` and `recall_screenshot` start
  as Always ask even though their risk class is read-only.
- **File confinement.** File tools resolve every path against folders you
  granted, reject symlinks and traversal, and return canonical paths inside
  the root. Shell commands run with their working directory inside granted
  folders, but the command itself is not filesystem-sandboxed — it runs with
  your OS account's access and confirms before every call.
- **SSRF protection.** Web fetch and download validate DNS-resolved targets
  (including special-purpose ranges), pin the resolved address, and validate
  every redirect hop; cross-origin redirects drop authorization/cookie
  headers.
- **Model output is untrusted input.** Markdown renders through the shared
  `MarkdownSurface` (`react-markdown`) with no raw HTML; DOMPurify is used
  only for custom SVG.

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

Gateway model calls — chat, embeddings, translation, decision, TTS and STT —
are recorded to the `ai_calls` table, and every tool call to `tool_calls`.
Tool arguments are hashed, never stored; persisted/broadcast trace steps keep
only a short safe summary and `argsHash`, never raw arguments or result text
(the result viewer keeps its own durable result separately). Audit rows
carry outcome, duration and how the tool was approved. The Usage dashboard
renders this data. It never leaves your machine.

## What leaves your machine

Only the requests you configure or trigger (plus background refresh for
things you enabled):

- Chat/agent calls to the provider(s) you configured.
- Speech-to-text and text-to-speech calls to the assigned models.
- Search, translation, and decision-model calls, when configured.
- Embedding calls to the assigned embeddings model when semantic ranking is
  used (query/profile text can be sent).
- MCP server calls, to the servers you added; boot-time content listing and
  periodic cache/health refreshes may contact enabled HTTP servers, and
  stdio servers are local processes whose own network access is outside the
  app's egress log.
- Calendar account calls (Google/Microsoft) — token refresh (including
  periodic background refresh while an account is connected), event reads
  and approved event writes — once you bind an account; the OAuth bind uses a
  short-lived `127.0.0.1` loopback callback, and access/refresh tokens stay in
  the encrypted secret store.
- With decision models assigned, the command and candidate tool list are
  sent to the assigned decision provider (the assignment surface states
  this plainly; your API key stays on this device).
- With **Smart merge** enabled, memory text is sent to the assigned
  provider for dedupe arbitration.
- Pack git sources (add/sync/update over argv-only git), integration HTTP
  commands, and scheduled turns you created.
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

The update check (a plain version metadata GET, plus background checks on the
configured interval) and a release download you approve are also outbound.
In-place AppImage updates are fetched by `electron-updater` from the project's
GitHub release feed and do not pass through the app's fetch wrapper/log; the
wizard downloads use the guarded fetch path.

### Local-only network mode

**Settings → Data & Cost → Network** sets the egress policy:

- **Off** — everything is allowed and logged (redirect hops logged too; the
  in-place AppImage updater is the exception noted above).
- **Local network** — loopback and LAN/mDNS destinations are allowed; the
  public internet is blocked.
- **Strict local** — only loopback is allowed; LAN and internet are blocked.

The version check and release assets stay exempt (only for the update code
path) so updates can still be found; everything else is refused before the
request leaves the process. Shell commands, stdio MCP servers and pack git
sources run as separate processes and are outside this switch — their own
approvals and source consent still apply. The
same tab lists the recent destinations (host only — no paths, queries or
bodies) with allowed/blocked state. The log is in memory for this session and
can be cleared there.

### The per-turn receipt

Open the desktop inspector on an assistant reply to see that turn's receipt:
model calls and tokens, recorded cost (or `unpriced`), the tools that ran with
their approval source, and the destinations the turn actually reached. Hosts
only; no paths, queries or bodies. A turn with no model calls says so.

There is no whole-profile export/import: **Export Config** in Settings saves settings plus the local persona media bundle, the desktop inspector exports individual conversations as Markdown/JSON, and the files above can be copied or backed up directly while the app is closed (quit first if you copy `conversations.db`).

Everything else — history, memory, audits, settings — stays local.
