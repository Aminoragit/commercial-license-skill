# Host installation and capability boundaries

On Agensi, this package is delivered as text through MCP rather than installed as a local CLI or plugin. Read `SKILL.md` and fetch the linked supporting files from the provided file index on demand. Review artifacts accessible to the connected agent. A marketplace load does not copy this folder, install Node.js, expose workstation files or run a scan. The optional CLI must be separately available; without it, use supplied-artifact review. See [Agensi packaging](https://www.agensi.io/docs/packaging) and [agent loading](https://www.agensi.io/docs/how-agents-load-skills), checked 2026-10-29.

The installer copies the same skill folder. Shell, browsing and MCP access depend on the host. Verify that the host recognizes the skill after installation. The initial adapter paths were checked on 2026-10-29 and the Grok Build and Deep Code paths on 2026-12-10.

| Adapter | Project | Global |
|---|---|---|
| `claude-code` | `.claude/skills/commercial-license-skill` | `~/.claude/skills/commercial-license-skill` |
| `codex` | `.agents/skills/commercial-license-skill` | `~/.agents/skills/commercial-license-skill` |
| `antigravity` (agy CLI) | `.agents/skills/commercial-license-skill` | `~/.gemini/antigravity-cli/skills/commercial-license-skill` |
| `grok-build` | `.grok/skills/commercial-license-skill` for CLI and `.agents/skills/commercial-license-skill` for Agents Window | `~/.agents/skills/commercial-license-skill` |
| `deep-code` | `.deepcode/skills/commercial-license-skill` | `~/.deepcode/skills/commercial-license-skill` |
| `gemini-cli` | `.gemini/skills/commercial-license-skill` | `~/.gemini/skills/commercial-license-skill` |
| `openclaw` | `skills/commercial-license-skill` | `~/.openclaw/skills/commercial-license-skill` |
| `hermes` | Not provided by this adapter | `~/.hermes/skills/commercial-license-skill` |
| `copilot` | `.github/skills/commercial-license-skill` | `~/.copilot/skills/commercial-license-skill` |
| `universal` | `.agents/skills/commercial-license-skill` | `~/.agents/skills/commercial-license-skill` |

Shared destinations are copied once. `--dry-run` previews writes. Updating an existing folder creates a timestamped backup; a failed backup stops installation rather than deleting user edits. Installation does not delete the skill's own source folder.

Antigravity App/IDE uses `.agents/skills` per workspace and `~/.gemini/config/skills` globally; the `antigravity` adapter specifically targets **agy CLI** globally. Copy the folder to the App/IDE path manually if that is the intended surface. Gemini CLI also accepts `.agents/skills` aliases; avoid retaining conflicting copies in both paths.

Grok Build Cloud Agents use their own skill synchronization and deployment settings. For DeepSeek models reached through Codex or Claude Code, install the skill in the coding host's directory. The `deep-code` adapter specifically targets the separate `lessweb/deepcode-cli` client. [Grok Build skill locations](https://docs.grok.com/build/agents-window/skills) · [Deep Code skill locations](https://github.com/lessweb/deepcode-cli/blob/main/README-en.md) · [DeepSeek in Codex](https://api-docs.deepseek.com/quick_start/agent_integrations/codex/)

From the root of a trusted Git project, use `grok inspect --json` and check the skill's source path. Grok Build TUI loads installed project skills after applying the host's project trust decision. In Deep Code and agy, `/skills` lists the skills the current host discovered. [Grok Build settings and inspection](https://docs.grok.com/build/settings)

For ChatGPT, Claude or Gemini chat interfaces, use the host's documented skill/file import feature where available, or supply `SKILL.md`, the relevant references, manifests and license artifacts as context. A directory on your workstation is not automatically visible to a web chat. When shell/project access is absent, use instruction-only review and explicitly bound the findings to supplied files. Native installation, local stdio MCP and remote connectors differ by product, account and administrator configuration; do not promise one universal setup.

Primary sources: [Codex and ChatGPT skills](https://learn.chatgpt.com/docs/build-skills), [Claude Code skills](https://code.claude.com/docs/en/skills), [Gemini CLI skills](https://geminicli.com/docs/cli/skills/), [Antigravity skills](https://antigravity.google/docs/skills).
