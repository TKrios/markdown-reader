# Code Signing Policy

This document describes the code signing policy, team roles, privacy commitments, and verification instructions for **Markdown Reader** Windows releases.

## Status & Attribution

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

> **Current rollout status:** Markdown Reader is currently onboarding with the SignPath Foundation open-source code signing programme. Official releases starting with **`v1.0.0`** will be signed with a CA-trusted Authenticode certificate once SignPath signing is active in GitHub Actions. Unsigned builds — including routine CI branch artifacts created before SignPath onboarding completes — are never labelled as signed.

## Team Roles & Account Security

| Role | GitHub Account | Responsibility |
| --- | --- | --- |
| **Authors / Committers** | [@TKrios](https://github.com/TKrios) | Author and commit source changes to the repository |
| **Reviewers** | [@TKrios](https://github.com/TKrios) | Review code changes, dependencies, and workflow updates |
| **Approvers** | [@TKrios](https://github.com/TKrios) | Manually inspect and approve every SignPath release signing request |

- Multi-factor authentication (MFA / 2FA) is enforced on both GitHub and SignPath accounts.
- All release builds execute exclusively on GitHub-hosted runners (`windows-latest`) via [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml).
- Every release signing request requires manual approval in SignPath before a signature is issued.
- Tag-triggered GitHub Releases fail fast if SignPath signing is disabled, and `test-signing` cannot be used for release tags.

## Privacy Policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

Markdown Reader has no user accounts, no telemetry, no analytics, no cloud sync, and no automatic update checker. Network activity occurs only when:

- You explicitly click an external link (opened in your default web browser).
- You open a Markdown document containing remote image URLs.
- You run the installer on a system that does not already have the Microsoft Edge WebView2 Runtime installed (the installer downloads the official Microsoft WebView2 bootstrapper).

## Signed Artifacts & Two-Stage Signing

To ensure both installation and runtime integrity under Windows 11 Smart App Control and SmartScreen, signed releases use a two-stage SignPath pipeline:

1. **Application binary:** `markdown-reader.exe` (signed before bundling; Tauri bundles it with `--no-binary-patching` so its embedded signature remains intact).
2. **Windows installers:**
   - `Markdown Reader_<version>_x64-setup.exe` (NSIS per-user installer)
   - `Markdown Reader_<version>_x64_en-US.msi` (Windows Installer package)
3. **Checksums:** `SHA256SUMS.txt` containing lowercase SHA-256 digests for both installers.

## Verifying Downloads

After downloading an official signed release from [GitHub Releases](https://github.com/TKrios/markdown-reader/releases), you can verify both the Authenticode signature and the SHA-256 checksum in PowerShell:

```powershell
# Verify the Authenticode signature (signed releases should report Status: Valid)
Get-AuthenticodeSignature ".\Markdown Reader_1.0.0_x64-setup.exe" |
  Format-List Status, SignerCertificate, TimeStamperCertificate

# Verify the SHA-256 checksum against SHA256SUMS.txt
Get-FileHash ".\Markdown Reader_1.0.0_x64-setup.exe" -Algorithm SHA256
Get-Content ".\SHA256SUMS.txt"
```

Replace `Markdown Reader_1.0.0_x64-setup.exe` with `Markdown Reader_1.0.0_x64_en-US.msi` to verify the MSI package (or the corresponding installed `markdown-reader.exe`).
