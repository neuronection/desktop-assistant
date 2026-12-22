# Data and updates

This page explains where Desktop Assistant keeps your data, how to back it
up or move it, how updates work, what to do if you need to roll back, and
what uninstalling leaves behind.

## Where your data lives

Everything lives under Electron's `userData` directory:

- **Linux:** `~/.config/desktop-assistant/`
- **macOS:** `~/Library/Application Support/Desktop Assistant/`
- **Windows:** `%APPDATA%\Desktop Assistant\`

The full inventory of files and folders is in
[Privacy and security](privacy-and-security.md#where-your-data-lives). The
important ones for backup and recovery are:

| File or folder | What it holds |
|---|---|
| `conversations.db` (plus `-wal` / `-shm`) | Conversations, messages, memory, audits, checkpoints, schedules, command history, document chunks, notifications and mini-app runs |
| `*.bak` | Pre-upgrade copies named `conversations.db.v<version>.bak` |
| `config.json` | App and provider configuration (no secrets) |
| `window-state.json` | Window geometry and remembered bounds |
| `secrets.json` | Encrypted key and calendar-token blobs, only when an OS keyring is available |
| `logs/main.log` | Startup, crash and update-failure lines (no message content) |
| `persona-media/`, `tool-results/`, `file-snapshots/`, `mini-apps/`, `speech-cache/`, `capture-tmp/` | Persona images, persisted tool results, file-change snapshots, pack content, speech clips and temporary capture files |

`DESKTOP_ASSISTANT_DATA_DIR` overrides the directory for development and
test runs; the demo launch (`--demo`) uses `<userData>/demo/`.

## Backups and exports

There is **no whole-profile export/import**. Nothing in the app packages
your conversations, memory, audits, clipboard history, schedules, runs and
secrets into one portable profile file.

What you can do instead:

- **Export Config** in Settings writes a backup JSON containing your
  settings plus the local persona media bundle (metadata and blob/thumbnail
  bytes under `<userData>/persona-media/`). **Import Config** validates and
  restores those files and overwrites your settings after a confirmation.
  It does not include conversations, memory, audits, clipboard history,
  schedules or secrets. Older plain-config JSON files still import, and
  portable persona `data_url` rows keep working without the media bundle.
- **Export a conversation** from the desktop inspector: **Export** writes
  the whole conversation tree as Markdown or JSON, including every branch.
  Markdown marks the active path; JSON carries `parentId`/`activeChildId`
  plus variant metadata.
- **Copy the files directly while the app is closed.** Quit Desktop
  Assistant first, then copy the `userData` directory (or the files you
  want) to your backup location. Copying `conversations.db` while the app
  is running can miss recent writes in `-wal` or capture an inconsistent
  state. To restore, quit the app, replace the files with your copy, and
  start the app again.

## Pre-upgrade copies

When a new version changes the database shape, the app copies the database
it is about to lift to `conversations.db.v<version>.bak` in the same
directory before writing anything. The copy is owner-only where the
platform supports it.

- Keep the `.bak` file if you might want to roll back to the state before
  the upgrade.
- Delete it to reclaim disk space; deleting it discards that older history
  copy.
- If an upgrade fails or the app will not start after one, quit the app,
  rename the `.bak` file back to `conversations.db` (remove the newer
  database's `-wal`/`-shm` files if present), and report the failure with
  `logs/main.log` attached. See [Troubleshooting](troubleshooting.md).

The copy is a pre-lift database snapshot only; it does not include
`config.json`, `secrets.json`, `persona-media/` or the other folders.

## Updates

Open **Settings → About → Updates** to choose the **stable** or **beta**
channel and press **Check for updates**. Checks run against the family
version API on neuronection.com — a plain, anonymous GET of static release
metadata with no install ID and no usage reporting. Stable tracks official
releases only; beta offers release candidates as they ship.

Applying an update is always explicit:

- **Linux AppImage:** updates in place — the app downloads the update and
  then asks you to restart to apply it. In-place AppImage updates are
  fetched by `electron-updater` from the project's GitHub release feed.
- **Windows, macOS and deb installs:** the app downloads the official
  installer (checksum-verified against the release's `SHA256SUMS.txt`),
  opens it, and you click through the familiar installer wizard.
- Nothing runs without your explicit consent. Development and source
  builds do not use the in-app updater.

An update may lift the database on its next launch; the `.bak` copy above
is written before that lift. Update traffic is listed with the other
outbound requests in [Privacy and security](privacy-and-security.md#what-leaves-your-machine).

## Rollback and downgrade

There is no automatic rollback of an installed update. To return to an
earlier version, install that release's installer again from the GitHub
releases page.

The database schema is forward-only. Each launch reads the database schema
version; if the database was written by a newer build, the app refuses to
open it with an error stating that the database was written by a newer
build and cannot be opened by this build. This protects newer data from
being read or migrated by older code.

To downgrade after a schema upgrade, you must restore the pre-upgrade copy
(`conversations.db.v<version>.bak`) or start with a fresh profile. Quit
the app first, replace the newer database and its `-wal`/`-shm` files with
the `.bak` renamed to `conversations.db`, then start the older build.
Anything written after the upgrade is not converted down and is lost with
that restore.

## Moving to another OS user or machine

You can copy the data directory to another OS user or machine while the
app is closed, but `secrets.json` is bound to the OS keyring (Electron
`safeStorage`: DPAPI on Windows, Keychain on macOS, libsecret on Linux).
Encrypted blobs copied to another OS user or machine may not decrypt, so
be prepared to re-enter provider API keys and reconnect calendar accounts
there. On Linux without a keyring backend the app fails closed: keys are
discarded with an error instead of being written in plaintext.

## Uninstalling and cleaning up

Deleting the `userData` directory resets the app to first-run state.
**Deletion is irreversible** — make a backup while the app is closed first
if you might need the data again.

Two things live outside the directory:

- The **autostart/login item** written when **Launch Desktop Assistant on
  system startup** is on. Turn the setting off before removing the app, or
  remove the OS login/autostart entry.
- Any **calendar OAuth grant** in the provider's own security settings, if
  you connected an account.

`secrets.json` holds the encrypted blobs (the app stores them there rather
than as per-key OS entries), so deleting it or the whole directory removes
them. Uninstall the installed app files with your OS package
manager/uninstaller. The full cleanup notes are in
[Privacy and security](privacy-and-security.md#uninstalling-and-cleaning-up).

## See also

- [Privacy and security](privacy-and-security.md) — the full data
  inventory, secrets, egress and audit.
- [Settings reference](settings.md) — Export Config, Import Config and the
  Updates section.
- [Troubleshooting](troubleshooting.md) — startup failures, `.bak`
  recovery and bug reporting.
- [Pack SDK overview](../dev/sdk/overview.md) — the pack and mini-app
  authoring contract.
- [Desktop Assistant extensions](https://neuronection.com/en/extensions/desktop/)
  — the family extension catalog.
