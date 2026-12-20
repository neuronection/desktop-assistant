# Renderer and windows

Eight renderer entries share one React 19 + Tailwind v4 +
`@neuronection/assistant-ui` stack:

- `src/renderer/index.html` + `chat-react/` — the launcher overlay and the
  desktop window (one bundle, two modes).
- `src/renderer/settings.html` + `settings-react/` — the settings window.
- `src/renderer/pack-window.html` + `pack-window-react/` — the constrained
  mini-app report window.
- `src/renderer/result-viewer.html` + `result-viewer-react/` — the tool
  result viewer.
- `src/renderer/speech-overlay.html` + `speech-overlay-react/` — the
  speaking HUD and bus audio host.
- `src/renderer/hub-popover.html` + `hub-popover/` — the edge-hub
  quick-actions popover.
- `src/renderer/live-host.html` + `live-host/` — the hidden live-session
  audio host (no visible surface).
- `src/renderer/transport-popover.html` — reserved transport popover,
  retained but dormant.

The canonical window model is in
[architecture.md](architecture.md#windows); this page is the working map.

## Renderer layout

```
src/renderer/
├── index.html + chat-react/     launcher + desktop (mode via ?mode=desktop)
├── settings.html + settings-react/  settings (DesktopWindowFrame, grouped icon nav, tabs/, apps/, tools/)
├── pack-window.html + pack-window-react/  constrained pack report window
├── result-viewer.html + result-viewer-react/  tool-result viewer
├── speech-overlay.html + speech-overlay-react/  speaking HUD + audio host
├── hub-popover.html + hub-popover/  edge-hub quick-actions popover
├── live-host.html + live-host/  hidden live-session audio host
├── transport-popover.html       reserved transport popover (dormant)
├── managers/                    app glue reused by both UIs
└── styles/                      tailwind entries + theme
```

Key chat-react modules:

| Module | Responsibility |
|---|---|
| `ChatApp.tsx` | Launcher; Escape ladder, `Ctrl+E`/`Ctrl+D`/`Ctrl+K`, window resize budget |
| `DesktopApp.tsx` | Desktop window composition root (`?mode=desktop` branch in `main.tsx`) |
| `desktop/*` | Desktop-only experience pieces (`DesktopWelcome`, `DesktopContextBar`, `useDesktopShellState`) — sidebar/inspector persistence and shell state |
| `areas/ChatWorkspace.tsx` + `areas/ChatComposer.tsx` + `areas/ComposerStack.tsx` + `areas/TranscriptArea.tsx` + `areas/WorkspaceContextBar.tsx` | One chat-workspace implementation shared by expanded launcher and desktop: shell layout (`ChatWorkspace`), transcript anchor + saved/live handoff, composer stack/context bar, and window-chrome-free composition. Hosts own window behavior (`ChatApp` compact/expanded state, desktop shortcuts/window controls) and pass a `variant` (`expanded`/`desktop`) for compact vs page sizing, desktop inspector, welcome hero, drag/drop and fullscreen/minimize controls. `useWorkspaceModel` centralizes chat-model resolution and provider picker projection. |
| `chat-react/MessageBubble.tsx` | Per-message `⋯` **Message actions** popup (`@neuronection/assistant-ui/menu` `ActionMenu`) in the message action rail: Copy, Speak reply and Regenerate for assistant replies; Copy and Edit message for user prompts; opens the same actions as a `ContextMenu` on right-click when no text is selected (selected text falls through to `SelectionContextMenu`). Speech is passed from `TranscriptArea` for both expanded and desktop workspaces. |
| `shared/DesktopWindowFrame.tsx` | Shared managed-window frame for desktop, expanded launcher and Settings: rounded glass shell, optional sidebar/end panels, min-w-0 main column and overlay slot |
| `shared/SelectionContextMenu.tsx` | Selected-text right-click menu (`@neuronection/assistant-ui/context-menu`): Copy, Translate (portal result panel with Copy), Insert into draft (`onInsertText`) and Speak selection; editable fields delegate to the native edit menu (`system:show-context-menu`). Mounted by `ChatWorkspace` (expanded/desktop), the compact launcher and Settings. |
| `shared/Conversation*` + `shared/WorkspaceTopbar.tsx` | Sidebar and topbar primitives shared by desktop and the expanded launcher: `ConversationSidebar` (desktop nav/rail or launcher history header), `ConversationSearch` (title fuzzy search, full-text message search opt-in per window), `ConversationSessionList` (date-grouped rows with inline rename and a `⋯` menu for duplicate/export/clear/delete) and `WorkspaceTopbar` (view switcher, window controls, history/new-chat toggle) |
| `shared/setup/*` | Shared setup guide: `SetupWizardHost` + `useSetupWizardState` + `steps/*`; `providerSetup/*` is the single extracted provider setup flow reused by the guide and Settings → API Settings (`SetupWizard.tsx` is a thin Modal wrapper) |
| `styles/desktop.css` | Desktop tokens/layout under `.da-desktop-shell` plus the shared sidebar/search/session-row primitives used by desktop, the expanded launcher and Settings (container queries) |
| `useChatSession.ts` | Shared session/turn wiring — never fork turn logic per window |
| `ipcTransport.ts` + chat-core `useChatStream` | Turn stream over the preload bridge |
| `launcherState.ts` | The launcher state machine reducer |
| `turnTraceStore.ts` / `turnEventsMap.ts` | Trace state; `TurnEvent.node` mapping (the library has no `resumed`) |
| `Composer.tsx`, `ApprovalCard.tsx`, `FlowCard.tsx`, `DownloadCard.tsx`, `Inspector.tsx`, `TurnReceipt.tsx`, `CommandPalette.tsx` | UI surfaces (Inspector is the tabbed desktop Context panel: Session / Activity / Tools; the receipt lives in Activity) |
| `areas/LauncherMetaRow.tsx` + `TraceStrip.tsx` + `TraceStepList.tsx` | The persistent meta line above the composer; live status is one line, steps expand on demand |
| `LauncherMenu.tsx`, `RecentSpeechPanel.tsx`, `ShortcutsSheet.tsx` | In-flow launcher chrome: the ⋯ menu, the speech replay ring and the shortcuts cheat sheet (`Ctrl+/`, `hotkeys:shortcuts`, read live per open) |
| `CaptureSourcePanel.tsx` / `CaptureTextPanel.tsx` | The capture-mode grid and the extracted-text panel; modes that cannot work here are absent from the grid |
| `palette/CommandRow.tsx` / `palette/CommandHelp.tsx` | Palette result rows (syntax + right-click actions) and the pinned help strip |
| `useConversationActions.ts` / `exportConversation.ts` | Rename / duplicate / export intents and the one transcript builder |
| `result-viewer-react/ImageViewerCanvas.tsx` + `useImageOcr.ts` | Crop / redact / freeform mask editing and the read-text action in the viewer |
| `OnboardingCard.tsx` | First-run welcome card above the composer |

**Turn logic is main-owned.** The renderer never orchestrates turns, builds
history, or persists messages — it renders the event stream from
`ai:turn-event` and sends intents. Keep it that way.

**Live conversation mode** follows the same rule: `useChatSession`
subscribes to `live:event`, routes VAD segment transcripts to
`live:phrase-committed` / `live:speech-detected` by session state, ducks
playback on a barge-in candidate, and speaks replies in live mode — but main
(`LiveSessionService`) owns the loop and decides transitions. The composer
renders the **Live** toggle, the live state indicator with a **Voice
interrupt** (half/full-duplex) toggle, the transient sent-transcript check,
and the opt-in ignored hint; the transcript box (`VoiceIndicator`) shows only
the current phrase. Escape stops the reply, then ends live mode (both
windows).

## The chat windows (launcher + desktop)

- **Launcher** — frameless, rounded, transparent (glass corners), always
  on top, `resizable: false`. It grows to fit content: a ResizeObserver
  measures the chrome and `launcherLayout.ts` owns the height budget. The
  composer caps itself (`max-h-40`) and scrolls internally. Auto-fit is
  measured, not animated natively: `launcherResize.ts` and
  `useLauncherResize.ts` coalesce observer output into one
  `window:resize` per meaningful height change. While a reply streams it
  may only grow; a shrink waits out the settle window. A new turn resets
  the panel budget to its chrome floor, so the previous reply's height is
  never inherited. Main applies one
  `setBounds` per request (`windowResize.ts`) — never a 60 fps easing
  loop, because every native resize on X11 is a configure/repaint
  round-trip and reads as flicker. An overflowing reply highlights the
  existing Expand icon in `ResponseFlow` rather than switching layout
  mid-read or adding a second CTA. Speak/desktop/expand live in a reserved
  header row above the scroll text; the panel height budget includes that
  row (`RESPONSE_ACTION_ROW_PX`), so actions never cover the reply.
  The expanded history rail reuses `ConversationSearch`,
  `ConversationSessionList` and the sidebar wrapper classes so its date
  groups, title/time rows and row action menu match the desktop sidebar;
  the footer carries only the Local status row (Duplicate/Clear live in
  each conversation's `⋯` menu). Title search is shared, while the
  desktop-only full-text message search stays in the desktop window. The
  rail is session-only and starts closed for every normal entry into
  expanded mode: entering expanded mode (and leaving it) resets
  `historyVisible`/`showSessions` to false and `ChatApp` no longer restores
  or persists `launcherHistoryVisible`, so a stale window-state value cannot
  widen the expanded window or cover the chat with the sidebar. The one
  exception is the compact launcher menu's **History** tile: it sets
  `openHistoryOnExpandRef` and expands with `historyVisible`/`showSessions`
  already true so the history rail opens in the expanded workspace. Desktop's
  sidebar/inspector visibility keeps its own `useDesktopShellState`
  persistence.
  Entering expanded mode calls `scrollTranscriptToResponseStart`
  (`transcriptScroll.ts`) so the transcript starts at the latest reply
  (live row first, then the last assistant message), not at the top of
  the conversation. `useTranscriptResponseAnchor` reserves one viewport
  of transcript space (`--da-transcript-response-space`) in the expanded
  launcher or desktop window: a new turn starts at the latest user message,
  then once generation begins the reply's first line is scrolled to the
  top and the slot is kept through the live-to-saved handoff so the answer
  fills downward without a jump. Auto-scroll stays off until the streaming
  text fills the viewport, then follows the tail when enabled.
  `measureTranscriptAnchorVisibility` compares the anchored reply's content
  height against the padded viewport and whether its row still starts at
  the top: while the reply starts at the top the library top-fade mask is
  suppressed, and while the whole reply fits the reserved slot is treated
  as synthetic space — the jump-to-latest pill is hidden so a fully visible
  reply never shows a scroll-down arrow or unread badge.
- **Desktop** — full three-zone shell rendered from the same
  `ChatWorkspace` as expanded launcher, with the `desktop` UX variant: a
  collapsible sidebar (expanded 256 px / 64 px icon rail; refactor state
  in `useDesktopShellState`), `ChatPanel variant="page"` centered
  conversation column with the shared `WorkspaceTopbar`, a composer
  context bar (model picker, persona chip, per-conversation Speak
  toggle), drag/drop and the tabbed Context panel (Session / Activity /
  Tools). Expanded launcher uses the same workspace primitives with the
  `expanded` variant (bubble panel, history-only sidebar, no inspector or
  minimize/fullscreen), so transcript, composer stack, topbar actions and
  sidebar rows stay one implementation; its chrome is tuned tighter in
  `chat-app.css` (36 px header strip with 28 px controls, composer footer
  6/8 px padding, 28 px model/speak controls) so the transcript keeps the
  vertical space. Both topbars group actions in the
  same order: sidebar/history toggle → title → New conversation (expanded
  only) / inspector (desktop only) → Settings → segmented View switcher →
  divider → window controls/hide; the launcher’s history search row omits
  its duplicate New chat button. `ViewSwitcher` has two variants: the
  bordered `segmented` pill in the workspace headers and the borderless
  `toolbar` group inside the compact composer footer (no container border
  or fill, 28 px segments, tint-only active state) so the compact window
  keeps only the window and composer outlines. `desktop.css` scopes tokens and container queries to
  `.da-desktop-shell`: the Context panel docks only at shell widths
  ≥1240 px and becomes an overlay sheet with scrim below that (Escape
  closes it and returns focus to the toggle); the sidebar collapses to a
  rail via its persisted state and defaults collapsed below 1024 px.
  `DesktopApp` keeps all session/turn logic in `useChatSession` — never
  fork it per window. Bounds and maximized state persist in
  `window-state.json`; chrome state adds additive `desktopSidebarCollapsed`
  and `inspectorTab` fields next to the existing rail/inspector flags; it
  hides instead of closing.
- **Desktop shortcuts** — desktop-only `Ctrl+F` (focus search), `Ctrl+N`
  (new chat), `Ctrl+B` (toggle sidebar) plus the shared `Ctrl+K` palette
  and `Ctrl+/` shortcuts sheet; all read from `fixedInWindowShortcuts()`.
- **Setup guide** — `SetupWizardHost` is mounted in the desktop
  and settings windows and uses the library `Wizard` (root import; the
  installed `./wizard` subpath lacks its `.d.ts`). Seven steps: Welcome &
  language → AI provider (extracted `ProviderSetupFlow`, provider connect
  persists immediately) → Models & tasks → Voice & speech → Safety,
  permissions & privacy → Optional integrations → Review & finish. Language,
  voice, safety/privacy and task changes are staged in
  `useSetupWizardState` and applied once via the main-validated
  `setup:complete` IPC, which also stamps
  `config.onboarding.setupWizard` (`completedAt`/`dismissedAt`/`version`);
  `setup:dismiss` records dismissal, `setup:open`/`setup:request-open`
  route tray/launcher/palette entry points to the desktop window (the
  compact launcher never hosts the wizard), and `SetupWizardHost` auto-opens
  once on a first desktop launch until completed or dismissed. Its interface
  language and transcription language pickers are searchable assistant-ui
  `Combobox`es; so is the egress picker. The
  Extras/Safety/Voice deep links route through `settings:open`; the
  provider flow is shared with the standalone Settings → API Settings path.

### Drag vs resize

- The launcher/expanded `.chat-drag-root` is wired to
  `useWindowHeaderDrag` (a JS pointer drag, not CSS
  `-webkit-app-region`; the two must not be mixed on the same window).
  Only real controls and overlays opt out (buttons/inputs/textarea/labels/
  ARIA roles for menus, listboxes, dialogs and `[data-no-drag]`). Never
  put `data-no-drag` on a padded container — it kills the grabbable
  margins. Pointer-down on the calling window starts a main-side drag
  session (`window:move-start`/`update`/`end`, fire-and-forget sends);
  frames send the absolute screen-coordinate delta from the drag origin
  so the window follows the cursor without client-coordinate feedback or
  drift. One drag session at a time; pointer cancel/blur/unmount ends it.
- The desktop window does **not** use `useWindowHeaderDrag`: it behaves
  like a normal managed desktop window. Its title strip
  (`.da-desktop-shell [data-as='chat-panel-header']` and
  `.da-sidebar-header`) is a native `-webkit-app-region: drag` region
  with all controls opted out as `no-drag`, so the OS window manager
  owns moving, edge snapping/tiling, double-click maximize and edge
  resizing. The React double-click maximize handler stays as the
  fallback for non-native test environments; draggable regions do not
  deliver pointer events to the renderer in Electron, so it does not
  double-toggle with the WM.
- Settings uses the same native pattern: its window is
  `resizable: true` + `maximizable: true` (1440×960 default, 800×560
  minimum; `computeSettingsWindowBounds` centers on the active display's work area and always clamps inside it with a 24 px inset, collapsing the minimums on tiny displays), the top strip (`.da-settings-topbar`) and sidebar brand row
  (`.da-sidebar-header`) are native drag regions, and its header buttons
  (minimize, maximize/restore, close) opt out as `no-drag`. It imports
  `styles/desktop.css` so the shared shell/sidebar primitives and tokens
  apply.
- The launcher has no OS resize grips. Manual resize uses the in-app corner
  handles (`ResizeHandle.tsx`) streaming deltas over
  `window:resize-corner-*`; bounds math is `computeCornerResizeBounds`
  (`src/shared/constants/window.ts`). A manual drag suspends the
  auto-resize until the next send/dismiss.
- X11 trap under `resizable: false`: `setSize` is a no-op (use
  `setBounds`) and `getMaximumSize()` reports the current size — never
  clamp against it. Never resize the native window per animation frame:
  each `setBounds` is a configure/repaint round-trip. Measure first,
  coalesce, and apply one size per meaningful change.
- Popups can't escape the window. Render popover-ish surfaces (attach
  menu, launcher menu, notice banner, approval card) **in flow** so the
  measured window grows; fixed-position overlays clip.

## The speaking HUD

`speech-overlay.html` is a **separate renderer process** — the launcher hides
instead of closing, but
`WindowManager.recreateMainWindow()` destroys and recreates it, which is
why bus audio can never live in the chat renderer. The window is created
lazily on first speak and kept alive afterwards; it is frameless, rounded,
`skipTaskbar`, `focusable: false` (keyboard control is the hotkeys and
tray by design), `resizable: false` and `backgroundThrottling: false`
(hidden-window timer throttling would corrupt the playback guards). The
options builder (`buildSpeechOverlayWindowOptions`) is pure and tested;
always-on-top is a post-creation `setAlwaysOnTop(true, 'floating')` call,
not a constructor flag.

- `SpeechOverlayApp.tsx` subscribes to `speech:play` / `speech:stop` /
  `speech:state` in the commit phase, pulls `speech:snapshot` once (a
  newer event wins), and on mount resyncs the current chunk through
  `speech:current-chunk` — that is the crash-recovery resume-at-chunk
  path.
- `playback.ts` owns the audio element: one per chunk, generation-guarded
  events, a 10 s start guard, AbortError-on-pause treated as **paused**
  (never a chunk end), and a 5 s progress watchdog for a vanished output
  device (the browser fires nothing when Bluetooth drops mid-chunk).
- Transparent HUD pixels are click-through: `speech-overlay-react/hudHitRegions.ts`
  measures the visible face rectangles and sends them over
  `speech:hud-hit-regions`; main tracks the cursor (XInput2 root motion on
  Linux/X11, `screen.getCursorScreenPoint()` elsewhere) and toggles
  `setIgnoreMouseEvents` against those rectangles (suspended during a drag)
  so glow/shadow padding and empty envelope let clicks reach the window
  behind. The reported edge face size also fits the overlay window envelope
  (`speechHudEnvelopeForFace`), and `.hud-stage` fills the window so the
  docked face stays anchored after a resize.
- `SpeechHud.tsx` is the card: current chunk text as the primary line,
  `n of total` in the `role="status"` live region, a CSS waveform, and
  pause/resume + stop (always visible; disabled controls dim while idle).
  Every label comes from `TEXT`. The
  HUD is mouse-only; its accessibility contract is the keyboard parity
  table in the user docs plus the axe scan.

## Dialog guard

Any flow that opens a native dialog (file picker, save dialog) must wrap in
`beginDialog()` / `endDialog()` from `chat-react/dialogGuard.ts`, or
hide-on-blur closes the window mid-dialog.

## Settings UI

- Every sub-navigation is the library `SegmentedTabs` — never hand-roll a
  `role="tablist"`.
- Panels are app-owned `role="tabpanel"` with `aria-label`; a panel
  holding a single section renders **flat** (no border box).
- Tabs: General, API Settings (Providers/Models/Task Assignments), Voice,
  Hub, Tools (Tools/Folders/File changes/Clipboard/Memories/Usage/Web
  search/Translation/Decisions), Personas, Data & Cost (Overview + budgets /
  Prices / Recent calls / Network), Integrations (MCP apps/Packs/Commands),
  Notifications, Calendar, Automation, Hotkeys, About.
- Dropdowns are the library `Combobox`, never a native `<select>`: native
  popups are OS-drawn and ignore the app theme. Use the shared
  `SelectField` (`settings-react/tabs/fields.tsx`) — label + combobox +
  hint, with optional `searchLabel`/`searchPlaceholder`/`emptyLabel` and the
  visual-picker props (`layout`, `gridColumns`, `hideSearch`, option
  `preview` nodes) — or `Combobox` directly for label-less/compact cases.
  Settings → Hub uses the visual grid popup for HUD style, position/dock
  side, Look presets and HUD size (glyphs/swatches/size shapes, selected
  preview in the trigger); verification mode, automation kind/rhythm and
  web-search behavior use `hideSearch`. `shared/languageOptions.ts` owns the
  STT language codes/labels, searchable language options and the localized
  search labels reused by Settings, the wizard and the pack surface
  renderer. MCP apps render as a two-column `IntegrationCard` grid (status
  chips and tool count/exposure in the body; enable switch and the
  `ActionMenu` for Edit/Test/Remove in `headerActions` at the top-right) and
  pass `onOpen` so the whole card opens the app's Edit page through the
  stretched overlay button; the master switch, budget, matching help and App
  usage sit in toolbar popovers instead of stacked cards below the list.
  Packs use the same two-column `IntegrationCard` grid with an enable switch
  and an `ActionMenu` (Configure, Runs, Remove) in `headerActions` and the
  same whole-card `onOpen` into the Configure page. Scrollable popup
  lists carry the shared top/bottom edge fade
  (`scroll-fade-top`/`scroll-fade-bottom`, decorative only) when they can
  scroll. Desktop consumes unreleased `@neuronection/assistant-ui` 0.101.0
  features through the packed-tarball overlay until that release publishes;
  the manifest pin moves now and the lockfile catches up at publish.
- Every new panel gets an axe scan in `tests/a11y-settings-app.test.tsx`.
- Layout is the shared `DesktopWindowFrame` (`shared/DesktopWindowFrame.tsx`)
  with the desktop shell/sidebar primitives from `styles/desktop.css`, a
  grouped icon nav rail (Core / Personalization / System) and a pinned
  header/footer (the page icon badge centers against the title + description
  column). Two independent scroll contexts live in
  `styles/settings.css`: `.da-settings-nav-scroll` (the rail) and
  `.da-settings-content` (the centered content column with
  `.da-settings-content-inner`) each own `overflow-y: auto`, while the root
  stays `overflow-hidden` and `SettingsApp` resets the content scroll on tab
  change. Never put the shell back under a page-level scroll container or
  the rail scrolls away with the page. Settings toasts use the window-level
  container with `.da-settings-notifications` anchored top-right below the
  header so confirmations never sit over the pinned Save/Close actions.

Theme is applied through `theme.ts` re-mapping `--as-*` tokens from
assistant-ui. Keep the presentational boundary — see the family
family UI guidelines and the local assistant-ui notes before creating components.

## Strings

Every user-facing string routes through
`src/shared/constants/text.ts` (`TEXT` + `interpolate` / `pluralize`).
No display literals in components — this keeps i18n adoption mechanical.
The `scripts/translations/` tooling enforces completeness.

## Accessibility

The axe scans (`tests/a11y-*.test.tsx`) are the family bar: keep them
violation- and exclusion-free. New surfaces ship with a scan in the same
commit. Keyboard-map behavior (Escape ladder, `Ctrl+E`/`Ctrl+D`,
`Enter`/`Shift+Enter`) is regression-tested in the same files.

## Renderer event subscriptions

Every `window.electronAPI.on*` subscription registers in an effect whose
deps are **stable**. When the callback closes over render values, hold
them in a `useLatestRef` and register once (deps `[]` or the stable ref)
— a subscription that re-registers on every render tears the listener
down and races the gap between remove and re-add. The turn-event bridge
follows the same rule: `useChatSession` builds **one** stable transport
whose hooks read a ref, and `ipcTransport.subscribe` is idempotent (a
single Electron listener; a re-subscribe swaps the handler, and a stale
unsubscribe cannot detach a newer one). The lifecycle is pinned by
`tests/ipc-transport-subscription.test.ts`; the buffered-delta path is
pinned by the flush-on-finish test in `tests/chat-stream-repro.test.tsx`.

## The look

Desktop shell layout tokens live in `src/renderer/styles/desktop.css`
(`--da-desktop-sidebar-w`, `--da-desktop-sidebar-rail-w`,
`--da-desktop-inspector-w`, `--da-desktop-column-max`, `--da-desktop-control`)
with container queries on `.da-desktop-shell` (`container-name: desktop-shell`).
Frameless + rounded corners is a hard product trait. Transparency is
progressive enhancement — never regress rounded corners when touching
`window.ts`. A CSS `box-shadow` on a full-window root paints into the
rounded-corner notches; the window edge comes from the root `border`.
Scrollbars are family-owned: `@neuronection/assistant-ui` tokens
(`--as-scrollbar-size`, `--as-scrollbar-thumb`, `-hover`, `-active`,
`--as-scrollbar-track`) and global `styles.css` rules draw one slim pill
across every window — do not re-style `::-webkit-scrollbar` or
`scrollbar-width` in app CSS except to hide one deliberately (`.no-scrollbar`).
