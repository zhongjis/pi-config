# modes

Per-model-family prompt variants for mode agents.

Prompt construction:
- Default family uses `default.md` frontmatter + body.
- GPT family uses `gpt.md` as a body-only replacement when present; it retains `default.md` frontmatter and must be self-contained. A mode without a `gpt.md` inherits the `default.md` body for GPT runs.
- Gemini family uses `gemini.md` as a body-only corrective overlay on the `default.md` body. A mode without a `gemini.md` uses the `default.md` body for Gemini runs.
- [`prompt-variants.ts`](../extensions/lib/prompt-variants.ts) owns variant loading and selection, shared with [directory-form agents](../agents/AGENTS.md).
- A body MAY contain `{{agentRoster}}`; the [modes runtime](../extensions/modes/README.md#mode-frontmatter) expands it to the mode-permitted agent roster and the `subagent` tool then omits its type list. Placement follows each variant's own body.
- Mode-owned skills live under `modes/<mode>/skills/*/SKILL.md`. Runtime discovers only the active mode's existing skill directory; full content loads on demand.

The active modes are the directories here that contain a `default.md`; which of `gpt.md` and `gemini.md` each mode ships is visible in its directory.

Prompt audits must review the final injected prompt, not only source files, and preserve locked family anchors plus the final injected session audit requirement. See `../docs/specs/mode-prompt-audit-checklist.md`.

Install: `bash install.sh` symlinks this directory to `~/.pi/agent/modes/`.
