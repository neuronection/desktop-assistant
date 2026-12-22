# Windows and desktop surfaces

Desktop Assistant uses a small set of purpose-built Electron windows —
the launcher overlay, the desktop workspace, Settings, the speaking HUD
and the hidden live host. This page describes each window, its behavior
and the autostart entry that keeps the app resident.

## Windows

- **Live host**: never shown, off-taskbar. Off-taskbar,
  unfocusable, unthrottled (`backgroundThrottling: false`), created on the
  first live start and kept for the app session. It owns the mic/VAD and
  live reply playback; main keeps the state machine. A renderer crash ends
  the live session; the next start recreates it. No visible UI, no taskbar
  or focus presence.
- **Speaking HUD**: one of the eight renderer entries. Frameless,
  rounded, non-focusable and off-taskbar (mouse-only by design — keyboard
  parity is the Pause/Stop hotkeys and tray), `backgroundThrottling:
  false`, kept alive between utterances. Audible even when `never` shows
  it; the launcher must never host bus audio (recreating the launcher
  would kill it).
- **Chat overlay (launcher mode)**: frameless, rounded
  (radius token `--da-window-radius: 28px`), always-on-top;
  shown/hidden via the global hotkey or tray; position persisted in
  config. The composer auto-focuses on mount in both windows
  (`useChatSession` mount effect), so a freshly opened app is ready to
  type; re-summons re-focus via the `focus-input` push. Window
  transparency is config-driven (`window.transparent`,
  Settings → General; toggling recreates the window) — Cinnamon/Mint
  defaults to opaque unless configured. The overlay is a state machine
  (`chat-react/launcherState.ts`):
  `idle` = composer-only bar (~100 px, no response area) → `thinking`
  = composer + the persistent meta row (`ChatTurnStatus` + latest tool +
  step count) → `responding` = auto-growing response panel (≤ 40% of the
  work area; overflow highlights the existing Expand icon instead of
  switching layout mid-read) → `done` = response, with the same meta row
  morphing from live status to `ChatTraceMeta` /
  `failed` = dismissible error card; the trace store reseeds only on
  the turn's `queued` event, so every turn-start funnel resets it at
  submit time — the strip never shows the previous turn's steps (which
  may belong to a previously selected session) during the submit
  roundtrip; `expanded` shows the full
  transcript + history sidebar — the command palette (slash input /
  Ctrl+K) is available here too, rendered in the composer slot like the
  other in-flow chrome. Expanded launcher and desktop render the same
  `ChatWorkspace` implementation (`ChatWorkspace` + `ChatComposer` +
  `ComposerStack` + `TranscriptArea` + `WorkspaceTopbar` +
  `ConversationSidebar`) and differ only by the `expanded`/`desktop` UX
  variant; window behavior, shortcuts and desktop-only inspector/drag-drop
  stay in the host (`ChatApp` / `DesktopApp`), and shared chat-model
  resolution lives in `useWorkspaceModel`. Entering expanded mode scrolls to the start of
  the latest reply (the streaming live row when a turn is in flight),
  not the start of the conversation. In the expanded launcher and desktop
  transcript a new turn first starts at the latest user message; once
  generation begins, `useTranscriptResponseAnchor` reserves a viewport of
  space under the reply and scrolls its first line to the top, preserving
  the anchor through the saved-message handoff; opt-in auto-scroll engages
  once the reply is taller than the viewport. `Ctrl+E` toggles expansion; Escape walks
  expanded → compact → hide; hiding dismisses a finished response but
  never kills an in-flight turn (main-owned streaming). The compact
  chrome wrapper carries a uniform 12 px inset (`p-3` in ChatApp) —
  composer, response panel, banners and menus all sit exactly 12 px
  from every window edge, and `compactWindowHeight` uses the measured
  chrome height as-is (the panel adds only its top inset + 2 px
  rounding slack; no per-state additive slack), so the window always
  fits its content with no dead space. The `WINDOW_SIZE` fixed heights
  (COMPACT/THINKING/FAILED) are first-paint fallbacks only — the
  renderer's ResizeObserver re-fits the window right after mount. Fitting
  is coalesced (`launcherResize.ts` + `useLauncherResize.ts`) into one
  native size per meaningful change; streaming only grows the window and
  a shrink waits for the settled state. Each new turn resets the compact
  panel budget to its chrome floor, so the next reply never inherits the
  previous reply's height. Main applies a single `setBounds`
  per request (`windowResize.ts`) instead of a per-frame easing loop:
  X11 treats every native resize as a configure/repaint round-trip, which
  is the launcher's streaming flicker. The
  composer is
  a permanent two-row layout: `chat-app.css` pins the full-width textarea
  on top with the toolbars in a footer below (left cluster left,
  ⋯/✕/send right) unconditionally — ChatComposer's `data-multiline`
  flag (fired when the draft exceeds one line) no longer drives layout,
  so the row never re-flows when the first character appears and pasted
  text is not squeezed between the button clusters. A slim conversation
  meta strip sits directly above the composer in every compact state —
  `New chat` when the conversation is empty, else the live message
  count (pluralized TEXT keys) with a `+` quick new-conversation button
  that hides while the strip shows `New chat` (the count reflects
  optimistic local appends and DB reloads alike, since it reads the
  same `messages` state as the expanded transcript). In the compact
  done state the collapsed trace meta (model · duration · tools, the
  library `ChatTraceMeta` row) rides the same line instead of its own
  row — `behavior.traceDetails` keeps the standalone expandable
  timeline. The meta row is a disclosure everywhere it renders
  (`ExpandableTraceMeta`): turns with tool/decision steps toggle the
  full `TraceTimeline` in place on click; plain replies keep the
  static badge. The disclosure is single-toggle: the timeline mounts
  `defaultOpen` and a scoped `.da-trace-inline` rule hides the library
  summary button inside it (the badges already carry that summary) —
  the repo's `data-as` override pattern, no library fork. Trace step
  labels get a wide wrapping column app-side (the library pins
  `w-24` + truncate, which crops composed names mid-word) with the
  args/response detail re-indented to match.
- **Desktop mode**: a second, full-size window (1080×720, min 980×640,
  24 px radius, taskbar-visible, resizable + maximizable, never
  always-on-top) for when the user wants more room and info. Same
  renderer bundle as the launcher (`?mode=desktop`); shared session/turn
  logic lives in `chat-react/useChatSession.ts`. Layout: docked session
  sidebar + full transcript + collapsible **inspector** (turn trace
  timeline with step details, turn meta, attachments, Markdown/JSON
  export, per-conversation model override stored in
  `Conversation.metadata`, and a searchable tool-catalog browser built
  on the family `chat-tools-catalog` piece). Opened from the launcher
  toolbar,
  `Ctrl+D`, or the tray; the launcher hands off the active conversation
  (`?conversation=` bootstrap + `session-sync` broadcast) and hides
  itself. Turn events reach every window, so in-flight turns keep
  streaming wherever you're looking. The window hides instead of closing
  and remembers bounds + maximized state (`window-state.json`); files
  can be dragged onto it to attach. The header carries
  "Open launcher mode" / "Open expanded mode" buttons — the
  `desktop:open-launcher` IPC hides the desktop window, shows the
  launcher, `session-sync`s the active conversation into it, and pushes
  `launcher:set-mode` (`compact` → `collapse`, `expanded` →
  `auto_expand`), so every mode can reach every other mode (launcher ⋯
  menu / Ctrl+E / Ctrl+D, expanded header desktop button, desktop
  header launcher buttons). Mini apps (calculator / translate
  pads) run identically in every surface — compact
  launcher, expanded, and desktop — through one shared controller
  (`chat-react/useMiniApps.tsx` + `MiniAppSurface`): bare `/calc` or
  `/tr` opens the focused pad, Enter copies the result in place
  (no turn), Escape or the pad's × exits, and the palette enters
  focus mode (only the pad's command + `/exit`).
- **Settings**: frameless companion window opened from the tray,
  `CommandOrControl+,`, the ⚙ action in the expanded/desktop views, or
  the launcher's ⋯ menu (which then hides the launcher, Spotlight-style).
  Behaves like a normal managed desktop window: normal z-order (never
  always-on-top), taskbar entry, resizable and maximizable with native
  minimize, maximize/restore and close controls in its title strip
  (default 1440×960 clamped to the active monitor's work area, minimum
  800×560), native drag regions on the top strip and sidebar brand row,
  and edge snapping/tiling/resizing from the window manager. Auto-scroll is
  opt-in (`behavior.autoScroll`, off by default): when enabled,
  streaming responses stay pinned to the newest message; when off, the
  transcripts scroll manually only (the jump-to-latest pill remains).
  Behavior lives
  in `config.behavior` (summon target, background notifications, and
  opt-in hide-on-blur — the launcher never hides on
  focus loss unless Settings → General enables it; dev builds keep it
  off so DevTools stay usable) and applies live via the config
  broadcast; expand/desktop hotkeys are global and configurable
  (Settings → Hotkeys), with in-window Ctrl+E / Ctrl+D always active. The
  launcher hotkey defaults to `Control+Space`; voice is unbound globally
  by default and driven **in-window**: holding Alt (`Option` on macOS) in
  the focused launcher starts recording and releasing transcribes it
  (`chat-react/usePushToTalk.ts` — a short arm delay cancelled by any
  other key keeps Alt combos intact; see `useChatSession`'s
  `startPushToTalk`/`stopPushToTalk`).
- **Autostart (residency)**: Settings → General → "Launch on system
  startup" (`preferences.autostart`, applied by `ResidencyService` at
  boot and on config save/reset). Per-OS: Linux manages the XDG entry
  `~/.config/autostart/desktop-assistant.desktop` itself (Electron's
  `setLoginItemSettings` is macOS/Windows-only); Windows registers the
  login item with a `--hidden` arg; macOS registers the login item (no
  hidden flag exists — the window opens at login). A `--hidden` boot
  starts the app in the tray without showing the launcher. Dev builds
  never register (the toggle disables itself via
  `system:autostart-status`); disabling is always allowed so stale
  entries can be cleaned up.

**Launcher chrome conventions** (compact window): the toolbar is
`[desktop mode] [⋯ more]` — the ⋯ dropdown (`LauncherMenu`) holds the
rarely-used actions in grouped sections: New conversation and History,
then Expand / Open desktop mode (with right-aligned shortcut hints),
then Settings, then About (opens the settings window on its About tab).
A discreet heart button sits left of the ⋯ trigger — it opens the
in-flow fund card (`FundCard`, family `SponsorCard` with the shared
`SPONSOR_CHANNELS` from `renderer/shared/funding.tsx`, Buy Me a Coffee
first, extensible for future channels). The About page itself
(`settings-react/tabs/AboutTab.tsx`) renders the family `AboutPanel`:
version, license, creator, project links, tech chips and the sponsor
channels.
The History entry swaps the menu content in place for a
recent-conversations list — clicking a row opens that conversation in
expanded mode (the default); the monitor icon on each row opens it in
desktop mode instead; Escape steps back to the menu before closing.
Menus and
notification banners render **in flow** above the composer so the
measured-height mechanism grows the window around them — never
fixed-position overlays, which clip at the tiny window's bounds;
menus close on Escape via a capture-phase handler (Escape would
otherwise hide the window) and support Arrow/Home/End focus movement. Notifications in launcher-mode windows
route through `NotificationService.setHandler` into an in-flow
banner (errors 5 s, successes 2.5 s, dismissible, `role=alert`);
desktop/settings windows keep corner toasts. Window controls:
the compact launcher's **⋯** menu and the expanded launcher's header
(the drag handle) carry **Hide to tray** only — the composer renders
no window controls, and the launcher offers no minimize verb: a
window-manager minimize request is intercepted (restore, then
`hideMainWindow()`, which itself restores before hiding — the
Cinnamon/Mutter unmapped-strand guard). Minimize + hide live in the
desktop window's title bar; the Settings title strip carries minimize,
maximize/restore and close as native window controls.
