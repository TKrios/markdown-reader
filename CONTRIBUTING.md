# Contributing to Markdown Reader

Thank you for your interest in contributing to **Markdown Reader**!

## Reporting Bugs & Requesting Features

- **Bugs**: Open a [Bug Report](https://github.com/TKrios/markdown-reader/issues/new?template=bug_report.yml) with your app version, Windows build, steps to reproduce, and expected vs. actual behavior.
- **Feature Requests**: Open a [Feature Request](https://github.com/TKrios/markdown-reader/issues/new?template=feature_request.yml) describing the problem you want to solve and how you envision it working.
- **Security Issues**: Please do **not** open public issues for security vulnerabilities — follow [SECURITY.md](SECURITY.md) instead.

## Local Development Setup (Windows 11)

### Prerequisites
- [Rust](https://rustup.rs/) (stable toolchain)
- [Node.js](https://nodejs.org/) (v20+ / v22 recommended)
- [Microsoft Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (*Desktop development with C++* workload)
- Microsoft Edge WebView2 Runtime (pre-installed on Windows 11)

### Getting Started

```powershell
# Fork and clone the repository
git clone https://github.com/TKrios/markdown-reader.git
cd markdown-reader

# Install frontend dependencies
npm install

# Run the desktop app in development mode
npm run tauri dev
```

## Checks Before Opening a Pull Request

Please make sure all of the following pass cleanly on your branch:

```powershell
npm run typecheck
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```

### Pull Request Guidelines
- Keep pull requests focused and scoped to a single fix or feature.
- Follow the existing TypeScript, CSS (Fluent tokens across Light, Dark, and OLED Dark themes), and Rust conventions.
- Add or update unit tests where appropriate (especially in `src-tauri/src/markdown.rs` or `src-tauri/src/spellcheck_core.rs`).
- Update documentation (`README.md`, `CHANGELOG.md`) if user-facing behavior or shortcuts change.

## License

By contributing to Markdown Reader, you agree that your contributions will be licensed under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`), matching [LICENSE](LICENSE).
