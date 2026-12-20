# Project Status

Single source of truth for what exists and what phase we are in. Update in the
same commit as any behavior change (see `AGENTS.md`).

**Current phase: 0.14.0 release candidate.** Latest release: **v0.14.0-rc.3
(2026-12-20)**, published on GitHub as a prerelease with both mac arches,
stable aliases, `SHA256SUMS.txt`, `LICENSE`, `THIRD-PARTY-NOTICES.md` and
`sbom.cdx.json`. The previous public stable release
was **v0.12.0** (v0.13.0 followed; see the checked upgrade path below).
Plans 26–86 and 89 landed (47 W1+ gated on D-39; 48 is
design-gated; 64 is proposed/gated; 87/88 continue in their own waves —
88 W1–W5 closed, W6 open). The automated gate is green with **4,491 tests** across
468 files (`npm run verify`: prisma generate, lint, typecheck, contract gates incl.
`verify:capabilities`, `verify:schema`, **per-directory + per-file coverage
floors**, vitest, `verify:extension-conformance`, build, workflow pinning,
notices/license/SBOM packaging checks, preload sandbox) plus the strict
AI-alignment gate, `npm run i18n` and the zh-Hans gate. The 0.14 cycle added the desktop redesign
(three-zone workspace, compact history/sidebar, composer context controls,
re-runnable seven-step setup guide, compact launcher model chooser), the
persona data/media/localization stack, the capture stack and the one dictation
session. The version-API feed is live (`latestStable 0.13.0` and prerelease
`0.14.0-rc.2`; the rc.3 feed sync follows publish); the
per-OS update-wizard smoke and the real-provider/calendar manual matrix are
still owed (release notes carry a generated **Verification status / known
unverified paths** section). The public upgrade path is **v0.9.0 → v0.11.0 →
v0.12.0 → v0.13.0 → 0.14.0-rc.2 → 0.14.0-rc.3**;
builds are currently unsigned/notarization-absent and the README carries
unsigned-install guidance.

## Plan status (26–89)

| Plan | What it is | Status |
|---|---|---|
| 26 | Decision models (assignments replace the old engine enum) + mini-app packs | done |
| 27 | Run card reopens the report; deep links from both windows | done |
| 28 | Live run cards in chat (+ 28b parallel item decision) | done |
| 29 | Run-stats dashboard | done |
| 30 | Manifest JSON Schema export + import pre-check | done |
| 31 | Renderer hygiene + report pagination | done |
| 32 | Tier-2 code packs + extension contract/sources pipeline | done (declarative T0 + seam built; T2 code packs blocked on every platform while grade is `none`) |
| 33 | Scheduled recurring assessments (report-only) | done |
| 34 | Pack i18n negotiation / chaptered doc sets | parked on app i18n adoption (docs sets + contract gates landed) |
| 35 | Visual tour storyboard | done |
| 36 | Schema foundation: one schema, one boot path, envelopes, config versioning, drift wall, flatten | done (S1–S5) |
| 37 | Truth sweep: no-legacy, docs truth, drift gates, release | done (S1–S4; v0.10.0 cut) |
| 38 | Unified integrations surface | done (S1 truth; S2 kit adoption; S3 umbrella vocabulary/settings-map; S4 parity) |
| 39 | Tool-app preset waves | done (W1: GitHub, Google Calendar, Obsidian, Notion, Spotify; W2: Nextcloud, Jellyfin, qBittorrent, Pi-hole, Frigate; W3: Slack, Discord, GitLab, PostgreSQL insights, Prometheus, Todoist, Browser pilot) |
| 40 | Conversation branching | done (S1 pointers/walk; S2 intents, per-branch threads, queue; S3 UI composition; S4 tree export/docs) |
| 41 | Semantic ranking execution | done (S1 gateway embed; S2 EmbeddingService; S3 fusion + zero-drift golden; S4 picker/docs) |
| 42 | Notification service + inbox | done (S1 one creator, dedupe/rate/click routing; S2 Settings inbox, launcher notice parity, tray badge, axe scans; S3 `notify` read-only + dashboard attribution + docs) |
| 43 | MCP resources and prompts | done (S1 client methods + hostile fixtures; S2 Apps-tab Resources/Prompts + exposure toggle + counts; S3 prompt palette rows + `mcp_resource` + audit; S4 docs) |
| 44 | IPC schema registry | done (descriptor registry + wrapper, all channels migrated, generated preload/teardown/docs) |
| 45 | Module boundaries and naming | done (S1 layering; S2 TurnManager split; S3 CommandService split; S4 tab/component splits; S5 ToolAppService naming) |
| 46 | Robustness and test foundation | done (S1 crash/permission posture; S2 service suites + coverage; S3 Playwright smoke; S4 docs/STATUS) |
| 47 | T2 isolation on desktop | S1 (W0 honesty gate) done; W1+ gated on D-39 |
| 48 | Automations and connectors | design-first, gated on ADR-Gate A/B |
| 52 | Files-tab information design | done |
| 53 | Pack launch menu | done |
| 54 | Run telemetry and one run-action row | done |
| 55 | Deletion-review decision presets + settings descriptions | done |
| 56 | Stream display pacing (paced word/phrase reveal) | done |
| 57 | OpenAI wire transport fix (completions endpoint owns the wire) | done |
| 58 | Speech bus: selection TTS + speaking HUD, one bus owner, pause/resume, content-addressed audio cache, recent-speech replay | done (S1–S7) — OS-hotkey/manual matrix smokes owed |
| 59 | Shortcuts sheet (`Ctrl+/`): every accelerator in one overlay | done |
| 60 | Speech voice: profile presets + manual names, preview, keyless local, capability-gated speed | done (S1–S5) |
| 61 | Hidden live host: live runs in a hidden window, HUD presence only | done |
| 62 | One visible HUD surface; launcher wins | done |
| 63 | Live HUD captions and approval handoff | done |
| 64 | Wake word / voice activation | proposed, gated on engine + licence decision |
| 65/66 | Hub: quick-actions popover, text dock, mode-based control manifest, Studio sizes/Custom, right-click HUD menu | done |
| 67 | Release readiness 0.11.0: upgrade path, update integrity/consent, calendar and HUD robustness | done (v0.11.0 published) |
| 68 | Translate pad: direct open + in-pad settings | done |
| 69 | Translate pad: language picker, engine override, pane buttons | done |
| 70 | Translate pad follow-ups: swap, speak, retry, one debounce home | done |
| 71 | Desktop window controls + beta feature tags | done |
| 72 | Palette launch pad: suggestions + fresh recents | done |
| 73 | One View switcher (compact / expanded / desktop) | done |
| 73 (family) | Six interface locales (`en`, `el`, `es`, `de`, `fr`, `zh-Hans`); static `en.json` extraction, runtime resolver, `app.language`, pack manifests, zh-Hans gate | done (all six dictionaries complete; H8 manual switch pass owed) |
| 74 | Conversation actions live on each row menu | done |
| 75 | Conversation actions, rail polish, desktop niceties | done |
| 77 | Palette: syntax, argument help, safe Enter | done |
| 78 | Palette interaction fix + phased polish backlog | done |
| 79 | One view control in the compact launcher | done |
| 80 | Screen capture: one gesture, one glance (capture stack, modes, sources, temp hygiene) | done |
| 81 | Crop and redact in the image viewer (+ freeform lasso mask) | done |
| 83 | One dictation session (HUD ⇄ launcher ⇄ desktop), resumable dictation | done |
| 84 | Release readiness 0.12.0: upgrade path, update integrity/consent, calendar and HUD robustness | done (v0.12.0-rc.1 published; soak/manual matrix owed) |
| 85 | Speech audio integrity, transport and family convergence | in progress (cache integrity/modes closed; remaining T-items tracked) |
| 86 | Release readiness 0.14.0 closure | done (v0.14.0-rc.1 published; W5 test/release gates closed) |
| 87 | Desktop context operations and integrations | in progress (tracked in its plan) |
| 88 | Audit remediation | W1–W5 closed (W2 security chain, W3 data safety, W4 claims/operability truth); W6 open |
| 89 | Desktop mode redesign + re-runnable setup wizard | done (merged #92; visual tour recaptured) |

### Known i18n gaps

- Native `datetime` tool output (relative spans, countdown units) stays
  English: it is model-facing time arithmetic, not UI chrome. Memory tool
  outputs now use `TEXT`/`pluralize`.
- The former funding-card, Commands-tab source-badge and built-in hotkey
  label gaps are closed (all route through `TEXT`; 3,184 keys in six
  dictionaries).

## What exists

| Area | Status |
|---|---|
| Launcher overlay (state machine, trace strip, palette, notices) | done |
| Stream display pacing (paced word/phrase reveal, transient fade, markdown block settle) | done |
| Desktop mode (transcript, inspector + tool catalog, export, handoff) | done |
| Turn envelope + main-owned TurnManager (broadcast, cancel, persistence) | done |
| AI gateway (LangChain.js, strict drift gate, `AiCall` audit) + agent graph with HITL approvals | done |
| Policy engine (risk classes, grants, kill switch, three-layer verification) + approval cards in both windows | done |
| Native tool catalog (read-only / state-changing / destructive, functional categories) | done |
| MCP servers & tool apps (`ToolAppService`, presets, per-tool scopes, keyring lifecycle, health) | done |
| Command palette, app discovery, custom commands/integrations, agent bridge | done |
| Persistent memory: FTS5 search, smart merge with provenance undo | done |
| Desktop awareness, download loop, file artifacts, local docs index, TTS, usage dashboard | done |
| Data & Cost: call-time cost ledger, sourced built-in prices, custom overrides, assignment provenance | done |
| Scheduled prompts + scheduled report-only assessments, DST-safe scheduler | done |
| Selection speech: main-owned `SpeechService` bus, dedicated HUD overlay (card / edge knob / dot styles, live-session presence), `speech-cache:` audio cache, pause/resume from every surface, recent-speech replay | done (automated e2e; OS-hotkey manual smokes owed) |
| Egress policy (Off / Local network / Strict local) + host-only session log | done |
| Calculator (arithmetic + offline unit conversions) | done |
| System verbs (lock, sleep, empty trash, theme toggle) | done |
| Message content search (desktop sidebar, FTS5) | partial (desktop only; launcher surface + project scope open) |
| First-run onboarding (welcome card, permission primer, launcher guidance) | done |
| Snippets (keyword → literal text with placeholders) | done |
| Clipboard history (opt-in, keyring-encrypted, 200 unpinned/24h, pins) | partial (Settings UI; onboarding card, app exclusions, palette rows/hotkey open) |
| Per-turn receipt (models, tokens, cost, tools, destinations) | done |
| Hub dock: mode-based control rail (speech Pause/Stop, dictation Send/Stop, live Interrupt/End), autonomous dictation into **Voice questions**, response hover Copy, selection Translate/Speak, HUD sizes/Custom, fitted edge window envelope, click-through transparent padding, right-click HUD menu, quick-actions popover, edge drag/switching; dot action strip with its own button config; session-only card; mini bar removed | done |
| Speech voice: provider/model profiles (OpenAI, Gemini, Piper, Kokoro, generic), presets + manual names, bus preview, keyless local servers, capability-gated speed | done |
| Decision models: capability slots resolved through one registry (TypeSafe System One or assigned chat model), decision points, custom rules | done |
| Translation (`/tr`, translate pad, service + LLM engines, custom languages) | done |
| Calendar accounts: bring-your-own public OAuth client, bind/reconnect/revoke, list/search/create/move with approval, audit rows, degraded refresh with backoff | code complete — real-provider smoke owed |
| Update checks + installer: stable/beta channel, version API, checksum-verified wizard, AppImage in-place, explicit restart | code complete — live feed verified 2026-12-14; per-OS wizard smoke owed |
| Live conversation mode (full-duplex with visible downgrade, barge-in, interrupt hotkey) | code complete — manual smoke owed |
| BYOK setup wizard (provider presets, curated models, task gap-fill, review) | done |
| Mini-app packs: SDK/validator, registry, runner/run cache, reports, proposals/quarantine, windows, docs | done |
| Extension platform: vendored family contract set, git/local sources pipeline, consent echo, digest pinning, T2 sandbox seam | done |
| Schema foundation: `src/main/db/` boot, `schema.sql`, user_version head, forward-only lift ladder (v0.9/v1 → head 8), drift wall, retention pass, envelope registry, config versioning | done |
| Conversation branching: edit/regenerate/select intents, per-branch threads, single-flight queue, variant switcher/inline editor/tree rail, full-tree export | done |
| IPC schema registry: one descriptor per channel, validating wrapper with window scope, generated preload/teardown/docs, one pattern | done |
| Packaging + tag-driven release workflow (AppImage/deb, NSIS, DMG, checksums, notices/SBOM) | done — v0.14.0-rc.1 latest |
| Settings UI on `@neuronection/assistant-ui` (one tab system, axe scans exclusion-free) | done |

## Superseded

| Superseded item | Replaced by |
|---|---|
| Legacy decision engines (the old engine enum, the local on-device engine and weights, the LLM structured-output engine) | Decision models: a decision model is an ordinary provider model assigned per capability slot; the old engine enum and local engine were deleted outright (2026-10-13). |
| `mcp:*` compat channels (standalone server config) | Tool apps (`apps:*`); the old channels and their one-time config migrations were deleted. |
| `ensureTable`/`ensureColumn` runtime DDL and the migration 001 module | Flatten: `schema.sql` + `user_version = head`; older profiles now lift through the ladder (v0.9 and v1 → head 8), pre-lift backup included, and a database above the head is refused. |
| `ai:generate-response` alternate chat path, `legacyEngineNotice`, orphan IPC channels, shadowed `src/shared/constants.ts` | No-legacy sweep. |

## Pending on-target verification

The automated gate is green. These need a real desktop session and are still owed:

- Accessibility: keyboard-only walkthroughs (launcher, desktop, approval cards, live surfaces); focus pass on macOS/Windows (axe scans are automated and exclusion-free).
- Crash recovery: deliberate-throw walkthrough — force a renderer exception in a dev build, confirm the window shows the TEXT-keyed failure card with the reload action, and the main log carries the `[renderer-error:*]` line.
- Keyboard walkthrough of branching — edit (save/resend), regenerate, variant switcher, and the inspector branch tree in both windows; verify focus returns to the composer after cancel.
- Keyboard walkthrough of the notifications inbox — All/Unread filter, mark read / mark all read, clear-with-confirm, the deep-link buttons, and the tray badge (unread warn/error) on macOS/Windows/Linux.
- Visual: Cinnamon/Mint opaque pass, transparent-glass pass, per-OS spot checks; flow-card + trace-strip on transparent windows.
- Renderer splits: manual pass over the split surfaces — window drag, transparency, trace strip, palette, Apps/Api tabs in both windows (the axe/suite layer proves DOM identity; this pass proves the feel).
- Real-provider E2E: screenshot Q&A, shell + approval, MCP HTTP server, multi-tool node progression, research flow with a cited report and reject path.
- Add the Home Assistant preset on the dev OS (test connection, token flow), dim-lights turn, kill switches live.
- Long conversation + large PDF no longer ends in a provider context error (trim step visible).
- LibreTranslate/DeepL `/tr` with the meta line and failover; custom language turn; kill switch hides the palette row.
- Deletion review over a real mixed directory (estimates, progress, evidence, cancel/resume), quarantine approve → restore, valid/invalid pack import, empty-quarantine danger flow.
- Run card settling in the open transcript, View report from the card, launcher deep-link into Settings, live card tallies.
- Upgrade path: install the public v0.9.0 build, create history, then install the current build over it on Linux/Windows/macOS — conversations intact, schema at head 8, `conversations.db.v<n>.bak` written.
- Calendar (BYO client id): register a Google desktop client + a Microsoft app, bind, list/search, create/move with approval, all-day and a Windows-time-zone event, reconnect and disconnect; unset the env and confirm the disabled Connect explanation.
- Updates: check against the live version API (404/offline/valid), then the AppImage in-place path and the per-OS wizard with a real SHA256SUMS match; remove the sums file and confirm the fail-closed refusal.
- HUD: a pinned HUD on monitor 2 survives a Settings save; dictation/working turns keep the HUD up; **Stop reply** cancels a HUD turn; the dot lands where dropped across the midpoint.

## Backlog

Groomed candidates, not promised: turn summarization
(privacy/cost review), turn-end memory extraction, app i18n
adoption, calendar account-scoped selection, the
speech/HUD deferred items (cache-clear pinning, HUD size change during
speech, dot drop direction, the reserved dot strip) and the planned
features whose schema reservations already exist. Cross-platform vitest
portability remains a known gap.
