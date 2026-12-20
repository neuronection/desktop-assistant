# The launcher and desktop windows

Desktop Assistant has two windows built from one codebase. You can move a
live turn between them at any point, even mid-response.

## The launcher

The launcher is the compact overlay summoned by the global hotkey. It is
frameless and rounded, always on top by default, and only a few pixels
tall until there is something to show.

### The launcher state machine

A turn moves through visible states:

| State | What you see |
|---|---|
| **Idle** | Just the composer, with a placeholder and a first-run hint |
| **Queued** | The turn is waiting behind another turn |
| **Thinking** | A persistent status line: phase, elapsed time and step count |
| **Working** | The latest tool step appears on the same line |
| **Streaming** | The reply streams token by token; a stop button replaces send |
| **Done** | The finished reply, with the status line becoming its compact trace row |

The **status line** stays in the same place above the composer through
thinking, streaming and done, so finishing a reply does not add or remove
a row. The step count opens the full list on demand; when a turn is
resumed after an approval, the replayed step carries a small **resumed**
badge instead of duplicating a row.

While a reply streams, paragraph wrapping already matches the finished
markdown — a single newline in the model text does not become a visible
line break. Code and math blocks keep their whitespace while streaming.
The reply card keeps **Speak reply** in a small header row above the text,
so the action stays visible without covering what you are reading; view
switching lives in the composer toolbar's segmented control.

A slim line above the composer tells you where you are: **New chat**
when the conversation is empty, otherwise the message count (for
example `14 messages`) — and the line itself is a button: clicking it
expands to the full window, doing the same thing as the **Expand**
action (`Ctrl+E`). After a turn
finishes, the model name, elapsed time
and tool count join the same line, so the whole context fits in one
row. Next to the count sits a **+** button that starts a
fresh conversation without opening the ⋯ menu.

Turn the detailed timeline on in **Settings → General → Show turn trace
details** to see expandable step timelines (including tool calls) under
assistant replies in every window. Even with details off, the model ·
time row under a reply is a toggle: click it to unfold that turn's
trace timeline in place (desktop window, expanded launcher, and the
compact context line); turns without tools or decision steps keep the
plain badge. That row is the **single** toggle — the timeline opens
with its steps already listed, so there is no second collapse level.

### Opening a conversation with history

Summoning the launcher on an active conversation that has more than one user
or assistant message opens it directly in **expanded mode**, so the full
exchange is visible instead of only the latest reply. Conversations with a
single exchange stay in the compact bar. `Escape` still collapses back to
compact.

In expanded mode the composer footer carries the **model** picker, the
**persona** picker and the **Speak replies** toggle next to attach, capture,
dictation, live and send, matching the desktop window. The header carries the
conversation-rail toggle and title on the left, with **New conversation**,
**Settings**, the **View** segmented control and **Hide to tray** grouped on
the right; the View control switches between Compact, Expanded and Desktop in
one click. Opening the header's
**History** rail shows the same date-grouped conversation rows (title with
relative time beneath, plus a **⋯** Rename / Duplicate / Export / Clear /
Delete menu) as the desktop sidebar, with title search and a **New chat** icon
beside it; full-text message search remains in the desktop window. The rail
starts **closed** every time expanded mode opens (its visibility is not
restored from a previous session), so expanded mode opens directly on the
multi-turn conversation; open history from the header toggle when needed.
Choosing **History** in the compact launcher's **⋯** menu is the one shortcut
that expands the window with the history rail already open.

The compact launcher's composer toolbar also carries a discreet **model
chip** showing the active chat model. Clicking it opens an in-flow model
chooser above the composer (per provider, plus **Use default model** when an
override is set) with fuzzy **model search** — type to filter by model or
provider name, use `↑`/`↓` (plus `Home`/`End`) to move through matches,
`Enter` to pick the highlighted model, or `Escape` to close and return focus
to the chip. The compact chooser, expanded launcher and desktop model pickers
all share the same provider projection, fuzzy filter and localized search
labels, so provider-name search and the no-match state behave identically
everywhere; the compact chooser stays in flow so it never clips at the
compact window size. When no provider is configured yet, the chip opens the
setup guide at the AI provider step.

Sending a follow-up message from compact mode (a second or later user message
in the conversation) also expands automatically, so the earlier exchange stays
visible while the new reply streams; the very first message stays in the
compact bar.

### Growing and resizing

The window measures its content and grows or shrinks automatically. A
streaming reply grows it in measured steps without resizing the native
window on every frame, and it settles back down after the reply is
complete — so the launcher stays smooth instead of flickering. Each new
reply starts from the compact panel height, even when the previous reply
was long. When a reply is too long for the compact panel, the existing
**Expand** icon in
the reply header gets an accent highlight instead of switching to the
full conversation view while you are reading. Expanding starts at the
beginning of the latest reply, not at the beginning of the whole
conversation. In the expanded launcher and desktop window a new turn
starts at your latest message; once the reply begins generating, the
transcript reserves room below it and scrolls its first line to the top,
so the answer fills downward without pushing the beginning out of view.
With **Auto-scroll to the latest message** on, it follows the tail once
the answer is taller than the viewport. A reply that fits entirely inside
the expanded transcript shows no top fade and no jump-to-latest arrow;
scroll up to bring the previous turn back into view. The composer caps
its own height and scrolls internally. You can also resize the launcher
manually with the invisible handles in the bottom-left and bottom-right
corners; a manual resize suspends the auto-fit until the next message or
dismissal.

### The launcher menu

The **⋯** button opens the launcher menu:

- **New conversation**
- **History** — recent conversations, with a count; expands the launcher and
  opens the history rail (date-grouped rows, title search and per-row
  rename/duplicate/export/clear/delete; the desktop sidebar adds full-text
  conversation search)
- **Recent speech** — this session's spoken utterances with one-click
  replay
- **Settings**
- **Shortcuts** (`Ctrl+/`) — every accelerator in one sheet: general and
  voice chords, the fixed in-window keys, and command hotkeys (an
  unbound action shows **Not Set**), with a **Customize in Settings**
  shortcut
- **Hide to tray** — hides the window; it keeps running in the tray
  (the global hotkey brings it back)
- **About** (a **Support this project** entry lives in About)
- An **Update available** tile is shown when an update is offered.

### The Escape ladder

`Escape` does the most local thing first:

1. If the **Shortcuts** sheet is open, close it (the launcher stays).
2. If a **mini app** (calculator, translate pad) is open, exit it.
3. If the launcher is **expanded**, collapse it back to compact.
4. Otherwise, **hide** the window to the tray.

While voice input is active, `Escape` does not hide the window.

### Hide on blur

With **Settings → General → Hide the launcher when it loses focus**
enabled, clicking elsewhere hides the launcher. Native file dialogs are
skipped so that attaching files still works.

## The desktop window

Press `Ctrl+D` in the launcher (or choose **Open desktop mode**) for the
full three-zone workspace.

- **Sidebar (conversations and navigation)** — brand header (state and
  **Local** identity live in the footer status row, local-only, no
  account), one unified **search** field for conversation titles and
  message content (grouped results, keyboard Up/Down/Enter, `Ctrl+F`
  focuses it) with a compact **New chat** icon button beside it, a compact
  nav row (**Chats** heading + icon actions for **Commands**, **Mini-apps**,
  **Memory**, **Setup guide**), and a date-grouped conversation list where
  each row shows the title with a second-line relative time and a single
  **⋯** actions menu (**Rename**, **Duplicate**, **Export**, **Clear**,
  **Delete**) so the full title area stays usable. Clear still asks for
  confirmation and acts on that conversation; Duplicate opens the copy.
  The footer is only the **Local** status row; the old Duplicate / Clear
  buttons are gone. Slim arrow-less scrollbars use the full sidebar edge
  without extra padding.
  The header toggle collapses the sidebar to a 64 px icon rail (`Ctrl+B`
  shows/hides it) and its close button hides it in place; both states
  persist in `window-state.json`.
- **Conversation area** — a centered reading/composition column. The
  integrated top bar carries the sidebar toggle, the conversation title,
  the **Context** panel toggle, Settings, the View switcher, full screen,
  minimize and hide-to-tray. Drag on the empty header area and
  double-click to maximize. The empty state is a welcome hero with active
  model/persona/Local context, a **Set up Desktop Assistant** (or **Run
  setup guide**) action and four capability-backed suggestion cards
  (ask anything, capture & ask, web search, translate — each inserts its
  real slash command into the composer without sending).
- **Composer** — the raised input card keeps attachments, screen capture,
  microphone/dictation, live conversation and send on its bottom toolbar;
  the same bottom row now carries the **model** picker (default or
  per-conversation override; borderless until hovered or focused; pick
  **Use default model** in its menu to clear an override; stale-model
  warning, or **Set up AI** when no provider is configured), the **persona**
  picker and the per-conversation **Speak replies** toggle. Suggestions, the in-flow command palette (`/` /
  `Ctrl+K`) and the hint line (`Enter` to send, `Shift+Enter` newline,
  `Ctrl+K` commands) stay with the composer; run confirmation cards (flow,
  approval, download) dock above it.
- **Context panel** — the right-hand panel (header ✕ or the top-bar toggle)
  has three library tabs: **Session** (conversation summary, local
  workspace, branches tree, read-only model/persona summaries with quick
  links to their composer controls, last message attachments, export to
  Markdown/JSON), **Activity** (turn outcome/model/duration badges, turn
  receipt, trace timeline with expandable step detail and copy), and
  **Tools** (searchable tool catalog + **Tool permissions** deep link).
  The selected tab and open state persist. At shell widths under 1240 px
  the panel opens as an overlay sheet with a scrim; `Escape` closes it and
  returns focus to the toggle. The panel defaults closed and docks beside
  the conversation only on wide windows.
- **Drag and drop** — drop files anywhere to attach them.
- **Normal desktop window** — drag the title strip (chat header or sidebar
  brand row) to move the window: dropping on the top edge maximizes, the
  left/right edges snap it to half the screen and corners tile it, exactly
  like other windows on your desktop. Edge/corner resizing is native, and
  window-manager shortcuts work. Double-clicking the title strip toggles
  maximize; the header's maximize-style button switches in and out of
  full screen.
- **Remembered geometry** — window bounds and maximized state persist;
  the window **hides instead of closing**.

**Desktop shortcuts:** `Ctrl+F` focuses the unified search, `Ctrl+N` starts
a new chat, `Ctrl+B` toggles the sidebar, `Ctrl+K` starts a command,
`Ctrl+/` opens the shortcuts sheet. The shortcuts sheet lists the
desktop-only rows alongside the launcher's in-window chords.

**Setup guide:** the desktop hero/sidebar, command palette (`/setup`), tray
**Set up AI…**, Settings → General **Run setup guide**, and Settings → API
Settings **Set up AI** all open the same seven-step guide (Welcome &
language → AI provider → Models & tasks → Voice & speech → Safety,
permissions & privacy → Optional integrations → Review & finish). It
opens automatically once on a first desktop launch until you finish or
dismiss it; **Skip for now** or closing records a dismissal so it does not
nag, while all entry points stay available for re-runs. Provider connect
persists immediately; language, voice, safety/privacy and task changes are
staged and applied once on **Finish**, and re-running never deletes
providers, models, conversations, personas or other data.

Both the desktop header and the expanded launcher's header (also the
drag handle) carry one **View** segmented control — three icon segments
for **Compact**, **Expanded** and **Desktop** with the active one pressed.
Switching is one click and hands the conversation over — streaming
continues there. The same three icons sit in the compact launcher's input toolbar as a
borderless flat group (matching the neighboring toolbar buttons, so the
window, composer card and view control don't stack nested borders), with
the **Expanded** icon highlighted when a reply is clamped and a tinted
fill marking the active segment in either placement. Tooltips and accessible names include the in-window chords for
**Expanded** and **Desktop** (Ctrl+E / Ctrl+D), read from the one
in-window registry — those chords are fixed, not settings; the Shortcuts
sheet covers the configurable global hotkeys. The expanded launcher's
header also carries **Hide to tray**; the launcher has no minimize — a
minimize request (even from the taskbar's window menu) hides the window
to the tray instead.

## Handoff between windows

- **Launcher → desktop**: `Ctrl+D` opens the desktop window synced to the
  active conversation. Streaming continues there.
- **Desktop → launcher**: choose **Open launcher mode** in the desktop
  header. The launcher opens on the same conversation, in compact or
  expanded mode.

Approvals resolve from either window; the second window's answer is
ignored (resolution is idempotent).

## Window behavior

- **Always on top** — the launcher pins above other windows by default.
- **Transparent window (glass corners)** — a product trait. On
  Cinnamon/Mint a transparent always-on-top window may fail to render; if
  the window disappears, untick **Settings → General → Transparent
  window** from the tray menu.
- **Frameless + rounded** — the window is drag-movable from empty areas;
  controls opt out of dragging. Drags follow screen coordinates from a
  captured window origin, so the window tracks the cursor smoothly across
  the launcher, expanded view and desktop window.
- **Residency** — autostart is per-OS: an XDG autostart file on Linux, a
  login item on Windows/macOS.

## Searching message content

In the desktop window's history sidebar, type at least two characters in
**Search messages** to search the full text of every conversation, not just
titles. Results show the conversation and a matching snippet; choosing one
opens that conversation. The index is local SQLite FTS5 and the fallback is a
simple substring search if the index is unavailable.

## Keyboard shortcuts

Global (configurable in **Settings → Hotkeys**):

| Default | Action |
|---|---|
| `Control+Space` | Summon/hide the launcher |
| `Ctrl+,` / `Cmd+,` | Open Settings |
| — (unassigned) | Start voice recording |
| — (unassigned) | Expand/collapse the launcher |
| — (unassigned) | Open desktop mode |
| — (unassigned) | Open the command palette |

In-window:

| Shortcut | Action |
|---|---|
| `Enter` | Send |
| `Shift+Enter` | New line |
| `Ctrl+E` / `Cmd+E` | Expand/collapse the transcript (launcher) |
| `Ctrl+D` / `Cmd+D` | Open desktop mode |
| `Ctrl+K` / `Cmd+K` | Open the command palette |
| `Ctrl+/` / `Cmd+/` | Open the shortcuts sheet |
| `Escape` | Escape ladder (see above) |
| Hold `Alt` (`Option` on macOS) | Push-to-talk while the launcher is focused (voice enabled) |

Plus any **command hotkeys** you bind in **Settings → Hotkeys**.

If another application already owns a chord, the registration fails silently
at the OS level. **Settings → Hotkeys** now lists every configured chord that
could not be registered and offers **Recheck** after you free it or pick a
different one.
