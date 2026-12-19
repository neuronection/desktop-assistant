# Security model

Security here is a design property, not a hardening pass. The short
version: the renderer is untrusted, secrets never cross back to it, model
output is untrusted input, and execution capability is gated by policy.

## Trust boundary

- **Renderer processes are untrusted.** `contextIsolation: true`,
  `nodeIntegration: false`; production adds `sandbox: true`
  (`src/shared/constants/window.ts`).
- **The preload bridge is the only channel.** `src/preload/preload.ts`
  exposes a typed, enumerated API (`window.electronAPI`). Renderers never
  see raw channel strings, and there are no ad-hoc channels. Adding one
  means touching `ipc-handlers.ts`, `preload.ts`, `src/shared/types.ts`
  and [ipc.md](ipc.md) together.
- **Window scope is role-based and fails closed.** Main records
  `webContents.id → role` when each window is created (`windowRoles.ts`);
  every IPC descriptor is checked against that role (never URL substrings),
  and unregistered senders are denied. Privileged channels are narrowed to
  the roles that need them; config saves are field-allowlisted, and direct
  tool turns require a main-resolvable command id.
- **Handlers validate inputs.** No handler accepts arbitrary paths from
  the renderer without a dialog round-trip; argument shapes are checked
  before use (zod descriptors), and mini-app run roots must come from the
  OS picker, a tool-granted root or an existing run (main-side gate).

## Renderer hardening

- Both HTML entries carry a strict CSP meta (`default-src 'self'`, inline
  styles only). The chat entry adds `media-src 'self' data:` for TTS
  playback of main-synthesized audio (base64 data URLs only — no network
  origins).
- Windows deny popups (`setWindowOpenHandler` → one `openExternalSafely`
  allowlist of `http`/`https`/`mailto`), and navigation/redirect/frame
  navigation is limited to the role's exact bundled/dev entry page
  (`will-navigate`, `will-redirect`, `will-frame-navigate`). Release links
  are further restricted to the project's GitHub release pages.
- In dev, Vite relaxes the CSP meta (`devCspRelax`) for HMR; the committed
  policy stays strict and is what production ships.
- **Model output is untrusted input.** Markdown is parsed (marked +
  highlight.js + KaTeX) and sanitized with DOMPurify before rendering.

## Secrets

Clipboard history is encrypted with `safeStorage` before it reaches SQLite
(`ClipboardEntry.ciphertext`); when the keyring is unavailable the service keeps
the list in memory for the session and writes nothing. Plaintext never appears
in the database or logs.

Secrets live only in OS-protected storage via `SecretService` (Electron
`safeStorage`: DPAPI / Keychain / libsecret). Encrypted values persist in
`secrets.json` under `userData`; `config.json` and the SQLite DB never
contain key material — providers keep only a masked `apiKeyHint`.

- The renderer can **write** a key but never **read** one back. AI/STT
  calls run in main, so no secret crosses into the untrusted process.
- If the OS backend is unavailable the service **fails closed**: new keys
  are discarded with an error, never written in plaintext. On Linux,
  `safeStorage` backends `basic_text` and `unknown` count as unavailable.
- Stored-key provider catalog/test calls resolve the persisted endpoint and
  secret main-side (renderer-supplied `apiBase`/keys are ignored); changing a
  provider/search/translation endpoint or type without a replacement key
  clears the stored secret.
- Never log key material. Keyring blobs use namespaced keys
  (`provider:<id>`, `mcp:<id>:env`, `app:<id>:*`, search/translation
  keys). Decision-model keys ride their provider rows (`provider:<id>`
  only — the legacy `openrouter:key` id was migrated away, deleted, and
  the one-time migration code removed outright).

## Input automation is banned

Keystroke / SendInput / osascript injection is banned for UX
conveniences. A simulated `ctrl+c` once sent SIGINT to a focused terminal
— the lesson is encoded in the rules.

- Selection insert is an **opt-in** composer button
  (`behavior.selectionCapture`, default off, X11 only) that passively
  reads the X11 PRIMARY buffer on click. It never injects keystrokes and
  never touches your clipboard.
- Per-OS input automation exists only inside tools that declare it (for
  example `media_controls`), behind verification.

## Execution capability

- **Policy engine** risk classes + grants + kill switch + class defaults
  decide run/approve/deny (see [tools-and-policy.md](tools-and-policy.md)).
- **Filesystem confinement**: file tools resolve every path with
  `realpath`/`lstat` against granted roots, reject symlink components and
  traversal, and return canonical paths inside the root; file snapshots and
  search roots use the same confinement. Shell commands run with a working
  directory inside granted roots, but the command itself is not
  filesystem-sandboxed (it runs with the OS user's access and confirms every
  call).
- **MCP output is untrusted input.** Server tools are namespaced, default
  to state-changing, and their results are treated as observations, never
  as instructions.
- **Default approval policy (Cautious)**: local read-only tools run;
  state-changing, network and capture tools ask until approved; destructive
  tools confirm every call. `BUILT_IN_TOOL_DEFAULTS` adds always-ask defaults
  for `clipboard_read`, `screen_capture`, `recall_screenshot`, `web_fetch`,
  `web_search`, `translate` and `mcp_resource`. Trusted workspace is an
  explicit opt-in preset for built-in state-changing tools.
- **SSRF guard**: `net-guard.ts` validates DNS-resolved targets (including
  special-purpose ranges), validates before robots.txt, pins the resolved
  address through the fetch dispatcher, and checks every manual redirect hop
  for `web_fetch` and `download_file`. `grep_files` regex matching runs in a
  timed worker with pattern/glob/line caps and abort checks.
- **Approvals default-deny**: main auto-denies after 60 s; resolution is
  idempotent.

## Outbound destinations

The app makes no background network calls except the update check. Every
other request is user- or model-initiated and reaches only a destination
the user configured or invoked. This is the closed list — a new call site
adds its row in the same change.

| Destination | Trigger | Credentials | Notes |
|---|---|---|---|
| Configured AI providers (chat, vision, titles, translation LLM, embeddings, TTS, STT, decision, persona localization) | a turn, a scheduled turn, a pack run, a decision point, persona localization generate action | provider key in the keyring | base URL comes from config; a localhost Ollama/LM Studio endpoint stays on the machine |
| Assigned persona-localization model | **Generate with AI** in the Persona editor, only when `personas.localizeEnabled` is on and a `persona_localize` model is assigned | provider key in the keyring | sends only localized-metadata source (`name`, `description`, `languageNotes`) as untrusted JSON data; draft-only (no writes), audited as `AiCall.task = 'persona_localize'`, default off, provider/model hidden from renderer, errors redacted |
| The assigned OCR/vision model | **Read text** on a capture, the HUD draft translate/speak actions — only when no local `tesseract` answers | provider key in the keyring | uploads the whole capture (a screen or window) as a base64 image; audited as `AiCall.task = 'ocr'`; gated by the egress policy before the call |
| Search providers (SearXNG, Brave, Tavily, Exa, Serper, Google PSE) | `web_search`, `/research` | search key in the keyring | SearXNG and endpoint overrides are user-provided URLs |
| Translation services (DeepL, LibreTranslate) | `/tr`, the translate tool, the translate pad | translation key in the keyring | falls back to the LLM engine when configured |
| MCP servers over Streamable HTTP/SSE | a tool call | env/header secrets in the keyring | stdio servers are local processes; their own egress is outside this list |
| Calendar providers (Google, Microsoft Graph) | calendar tools | OAuth tokens in the keyring | the OAuth callback is a loopback port only |
| Pack git sources | adding, syncing or updating a source | optional keyring token | constrained shallow clone over argv-only git |
| Integration command HTTP calls (pack `urlTemplate`) | running a command from an imported integration pack | header secret refs in the keyring | user-imported manifest; 10 s timeout; response truncated to 4 kB |
| `web_fetch` / `download_file` | a model tool call, behind approval and the SSRF guard | none | the guard validates DNS resolution and every redirect hop |
| Update check (`neuronection.com` version API) | boot or a manual check | none | plain GET, no install ID, no identifiers |
| Update download (GitHub release assets) | after explicit user consent | none | project GitHub release assets only; checksum verified before install |

Model output never becomes a destination: tool results, MCP output and
fetched pages are observations, and the policy engine gates what runs.

### Enforcement and the egress log

The single `globalThis.fetch` chokepoint (`src/main/security/egress.ts`,
installed at boot) classifies every absolute http(s) destination as loopback,
local network, update or public, applies the configured `egress.mode`, and
records host + classification + allowed/blocked + method in a 200-entry
in-memory ring. Paths, query strings and bodies are never recorded. A blocked
request throws `EgressBlockedError` before the original fetch runs.

Policy: **off** allows all; **local-network** allows loopback + RFC1918/
link-local/mDNS/single-label LAN names; **strict-local** allows loopback only.
Each redirect hop is re-classified and re-checked; a hop to a class the mode
disallows is refused (loopback→LAN is allowed in Local network mode). A caller
that already sets `redirect: 'manual'` (web fetch, downloads) keeps its own
hop-by-hop DNS/robots validation. `neuronection.com` and the GitHub release hosts are the only public
exemption, and only inside `withEgressPurpose('update')`, so update metadata and
assets work while arbitrary code cannot use those hosts as a tunnel.

Subprocess egress is **outside** this chokepoint: `run_shell` and pack git
sources spawn processes whose network access the fetch wrapper cannot see.
Strict-local mode therefore does not contain them; shell approvals and the
source-consent flow remain the control there. Mini-app extension installs and
re-consented updates additionally require a main-process native confirmation
dialog before consent is recorded; imports discard renderer-supplied origin
paths.

Updates: the E2E feed override is disabled in packaged builds; version
documents must match the desktop-assistant project and repository, release
URLs must be project GitHub release pages, and wizard downloads refuse asset
URLs outside that release origin.
This is the enforcement behind [D16](../../projects/desktop-assistant/plans/79-launcher-verbs-and-trust-moats.md);
the per-turn receipt reads the same log filtered by turn id.

File snapshots (`FileSnapshot` + content-addressed blobs under
`userData/file-snapshots`) are plaintext local copies of the files the file
tools touched. They are readable only by the OS user (`0600`), pruned at 7
days / 200 MB, and are not covered by the tool audit (a revert is a user
action, not a model tool call).

## Auditing

Every AI call (`AiCall`) and tool call (`ToolCall`) is recorded locally;
tool args are hashed, never stored. Persisted/broadcast trace steps carry
only a short safe summary and `argsHash` — raw tool args and result text are
stripped before metadata persistence and event fan-out. Turn events, live
transcripts and dictation state are routed by window role (chat roles only);
speech chunk text is redacted for non-HUD consumers. Audit data never leaves
the machine.
Persona localization audits only request id, locale codes/target count,
outcome/error code and model/provider/token/cost metadata — never source or
generated text; provider error messages are redacted before audit/logging
(`redactErrors`) and mapped to typed codes at the IPC boundary.

## Supply chain

- The AI-alignment gate (`scripts/check-ai-alignment.sh`) keeps provider
  SDK imports confined to `src/main/ai/`.
- `scripts/check-byok-contract.sh` gates drift of generated preset data.
- `.gitleaks.toml` configures secret scanning; `THIRD-PARTY-NOTICES.md`
  tracks dependencies.

## Data durability and lifecycle

Config, window state and the secrets store write atomically (temp file +
fsync + rename, serialized per file). A corrupt JSON store is quarantined as
`<file>.corrupt-<ts>` instead of being silently overwritten, and a corrupt
secrets store fails closed. Deleting a conversation cascades tool-result rows
and image files, checkpoints, graph telemetry, and nulls schedule/memory/audit
references; deleting a message repairs branch pointers. Revoking a granted
folder removes its docs index chunks, and `docs_search` only returns hits under
currently granted roots. The data-dir override is honored by every artifact
(logs, caches, tool results, packs); demo and smoke modes isolate their whole
workspace before logging or `.env` loading. STT temp audio lives under the
private `<dataDir>/capture-tmp/stt-*` directory (0700 dir, 0600 file, `wx`)
and is removed on success, failure or the boot sweep.

## Test isolation

Tests never touch a real app instance, the OS keyring, or the network.
Electron is mocked; secrets are faked. This keeps the gate deterministic
and prevents a test from writing a real key.

## OCR egress

Reading text out of a capture is either **local** (`tesseract`, nothing leaves
the machine) or a **model call** on the assigned `ocr` task, which goes through
the same guarded fetch as every other provider request and is audited as
`AiCall.task = 'ocr'`. The engine is chosen before the call and the policy is
checked there (`egress.mode × host class`), so a blocked engine is reported to
the user instead of failing at the wire: `off` allows and logs (unchanged —
`off` is not "offline"), `local-network` allows loopback/LAN, `strict-local`
allows loopback only. OCR text is untrusted output: it is only ever a string,
never a path or an instruction, and it is never persisted unless the user
inserts or sends it. Temp inputs live under `<userData>/capture-tmp` (directory 0700, files
chmod'd 0600 after the OS tool writes them), are removed in `finally` on
every path — success, cancel and failure — and a boot sweep deletes whatever
a crash left behind.
