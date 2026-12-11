# Quality scorecard

Assessment date: 2026-12-11. Scope: the identified review scenarios and regression checks for `1.0.0-rc.2`.

| Criterion | Previous | Current | Evidence |
| --- | ---: | ---: | --- |
| Skill instructions and evidence standards | 20/20 | 20/20 | Supplied-artifact and local workflows, evidence requirements and migration guidance. |
| License and user-policy handling | 19/20 | 20/20 | Qualified custom references, exact declaration matching, SHA-256 verification, unresolved policy status and exception evidence in reports. |
| Dependency inventory and coverage | 24/25 | 25/25 | Same-version npm source, integrity and missing provenance cases retain separate findings. A matching artifact remains a single record. Both production dependencies match the lock and have versioned license files. |
| Alternative discovery and replacement | 14/15 | 15/15 | Prior PNG and fuzzy string lookup migrations. The RC distinguishes release dates, missing metadata and zero stars. Live npm and GitHub calls populated the Apache-2.0 `sharp` recommendation. |
| Host portability and loading | 10/10 | 10/10 | Prior loading checks for Codex, Claude Code, Antigravity (`agy`), Grok Build and Deep Code. |
| Validation and reporting | 10/10 | 10/10 | The CLI coverage gate blocks omissions even with zero license findings. JSON, SARIF and MCP expose structured evidence. The release check exercises the installed command on both platforms. |
| **Total** | **97/100** | **100/100** | All criteria in this evaluation rubric. |

## Release candidate

`npm run release:check` creates the archive and verifies its SHA-512 against both the pack output and the consumer lock. It runs the CLI installed from that archive and scans the production install. The tarball contains no bundled `node_modules` files. npm installs the two packages below with no additional transitive npm packages. The first pack inspection found that `@yarnpkg/lockfile@1.1.0` shipped a webpack bundle and omitted the LICENSE file. The release candidate now reads Yarn Classic inventory fields directly and drops that dependency.

| Package | Version | Installed license file |
| --- | --- | --- |
| `smol-toml` | `1.9.1` | `LICENSE` · BSD-3-Clause |
| `yaml` | `2.9.1` | `LICENSE` · ISC |

The score covers the cases in this rubric. Release checks track the tag, Windows and Linux on Node.js LTS 22, 24 and 26, and the installed artifact separately. [Release check and exception usage](CLI.md). [Compatibility contract](COMPATIBILITY.md).

## Replacement case

The tested operation is a best-match lookup with `process.extractOne`, `fuzz.ratio`, and a cutoff of 80. On Linux x86-64 with Python 3.12.16, the five cases produced the same results before and after migration. The installed `fuzzywuzzy@0.18.0` wheel carries GPLv2. The installed `thefuzz@0.22.1` wheel and its only required Python dependency, `RapidFuzz@3.14.7`, carry MIT. The scope is the tested lookup and Linux wheel. [Reproduction steps](examples/README.md#replace-a-fuzzy-string-lookup).
