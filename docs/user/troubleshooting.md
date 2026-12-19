# Troubleshooting

## The hotkey does nothing

Another application may have registered the same global shortcut.
Registration failures are soft and logged. Change the combination in
**Settings → Hotkeys**.

## The window is invisible (Linux, Cinnamon/Mint)

A transparent always-on-top frameless window can fail to render on
Cinnamon/Mint. If the window disappears, untick **Settings → General →
Transparent window** from the tray menu.

## Chat says no model is configured

Chat needs at least one provider. Open **Settings → API Settings** and
complete the **Set up AI** card. Slash commands and built-ins still work
without a model.

## A turn fails or shows an error

Real provider, network and tool errors stay loud (unlike budget limits,
which produce a partial answer with an amber notice). Check:

- The provider key is valid and the account has credit/quota.
- The model id still exists on the vendor side.
- Your network can reach the provider's base URL.

Keys live in the OS keyring. On Linux without a keyring backend the app
fails closed and discards keys — assign the provider again from a session
with a keyring available.

## The assistant misreads screenshots or images

Screenshot and image results reach the model as images and need a
vision-capable backend. Assign a vision-capable model to the **Vision** row in **Settings →
API Settings → Tasks**. Models without tool-calling fall back to plain
streaming chat automatically.

## A tool never runs

- The tool may be **disabled** — check **Settings → Tools**
  (kill switch) or the app's per-tool toggle.
- It may need a **granted folder** — file tools only touch folders you add
  in **Settings → Tools → Folders** (shell commands need a granted working
  directory, though the command itself is not sandboxed).
- It may be waiting for approval and the card **auto-denied after 60
  seconds**. Re-run and answer in time.
- For MCP/app tools, the server may be unreachable — see below.

## Approval cards keep appearing

That is the policy working. Under the default **Cautious** preset local
read-only tools run silently; state-changing, network and capture tools ask
until approved; clipboard reads and destructive tools confirm every call.
**Trusted workspace** is an opt-in preset that lets built-in state-changing
tools run without asking (network, capture and destructive tools still ask
unless overridden). Change the preset under **Settings → Tools → Default
verification**, or grant a tool **Always allow** in its details.

## Voice input does not work

- Voice input is off until a model is assigned to **Transcription (voice
  input)**.
- Enable **Settings → Voice → Enable voice input**.
- If auto-detect wobbles, pin a **Transcription language**.

## Phrases are never committed

Raise **Mic gain**, or set **Send every** so the transcript commits after
a fixed amount of speech even without a pause.

## Auto-send does not fire

Auto-send needs the **Voice post-processing** model assigned and **Auto-
send completed phrases** enabled. It is deliberately fail-closed: any
error, timeout or low confidence means the transcript is not sent.

## Spoken replies are silent

Assign a model to **Speech**, and either enable **Speak replies** or
ask in your message (with **Speak when I ask in my message** on). Voice
and speed come from the assigned model.

## `/tr` reports that something is missing

Translation needs either a configured service or the **Translation (LLM
engine)** task assigned, matching the **Engine mode**. The error names
exactly what is missing.

## Decisions never fire

Assign a decision model under **Settings → API Settings → Task Assignments → Decision
models** — an unassigned slot means the decision point does not run.
Then check scope: nothing is in scope until you select apps or enable
built-in tools in **Settings → Tools → Decisions → Scope**. With an empty
scope the model idles. Also check the confidence thresholds.

## An app shows Unavailable or Error

The MCP server may be down or unreachable. Use **Test connection** in the
app's card. Tool snapshots refresh automatically when stale.

## Where are my files, and how do I reset?

Everything lives in the app's `userData` directory (Linux:
`~/.config/desktop-assistant/`, macOS: `~/Library/Application Support/Desktop Assistant/`,
Windows: `%APPDATA%\Desktop Assistant\` — see
[privacy and security](privacy-and-security.md#where-your-data-lives)):
`conversations.db`, `config.json`,
`window-state.json`, `logs/main.log`, and `secrets.json` when a keyring is
available. Deleting the directory resets the app to first-run state. See
[privacy and security](privacy-and-security.md).

When an upgrade changes the database shape, the app first copies the file it
is about to lift to `conversations.db.v<version>.bak` in the same directory.
If an upgrade fails or the app will not start after one, that copy is the
profile as it was before the attempt: quit the app, rename it back to
`conversations.db`, and report the failure with `logs/main.log` attached.

## Reporting a bug

Open an issue at
[github.com/neuronection/desktop-assistant/issues](https://github.com/neuronection/desktop-assistant/issues).
Include your OS, the app version (**Settings → About**), what you did,
what you expected, and what happened. Do not paste API keys or secret
values.
