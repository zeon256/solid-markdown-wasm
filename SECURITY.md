# Security Policy

## Supported Versions

We release security updates for the following versions:

| Version | Supported          |
| ------- | ------------------ |
| 2.x.x   | :white_check_mark: |
| < 2.0   | :x:                |

## Security Features

This project implements multiple layers of security:

### 1. Supply Chain Security

#### GitHub Actions SHA Pinning

All GitHub Actions in our CI/CD workflows are pinned to specific commit SHAs rather than floating version tags. This prevents supply chain attacks where a compromised action tag could execute malicious code in our build pipeline.

| Workflow              | Actions Pinned    |
| --------------------- | ----------------- |
| `build-release.yml`   | 11 actions pinned |
| `github-pages.yml`    | 5 actions pinned  |
| `quality-checks.yaml` | 7 actions pinned  |

**Verification:** Run `node verify-actions.ts` to verify all actions are correctly pinned.

#### NPM Trusted Publishing (OIDC)

We use GitHub's OIDC (OpenID Connect) integration with NPM for trusted publishing:

- **No long-lived NPM tokens** stored in GitHub secrets
- **Short-lived OIDC tokens** used for authentication
- **Provenance attestations** generated for each publish

This means:

- Package publishes can only happen from our specific GitHub workflow
- NPM tokens cannot be leaked or reused
- Every publish has cryptographic proof of its origin

### 2. Runtime Security

#### Safe-by-Default Markdown Rendering

- Raw HTML is **sanitized** using the [ammonia](https://github.com/rust-ammonia/ammonia) library
- Dangerous links are **stripped** automatically
- No "unsafe" comrak options are exposed

#### WebAssembly Sandbox

The Markdown renderer runs in a WebAssembly sandbox, providing:

- Memory isolation from the host JavaScript
- No direct filesystem access
- Controlled execution environment

### 3. Development Security

#### Dependency Installation Security (pnpm)

We use pnpm's `minimumReleaseAge` setting in `pnpm-workspace.yaml` to mitigate supply chain attacks:

```yaml
# Only install package versions published at least 7 days ago (in minutes).
minimumReleaseAge: 10080

# Packages that bypass the age requirement.
minimumReleaseAgeExclude:
  - typescript
```

**Benefits:**

- Prevents installation of newly-published malicious packages (typosquatting attacks)
- Allows time for security researchers and the community to identify compromised packages
- Excludes select packages that need rapid updates

#### Dependency Locking & Auditing

- `pnpm-lock.yaml` committed for reproducible installs
- Biome.js used for linting and formatting (security-focused rules)
- Regular dependency audits via `pnpm audit`

#### Code Quality

- All code formatted with Biome.js
- TypeScript strict mode enabled
- No `any` types in public APIs

## Reporting Security Vulnerabilities

> [!CAUTION]
> **Do not open a public GitHub issue for security vulnerabilities.**

Instead, please report privately:

| Method            | Contact                            |
| ----------------- | ---------------------------------- |
| **Email**         | me+security@inve.rs                |
| **Response Time** | Within 48 hours                    |
| **Bounty**        | Considered on a case-by-case basis |

Please include:

1. Detailed description of the vulnerability
2. Steps to reproduce
3. Potential impact assessment
4. Suggested fix (if any)

## Security Checklist for Users

When using this library in your project:

- [ ] Keep the library updated to the latest version
- [ ] Review the [Sanitization behavior](#sanitization) for your use case
- [ ] Validate that `vite-plugin-wasm` is configured correctly
- [ ] Report any unexpected HTML in rendered output

## Sanitization Behavior

By default, `solid-markdown-wasm` sanitizes the following:

| Element                          | Behavior                              |
| -------------------------------- | ------------------------------------- |
| Raw HTML tags                    | Stripped (replaced with escaped text) |
| `javascript:` URLs               | Removed from links                    |
| `data:` URLs                     | Removed from links (potential XSS)    |
| Unknown protocols                | Stripped from href/src attributes     |
| `<script>` tags                  | Never rendered                        |
| Event handlers (`onclick`, etc.) | Never rendered                        |
| Typst code in math (`#...`)      | Never run, shown as an error          |
| Scripts in Mermaid diagrams      | Removed, also from links              |

Mermaid diagrams are rendered with Mermaid's `securityLevel: "strict"`. A `mermaidConfig` that sets it to `"loose"` lets diagrams run scripts, so only do that if you trust everyone who writes the Markdown.

To customize sanitization (not recommended), you would need to fork this repository and change the renderer in [`markdown-renderer`](./markdown-renderer/src/lib.rs).

## Security Audit Log

| Date       | Action                           | Details                                                 |
| ---------- | -------------------------------- | ------------------------------------------------------- |
| 2026-04-01 | Implemented SHA pinning          | All 14 GitHub Actions pinned to immutable SHAs          |
| 2026-04-01 | Enabled NPM Trusted Publishing   | Removed NPM_TOKEN, using OIDC with provenance           |
| 2026-04-01 | Added Bun release age protection | `bunfig.toml` configured with 7-day minimum release age |
| 2026-12-30 | Migrated from Bun to pnpm        | Release age protection moved to `pnpm-workspace.yaml`   |

## Acknowledgments

We thank the following for responsible disclosure:

_None yet - be the first!_

## Resources

- [GitHub Security Lab](https://securitylab.github.com/)
- [SLSA Framework](https://slsa.dev/)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [NPM Security Best Practices](https://cheatsheetseries.owasp.org/cheatsheets/NPM_Security_Cheat_Sheet.html)
