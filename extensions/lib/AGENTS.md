## Purpose

Provide shared extension utilities and integration primitives.

## Ownership

- Owns the flat utility modules, barrel exports, and local tests.
- Callers retain extension-specific lifecycle and state ownership.

## Local Contracts

- `initLib(pi)` wires debug support idempotently across callers.
- The default discovery entrypoint MUST remain a no-op; consumers initialize explicitly.
- Utilities include clipboard I/O and logging; not all helpers are pure.
- Temporary RPC reply listeners MUST unsubscribe on settlement or timeout.
- [Runtime model fallback](runtime-model-fallback.ts) recovers transient/quota/rate-limit/access-denied failures after native retries; callers own chain and thinking/Fast policy. `RETRY_DELAYS_MS` sets the backoff budget; it also applies to the last or only candidate and counts native failures, while native `retry.maxRetries` policy stays unchanged. Same-model continuation omits failed assistant/tool pairs from model context while preserving transcript and completed tools; chain advancement uses hidden continuation without cycling authenticated identities. An abort during backoff suppresses continuation after the current wait finishes, not immediately.
- `fast.ts` owns stateless eligibility, transforms, and policy resolution: latest user preference from full session entries, otherwise current-branch mode defaults. Preserve [helper contracts](README.md#fast-request-helpers). Callers MUST validate explicit on before strict application.
- Fast allowlist changes require official provider evidence for exact public model IDs, matching regression tests, and updated [support documentation and sources](README.md#fast-request-helpers); no inferred aliases, wildcards, or internal models.
- `tool-output.ts` owns shared passive TUI helpers, including custom-message Box shells; callers retain content construction and delivery. Its width-safe components MUST NOT emit full SGR resets, so Pi's tool-row background survives.
- `active-tools.ts` owns the shared `extensions:`/`tools:`/`delegation:` access policy: rule parsing (`delegation:` parsing only, accepting `@all` or exact agent names), last-match-wins evaluation, groups, extension identity, and the ceiling tool. Mode and subagent loadout, blocking, nested guards, roster, and menu MUST use it.
- Hard gates MUST apply after rules: trusted `<inline:…>`/`<sdk:…>` sources always allowed; nested controls (including `agent_graph`, result retrieval, and graph-gate resolution) require the caller-computed `allowNesting` gate (true only when `delegation` rules resolve to a valid target), and `tools` rules NEVER override `allowNesting: false`; goal tools require Goal access; plan tools only where the plan gate grants them.
- `BUILTIN_TOOL_NAMES` is a copy of Pi's built-in tool list; update it when Pi adds a built-in tool.
- [pane-host.ts](pane-host.ts) detects the herdr-app host from its HC terminal. [herdr-app.mjs](herdr-app.mjs) resolves exact live terminal/pane associations for extensions and the plain-Node viewer, and reads pane names from the herdr-app document for ownership-aware naming. An unmatched or ambiguous HC terminal MUST NOT fall back to inherited host variables or focused context; callers retain lifecycle ownership.
- [mcp-servers-section.ts](mcp-servers-section.ts) owns dropping fully denied MCP servers from Pi's `mcp_servers` prompt section; modes and subagents MUST share it.
- [Prompt variants](prompt-variants.ts) owns shared directory reading and body selection; callers parse default-file frontmatter and retain lifecycle/state ownership.
- [mode.ts](mode.ts) owns the run-mode predicate `isTui` and `registerTuiCommand`/`registerTuiShortcut`, which register from a `tui` `session_start` and keep no module-level state. New terminal-only commands MUST use `registerTuiCommand` so RPC `get_commands` never lists them; new terminal-only shortcuts MUST use `registerTuiShortcut` so headless runs never register them. The helpers rely on Pi awaiting `session_start` before building slash autocomplete and binding shortcuts; on each Pi bump, re-run interactive QA (autocomplete, shortcut, `/reload`, `/new`).
- [mode-state-entry.ts](mode-state-entry.ts) owns persisted `agent-mode` entry matching (`isModeStateEntry`) and selection (`findLatestModeStateEntry`): newest match, unvalidated, visiting newest first and stopping at the match. Optional `accept` runs on each visited value before matching; a nullish value it does not reject throws. Mode-state readers MUST use it instead of scanning entries; callers keep validation and fallback.
- RPC-mode contract (for example T3 Code): every command `get_commands` lists and every tool MUST work through RPC-visible surfaces (tool results, blocking `select`/`confirm`/`input`/`editor` dialogs, in-turn `notify`) or be terminal-only. Outside `isTui`, extensions MUST NOT call `ui.custom()` or component factories, spend model calls on output only the terminal shows (widgets, status, footer, header, custom messages), or replace the session (`newSession`, `switchSession`, `fork`), which RPC clients cannot follow. Terminal decoration MAY no-op silently. Gate on run mode only; do not detect specific clients.

## Work Guidance

- You SHOULD reuse [existing modules](README.md#modules) before adding utilities.
- Shared public utilities MUST be re-exported through [index.ts](index.ts).
- You MUST keep extension-specific state outside this shared library.

## Verification

- From repository root: `pnpm exec vitest run --project unit extensions/lib/test`.

## Child DOX Index

- None; this document owns the entire subtree.
