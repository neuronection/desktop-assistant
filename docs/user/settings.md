# Settings reference

Open Settings from the tray menu, the **⋯ → Settings** launcher menu, the
`Ctrl+,` / `Cmd+,` hotkey, or the palette. Settings opens in a larger
resizable window (larger 1440×960 default, always clamped to fit inside the
active monitor's work area, minimum 800×560) that behaves like a
normal desktop window: drag the title strip to move it, snap or tile it at
the screen edges, resize from the native edges, double-click the title strip
or use the header **Maximize** button to maximize/restore, and use
**Minimize** or **Close** in the same corner.

The layout matches desktop mode: a sidebar groups the sections into
**Core**, **Personalization** and **System**, each item with an icon, the
active section highlighted, and a Local/version status footer. The active
section's title and description stay pinned in the top bar; every
sub-navigation inside a section is a segmented tab control. The section
navigation is its own independently scrolling rail — scrolling a long
settings page never moves it, and switching sections starts that page at
the top.

Global actions stay pinned at the bottom: **Reset Defaults**, **Export
Config**, **Import Config**, **Close** and **Save Changes**. Export writes a backup JSON file
containing your settings plus the local persona media bundle (metadata and
blob/thumbnail bytes under `<userData>/persona-media/`); import validates and
restores those files and overwrites your settings after a confirmation. Older
plain-config JSON files still import, and portable persona `data_url` rows keep
working without the media bundle.

## General

| Setting | Default | What it does |
|---|---|---|
| **Theme** | Classic | The app theme |
| **Interface language** | English | The UI language over `TEXT`: English, Greek, Spanish, German, French and Simplified Chinese. Switching reloads every window and rebuilds the tray/menus |
| **Launch Desktop Assistant on system startup** | Off | Starts hidden in the tray on Windows/Linux; on macOS the window opens at login. Unavailable in dev builds |
| **Open on summon** | Launcher window | Which window the global summon hotkey opens (Launcher or Desktop) |
| **Auto-expand the launcher when a response overflows** | On | Grows the launcher past compact when the answer is long |
| **Notify when a turn finishes in the background** | On | Notification when a background turn completes |
| **Include reply preview in background notifications** | Off | Put the reply preview (instead of a generic body) into the OS notification and local inbox |
| **Hide the launcher when it loses focus** | Off | Hides on blur; skips native file dialogs so attaching still works |
| **Transparent window (glass corners)** | On | Applies immediately. On Cinnamon/Mint a transparent always-on-top window may fail to render |
| **Show turn trace details** | Off | Detailed step timelines with tool calls under replies (all windows) |
| **Auto-scroll to the latest message** | Off | Keep streaming replies pinned to the newest message |
| **Let the assistant use memory** | On | Recall memories at turn start and allow saving new ones |
| **Let apps provide live context** | On | Inject a cached digest of enabled apps and authored skills into prompts |
| **Offer clipboard on summon** | Off | Offer a chip if the clipboard changed; nothing is read unless you click |
| **Show "insert selection" button** | Off | Adds an "insert my selection" button (Linux X11 or Wayland with wl-clipboard) |

The **Setup guide** card above the theme controls shows when the guided
setup was last completed (or that it has not been completed yet) and has a
**Run setup guide** button that reopens the same seven-step guide at step 1.
The guide is safe to re-run: it pre-fills your current choices and deletes
nothing.

## API Settings

Desktop Assistant has one local AI surface owned by the OS user: **Providers**,
**Models** and **Task Assignments** all edit the same local config. There is
no account, personal, admin or system AI split.

Three sub-tabs: **Providers**, **Models**, **Task Assignments**.

### Providers

- A **Set up AI** card on first run (also reachable from the chat empty
  state, the desktop setup guide and the tray menu) opens the master setup
  guide at its **AI provider** step.
- **Add provider** opens the same wizard. A **Custom / manual** card
  covers any OpenAI-compatible endpoint.
- Each provider row has a **Test** connection action, a masked key hint,
  and a **Set up automatically** action that re-runs the wizard (with an
  editable review of what will change).
- Keys live in the OS keyring; the config stores only a masked hint.

### Models

Register models per provider — pull the remote catalog or add entries
manually. Per model you can set a **label**, **temperature**, **max
tokens**, and **capabilities** (Text, Vision, Tools, Transcription,
Speech, Embeddings). Capabilities gate which tasks a model can be assigned
to. Reasoning models expose a **Reasoning effort** control.

### Tasks

Choose which model serves each AI task:

| Task | Used for |
|---|---|
| **Text** | Text chats in both windows |
| **Vision** | Turns carrying images or screenshots (falls back to text) |
| **OCR / text from a capture** | Vision model that reads text out of a screenshot (falls back to Vision, then Text) |
| **Conversation titles** | Auto-titling after the first exchange |
| **Transcription** | Dictation; voice input is off until assigned |
| **Voice post-processing** | One call per phrase: completeness + cleanup; powers auto-send |
| **Speech** | Reading finished replies aloud |
| **Embeddings** | Semantic ranking when the tool budget overflows; unassigned keeps lexical order |
| **Internal plumbing** | Cheap helper for internal calls; falls back to chat |
| **Translation (LLM engine)** | The LLM translation engine; never falls back to chat |
| **Persona localization (AI drafts)** | Drafts localized persona metadata; never falls back to chat and also needs `personas.localizeEnabled` (off by default) |
| **Decision** + **Decision kinds** | Fast non-chat decisions (tool dispatch, gates, choice, score) — the Decision default plus one slot per kind, assigned from transport-declaring models in [Decision models](decision-models.md) |

The chat model also answers for unassigned tasks (except translation and persona localization).

## Voice

See [voice](voice.md) for the full picture. The tab has four sub-tabs:

- **Input** — the assigned transcription and post-processing models, then
  the input settings (enable, language, live transcript, phrase pause,
  send every, mic gain, auto-send with its judge selector, fix text,
  formatting, custom instructions, attach context).
- **Replies** — the spoken-reply settings (**Speak replies**, **Speak
  when I ask in my message**) and the assigned speech model.
- **Live** — barge-in on speakers, ignored-utterance hints, the live
  phrase pause, the idle timeout, the spoken-reply limit and the session
  turn limit.
- **Selection speech** — the audio cache (toggle, usage, **Clear
  cache**), the HUD posture and corner, HUD content protection, speaking
  speed (disabled with a reason for Gemini-flavoured speech models, which
  ignore it) and the maximum selection length. See
  [speech from your desktop](voice.md#speech-from-your-desktop-selection-speech).

Each sub-tab ends with its assigned task model and a **Configure models**
link into the API tab.

## Data & Cost

Token usage, estimated model cost and the per-model price table for the
current month. See [usage and cost](usage-and-cost.md).

## Hub

Appearance and behavior of the always-available HUD (the edge dock, card
and dot). See [the hub](hub.md) for the full picture.

- **Appearance** — HUD shape (card, edge or dot), position/dock side, the
  dock-text options, and **Hide the HUD from screen capture**.
- **Studio** — the Pulse, Aurora, Minimal, Snake and Terminal presets plus
  the Motion toggle. Presets change tokens only, never behavior.
- **HUD size** — Compact, Comfort (default) and Large, or **Custom**
  face width/control size/text size applied once.

HUD style, position/dock side, Look and size pickers stay compact in the
form and open a visual-grid dropdown — each option shows its card/edge/dot
shape, corner/edge marker, Look swatch or size preview, and the trigger
shows the current selection's preview. Verification mode, automation
kind/rhythm and web-search behavior use compact dropdowns without a search
field; the rest of Settings keeps searchable dropdowns for long lists.
- **Quick actions** — the popover action list and its ordering.
- **Dot buttons** — the dot's hover actions (Speak selection, Dictate,
  Live) and their order; shown while the dot is the active shape.
- **Results** — how long a result preview stays on the dock.

The HUD's right-click menu mirrors the useful parts: **HUD settings**
(this tab), **Speech settings** (Voice tab), the same Look/Size presets,
quick actions, hide and keep-on-screen.

## Tools

Segmented sections: **Tools**, **Folders**, **File changes**, **Clipboard**,
**Memories**, **Usage**, **Web search**, **Translation**, **Decisions**.

- **Tools** — class-level **Default verification** with presets
  (Cautious *(default)*, Trusted workspace, Fully manual), then the native
  tool catalog with search, category and risk/status filters, and per-tool
  details. By default state-changing, network and capture tools ask before
  running; Trusted workspace is an explicit opt-in for built-in
  state-changing tools. See [tools and approvals](tools-and-approvals.md).
- **Folders** — granted folders, the document index, and the folder
  picker.
- **File changes** — local pre-write snapshots with revert (7 days / 200 MB).
  See [tools and approvals](tools-and-approvals.md#undo-file-changes).
- **Clipboard** — opt-in encrypted clipboard history, search, pins,
  retention, pause and clear. See [clipboard](clipboard.md).
- **Memories** — the memory manager and smart-merge controls. See
  [memory](memory.md).
- **Usage** — the tool audit dashboard.
- **Web search** — search-provider cards (SearXNG, Brave, Tavily, Exa,
  Serper, Google PSE) in the AI-providers pattern: priority badges mark
  the fallback order, every management action (enable/disable, reorder,
  test, edit, delete) lives in each card's `⋯` menu, **Add provider**
  runs a choose-a-provider → configure wizard, and the catalog (key and
  base-URL rules per type) comes from the family contract. Keys live in
  the keyring.
- **Translation** — engine mode, default target, custom languages, and
  service providers in the AI-providers pattern (engine cards with a `⋯`
  management menu, an engine-tiles → settings wizard, and a detail-page
  editor; the catalog — key and base-URL rules per engine — comes from
  `translation-catalog.ts`). See [translation](translation.md).
- **Decisions** — behavior only: confidence thresholds, then scope, route
  tools, custom rules, extra prompt, and the test runner, plus a deep-link
  card into API settings where decision models are assigned. See
  [decisions](decisions.md).

## Personas

Behavior presets for a conversation. **Local personas are enabled by
default**; `personas.enabled: false` in `config.json` under your data directory
(see [privacy and security](privacy-and-security.md) for the path) is the
rollback kill-switch. Setting it to false reverts to the pre-persona prompt
path, and pinning a persona is unavailable; there is no in-app switch yet.
Settings → Personas holds your personal rows plus the
read-only **Built-in** rows; there is no tenant or admin surface and no
per-persona model. A conversation that still carries pre-persona custom
instructions keeps using them as before; any existing **Custom (imported)**
persona row stays readable and read-only.

- **List** — a responsive card grid (no horizontal table scroll); search by
  name, description, reply language or tags; filter by scope and tags; cards
  show avatar/icon, tags, Yours/Built-in, published/archived, default,
  imported and read-only badges. Card actions: Open/Edit, Duplicate, Make
  default, Version history and Delete where allowed (built-in/imported rows
  are not deletable). Loading, empty, no-results and error/Retry states are
  explicit; a footer shows result count and paging when needed.
- **Deep links** — each card links to a full-page editor route
  (`#/settings/personas/:id`; create at `#/settings/personas/new`), with
  Back-to-personas navigation. The settings window keeps a single settings
  navigation (no app sidebar) while a persona page is open.
- **Editor** — one focused page per persona: an identity block with the avatar
  upload tile, large editable name, read-only immutable key/ID subtitle on
  edit (a key preview on create), one-line description with a character counter
  and a provenance indicator (**Source** for built-in descriptions, **Custom**
  for your own/imported/new personas, including after editing), tag editor
  (icon/logo), full contract icon and
  accent pickers (older invalid tokens display and save as the contract
  fallback), and a read-only model/runtime context row that explains the
  persona uses your configured chat model and task assignments (with a link to
  AI settings — a persona never chooses an LLM). The prompt stays prominent
  with `{{variable}}` chips, a sample preview and a **View changes** diff
  between the unsaved draft and the current version. Advanced groups are
  compact expandable summary rows (Languages & locales, Tools, Tool rules,
  Skills, Generation) with current-value summaries, `+N` overflow counts,
  `aria-expanded`/keyboard toggling and `?section=<id>` deep links; Languages &
  locales contains the reply language Combobox (Auto plus the six shipped
  languages), language notes, the localized metadata editor (locale dropdown
  with source/authored/machine/needs-review/not-localized badges, the source row
  included with inherited fallback placeholders, Custom/Inherited and Reset to
  source for the active locale, add/remove locale with the source excluded from
  addable options, source-language selector for `defaultLocale` and per-locale
  name/description/notes fields), and the locale review action for machine
  rows. With `personas.localizeEnabled: true` in `config.json` and a model
  assigned to **Persona localization** in API settings, **Generate with AI**
  opens a target-language selector (up to five locales, source excluded);
  existing content requires an overwrite acknowledgement. Generated rows are
  unsaved drafts marked machine/AI-generated, with per-locale progress,
  inline errors and retry; review and save explicitly (saving unreviewed
  machine rows asks for acknowledgement). Tool rules contain the native tool matrix, Skills the app-skill
  `Always`/`Off` Combobox, and the collapsed **Preview JSON** row shows and
  copies the contract-valid persona-pack payload for the current saved/draft
  state (contract fields only, no secrets or internal fields), with **Export
  JSON** writing a portable persona-pack file whose avatar/tag media are
  resolved to inline `data_url`/`image_url`. Instructions
  stay shared and English-only. A sticky footer carries **Save & Create** on
  create and **Save changes** on edit (disabled with an explanation while
  invalid or submitting, `Ctrl/Cmd+S`), Reset changes with confirmation,
  saved/saving/error/retry feedback, the personal default switch, and
  read-only version history with compare/diff. Desktop has no version-restore
  API and version snapshots do not carry identity/media, so history is
  explicitly read-only (no Restore button). Editor actions follow the shared
  persona rules (Delete is hidden for archived/built-in/imported rows;
  Duplicate stays available for copyable archived rows).
- **Media** — avatar (≤ 96 KiB decoded) and tag logos (≤ 32 KiB each, at most
  8 tags; avatar + tags ≤ 350 KiB decoded) accept PNG, JPEG or WebP. Uploads
  are pre-checked at 5 MiB raw, cropped square/zoomed in the picker and
  downscaled client-side (avatar ≤ 512×512, tag logo ≤ 128×128) before the
  local content-addressed store receives them; the picker's custom crop modal
  emits 128×128 avatar / 32×32 tag sources, so custom-cropped uploads are
  smaller than the uncropped targets. The main process re-validates, strips
  EXIF/GPS metadata, re-encodes canonically and stores bounded thumbnails
  (avatar ≤ 128×128 ≤ 32 KiB, tag ≤ 64×64 ≤ 16 KiB). Uploads are rate-limited
  (30 attempts per minute, 4 in flight) and quota-bounded (500 assets / 64 MiB
  aggregate); unreferenced assets are reclaimed on create/update/delete, on
  editor discard, and by a startup sweep. Uploaded assets display
  through the local `persona-media://asset/<sha256>[/thumb]` scheme in the
  editor, list cards, picker and launcher (thumbnails where available, lazy
  and with deterministic icon/initial fallback). Remote URLs, SVG, animated
  images and unsupported formats are rejected. When uploads are disabled
  (`personas.mediaUploadEnabled: false`) or unavailable, the picker falls back
  to the portable inline data-URL path; imported/exported and legacy rows keep
  `data_url`/`image_url` compatibility.
- **Locale review state** — a localized row can be marked machine-generated and
  later reviewed with **Mark as reviewed**; review is pinned to the exact
  content hash and recorded with an audit event. Saving unrelated persona
  changes preserves a machine row's source and review; changing the localized
  content or the source text clears the review. Imported pre-persona rows stay
  read-only and render their original instructions literally.
- **Picker and launcher** — the header picker, full-window dialog and compact
  launcher inline picker render avatars, tags, tag filters, search, unavailable
  reasons and the pending persona identity with the accessible name
  `Persona: {name}. Change persona — Pending, applies from your next message`.
  The compact inline picker grows to show more rows; Manage personas closes
  the picker and opens Settings → Personas. Picker rows are select-only (no
  per-row Duplicate action and no New persona footer); Duplicate remains on
  the Settings → Personas cards and editor. The redundant pending composer
  strip is gone; only actionable notices (deleted/unavailable persona,
  approval blocked) remain.
- **Tools stay narrow** — a persona can only hide tools you already have; it
  cannot unlock a new tool, widen a grant or skip an approval. Destructive
  tools still show their approval card.
- **Built-in and imported rows are read-only** — Duplicate to customize a
  built-in. An existing “Custom (imported)” persona stays read-only.
- **Saving** — every save creates a new version; unsaved edits guard Back,
  settings tab switches, route/hash/persona changes, window close and
  `Ctrl/Cmd+S` with a discard confirmation, Reset changes asks before
  discarding edits, and a failed save keeps your draft with a retry action.

## Integrations

**Integrations** is the umbrella for everything the assistant can invoke
at run time:

- **MCP apps** — a responsive card grid with search, status filters and an
  **Add app** catalog (bundled preset or custom MCP server). Each app card
  shows its icon, description, status, conditions, source, tool count and
  exposure, with a quick enable switch and an actions menu for **Edit**,
  **Test** and **Remove**; clicking anywhere on the card also opens the
  app's **Edit** page. **App usage** and **Settings** live behind toolbar
  buttons: Settings holds the master switch, tool budget and matching help.
- **Packs** — mini-app packs rendered as cards in a two-column grid, each
  with a quick enable switch and an actions menu (**Configure**, **Runs**
  where the pack supports them, **Remove**); clicking anywhere on the card
  also opens the pack's **Configure** page. The tab also has the Sources
  block, master switch and **Import pack…**.
- **Commands** — the palette, applications, web search, history,
  integrations and **My commands**.

App details keep the **Connection**, **Tools** and **Scope** sub-tabs,
the app icon popup picker and standing directives.

See [tool apps and MCP](apps-and-mcp.md) and [commands](commands.md).

## Hotkeys

- **Editable hotkeys** — summon/hide, open settings, start voice
  recording, expand/collapse, open desktop, open command palette,
  **Start Live Conversation** (default `Ctrl/Cmd+Alt+Space`), and
  **Stop Speaking / Interrupt** (default `Ctrl/Cmd+Shift+Space`; stops a
  spoken reply, then ends live mode — see
  [voice](voice.md#live-conversation-hands-free)).
- **Fixed hotkeys** — shown for reference.
- **Command hotkeys** — bind custom commands. See
  [automation](automation.md#command-hotkeys).

A small **Open logs folder** button in General opens the local `logs/` directory for troubleshooting.

## Notifications

The local notifications inbox: outcome records with **All** / **Unread**
filters, mark read / mark all read, clear-with-confirm, click routing and the
tray unread badge. Notification bodies show a generic preview by default;
**Include reply preview in background notifications** is opt-in. See
[notifications](notifications.md).

## Calendar

Connected Google and Microsoft 365 calendar accounts: BYO OAuth client
values, **Connect** / reconnect / disconnect (revoke, deleting token slots),
account status (`needs-auth` / `degraded` / ok) and the calendar task scope.
See [calendar](calendar.md).

## Automation

Scheduled prompts and scheduled mini-app runs. See [automation](automation.md).

## About

Version, creator, project links, updates (stable/beta channel, manual
**Check for updates**), privacy/security, accessibility and uninstall links.

### Updates

The update channel (stable or beta) and a manual "Check for updates"
button. Checks run against the family version API on neuronection.com —
a plain, anonymous GET of static release metadata (no install ID, no
usage reporting). Stable tracks official releases only; beta offers
release candidates as they ship. Applying an update is always explicit:
AppImage installs update in place (download, then restart-to-update);
Windows, macOS and deb installs download the official installer
(checksum-verified), open it, and you click through the familiar wizard.
Nothing runs without your explicit consent.
