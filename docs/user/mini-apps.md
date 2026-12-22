# Mini-apps

Mini-apps are focused task apps you can import and configure. The app
ships with the **Deletion review** pack (below); anyone can author and
import more. This page is the entry: using the bundled apps, managing and
configuring packs, running them and what runs cost. Companion pages:
[importing packs and sources](mini-apps-sources.md) (files, git sources,
consent, updates), [what a pack can never do](mini-apps-safety.md) (the
safety model), and [troubleshooting](mini-apps-troubleshooting.md).

## Deletion review (bundled)

Assess any folder for files that could be safely deleted:

1. Start from either surface: the command palette (Ctrl+K → "Deletion
   review — assess a folder") or **Settings → Integrations → Packs** → the
   pack's **Runs** page → **Run…**. Pick a folder (system folders and
   over-broad locations are
   refused). From the palette, the launcher jumps straight to the run's
   conversation so you can watch progress live.
2. Rules decide the clear majority instantly (recently modified files
   stay, build caches and common junk become candidates, sensitive files
   are untouchable); a decision model judges only the rest — with the
   estimated call count shown before it starts.
3. Review the report: every verdict carries its evidence; mark *ask*
   items Keep/Candidate/Exclude (remembered for later runs of that
   folder).
4. **Quarantine candidates…** asks for explicit approval, moves approved
   files into an app-managed quarantine folder, and **Restore** brings
   any of them back at any time. Changed files drop back to *ask*
   automatically; nothing is permanently deleted except by your own
   "empty quarantine".

Pack settings cover everything you'd tweak: the keep-fresh window,
exception globs, excluded extensions, and whether content excerpts may be
sent to the decision model (off by default — only names and metadata are
used). Every pack that declares settings gets its own form on its
**Configure** page (Settings → Integrations → Packs → **Configure**); packs
with nothing to configure (the Calculator) show a plain page. The
Translate pad's delay is configured on its Configure page; the
translation **engines** (providers, keys, routing) stay
under Tools → Translation, where the agent's translate tool and /tr turns
share them.

Pre-installed apps (Calculator, Translate pad, Deletion review) are
regular packs: disable them to retire their surfaces (a disabled pad falls
back to the normal command behavior) or remove them entirely — removal is
permanent across restarts, and **Restore pre-installed apps** brings them
back.

## Managing packs (Settings → Integrations → Packs)

- **Import pack…** picks a pack file (`.json`). Invalid packs are rejected
  with precise, path-level reasons — nothing installs. Imports can also
  arrive through **sources**: see
  [importing packs](mini-apps-sources.md).
- Each pack renders as a card showing its **capabilities** (what the host
  lets it do — e.g. *Read files*, *Decision engine*, *Report UI*) and where
  it came from (bundled with the app, or imported); clicking anywhere on the
  card opens its **Configure** page.
- The per-pack switch in the card's top-right corner enables/disables it;
  the **…** actions menu next to it holds **Configure**, **Runs** (when the
  pack supports runs) and **Remove**. The **Enable mini-apps** switch at the
  top is the master kill switch for every pack.
- A pack that stops validating (e.g. after an app downgrade) shows
  **Disabled — reason** and stays inert until you re-import a fixed
  version. Re-importing an installed pack must raise its version.

## Pack settings

Packs declare their own settings schema; the host renders it as a normal
form (numbers, toggles, dropdowns, lists). Values are validated against
the pack's schema on save — a pack can never receive arbitrary
configuration. Everything user-tweakable is a setting: guidelines,
exception lists, excluded extensions, whether file content may be read.
Changing settings does not require a new pack version.

## Running a pack

Assessment packs run on a folder you choose:

1. **Settings → Integrations → Packs** → the pack's **Runs** page →
   **Run…**, pick the
   folder. The folder is validated (system folders, your home itself and
   other broad roots are refused with the reason).
2. While it runs you'll see the **pre-flight estimate** ("≈ N model
   calls") and live progress. The run's card in the conversation is
   **live**: a status badge, a progress bar ("3 of 12" while deciding),
   verdict tallies and the model-call cost update in place, and the same
   card carries **View report** — full details one click away, no settings
   detour. The desktop window opens on it automatically. Runs can also
   repeat on a rhythm — see
   [automation](automation.md#scheduled-mini-app-runs).
3. Runs can be **paused** by budget or rate limits — resume continues
   exactly where they stopped, without re-paying decided items. Every
   verdict is cached, so re-running an unchanged folder costs no model
   calls.
4. The **Runs** list shows each run with its cost (calls and tokens);
   export any run as Markdown, JSON or CSV, or open **Changed since last
   run** to see new, removed, changed and verdict-flipped files.
5. **View report** opens the pack's own report: stat tiles, filters, the
   items table and — for every item — its **evidence** (which rule fired
   or which questions were asked and with what confidence). The same
   report opens straight from the conversation: the result card in the
   desktop window carries a **View report** chip, no detour through
   settings needed. Items marked *ask* form a review queue: choose
   **Keep**, **Candidate** or **Exclude** and your decision is remembered
   for later runs of that folder. You can also reveal any item in its
   folder or open it (executables are refused).
6. **Pack windows**: packs that declare a window surface add an **Open in
   window** button on the report — the report then lives in its own app
   window (one per pack), a normal constrained app window with no pack
   code in it. It closes by itself when the pack is disabled or removed,
   or when mini-apps are switched off.
7. For packs that can quarantine: **Quarantine candidates…** shows the
   gated batch (grouped, with confidences) and asks for your explicit
   approval. Approved files move into an app-managed quarantine folder —
   **Restore** brings any item back at any time, nothing is ever
   permanently deleted except by your own "empty quarantine" action. If a
   file changed after the assessment it is left alone and drops back to
   *ask* automatically.

## What runs cost

Assessment packs ask a decision engine about only the files their rules
can't classify — the decidable majority never costs a model call. Before a
run starts you'll see an estimate of the calls it will make; the finished
report shows what it actually used (both from the app's local audit log).

## Settings surfaces (family-shared)

Settings → Integrations → Packs renders through the same UI kit the other
Neuronection assistants use: pack cards, pack settings forms, the
extension-sources list, the add-source dialog and the install consent
dialog look and behave identically family-wide (origin and tier chips,
verbatim consent text, digest pins). Everything that is desktop's own —
run history and reports, quarantine and overrides, the pack file import —
lives one page deep behind each card: click the card (or **Configure** in its
actions menu) for pack settings, and **Runs** for runs, reports and the
quarantine review. A report opens in
its own window (the **Open in window** action on a run row or inside the
report view): it stays up independently of the settings window and is
re-targeted if you open another run of the same pack; the in-settings
report view remains as the fallback.

## Beta features

Some features ship with a **Beta** tag — they work, but details and
defaults may still change. The tag shows on the mini-app card, its
settings page, and in the command palette. **Deletion review** is the
first tagged pack.

## See also

- [Pack SDK overview](../dev/sdk/overview.md) — how packs are authored,
  installed and secured.
- [Desktop Assistant extensions](https://neuronection.com/en/extensions/desktop/)
  — the family extension catalog.
