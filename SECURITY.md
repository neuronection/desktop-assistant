# Security Policy

## Reporting a vulnerability

Report privately via GitHub Security Advisories on this repository. Do not
open a public issue for security reports. You can expect an initial
response within 7 days.

## Scope

- The Electron application (main process, preload, renderer)
- Packaged builds (AppImage, deb, NSIS, DMG)
- Build and release pipelines

## Baseline (enforced in CI where possible)

- Secrets never committed; `.env` gitignored; `.env.example` value-free.
- Provider API keys and calendar OAuth tokens: OS-protected storage only
  (Electron `safeStorage` via `src/main/services/SecretService.ts`); encrypted
  at rest, never in `config.json`, the database, logs, or the renderer. Fails
  closed when the OS backend is unavailable (Linux `basic_text`/`unknown`
  count as unavailable).
- Renderer runs with `contextIsolation: true`, `nodeIntegration: false`,
  sandboxed in production; the preload bridge is the only IPC surface;
  popups and out-of-origin navigation are denied. Every one of the eight HTML
  entries carries a CSP meta (dev-only relaxation for HMR).
- AI model output is untrusted input: Markdown renders through
  `@neuronection/assistant-ui`'s `MarkdownSurface` (`react-markdown`, no raw
  HTML); DOMPurify is used only for custom SVG, not as a general Markdown
  sanitizer.
- Production dependency gate: `npm run verify:deps` (`npm audit --omit=dev
  --audit-level=high`) and `.github/workflows/ci.yml`'s `dependencies` job.
  Full workflow actions are pinned to full commit SHAs and checked by
  `npm run verify:workflows`; the vendored assistant-ui drift script is
  pinned by commit and SHA-256.

## Threat model

Desktop Assistant is the family's **local product** (identity class L):
the OS user is the identity — no accounts, no user tables, no auth UI, no
token minting, no app sessions, and **no profiles, ever** (identity-auth §3;
adding any of these requires a new family ADR). The §20 skeleton therefore
collapses to the rows that still mean something for an Electron app; the
answers below are the repo's source of truth and pair with
[docs/dev/security-model.md](docs/dev/security-model.md).

| Surface | Answers for this repo |
|---|---|
| Auth surface | **None.** No login/register routes, no cookies, no user accounts, no app sessions. The only local HTTP listener is the short-lived `127.0.0.1` loopback callback opened for the duration of a calendar account OAuth bind and closed when the flow settles; it accepts only the bind's state-checked callback path. The renderer is loaded from bundled files and speaks only IPC. The OS login is the authentication; the OS user's file permissions are the access control. |
| Instance mode | **N/A.** No DB-stored modes and no `auth_mode`/`demo_mode` facts exist to change or restore. The only opt-in is the content-only demo launch (`--demo`, below) — a pure launch flag, never persisted state. |
| Session storage | **N/A.** No app sessions or cookies; there is nothing to revoke besides quitting the app. Connected calendar accounts hold OAuth access/refresh tokens encrypted in `SecretService` (`<userData>/secrets.json`); disconnecting an account or forgetting its row deletes every token slot (`access`, `refresh`, `expires`, `extra`). |
| Trust boundaries | **Renderer ↔ main/IPC:** renderer processes are untrusted — `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` in production (`src/shared/constants/window.ts`); the preload bridge (`src/preload/preload.generated.ts`, generated from `src/shared/ipc/registry.ts`) is the only channel, exposing a typed, enumerated API (`window.electronAPI`) with no raw channel strings and no ad-hoc channels (registry: [docs/dev/ipc.md](docs/dev/ipc.md)); main records each `webContents.id → role` and checks every descriptor against that role (unregistered senders denied); handlers validate inputs and accept no arbitrary renderer paths without a dialog round-trip; popups are denied, out-of-origin navigation blocked, and every HTML entry carries a strict CSP meta (dev-only relaxation for HMR; production ships the strict policy). **User ↔ agent tools:** model output is untrusted input; tool execution is gated by the policy engine — risk classes, grants, kill switch, per-class defaults; file tools resolve every path via `realpath`/`lstat` against granted roots and reject symlinks/traversal, while `run_shell` confines only its working directory and is not filesystem-sandboxed; approvals default to deny after 60 s and resolve idempotently; `web_fetch`/`download_file` pass the SSRF guard (DNS-resolved pinned targets + every redirect hop); MCP server tools are namespaced, default state-changing, and their output is treated as observation, never instruction; keystroke/SendInput automation is banned (the Linux selection-capture convenience is opt-in and passively reads the PRIMARY selection). |
| Data isolation | Local files under the OS user's `userData` dir (overridable via `DESKTOP_ASSISTANT_DATA_DIR`, except in demo mode which always isolates to `userData/demo`): the SQLite store (`conversations.db` + WAL/SHM), `config.json`, `window-state.json`, encrypted `secrets.json`, logs, tool results, file snapshots, mini-app data, persona media, speech cache, capture/STT temp dirs and an optional packaged `<userData>/.env`. Autostart registration lives outside `userData` (per-OS login/autostart entry) and is not removed by deleting the directory. No accounts, no profiles, no tenants; the OS user *is* the isolation boundary, and a second OS user gets a second, separate workspace. |
| Secrets at rest | Provider/search/MCP/translation/calendar keys and OAuth tokens live only in `SecretService` — Electron `safeStorage` (DPAPI / Keychain / libsecret) with encrypted blobs in `secrets.json` under `userData`; `config.json` and the database carry only a masked `apiKeyHint` (and calendar accounts carry only the account/provider/status rows, never token values). The renderer may **write** a key but never **read** one back (AI/STT calls run in main, so no secret crosses into the untrusted process). Without an OS backend the service fails closed: new keys are discarded with an error, never written in plaintext. A disk thief with the OS account gets the encrypted blobs behind the OS login; without it, `secrets.json` ciphertext is inert. |
| Audit | Local-only operational audit: gateway calls and the sanctioned non-chat calls (embeddings, translation, decision, TTS and STT) each write an `AiCall` row (`task`, provider, model, outcome, duration, tokens when reported) and every tool call writes a `ToolCall` row (tool, hashed args, outcome, approver). Tool arguments and result text are hashed/omitted — never stored in trace metadata or broadcast events; a short safe summary remains. Audit data never leaves the machine. There is no identity/admin audit because there are no identity/admin actions. |
| Admin surface | **None.** Whoever can run the app owns it — there is no elevation, no roles, nothing to become admin *of*. The policy engine's grants and the keyring are the only "privilege", both editable only from the app's own settings UI by the OS user. AI settings follow the same class-L exception: providers, models and task assignments are one local owner surface with no personal/system/admin AI split (family AI scope policy). |
| Deployment exposure | A local desktop app, not a server: no inbound network surface. Outbound traffic is user/model-initiated provider, search, translation, MCP, calendar, pack-git, integration and web tool requests plus the background update check, periodic calendar refresh timers for connected accounts, MCP content listing/cache health refreshes for enabled HTTP servers and scheduled turns — see [docs/dev/security-model.md](docs/dev/security-model.md#outbound-destinations). Distribution is packaged builds (AppImage, deb, NSIS, DMG) and their build/release pipelines — report packaging and update-path issues. **Demo mode is content-only** (identity-auth §13, Class L): launching with `--demo` redirects the entire workspace into an isolated `demo/` subdir of `userData` and idempotently seeds a few sample conversations (`src/main/demo.ts`) — the user's real `conversations.db`, `config.json`, and `secrets.json` are never touched, and no users, profiles, or login concepts are involved. Removing the `demo/` dir resets it. |

## Build outputs and releases

Release assets publish `SHA256SUMS.txt`, `LICENSE`, `THIRD-PARTY-NOTICES.md`
and `sbom.cdx.json` alongside the platform installers. Builds are currently
**unsigned** (no Windows code-signing certificate, no macOS Developer ID or
notarization) — verify downloads against `SHA256SUMS.txt` and expect
SmartScreen/Gatekeeper warnings. See the unsigned-install guidance in
[README.md](README.md#install-from-the-latest-release).

## Accepted development-only dependency risk

The shipped runtime dependency tree is audited to zero high/critical
advisories by `npm run verify:deps` in CI. The full `npm audit` still reports
dev/tooling-chain advisories (for example `concurrently`/`shell-quote`,
`electron-builder`/`tar`/`minimatch`, and `joi` through build tooling); none
of those packages are shipped in the packaged app or reachable from its
runtime. They are reviewed and accepted for development tooling only,
reviewed 2026-12-19, with re-review scheduled by **2027-03-31** or when the
upstream patch releases land, whichever comes first. Do not downgrade the
production audit gate to accommodate them.

## Supported versions

The latest `main` and the most recent release tag receive security fixes.
