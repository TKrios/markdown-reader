# Changelog

All notable changes to **Markdown Reader** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-29

Initial public release of Markdown Reader for Windows 11 under the GNU General Public License v3.0 or later (`GPL-3.0-or-later`).

### Added
- **Rust-Powered Markdown Rendering**: CommonMark and GitHub Flavored Markdown (tables, task lists, strikethrough, autolinks, footnotes, YAML frontmatter) via `comrak`, GitHub Alerts/Callouts, `highlight.js` syntax highlighting with copy buttons, offline `KaTeX` math, theme-aware `Mermaid` diagrams, and in-app relative `.md` link navigation.
- **Read / Split / Edit Workspace**: 3-way view mode switcher in the document header, live Rust-rendered Split View with synchronized scrolling and width presets, disabled Save state when unmodified, and unsaved-changes confirmation prompts.
- **Windows 11 Native Spellchecker**: Markdown-aware spellchecking via `ISpellChecker` that skips code, URLs, emails, LaTeX math, HTML, and frontmatter, with a custom Fluent right-click menu, suggestions, **Ignore**, persistent **Custom Dictionary**, language picker, status bar counter, and `F7` / `Shift+F7` navigation.
- **Multi-Tab & Multi-Window Support**: Fluent tab bar with optional **Always Show Tab Bar** and closable **Welcome** placeholder tab, drag-to-reorder and cross-window tab dragging, cascading new windows, live window switcher, optional **Open New Document on Startup** (Notepad-style blank document), and closing the window when the last document tab is closed.
- **Document Printing (`Ctrl+P`)**: Clean paginated print output in a light paper theme (including from Edit mode and Dark / OLED Dark themes), light-theme Mermaid re-rendering, page numbers in the footer (`page / pages`), and suppression of app chrome, date/time, title headers, and URL footers.
- **Windows 11 Fluent Design & Settings**: Native Mica translucency with fallback, System / Light / Dark / OLED Dark themes, live Windows accent colour sync and custom accent picker, reading & monospace font customisation, interface zoom scaling (`50%–200%`), smooth scrolling, one-click per-user `.md` / `.markdown` / `.mdown` / `.mkd` file association helper, and **About** section with live version number and GitHub link.
- **Packaging & Release Infrastructure**: Automated Windows 11 CI producing `.msi` and per-user NSIS `-setup.exe` installers embedding the GPLv3 license.

### Security
- Strict HTML XSS sanitization in Rust via `ammonia`.
- Restrictive Content Security Policy blocking untrusted scripts, frames, objects, and form actions.
- Sandboxed local relative image loading (`mdimg://`) restricted strictly to the opened document's directory.
- 100% offline operation with zero telemetry.

[1.0.0]: https://github.com/TKrios/markdown-reader/releases/tag/v1.0.0
