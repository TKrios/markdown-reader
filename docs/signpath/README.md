# SignPath Foundation Onboarding & Release Guide

This guide walks through enabling CA-trusted Windows Authenticode code signing via [SignPath Foundation](https://signpath.org/) for **Markdown Reader** releases.

## 1. Pre-Application Checklist

1. Flip `TKrios/markdown-reader` from **Private** to **Public** on GitHub (**Settings → General → Danger Zone → Change visibility**).
2. Confirm two-factor authentication (2FA / MFA) is enabled on your GitHub account.
3. Verify the following are visible on `main`:
   - `LICENSE` (`GPL-3.0-or-later`)
   - `README.md` with the **Code signing policy**, privacy statement, team roles, and **Uninstalling** instructions
   - [`CODE_SIGNING.md`](../../CODE_SIGNING.md)
   - At least one successful `Build Windows 11 Installers` workflow run on `main` producing `.msi`, `-setup.exe`, and `SHA256SUMS.txt`

## 2. Apply to SignPath Foundation

Submit the free open-source application at [https://signpath.org/apply](https://signpath.org/apply):

- **Repository:** `https://github.com/TKrios/markdown-reader`
- **License:** `GPL-3.0-or-later`
- **Build system:** GitHub Actions (GitHub-hosted `windows-latest` runners)
- **Code signing policy:** `https://github.com/TKrios/markdown-reader/blob/main/CODE_SIGNING.md` (and `README.md#code-signing-policy`)
- **Maintainer / Author / Reviewer / Approver:** `@TKrios`

## 3. Configure SignPath (After Approval)

1. Confirm MFA / 2FA is enabled on your SignPath account.
2. Install the **SignPath GitHub App** on `TKrios/markdown-reader`.
3. In SignPath, add the predefined **GitHub.com** Trusted Build System to your organisation and link it to the project (for example, slug `markdown-reader`).
4. Create two **Artifact Configurations** under the project:
   - Slug: `windows-binary` — paste [`windows-binary.xml`](windows-binary.xml)
   - Slug: `windows-installers` — paste [`windows-installers.xml`](windows-installers.xml)
5. Verify or create two **Signing Policies**:
   - `test-signing` — uses SignPath's test certificate (for workflow smoke tests)
   - `release-signing` — uses the SignPath Foundation open-source certificate, with **manual approval**, **trusted build system verification**, and **origin verification** enabled
6. Create a dedicated CI user in SignPath with **Submitter** permission on both `test-signing` and `release-signing`, then generate its API token.

## 4. Add GitHub Repository Secrets & Variables

In GitHub, open **Settings → Secrets and variables → Actions** and add:

### Secrets
| Name | Value |
| --- | --- |
| `SIGNPATH_API_TOKEN` | API token for the SignPath CI submitter user |
| `SIGNPATH_ORGANIZATION_ID` | Your SignPath organisation ID (UUID) |

### Variables
| Name | Value |
| --- | --- |
| `SIGNPATH_ENABLED` | `true` |
| `SIGNPATH_PROJECT_SLUG` | Your SignPath project slug (e.g. `markdown-reader`) |
| `SIGNPATH_SIGNING_POLICY_SLUG` | `release-signing` |

## 5. Smoke Test with `test-signing`

1. Go to **Actions → Build Windows 11 Installers → Run workflow**.
2. Select branch `main` and set **`sign_policy`** to `test-signing`.
3. Run the workflow and confirm both SignPath steps complete:
   - Stage 1 signs `markdown-reader.exe` (`windows-binary`).
   - Stage 2 bundles with `--no-binary-patching` and signs both installers (`windows-installers`).
   - Because `test-signing` uses SignPath's untrusted test root certificate, the workflow verifies that a signature is embedded without `NotSigned` or `HashMismatch` rather than requiring Windows root trust. (Full `Status: Valid` and timestamp checks are enforced on `release-signing`.)

## 6. Cut the Signed `v1.0.0` Release

Once the smoke test passes:

```powershell
git checkout main
git pull origin main
git tag -a v1.0.0 -m "Release v1.0.0"
git push origin v1.0.0
```

During the `Build Windows 11 Installers` run on `v1.0.0`:

1. **First approval:** After `markdown-reader.exe` builds, the workflow uploads it and waits up to 30 minutes (`1800` seconds). Open the signing request URL printed in the GitHub Actions log (or your SignPath dashboard) and approve it.
2. **Second approval:** ~1 minute later, after bundling with `--no-binary-patching`, the workflow uploads the `.msi` and `-setup.exe` installers and waits up to 30 minutes. Approve the second request in SignPath.
3. The workflow verifies `Status: Valid` and a valid timestamp on `markdown-reader.exe`, `Markdown Reader_1.0.0_x64_en-US.msi`, and `Markdown Reader_1.0.0_x64-setup.exe`, generates `SHA256SUMS.txt`, and creates a **Draft** GitHub Release.
4. Review the Draft release notes, optionally download and verify the signed assets locally (see [`CODE_SIGNING.md`](../../CODE_SIGNING.md#verifying-downloads)), and click **Publish release**.
