# CLI reference

This reference describes `commercial-license-skill@1.0.0-rc.2`. For a direct checkout invocation, run `npm ci --ignore-scripts` before using `node /path/to/checkout/bin/commercial-license-skill.mjs`. Check `--version` and `--help` before relying on options in older releases. [CLI, MCP and report compatibility](COMPATIBILITY.md).

## Commands

| Command | Purpose |
|---|---|
| `scan [path]` | Local dependency inventory and license triage |
| `recommend <package>` | Filter catalog leads and optionally search npm |
| `install` / `uninstall` | Copy/remove the skill in selected host directories |
| `doctor --json` | Show adapter and detection information |
| `mcp --allow-root <path>` | Expose the scanner and recommender as stdio tools |

`leechshield` remains a binary alias. [MCP configuration and tool arguments](MCP_SETUP.ko.md).

## Scan options

| Option | Purpose |
|---|---|
| `--allowed-licenses MIT,Apache-2.0` | Explicit accepted license identifiers |
| `--include-dev` | Include development dependencies |
| `--format human\|json\|sarif` | Choose output format |
| `--sbom file` | Include a CycloneDX JSON inventory. Relative paths start at the scan root. |
| `--exception-evidence file` | Attach local exception texts to exact declarations and check their SHA-256 digests. |
| `--output file` | Write the report to a file |
| `--fail-on review\|high\|critical` | Exit 2 when a finding meets the threshold |
| `--fail-on-coverage` | Exit 2 when the scan detects an inventory gap |
| `--ignore name1,name2` | Exclude named dependencies; does not establish permission |
| `--no-snippets` | Redact source snippets |
| `--max-snippet-length 240` | Limit snippet text length |

Exit `0` indicates completion without a configured gate failure. Exit `1` indicates invalid input or an execution error. Exit `2` indicates a policy or coverage gate failure. Use `--fail-on review` to block unknown licenses and higher-priority findings, and `--fail-on-coverage` to block detected inventory omissions independently.

## Saved project conditions

Place `commercial-license-skill.config.json` in the scanned project's root:

```json
{
  "allowedLicenses": ["MIT", "Apache-2.0", "BSD-3-Clause"],
  "includeDev": true,
  "noSnippets": true,
  "ignorePackages": []
}
```

Explicit CLI values override config values. A complete `OR` branch may satisfy the allowlist; all `AND` terms must satisfy it. Exceptions and conflicts remain subject to review. License choice does not replace the analysis of source disclosure, notices, deployment and paid entitlements.

## User-defined exceptions

The scanner retains the case of `LicenseRef-...` and `AdditionRef-...` identifiers, including the `DocumentRef-...:` prefix. A custom reference or a `WITH` clause requires review of the original text. To attach evidence, copy the component's `ecosystem`, `name`, `version`, and `artifact` from JSON output. Omit `artifact` when the component has none. Copy `source` and `expression` from the matching `licenseDeclarations` entry's `source` and `license` fields.

```json
[
  {
    "ecosystem": "npm",
    "name": "widget",
    "version": "1.2.3",
    "source": "package-lock.json",
    "expression": "GPL-3.0-only WITH DocumentRef-Terms:AdditionRef-Linking",
    "textFile": "legal/widget-linking.txt",
    "sha256": "0000000000000000000000000000000000000000000000000000000000000000"
  }
]
```

Replace the example digest with the expected SHA-256 from the reviewed copy of the terms. Both the manifest and the text must be inside the scan root. Each file has a 1 MiB limit.

```bash
commercial-license-skill scan . --exception-evidence legal/exceptions.json --format json --no-snippets --fail-on review
```

MCP's `scan_project_licenses` accepts the same path in `exceptionEvidence`. JSON records `matched`, `digest-mismatch`, `missing-text`, or `empty-text` for the supplied evidence. Human and SARIF findings include the status for dependencies requiring review. Unmatched evidence is a coverage warning. Reports include paths and digests without attaching the text. A matching digest shows which text was supplied. Confirm its origin, the rightsholder's authority, the covered version and files, and the planned use before adopting that grant. The evidence does not lower severity or change allowlist results.

## Reports and CI

```bash
commercial-license-skill scan . --format sarif --output reports/licenses.sarif --include-dev --no-snippets --fail-on review --fail-on-coverage
```

JSON includes `policy`, `coverage`, `licenseDeclarations`, `assessment`, `usageEvidence` and `recommendations`. `allow` describes recognized permissive metadata; `review` covers unresolved or file/library copyleft; `high` covers copyleft review or an explicit allowlist mismatch; `critical` prioritizes service/network, non-commercial and custom restrictions. None of these levels establishes legal clearance.

The scanner reads root pnpm v6, v9, v12 and v13 locks, Yarn Classic and YAML-based Yarn locks, and uv lock format v1 directly. pnpm uses importer and snapshot reachability for scope where it can resolve the edges. Yarn retains all locked packages. uv retains variants across environments, extras and dependency groups. Missing declarations stay at `review` until available evidence supports the locked artifact. The parsers do not load package-manager plugins or project scripts.

Poetry, arbitrary nested lockfiles, asset contents and final binaries still require separate inspection. Where development scopes cannot be inferred, the scan includes those entries even without `--include-dev`.

The scanner prefers `npm-shrinkwrap.json` when both npm lockfiles exist and checks their recorded local link targets. When the lock records source or integrity, the scanner compares the installed evidence before reusing the license. It reports differing or unconfirmed same-version artifacts separately using relative selectors. The comparison uses package manager metadata. Python `==` pins use local metadata for equivalent versions. Python ranges and direct references need separate resolution.

Use `--sbom path/to/release.cdx.json` with a user-supplied CycloneDX JSON inventory from the selected build. npm, PyPI, Cargo, and Go package URLs can match corresponding local records by identity and version. Missing versions and ambiguous license lists remain unresolved. A permissive declaration found only in the SBOM stays at `review` pending exact artifact verification.

The MCP `scan_project_licenses` tool accepts the same scan-root-relative path as its optional `sbom` string argument. The scanner checks the canonical paths of project manifests and supplied SBOMs. The installer resolves linked parent directories within the installation root and requires the destination itself to be a real directory.

SARIF records scan coverage warnings under `runs[].invocations[].toolExecutionNotifications`. Detected gaps also appear in JSON `coverage.gaps`, with a code and source. Examples include known unsupported root inventory, unsupported npm lock layouts, skipped Python requirements, unresolved pnpm references and a missing root inventory. A valid empty inventory can pass. The coverage gate evaluates detected gaps. Bounded scope caveats and intentional exclusions remain visible in the report.

## Verify the npm release candidate

From the repository root, run `npm run release:check`. It packs the checkout, verifies the tarball digest, installs that tarball with production dependencies and lifecycle scripts disabled, and runs the CLI through the npm-installed command. The report includes embedded dependency file counts, resolved versions, and SHA-256 hashes of installed LICENSE/NOTICE files. It checks the production dependency tree against the checkout lockfile. The command publishes nothing to npm.

## Candidate discovery

```bash
commercial-license-skill recommend imagemagick --allowed-licenses MIT --json
commercial-license-skill recommend imagemagick --online --query "image processing" --allowed-licenses MIT --json
```

Catalog leads are `unverified` and online npm candidates are `metadata-only`. `--online` sends the discovery query to npm and looks up public candidate identifiers on npm, PyPI and GitHub. The human table includes the license publication date, the latest package release date, the observed GitHub star count and repository URL. Offline reports include the available catalog data. Unavailable values appear as `-` in the table and `null` in JSON. Check versioned artifact terms, important transitive and native dependencies, maintenance and actual API coverage before recommending adoption.

Use short capability keywords for `--query`. Results with an explicit capability query must mention its terms in the package name, description, or keywords. The match is evidence for discovery only.

## Installation

Use `--project` or `--global`, select `--frameworks`, and add `--dry-run` to preview writes. Existing folders receive timestamped backups. Shared paths are copied once. A detected host is not proof that the skill has loaded. [Host paths and limitations](../skills/commercial-license-skill/references/framework-install-paths.md).
