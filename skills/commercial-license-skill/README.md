# Commercial License Skill

Review dependency and asset licenses against the conditions of a commercial product. Get a dated evidence table, obligations and unknowns, plus version-specific replacement options when evidence supports them.

## Use it

Ask your agent to load this skill, then make the relevant project or artifacts accessible through that agent:

```text
Audit these dependencies and bundled fonts for a proprietary desktop release.
Accept MIT and Apache-2.0; keep our application source private.
Use the supplied manifest, lockfile, LICENSE/NOTICE files and asset inventory.
Show exact evidence, coverage gaps, obligations and replacement options.
Do not change dependencies yet.
```

No account, API key, shell or package installation is required for supplied-artifact review. Fresh upstream verification needs browsing. Optional local scanning needs the separate commercial-license-skill CLI 0.4.0 and Node.js 18.17+; neither is installed by loading this package. Do not assume features in this checkout exist in an older published CLI.

## Included

- [SKILL.md](SKILL.md): workflow, evidence rules, capability boundaries and output requirements.
- [Worked examples](examples/license-review.md): three synthetic requests with bounded expected findings.
- [License matrix](references/license-matrix.md), [SPDX guidance](references/spdx-ids.md) and [review checklist](references/license-review-checklist.md).
- [Report template](references/report-template.md) and [host guidance](references/framework-install-paths.md).
- [Apache-2.0 license](LICENSE).

On Agensi, the agent receives instructions and loads supporting text files on demand through MCP. This does not grant access to your workstation. Findings are limited to accessible evidence; the package does not certify compliance or replace review of disputed legal questions.

Source and optional CLI: [Aminoragit/commercial-license-skill](https://github.com/Aminoragit/commercial-license-skill). The package's Apache-2.0 license does not change any third-party component's terms. The examples illustrate expected behavior, not recorded tests in multiple hosted agents.
