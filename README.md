<p align="center">
  <img src="src-tauri/icons/128x128.png" width="72" height="72" alt="Markdown Reader icon" />
</p>

<h1 align="center">Markdown Reader</h1>

<p align="center">
  A fast, native <strong>Windows 11</strong> Markdown reader and editor built with <strong>Rust</strong> and <strong>Tauri v2</strong>.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%2011-0078D4?style=flat-square&logo=windows11&logoColor=white" alt="Platform: Windows 11" />
  <img src="https://img.shields.io/badge/built%20with-Rust%20%26%20Tauri%20v2-DEA584?style=flat-square&logo=rust&logoColor=white" alt="Built with Rust and Tauri v2" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-blue?style=flat-square" alt="License: GPL-3.0-or-later" /></a>
  <a href="https://github.com/TKrios/markdown-reader/releases/latest"><img src="https://img.shields.io/github/v/release/TKrios/markdown-reader?style=flat-square&label=release" alt="Latest Release" /></a>
</p>

<p align="center">
  <img src="docs/screenshots/reader-light.png" alt="Markdown Reader in Light theme Reader mode" width="900" />
</p>

---

## Features

### Reading & Rendering
- **GitHub Flavored Markdown (Rust-powered)** via [`comrak`](https://crates.io/crates/comrak): tables, task lists, strikethrough, autolinks, footnotes, and YAML frontmatter handling.
- **GitHub Alerts / Callouts**: `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, and `[!CAUTION]` styled with crisp vector icons.
- **Syntax Highlighting**: [`highlight.js`](https://highlightjs.org/) with language header bars and one-click copy buttons.
- **Offline LaTeX Math**: [`KaTeX`](https://katex.org/) for inline `$...$` and display `$$...$$` equations.
- **Theme-Aware Diagrams**: [`Mermaid`](https://mermaid.js.org/) flowcharts and diagrams that automatically adapt to Light, Dark, and OLED Dark themes.
- **Local Images & Links**: Sandboxed relative image loading (`mdimg://`) restricted strictly to the opened document's folder, plus in-app navigation for relative `.md` links and external browser handoff for web links.

### Editing & Spellcheck
- **Read / Split / Edit Modes**: 3-way switcher right in the document header (`Ctrl+1` / `Ctrl+2` / `Ctrl+3`), defaulting to Reader mode.
- **Live Split Preview**: Instant Rust-rendered side-by-side preview with synchronized scrolling, draggable divider, and configurable width presets.
- **Windows 11 Native Spellchecker**: Backed by Windows 11's built-in `ISpellChecker` API with Markdown-aware syntax skipping (ignores YAML frontmatter, code blocks, inline code, URLs, emails, LaTeX math, and HTML tags).
  - Custom Fluent right-click menu with spelling suggestions, **Ignore**, **Add to Dictionary**, and **Spellcheck** toggle.
  - Status bar issue counter and `F7` / `Shift+F7` navigation between issues.
  - Language selector and persistent **Custom Dictionary** manager in **Settings → Spellcheck**.
- **Safe Saving**: `Ctrl+S` Save and `Ctrl+Shift+S` Save As (Save stays disabled when there are no unsaved changes), plus unsaved-changes confirmation prompts before closing tabs or windows.

### Tabs, Windows & Printing
- **Multi-Tab & Multi-Window**: Fluent tab bar with optional **Always Show Tab Bar** (including a closable **Welcome** placeholder tab), drag-to-reorder tabs, **cross-window tab dragging**, cascading windows, and a live window switcher.
- **Startup Flexibility**: Start on the Welcome screen or enable **Open New Document on Startup** to launch straight into a blank document like Notepad. Closing the last document tab closes the window.
- **Clean Printing (`Ctrl+P`)**: Prints only the formatted document in a crisp light paper theme (even when editing or using Dark / OLED Dark mode), with automatic light-theme Mermaid re-rendering, page numbers in the footer, and no app chrome, dates, titles, or `localhost` URLs cluttering the page.

### Windows 11 Design & Customisation
- **Native Mica Translucency** with automatic opaque Fluent fallback on systems without Mica.
- **System / Light / Dark / OLED Dark** themes synced with the Windows 11 OS theme (`#000000` true black in OLED Dark mode).
- **Accent Colours**: Live sync with your Windows 11 DWM accent colour (contrast-safe in Light/Dark/OLED) or custom swatches & hex colour picker.
- **Typography & Layout**: Separate reading and monospace font pickers (built-in presets or any installed system font), reading font size slider, narrow/standard/wide/full reader & split width presets, smooth scrolling, and `50%–200%` interface zoom scaling.
- **File Associations Helper**: Live `.md` registration status, one-click per-user registration for `.md`, `.markdown`, `.mdown`, and `.mkd`, and a direct shortcut to Windows 11 Default Apps.

### Security & Privacy
- **100% Offline & Private**: No accounts, no cloud sync, no telemetry, and no analytics.
- **Strict HTML Sanitization**: Rendered HTML is sanitized in Rust with [`ammonia`](https://crates.io/crates/ammonia) before display.
- **Hardened WebView**: Restrictive Content Security Policy (`script-src 'self'`, `object-src 'none'`, `frame-src 'none'`) and directory-sandboxed local image loading.

---

## Screenshots

| Split View (Dark Theme) | Settings & About (Dark Theme) |
| --- | --- |
| ![Markdown Reader Split View in Dark theme](docs/screenshots/split-dark.png) | ![Markdown Reader Settings drawer in Dark theme](docs/screenshots/settings-dark.png) |

---

## Download & Installation

Download the latest Windows 11 installer from [**GitHub Releases**](https://github.com/TKrios/markdown-reader/releases/latest):

| Installer | Best For | Details |
| --- | --- | --- |
| **`Markdown Reader_x.y.z_x64-setup.exe`** *(Recommended)* | Most users | Per-user NSIS installer — no administrator privileges required |
| **`Markdown Reader_x.y.z_x64_en-US.msi`** | Managed / enterprise setups | Standard Windows Installer package |

**System Requirements:** Windows 11 (64-bit). Microsoft Edge WebView2 Runtime is pre-installed on Windows 11 (if missing on an older system, the installer downloads it automatically).

> [!NOTE]
> **Code Signing & Windows SmartScreen**
> Official GitHub Releases are transitioning to CA-trusted Windows Authenticode signatures via [SignPath Foundation](https://signpath.org/) (see [CODE_SIGNING.md](CODE_SIGNING.md)). Until a release explicitly carries a valid signature — or when running unsigned CI test builds — Windows SmartScreen may display a *"Windows protected your PC"* warning on first launch. To proceed after verifying the download came from the official GitHub Releases page, click **More info** → **Run anyway**.

### Verifying Downloads

Every release workflow includes a `SHA256SUMS.txt` file alongside the installers. Verify signatures (for signed releases) and checksums in PowerShell:

```powershell
# Verify Authenticode signature (signed releases should show Status: Valid)
Get-AuthenticodeSignature ".\Markdown Reader_1.0.0_x64-setup.exe" |
  Format-List Status, SignerCertificate, TimeStamperCertificate

# Compare SHA-256 hash against SHA256SUMS.txt
Get-FileHash ".\Markdown Reader_1.0.0_x64-setup.exe" -Algorithm SHA256
Get-Content ".\SHA256SUMS.txt"
```

### Uninstalling

Both the NSIS and MSI installers register Markdown Reader with Windows:

1. Open Windows 11 **Settings → Apps → Installed apps**.
2. Find **Markdown Reader**, click **⋯**, and choose **Uninstall**.

User preferences and custom dictionary entries are stored in `%APPDATA%\com.tkrios.markdown-reader` and can be deleted manually if you want to remove all local settings.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+O` | Open Markdown file(s) |
| `Ctrl+T` / `Ctrl+N` | Open a new blank tab |
| `Ctrl+Shift+N` | Open a new window |
| `Ctrl+W` | Close current tab (closes window on last document tab; opens a new tab from Welcome) |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Cycle to next / previous tab |
| `Ctrl+S` | Save changes |
| `Ctrl+Shift+S` | Save As |
| `Ctrl+P` | Print current document |
| `Ctrl+1` / `Ctrl+2` / `Ctrl+3` | Switch to Read / Split / Edit mode |
| `Ctrl+E` | Toggle between Read and Edit mode |
| `F7` / `Shift+F7` | Jump to next / previous spelling issue (Edit / Split mode) |
| `Ctrl+,` | Open or close Settings |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Zoom in / zoom out / reset interface scale |
| `Ctrl+Mouse Wheel` | Adjust interface scale (`50%–200%`) |
| `Esc` | Close active dialog, menu, popover, or Settings drawer |

---

## Building from Source

### Prerequisites (Windows 11)
- [Rust](https://rustup.rs/) (stable toolchain)
- [Node.js](https://nodejs.org/) (v20+ / v22 recommended)
- [Microsoft Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (*Desktop development with C++* workload)
- Microsoft Edge WebView2 Runtime (pre-installed on Windows 11)

### Commands

```powershell
# Install frontend dependencies
npm install

# Run the desktop app in development mode
npm run tauri dev

# Build .msi and -setup.exe installers in src-tauri/target/release/bundle/
npx tauri build --bundles msi,nsis

# Typecheck, production frontend build, and Rust tests
npm run typecheck
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines and [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

---

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **Authors / Committers, Reviewers, and Approvers:** [@TKrios](https://github.com/TKrios) (MFA enforced on GitHub and SignPath; manual approval required for every release signing request).
- **Privacy Policy:** This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.
- **Full policy & verification steps:** See [CODE_SIGNING.md](CODE_SIGNING.md).

---

## License

Copyright © 2026 TKrios

Markdown Reader is free software licensed under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`). See [LICENSE](LICENSE) for the full license text.