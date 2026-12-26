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
  - **Read / Split / Edit** 3-way mode switcher (defaults to Reader mode), with live Rust-rendered Split preview, `Ctrl+S` Save, `Ctrl+Shift+S` Save As, `Ctrl+N` New Document, and unsaved-changes protection
  - **Settings Menu (`Ctrl+,`)** with separate **Reading Font** and **Monospace Font** pickers (Windows 11 presets + custom installed fonts), reading font size slider, and **OLED Dark Mode** (pure `#000000` true-black surfaces)
  - Native Windows 11 **Mica** translucency (`Mica`, `MicaLight`, `MicaDark`) with automatic opaque Fluent fallback on Windows 10 / non-Mica systems
  - Custom 40px Fluent titlebar with native-style caption controls
  - **System / Light / Dark** theme selector synchronized with the native Windows 11 OS theme and Mica material
  - Native drag-and-drop with Fluent drop-target overlay
  - Windows `.md`, `.markdown`, `.mdown`, and `.mkd` file associations ("Open with" & double-click) with single-instance window handoff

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