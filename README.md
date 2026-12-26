# Markdown Reader

A modern, fast **Windows 11** desktop GUI for reading Markdown files, built with **Rust** and **Tauri v2**.

## Features

- **Rich Markdown Rendering (Rust-powered)**
  - CommonMark + GitHub Flavored Markdown (tables, task lists, strikethrough, autolinks, footnotes, YAML frontmatter handling) via [`comrak`](https://crates.io/crates/comrak)
  - GitHub Alerts / Callouts (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`)
  - Strict XSS HTML sanitization via [`ammonia`](https://crates.io/crates/ammonia)
  - Syntax highlighting (`highlight.js`) with language headers and one-click code copy
  - Offline LaTeX math rendering (`KaTeX`) for inline `$...$` and display `$$...$$` equations
  - Theme-aware `Mermaid` diagram rendering
  - Sandboxed local relative image loading (`mdimg://`) restricted strictly to the opened document's directory
  - In-document relative `.md` link navigation and external browser handoff

- **Windows 11 Fluent Polish & Editing**
  - **Multi-Tab & Multi-Window**: Windows 11 Fluent tab bar (`Ctrl+T`/`Ctrl+W`/`Ctrl+Tab`, multi-file Open & drag-and-drop, per-tab scroll & edit state, deduplicated file tabs) plus **New Window** (`Ctrl+Shift+N`) with per-document sandboxed image loading
  - **Read / Split / Edit** 3-way mode switcher (defaults to Reader mode), with live Rust-rendered Split preview, `Ctrl+S` Save, `Ctrl+Shift+S` Save As, and unsaved-changes protection
  - **Settings Menu (`Ctrl+,`)**:
    - **System & Custom Accent Colours** synced automatically from Windows 11 DWM accent colour (with WCAG contrast-safe Light/Dark/OLED shades) or customized via Fluent swatches & hex colour picker
    - **Maximum Reader Width** presets (`Narrow`, `Standard`, `Wide`, `Full`) + fine-tune slider (`600px`–`1500px`)
    - Separate **Reading Font** and **Monospace Font** pickers (Windows 11 presets + custom installed fonts) & reading font size slider
    - **OLED Dark Mode** (pure `#000000` true-black surfaces)
    - **File Associations Helper** with live `.md` registration status, one-click per-user HKCU registration, and deep-link to Windows 11 Default Apps
  - Native Windows 11 **Mica** translucency (`Mica`, `MicaLight`, `MicaDark`) with automatic opaque Fluent fallback on Windows 10 / non-Mica systems
  - Custom 40px Fluent titlebar with native-style caption controls and **System / Light / Dark** theme selector synchronized with the native Windows 11 OS theme

## Prerequisites (Windows 11)

- [Rust](https://rustup.rs/) (stable toolchain)
- [Node.js](https://nodejs.org/) (v20+ / v22 recommended)
- [Microsoft Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++)
- Microsoft Edge WebView2 Runtime (pre-installed on Windows 11)

## Local Development

```powershell
# Install frontend dependencies
npm install

# Launch the desktop app in development mode
npm run tauri dev
```

## Building Windows 11 Installers Locally

```powershell
# Produces both .msi (WiX) and -setup.exe (NSIS) installers in src-tauri/target/release/bundle/
npx tauri build --bundles msi,nsis
```

## Automated Windows 11 CI Builds

Every push to `main`, pull request, or `v*` release tag triggers [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml) on `windows-latest`:
1. Runs TypeScript typechecking (`npm run typecheck`), Vite production build (`npm run build`), and Rust unit tests (`cargo test --manifest-path src-tauri/Cargo.toml`).
2. Builds Windows 11 `.msi` and `-setup.exe` installers and uploads them as workflow artifacts (and attaches them to a GitHub Release on `v*` tags).

## Running Tests

```bash
# Frontend typecheck and production bundle
npm run typecheck
npm run build

# Rust backend unit & security tests
cargo test --manifest-path src-tauri/Cargo.toml
```