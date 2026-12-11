# Changelog

## 1.0.0

- Promote the CLI, MCP tools, report contract, and skill validated in `1.0.0-rc.2` to the stable release.
- Publish stable tags through GitHub Actions and npm trusted publishing, with provenance for the verified tarball.

## 1.0.0-rc.2

- Normalize the CLI entry point to a POSIX-compatible shebang and check the installed npm executable on Windows and Linux before publication.

## 1.0.0-rc.1

- Keep same-version npm artifacts separate when the lock's recorded source or integrity differs from the installed evidence.
- Add `--fail-on-coverage` and expose detected gaps in JSON, human output, and SARIF. Publish the CLI, MCP, and report compatibility contract.
- Include license publication date, latest package release date, GitHub stars, and repository URL in alternative recommendations. Online discovery enriches candidates using public package registries and GitHub.
- Verify Windows and Linux on Node.js LTS 22, 24, and 26.

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.0] - 2026-12-11

### Added
- Visual usage gallery with actual CLI/installer transcripts, an executable before/after fixture and clearly labeled platform workflow examples.
- Explicit accepted-license conditions across CLI, reports, candidate discovery and MCP.
- Bounded SPDX grammar parsing, policy branch selection and adversarial regression coverage.
- agy CLI installation adapter, shared-path deduplication and preservation of existing edits.
- Evidence/coverage reporting, broader portable review instructions and manual evaluation scenarios.
- Original AI-generated README hero and workflow artwork with prompts and provenance notes.
- Four-round adversarial review record, bilingual READMEs and local documentation checks.
- Direct pnpm, Yarn Classic, Yarn Berry and uv lockfile inventory and optional CycloneDX input.
- Version-specific custom license exception evidence with SHA-256 verification in CLI and MCP scans.
- Production tarball verification and runnable PNG resize and fuzzy string lookup migrations.

### Fixed
- Parenthesized AND/OR expressions and unknown exceptions incorrectly receiving allow.
- Lockfile-only direct resolution, dev-transitive scope, stale conflicting declarations, Python License-Expression priority and Cargo CRLF parsing.
- Invalid CLI/MCP argument handling, config override defaults and canonical MCP root checks.
- Misleading cross-domain and fictional replacement candidates; discovery is explicitly unverified.
- Inaccurate legal claims, MCP argument examples and unsupported ecosystem/platform promises.
- npm shrinkwrap precedence, npm and Python installed-version mismatches, and missing SARIF coverage warnings.

## [0.3.3] - 2026-06-05

### Changed
- Bumped version to 0.3.3 due to npm duplicate version conflict with 0.3.2.

## [0.3.2] - 2026-06-04

### Changed
- Bumped version to 0.3.2 due to npm duplicate version conflict with 0.3.1.

## [0.3.1] - 2026-06-04

### Added
- Added `homepage`, `bugs`, and `publishConfig` (access: public, provenance: true) fields in `package.json` for reliable provenance publishing.
- Added prominent WARNING/Disclaimer alerts for legal notice (NOT LEGAL ADVICE / 법률 자문 아님) in `README.md` and `README.ko.md`.

### Changed
- Bumped version to 0.3.1 to prepare for publication with npm provenance (`--provenance`).

## [0.3.0] - 2026-06-04

### Added
- Created `.claude-plugin/plugin.json` for Claude Code marketplace compatibility.
- Added `checkpoints.yaml` for Agent Skill registration verification.
- Added `evals/evals.json` containing 5 quality assessment scenarios for AI agents.
- Added reference documents: `references/license-matrix.md` (compliance rules) and `references/spdx-ids.md` (SPDX identifier reference).
- Added dynamic version resolution from `package.json` in `src/scan.mjs` (SARIF report) and `src/registry.mjs` (User-Agent string).
- Added `package-lock.json` to ensure reproducible builds.
- Documented `leechshield` CLI alias, CI/CD integration, and comprehensive flag details in READMEs.

### Fixed
- Corrected License badges in `README.md` and `README.ko.md` to show `Apache-2.0` instead of `MIT` (reconciling mismatch with `package.json`).

## [0.2.1] - 2026-05-15

### Added
- Added package files whitelist.
- Refined TUI layout display for CLI scan execution.

## [0.2.0] - 2026-04-20

### Added
- Introduced stdio-based MCP (Model Context Protocol) server mode.
- Added SARIF output format support for CI/CD tools.

## [0.1.0] - 2026-03-01

### Added
- Initial release.
- Added dependency `scan` command for Node.js, Python, Rust, and Go ecosystems.
- Added interactive `install` command for registering Agent Skills.
