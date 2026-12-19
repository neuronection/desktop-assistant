# Getting started

## 1. Install

Download the installer for your platform from the
[latest release](https://github.com/neuronection/desktop-assistant/releases/latest):

| Platform | File |
|---|---|
| Windows | `Desktop-Assistant-windows-setup.exe` |
| Linux (AppImage) | `Desktop-Assistant-linux.AppImage` |
| Linux (deb) | `Desktop-Assistant-linux.deb` |
| macOS (Intel) | `Desktop-Assistant-macos.dmg` |
| macOS (Apple Silicon) | `Desktop-Assistant-macos-arm64.dmg` |

Verify downloads against the `SHA256SUMS.txt` published with each release. Run Linux commands from the download directory. If you have a versioned file, substitute its actual name.

- **Windows** — Run the setup file and follow the installer.
- **Linux AppImage** — Run `chmod +x Desktop-Assistant-linux.AppImage`, then `./Desktop-Assistant-linux.AppImage`.
- **Debian or Ubuntu** — Run `sudo apt install ./Desktop-Assistant-linux.deb`, then open Desktop Assistant from the application menu.
- **macOS** — Choose the disk image for your processor, open it and drag Desktop Assistant into Applications.

Desktop Assistant is beta software. Expect rough edges, and keep an eye on
[STATUS.md](../STATUS.md) for what is verified and what is not.

## 2. First run

The app starts in the system tray and does not open a window immediately.
Look for the tray icon:

- **Linux / Windows** — the tray/notification area.
- **macOS** — the menu bar.

If you enabled "Launch on system startup", the app starts hidden in the
tray (on macOS the window opens at login instead). You can turn autostart
off in **Settings → General**.

## 3. Run the setup guide

Chat needs at least one AI model. The guided setup walks through the main
components in seven steps: **Welcome & language**, **AI provider**,
**Models & tasks**, **Voice & speech**, **Safety, permissions & privacy**,
**Optional integrations**, and **Review & finish**.

- On a first desktop launch the guide opens automatically once. You can
  also open it from the desktop hero (**Set up Desktop Assistant** / **Run
  setup guide**), the desktop sidebar **Setup guide**, the command palette
  (`/setup`), the tray **Set up AI…** entry, **Settings → General → Run
  setup guide**, or **Settings → API Settings → Set up AI** (which opens at
  the AI provider step).
- **Welcome & language** and **Voice & speech** use searchable language
  dropdowns for the interface language and the transcription language.
- In **AI provider**, pick a provider card — OpenAI, Google Gemini,
  OpenRouter, Anthropic, Groq, Mistral, DeepSeek, or local **Ollama**
  (detected automatically when it is running) — paste your API key and
  press **Set up automatically**. The key is validated against the vendor,
  the curated models are added to your list, and the review step lets you
  choose which defaults to fill. The key is stored in the OS keyring
  immediately; the provider connection is kept even if you close the guide
  afterwards.
- **Models & tasks** assigns the main tasks (chat, vision, transcription,
  speech, OCR, embeddings, decision). Only Chat is required to start a
  conversation; you can explicitly continue without a chat model.
- **Voice & speech**, **Safety, permissions & privacy**, and **Optional
  integrations** cover dictation/spoken replies, microphone access, tool
  approval presets, network egress, clipboard history, granted folders and
  deep links to search, translation, calendar, MCP apps, mini-apps and
  personas. Changes on these steps are staged and applied atomically when
  you press **Finish**; **Skip for now** or closing discards the staged
  changes.
- Re-running the guide pre-fills your current setup and never deletes
  providers, models, conversations, personas or other data.

Your API key is stored in your operating system's keyring (via Electron
`safeStorage`), never in a config file. If a Linux session has no keyring
backend, the app fails closed: the key is discarded and an error is
logged, by design.

You can also add any OpenAI-compatible endpoint by hand: choose the
**Custom / manual** card, or **Add provider** in the API tab, and fill in
the base URL and key. Providers whose models have not been fetched yet
appear with **Refresh Models**.

**No provider yet?** The launcher still works — slash commands and
built-ins run without a model — but chat answers need one.

## 4. Summon the assistant

Press the global hotkey (default **`Control+Space`**) from any
application. The launcher appears. Type a question and press Enter. The
window stays only a few pixels tall until the answer starts streaming,
then grows as far as it needs.

Useful first moves:

- Press `Ctrl+E` to expand the full transcript in place.
- Press `Ctrl+D` to continue in the desktop window.
- Press `Ctrl+K` to open the command palette.
- Type `/` to see slash commands.

Press `Escape` to collapse a response, then `Escape` again to hide the
window to the tray.

## 5. The first-run card and permissions

The first launch shows a small welcome card in the empty transcript. It names
the summon hotkey, lists the OS permissions the assistant can use (microphone
for dictation, screen recording for screen questions, accessibility for
selection capture) and links to **Settings → General**, where a row offers **Request** when the OS can still prompt and **Open
settings** when it cannot (for example after a denial). The setup guide's
**Safety, permissions & privacy** and **Voice & speech** steps offer the same
permission actions. **Got it** hides the card; **Show
the welcome card again** in General brings it back.

Linux manages these permissions in the desktop environment, so the rows read
"not needed here" and the screen portal prompts on first capture.

### Replacing Spotlight or the Start menu

The default is **Control+Space**, which does not collide with macOS Spotlight
or the Windows Start menu. If you want the same chord as Spotlight, free
⌘Space in **System Settings → Keyboard → Keyboard Shortcuts → Spotlight** first,
then bind it in **Settings → Hotkeys**. On Linux, rebind your desktop's own
launcher if it uses Control+Space.

## 6. Make it yours

A short tour of the settings tabs:

- **General** — theme, autostart, which window the summon hotkey opens,
  transparency, memory/app context toggles.
- **API Settings** — providers, models, and which model serves each task
  (chat, vision, titles, transcription, speech, translation, decisions).
- **Voice** — dictation and spoken replies.
- **Hub** — the edge dock, HUD shape and Studio presets.
- **Tools** — native tools, granted folders, file changes, memories, usage,
  web search, translation and decisions.
- **Data & Cost** — this month's tokens, estimated cost and your price table.
- **Integrations** — MCP servers and reviewed presets, mini-apps, and the palette's
  commands.
- **Notifications**, **Calendar**, **Automation** — inbox, calendars and
  scheduled prompts.
- **Hotkeys** — every global shortcut, including command hotkeys.
- **About** — version, updates and project links.

See the [settings reference](settings.md) for every option.

## Next steps

- [Chat and attachments](chat-and-attachments.md) — get the most out of a turn
- [Tools and approvals](tools-and-approvals.md) — what the assistant can do, and how it asks
- [Voice](voice.md) — dictate and have replies read aloud
- [Privacy and security](privacy-and-security.md) — where everything lives
