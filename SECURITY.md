# Security Policy

## Supported Versions

Security fixes are provided for the latest release line:

| Version | Supported |
| --- | --- |
| `1.x` | Yes |
| `< 1.0` | No |

## Security Architecture

Markdown Reader is designed to render untrusted local Markdown files safely and privately:

- **Offline-Only**: No telemetry, analytics, or background network calls.
- **HTML Sanitization**: All rendered Markdown HTML is sanitized in Rust with [`ammonia`](https://crates.io/crates/ammonia) before it reaches the WebView.
- **Restrictive CSP**: `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-src 'none'`, and `form-action 'none'`.
- **Sandboxed Local Images**: Relative image loads through `mdimg://` are canonicalized and restricted strictly to the opened document's directory to prevent path traversal.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, an XSS bypass, HTML sanitization escape, CSP weakness, or path traversal issue), please **do not** disclose it in a public GitHub issue.

Instead, report it privately via **GitHub Security Advisories**:

- https://github.com/TKrios/markdown-reader/security/advisories/new

Please include:
1. A clear description of the vulnerability and potential impact.
2. Steps to reproduce or a minimal proof-of-concept Markdown file.
3. Your Markdown Reader version and Windows build number.

We will acknowledge receipt as soon as possible and work with you on a fix and coordinated disclosure.
