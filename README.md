<!-- NEURONECTION:HEADER:START -->
<div align="center">

<img src="assets/icons/icon.png" alt="Desktop Assistant logo" width="96">

# Desktop Assistant

Summon an AI assistant from your system tray or with a global shortcut.

[![Release](https://img.shields.io/github/v/release/neuronection/desktop-assistant)](https://github.com/neuronection/desktop-assistant/releases) [![License](https://img.shields.io/badge/license-Apache--2.0-green.svg)](LICENSE) [![Status: beta](https://img.shields.io/badge/status-beta-yellow.svg)](#scope--limitations) [![Platforms: Windows, Linux, macOS](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-lightgrey.svg)](#quick-start)

**[Download](#desktop) · [Documentation](#documentation)**

Part of the <a href="https://neuronection.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://neuronection.com/logos/neuronection-dark.png?v=4"><img src="https://neuronection.com/logos/neuronection.png?v=4" height="22" align="middle" alt=""></picture>&nbsp;<picture><source media="(prefers-color-scheme: dark)" srcset="https://neuronection.com/logos/neuronection-wordmark-dark.png?v=4"><img src="https://neuronection.com/logos/neuronection-wordmark.png?v=4" height="14" align="middle" alt="Neuronection"></picture></a> family

<a href="docs/SCREENSHOTS.md"><img src="docs/images/visual-tour.gif" width="720" alt="Desktop Assistant visual tour"></a>

</div>
<!-- NEURONECTION:HEADER:END -->

## What is Desktop Assistant?

Ask a question without leaving the app you are using. The launcher opens over your current window, and a larger workspace keeps conversations, attachments and tool activity together.

<!-- NEURONECTION:INSTALLATION:START -->
## Quick start

### Desktop

| Platform | Stable download |
| --- | --- |
| Windows | <a href="https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-windows-setup.exe" title="Download Windows EXE"><img src="https://api.iconify.design/lucide/download.svg?color=%230969da" width="16" height="16" align="middle" alt=""> Download EXE</a> |
| Linux | <a href="https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-linux.AppImage" title="Download Linux AppImage"><img src="https://api.iconify.design/lucide/download.svg?color=%230969da" width="16" height="16" align="middle" alt=""> Download AppImage</a> |
| Linux | <a href="https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-linux.deb" title="Download Linux .deb"><img src="https://api.iconify.design/lucide/download.svg?color=%230969da" width="16" height="16" align="middle" alt=""> Download .deb</a> |
| macOS Intel | <a href="https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-macos.dmg" title="Download macOS Intel"><img src="https://api.iconify.design/lucide/download.svg?color=%230969da" width="16" height="16" align="middle" alt=""> Download DMG</a> |
| macOS Apple Silicon | <a href="https://github.com/neuronection/desktop-assistant/releases/latest/download/Desktop-Assistant-macos-arm64.dmg" title="Download macOS Apple Silicon"><img src="https://api.iconify.design/lucide/download.svg?color=%230969da" width="16" height="16" align="middle" alt=""> Download DMG</a> |

[All releases](https://github.com/neuronection/desktop-assistant/releases)

<details>
<summary>How to install on your platform</summary>

Use the folder containing your download. If the filename includes a version, use the actual filename in each command.

- **Windows** — Open `Desktop-Assistant-windows-setup.exe`.
- **Linux AppImage** — Run `chmod +x Desktop-Assistant-linux.AppImage`, then `./Desktop-Assistant-linux.AppImage`.
- **Debian or Ubuntu** — Run `sudo apt install ./Desktop-Assistant-linux.deb`, then open the app from the application menu.
- **macOS** — Choose the disk image for your processor, open it and drag the app to Applications.

</details>

Release builds are currently **unsigned**: Windows SmartScreen and macOS Gatekeeper will warn, and macOS builds are not notarized yet. Only download from the releases page and verify `SHA256SUMS.txt`; each release also attaches `LICENSE`, `THIRD-PARTY-NOTICES.md` and `sbom.cdx.json`. On macOS you may need to allow the app in **System Settings → Privacy & Security** after the first launch attempt.

1. Verify the download against `SHA256SUMS.txt` on the release page, then [install the app](docs/user/getting-started.md#1-install).
2. Launch the app. Look in the system tray or macOS menu bar, then press **Control+Space** to summon it.
3. Try a slash command, or open **Settings → API Settings → Set up AI** to [connect a model](docs/user/getting-started.md) for chat.
<!-- NEURONECTION:INSTALLATION:END -->

## Features

| Workflow | What you can do |
| --- | --- |
| [Summon & answer](docs/user/launcher-and-desktop.md) | Start in the launcher and move a long conversation into the full desktop window. |
| [Agentic tools](docs/user/tools-and-approvals.md) | Grant access to specific folders, review proposed actions and inspect the tool history. |
| [Decisions](docs/user/decisions.md) | Assign a decision model to route short commands to tools. Uncertain requests fall back to chat. |
| [Memory](docs/user/memory.md) | Keep useful facts between conversations and review or delete them in Settings. |
| [Voice](docs/user/voice.md) | Dictate a prompt, hear replies or start a live conversation. |
| [Automation](docs/user/automation.md) | Assign hotkeys to [custom commands](docs/user/commands.md) and connect [MCP tools](docs/user/apps-and-mcp.md). |
| [Mini apps](docs/user/mini-apps.md) | Open focused tools inside the launcher. |

### Agentic tools & permissions

The default **Cautious** preset asks before tools make changes, access the network or capture content.

| Tool action | Default behavior |
| --- | --- |
| Read local information | Usually runs automatically |
| Make a change, use the network or capture content | Asks until approved |
| Read the clipboard | Asks first |
| Perform a destructive action | Always asks, even after a previous approval |

**Settings → Tools → Default verification** also offers Fully manual and Trusted workspace. Trusted workspace lets built-in tools make changes without asking. Shell commands always require confirmation and can access files outside the selected working directory. [Review tool activity](docs/user/tools-and-approvals.md#usage-dashboard) to see what ran.

### Keyboard shortcuts

| Default shortcut | Action |
| --- | --- |
| `Control+Space` | Show or hide the launcher |
| `Ctrl+K` | Open the command palette |
| `Ctrl+/` | Open the shortcuts sheet (every configured accelerator) |
| `Ctrl+E` | Expand or collapse the transcript |
| `Ctrl+D` | Continue in desktop mode |
| `Ctrl+F` | Search conversations (desktop window) |
| `Ctrl+N` | New conversation (desktop window) |
| `Ctrl+B` | Toggle the sidebar (desktop window) |
| `Escape` | Collapse the answer or return to the tray |
| `Ctrl/Cmd+Alt+Space` | Start a live conversation (default, editable) |
| `Ctrl/Cmd+Shift+Space` | Stop speaking / interrupt live mode (default, editable) |
| `Ctrl/Cmd+Shift+S` | Speak the selected text (default, editable) |

[Customize hotkeys](docs/user/settings.md#hotkeys) · [Command shortcuts](docs/user/automation.md#command-hotkeys). Other global actions (Start Voice Recording, screen/region capture, Pause Speaking, Expand, Open Desktop, command palette) can be bound in **Settings → Hotkeys**; **Start Voice Recording** has no default binding.

## Supported providers

Choose **Settings → API Settings → Set up AI**. Connect a hosted provider with its API key or choose Ollama for a local model.

<!-- NEURONECTION:PROVIDERS:START -->
<table>
  <tr>
    <td align="center" width="25%"><img src="docs/images/providers/openai.png" height="24" alt=""><br><strong>OpenAI</strong></td>
    <td align="center" width="25%"><img src="docs/images/providers/gemini.png" height="24" alt=""><br><strong>Gemini</strong></td>
    <td align="center" width="25%"><img src="docs/images/providers/openrouter.png" height="24" alt=""><br><strong>OpenRouter</strong></td>
    <td align="center" width="25%"><img src="docs/images/providers/groq.png" height="19" alt=""><br><strong>Groq</strong></td>
  </tr>
  <tr>
    <td align="center" width="25%"><img src="docs/images/providers/mistral.png" height="24" alt=""><br><strong>Mistral</strong></td>
    <td align="center" width="25%"><img src="docs/images/providers/deepseek.png" height="24" alt=""><br><strong>DeepSeek</strong></td>
    <td align="center" width="25%"><img src="docs/images/providers/ollama.png" height="24" alt=""><br><strong>Ollama</strong></td>
    <td align="center" width="25%"><img src="docs/images/providers/anthropic.svg" height="24" alt=""><br><strong>Anthropic</strong></td>
  </tr>
</table>
<!-- NEURONECTION:PROVIDERS:END -->

The TypeSafe decision model uses OpenRouter. Use **Custom** for another OpenAI-compatible endpoint. Check which models support the tasks you enable.

<!-- NEURONECTION:LANGUAGES:START -->
## Languages

English · Ελληνικά · español · Deutsch · français · 简体中文
<!-- NEURONECTION:LANGUAGES:END -->

<!-- NEURONECTION:DOCUMENTATION:START -->
## Documentation

| Task | Guides |
| --- | --- |
| Get started | [First run](docs/user/getting-started.md) · [Launcher](docs/user/launcher-and-desktop.md) · [Settings](docs/user/settings.md) |
| Control actions | [Tools and approvals](docs/user/tools-and-approvals.md) · [Decisions](docs/user/decisions.md) · [Privacy](docs/user/privacy-and-security.md) |
| Build and contribute | [Development](docs/dev/development.md) · [Packaging](docs/dev/packaging.md) · [Architecture](docs/dev/architecture.md) |

[![Electron](https://img.shields.io/badge/Electron-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/) [![React](https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB)](https://react.dev/)
<!-- NEURONECTION:DOCUMENTATION:END -->

## Privacy & data

History is stored locally in SQLite under the OS user-data directory (Linux `~/.config/desktop-assistant/`, macOS `~/Library/Application Support/Desktop Assistant/`, Windows `%APPDATA%\Desktop Assistant\`). Provider keys and calendar OAuth tokens use the operating system keyring. Configured services can contact external servers, as can the background update check, periodic calendar token refresh for connected accounts, MCP cache/health refreshes for enabled HTTP servers and scheduled turns you created; in-place AppImage updates use the fixed project release feed. There is no telemetry. A model request can include attachments, screenshots and tool results. Check [privacy and security](docs/user/privacy-and-security.md) before sharing sensitive material.

## Accessibility

Desktop Assistant targets the family accessibility bar: keyboard-operable dialogs, menus, approval cards and settings (with `Escape` ladders and focus return), visible focus rings, semantic labels and live regions, reduced-motion support, and automated axe scans across the main surfaces that stay violation- and exclusion-free in CI. A manual keyboard/screen-reader and OS-scaling pass is tracked in [docs/STATUS.md](docs/STATUS.md#pending-on-target-verification). Report accessibility issues through GitHub Issues with the hardware/OS and step details.

## Uninstall and data cleanup

Deleting the OS user-data directory resets the app to first-run state. Turn off **Launch Desktop Assistant on system startup** (General) or remove its login/autostart entry, remove any calendar OAuth grant in the provider's own settings if connected, and uninstall the application through your OS. Full inventory, retention and cleanup details are in [Privacy and security](docs/user/privacy-and-security.md#uninstalling-and-cleaning-up).

<!-- NEURONECTION:SECURITY:START -->
## Security

Report vulnerabilities privately using the [security policy](SECURITY.md).
<!-- NEURONECTION:SECURITY:END -->

## Scope & limitations

Desktop Assistant uses one local profile. There is no account sync. Built-in commands work without an AI provider. Chat needs a model. Choose one with tool calling for actions and vision for screenshots. Decision routing stays off until you assign a decision model.

<!-- NEURONECTION:COMMUNITY:START -->
## Community & support

[![Join our Discord](https://img.shields.io/badge/Join_our_Discord-5865F2?logo=discord&logoColor=white)](https://discord.gg/Wfx5J9RZRh)
[![Follow Neuronection on LinkedIn][linkedin-follow-badge]](https://www.linkedin.com/company/144838950/)

- [Troubleshoot common problems](docs/user/troubleshooting.md).
- [Report a bug or suggest a feature](https://github.com/neuronection/desktop-assistant/issues). Leave personal data and credentials out of public posts.
- [Contribute to the project](CONTRIBUTING.md) and read the [code of conduct](CODE_OF_CONDUCT.md).

[linkedin-follow-badge]: https://img.shields.io/badge/Follow_on_LinkedIn-0A66C2?logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0yMC40NSAyMC40NWgtMy41NXYtNS41N2MwLTEuMzMtLjAzLTMuMDQtMS44NS0zLjA0LTEuODUgMC0yLjE0IDEuNDUtMi4xNCAyLjk0djUuNjdIOS4zNlY5aDMuNDF2MS41NmguMDVjLjQ4LS45IDEuNjQtMS44NSAzLjM3LTEuODUgMy42IDAgNC4yNyAyLjM3IDQuMjcgNS40NnY2LjI4ek01LjM0IDcuNDNhMi4wNiAyLjA2IDAgMSAxIDAtNC4xMiAyLjA2IDIuMDYgMCAwIDEgMCA0LjEyek03LjEyIDIwLjQ1SDMuNTZWOWgzLjU2djExLjQ1ek0yMi4yMiAwSDEuNzdDLjc5IDAgMCAuNzcgMCAxLjcydjIwLjU1QzAgMjMuMjMuNzkgMjQgMS43NyAyNGgyMC40NWMuOTggMCAxLjc4LS43NyAxLjc4LTEuNzNWMS43MkMyNCAuNzcgMjMuMiAwIDIyLjIyIDB6Ii8%2BPC9zdmc%2B
<!-- NEURONECTION:COMMUNITY:END -->

<!-- NEURONECTION:ECOSYSTEM:START -->
---

<div align="center">

<a href="https://neuronection.com/" title="Neuronection family"><picture><source media="(prefers-color-scheme: dark)" srcset="https://neuronection.com/logos/neuronection-dark.png?v=4"><img src="https://neuronection.com/logos/neuronection.png?v=4" height="32" align="middle" alt=""></picture>&nbsp;<picture><source media="(prefers-color-scheme: dark)" srcset="https://neuronection.com/logos/neuronection-wordmark-dark.png?v=4"><img src="https://neuronection.com/logos/neuronection-wordmark.png?v=4" height="21" align="middle" alt="Neuronection"></picture></a>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://neuronection.com/logos/health.png?v=4" height="28" alt="Health Assistant">
      <br>
      <a href="https://neuronection.com/en/health/"><strong>Health Assistant</strong></a>
      <br><sub>Keep health records on your own server and track changes in lab results over time.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://neuronection.com/logos/career.png?v=4" height="28" alt="Career Assistant">
      <br>
      <a href="https://neuronection.com/en/career/"><strong>Career Assistant</strong></a>
      <br><sub>Compare career paths, find openings and tailor your CV to a role.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="https://github.com/health-assistant-io/health-assistant" title="Health Assistant on GitHub"><img src="https://api.iconify.design/mdi/github.svg?color=%230969da" width="18" height="18" align="middle" alt="Health Assistant on GitHub"></a>
      &nbsp;&nbsp;
      <a href="https://health-assistant.io/docs" title="Health Assistant Docs"><img src="https://api.iconify.design/lucide/book-open.svg?color=%230969da" width="17" height="17" align="middle" alt=""> Docs</a>
      &nbsp;&nbsp;
      <a href="https://health-assistant.io" title="Health Assistant Website"><img src="https://api.iconify.design/lucide/globe.svg?color=%230969da" width="17" height="17" align="middle" alt=""> Website</a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="https://github.com/neuronection/career-assistant" title="Career Assistant on GitHub"><img src="https://api.iconify.design/mdi/github.svg?color=%230969da" width="18" height="18" align="middle" alt="Career Assistant on GitHub"></a>
      &nbsp;&nbsp;
      <a href="https://github.com/neuronection/career-assistant/tree/main/docs" title="Career Assistant Docs"><img src="https://api.iconify.design/lucide/book-open.svg?color=%230969da" width="17" height="17" align="middle" alt=""> Docs</a>
      &nbsp;&nbsp;
      <a href="https://neuronection.com/en/career/" title="Career Assistant Website"><img src="https://api.iconify.design/lucide/globe.svg?color=%230969da" width="17" height="17" align="middle" alt=""> Website</a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="https://neuronection.com/logos/study.png?v=4" height="28" alt="Study Assistant">
      <br>
      <a href="https://neuronection.com/en/study/"><strong>Study Assistant</strong></a>
      <br><sub>Turn course materials into study notes and practice questions.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="https://neuronection.com/logos/desktop.png?v=4" height="28" alt="Desktop Assistant">
      <br>
      <a href="https://neuronection.com/en/desktop/"><strong>Desktop Assistant</strong></a> &nbsp;<img src="https://img.shields.io/badge/Current_project-0969da?style=flat" height="17" align="middle" alt="Current project">
      <br><sub>Use a global shortcut to ask questions by text or voice on Windows, Linux and macOS.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="bottom">
      <a href="https://github.com/neuronection/study-assistant" title="Study Assistant on GitHub"><img src="https://api.iconify.design/mdi/github.svg?color=%230969da" width="18" height="18" align="middle" alt="Study Assistant on GitHub"></a>
      &nbsp;&nbsp;
      <a href="https://github.com/neuronection/study-assistant/tree/main/docs" title="Study Assistant Docs"><img src="https://api.iconify.design/lucide/book-open.svg?color=%230969da" width="17" height="17" align="middle" alt=""> Docs</a>
      &nbsp;&nbsp;
      <a href="https://neuronection.com/en/study/" title="Study Assistant Website"><img src="https://api.iconify.design/lucide/globe.svg?color=%230969da" width="17" height="17" align="middle" alt=""> Website</a>
    </td>
    <td width="50%" align="center" valign="bottom">
      <a href="https://github.com/neuronection/desktop-assistant" title="Desktop Assistant on GitHub"><img src="https://api.iconify.design/mdi/github.svg?color=%230969da" width="18" height="18" align="middle" alt="Desktop Assistant on GitHub"></a>
      &nbsp;&nbsp;
      <a href="https://github.com/neuronection/desktop-assistant/tree/main/docs" title="Desktop Assistant Docs"><img src="https://api.iconify.design/lucide/book-open.svg?color=%230969da" width="17" height="17" align="middle" alt=""> Docs</a>
      &nbsp;&nbsp;
      <a href="https://neuronection.com/en/desktop/" title="Desktop Assistant Website"><img src="https://api.iconify.design/lucide/globe.svg?color=%230969da" width="17" height="17" align="middle" alt=""> Website</a>
    </td>
  </tr>
</table>

<img src="https://api.iconify.design/lucide/mail.svg?color=%230969da" width="17" height="17" align="middle" alt=""> [info@neuronection.com](mailto:info@neuronection.com)

---

**Created and maintained by**<br>
<a href="https://github.com/constLiakos" title="Ilias Chatzopoulos on GitHub"><img src="https://api.iconify.design/mdi/github.svg?color=%230969da" width="18" height="18" align="middle" alt=""> Ilias Chatzopoulos</a>

<a href="https://buymeacoffee.com/neuronection" title="Support Neuronection on Buy Me a Coffee"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" height="36" alt="Buy me a coffee"></a>

</div>
<!-- NEURONECTION:ECOSYSTEM:END -->

<!-- NEURONECTION:LICENSE:START -->
## License

[Apache License 2.0](LICENSE)
<!-- NEURONECTION:LICENSE:END -->
