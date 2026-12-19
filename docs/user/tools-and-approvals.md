# Tools and approvals

The assistant can act on your computer through **tools**. Every tool
declares a risk class. By default (**Cautious**) local read-only tools run
silently; state-changing, network and screen-capture tools ask until you
approve them; clipboard reads and destructive tools ask every time. The
opt-in **Trusted workspace** preset lets built-in state-changing tools run
without asking — network, capture and destructive tools still ask unless you
change them per tool. This page explains what exists and how to stay in
control.

## Risk classes

| Class | Meaning | Default behavior |
|---|---|---|
| **read-only** | Observes, never changes anything | Local tools run silently; network and capture tools ask by default |
| **state-changing** | Changes something on your machine | Asks until approved (Cautious); runs without asking only under the opt-in Trusted workspace preset or with a grant |
| **destructive** | Can lose data or power down | Confirms **every single call** |

Network and capture tools are read-only by risk class but leave the machine
or read sensitive screens, so they start as **Always ask**: `web_fetch`,
`web_search`, `translate`, `mcp_resource`, `screen_capture` and
`recall_screenshot`. Override any of them per tool in Details if you accept
the exposure. Clipboard reads (`clipboard_read`) are in the same always-ask
group.

Destructive tools are locked: no setting and no grant can auto-approve
them.

## The native tool catalog

**Settings → Tools** lists every built-in tool with its
description, parameters, risk class, and verification settings. Tools are
grouped by category: **Files**, **System**, **Desktop**, **Network**,
**Power**, **Integrations**, **Memory**.

Representative tools:

- **Files** — `list_dir`, `read_file`, `find_files`, `grep_files`,
  `file_create`, `file_write`, `file_move`, `file_delete`,
  `download_file`, `docs_search`
- **System** — `system_info`, `process_list`, `list_apps`,
  `kill_process`, `run_shell`, `datetime`
- **Desktop** — `screen_capture`, `recall_screenshot`, `window_list`,
  `active_window`, `clipboard_read`, `clipboard_write`, `media_controls`,
  `volume_set`, `brightness_set`, `notify`, `open_url`, `open_path`,
  `open_app`
- **Network** — `web_search`, `web_fetch`
- **Power** — `power` (lock, suspend, restart, shutdown)
- **Memory** — `memory_save`, `memory_list`, `memory_search`,
  `memory_forget`

### Files are confined to granted folders

File tools may only touch folders you grant. Add one with
**Settings → Tools → Folders → Add folder** (an OS folder picker). Every
file path is resolved against a granted root; traversal is rejected. If the
model tries a path outside your roots, the app raises an approval naming
the folder — you can allow it **once**, for **this session**, or
**always** (which adds it to granted roots).

`run_shell` is different: its **working directory** is confined to granted
folders, but the command itself is **not filesystem-sandboxed** — it runs
with your OS user's permissions and can read or change anything your account
can. Shell calls are destructive and confirm every time; read the command
on the approval card before allowing it.

### Undo file changes

Before `file_write`, `file_create`, `file_move` or `file_delete` changes a
file, the app stores a snapshot of it. **Settings → Tools → File changes**
lists the last 7 days (newest first) with the path, time and size, and
**Revert** restores the version from before that change after a confirm
step. Reverting captures the current content first, so the revert itself can
be undone. Snapshots are local, content-addressed under the app data folder
and pruned at 7 days or 200 MB. Files over 25 MB are not snapshotted.
Folders are not snapshotted; a deleted folder is restored from the OS trash,
and reverting a moved file restores a copy at the original path while the
moved copy stays at its destination. A restored file keeps its current
permissions; a file that was deleted comes back with the default umask. A
path whose folder is no longer granted cannot be reverted until you grant it
again.

### Shell guardrails

`run_shell` runs batch-only commands with a working directory confined to
granted folders, a scrubbed environment, a hard timeout, and output caps.
The working directory is the only path confinement — the command itself is
not sandboxed and can reach anything your OS account can; every call asks for
approval.

### Downloads

`download_file` saves into granted folders with a sanitized basename, a
` (2)` collision suffix, a size cap, robots.txt awareness, and SSRF
protection. A live progress card appears in both windows with a
**Cancel download** action; cancelling removes the partial file.

### File artifacts

Tools that produce files append an artifact marker; the finished turn
shows **Files from this turn** chips to **open** a file or **show it in
the folder**.

### Tool results

Every tool result is stored durably. Open the result viewer from a trace
step to see the full text, copy it, or view returned images (with zoom
and paging). Results survive restarts until age-pruned.

## Approvals

When a tool needs approval, a card appears in both windows:

- **Launcher** — a compact card in flow.
- **Desktop** — a rich card with **editable arguments** (edit the JSON
  before allowing).

Buttons: **Deny**, **Allow once**, **This session**, **Always**. A
destructive call shows "confirmed every time". An unanswered request
**auto-denies after 60 seconds**; cancelling a turn during an approval
counts as a denial. Resolution is idempotent across windows.

Everything is audited locally, including denials.

## Verification settings

Three layers decide when a tool asks.

### 1. Class defaults (presets)

**Settings → Tools → Default verification** sets the behavior for each
risk class. Presets:

| Preset | Behavior |
|---|---|
| **Cautious** *(default)* | Local read-only tools run silently; state-changing, network and capture tools ask until approved |
| **Trusted workspace** *(opt-in)* | Built-in state-changing tools run without asking; network, capture, clipboard and destructive tools still ask unless overridden per tool |
| **Fully manual** | Every call asks, including read-only |
| **Custom** | The defaults were changed by hand |

Class defaults apply to built-in tools only — MCP/app tools keep their own
settings. Destructive tools confirm every call regardless of preset.

### 2. Per-tool override

Open a tool's **Details** to set **Standard** (follow the class default),
**Always ask**, **Never ask**, or **Ask only when…** with rules on
arguments. You can also set an **always allow** grant, re-classify a risk
(MCP tools default to state-changing — only re-classify if you trust the
server), or disable the tool entirely.

### 3. Kill switches

- **Per-tool**: a disabled tool is never offered to the model.
- **MCP/app**: master, per-app and per-tool kill switches (see
  [tool apps](apps-and-mcp.md)).

## Usage dashboard

**Settings → Tools → Usage** renders the local tool audit: a 7/30/all
window, per-tool call counts, approval ratios, average durations, and
recent failures. Arguments are hashed, never stored. A per-app usage card
lives in Settings → Integrations → MCP apps.

## Memories manager

**Settings → Tools → Memories** lists stored memories with search, delete
and undo. See [memory](memory.md).

## Document index

**Settings → Tools → Folders** shows a document index section. Index a
granted folder so `docs_search` can find passages in its markdown, text
and PDF files. Indexing is local-only; see [memory](memory.md#document-search).
