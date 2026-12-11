# 1.x compatibility contract

The 1.x compatibility contract starts with stable version `1.0.0`. The release matrix covers Windows and Linux on Node.js LTS 22, 24 and 26. The package engine minimum remains Node.js 18.17 for existing environments. Older Node lines fall outside the release matrix. [Node.js release schedule](https://nodejs.org/en/about/previous-releases).

## CLI

The package and primary binary are `commercial-license-skill`. `leechshield` remains a binary alias. The supported commands are `scan [path]`, `recommend <package>`, `install`, `uninstall`, `doctor`, `mcp` and `help`. The options documented in the [CLI reference](CLI.md) and the two binary names are compatible across 1.x. Relative scan paths start at the working directory. Relative SBOM and exception evidence paths start at the scan root.

| Exit code | Meaning |
|---|---|
| `0` | Command completed without a configured gate failure. |
| `1` | Invalid input, bad options or an execution error. |
| `2` | A scan hit `--fail-on`, `--fail-on-coverage`, or both. The scan still prints its report and writes `--output` when requested. |

`--fail-on` continues to evaluate license findings. `--fail-on-coverage` independently evaluates `coverage.gaps`. Use both for CI. Parse JSON or SARIF for automation. Human output may change wording and layout.

## MCP over stdio

The server reads and writes one JSON-RPC 2.0 message per line. The tested MCP handshake is `2025-06-18`. Stable methods include `initialize`, `notifications/initialized`, `ping`, `tools/list` and `tools/call`. Notifications have no response. The working directory is allowed for scanning by default. Pass `--allow-root` for additional canonical scan roots.

| Tool | Stable arguments |
|---|---|
| `scan_project_licenses` | Optional strings `path`, `sbom`, `exceptionEvidence`, optional booleans `includeDev`, `noSnippets`, optional string array `allowedLicenses`. |
| `recommend_permissive_alternatives` | Required string `packageName`, optional string `query`, optional boolean `online`, optional integer `size` (1–30), optional string array `allowedLicenses`. |

Read the result as JSON in `result.content[0].text`. A scan returns the same report structure as CLI `scan --format json`. Recommendation results include `packageName`, `curated`, `discovered` and `onlineError`. Invalid arguments use JSON-RPC error `-32602`. Scan processing failures may instead return `result.isError: true` with a text message. An MCP client can enforce its own coverage threshold through `coverage.gaps`.

## Machine-readable reports

- JSON retains `schemaVersion: "1.0"` across compatible additions. Read `summary`, `policy`, `coverage` and `dependencies`. Reported dependencies expose `ecosystem`, `name`, `version`, `license`, `licenseDeclarations`, `source`, `scope`, `assessment`, `usageEvidence` and `recommendations`. Qualifying variants may also include a root-relative `artifact` selector. Use `assessment.level` for policy gates. Findings, counts and artifact selectors can change as inventory accuracy improves.
- `coverage.complete` remains `false` for bounded triage. `coverage.warnings` includes scope caveats and detected gaps. `coverage.gaps[]` contains string `code`, `source` and `message`. Clients should accept additional codes. `coverage.excluded[]` records exclusions separately.
- Recommendation items expose `licenseReleasedAt` (license text publication date, `YYYY-MM-DD` or `YYYY-MM`), `latestUpdatedAt` (latest package release date, `YYYY-MM-DD`), `stars` (nonnegative integer), and `githubUrl` (public repository URL). Unknown fields are `null` in JSON and `-` in the human table. Registry and GitHub metadata can change between online runs.
- SARIF uses version `2.1.0`. License findings use `license-<level>` rule IDs and report relative artifact URIs when available. Recommendations are in `results[].properties.recommendations`. Coverage warnings are in `invocations[].toolExecutionNotifications`. Known gaps carry `descriptor.id` and `properties.source`. `executionSuccessful` describes completion of the scan, including when a configured CLI gate returns exit 2.

Consumers should tolerate extra fields and use structured fields for decisions. Report order, prose, catalog contents and timestamps can change.
