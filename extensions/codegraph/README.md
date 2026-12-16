# codegraph

Vendored CodeGraph Pi extension. Registers native `codegraph_*` tools that proxy requests to a per-project CodeGraph MCP subprocess for symbol search, callers/callees, impact, exploration, node details, status, and indexed file trees.

## Provenance

This extension is based on a vendored copy of `@vndv/pi-codegraph`, combined with QoL, limit, and timeout fixes from other Pi CodeGraph adapters and locally authored changes. It does not track a single upstream. The underlying engine is the `@colbymchenry/codegraph` CLI, which every adapter (including this one) proxies via `codegraph serve --mcp`.

**Base vendor — `@vndv/pi-codegraph@0.1.8`**

- **Source:** https://github.com/vndv/pi-codegraph
- **gitHead:** `c5fbafdf89b987b5f868cbad521fc852af82db61`
- **License:** MIT; copied in `LICENSE`
- **npm tarball:** `vndv-pi-codegraph-0.1.8.tgz`
- **shasum:** `cc61254ed346c2728fa054d49935d8c63dca7878`
- **integrity:** `sha512-viJnU4zxpPSPzvn4YCaAK7K73zTpHyg71MbpCfIBF+7kUPZ6JrrHQE1w1yRRjcfQ3BaA4/bAny2WVpSBxcCxFg==`

**Additional fixes (from peer adapters or locally authored):**

- Per-request JSON-RPC timeout + subprocess kill (`CODEGRAPH_TIMEOUT_MS`) and one retry after a `tools/call` timeout — adapted from `gripebomb/pi-codegraph-extension`.
- Actionable spawn / uninitialized-index error guidance — adapted from `gripebomb/pi-codegraph-extension`.
- Monorepo `.codegraph` ancestor discovery (`findCodeGraphRoot`) — adapted from `viniraioli/pi-codegraph`.
- Same-project call serialization queue, `ctx.cwd` default project path, directory entrypoint, and lint-compliance — locally authored.
- Guidance injected as the `codegraph` system-prompt section instead of appended to the system prompt — locally authored.

`AGENTS.md` holds the per-change table (what / why / origin) and is the source of truth for divergences.

## Entry Points

- `codegraph_*` tools — search, callers/callees, impact, explore, node, status, and files. All accept optional `projectPath`; without it they use the active Pi `ctx.cwd`. Tool schemas and the `before_agent_start` guidance hook are registered in [`index.ts`](index.ts).
- When the active project has a valid `.codegraph/` marker, on-demand CodeGraph guidance is added as the `codegraph` system-prompt section each turn.

## Configuration / Requirements

- `codegraph` CLI must be available on `PATH`; no new repo dependency is added.
- A valid `.codegraph/` project marker opts a project into guidance and marker-gated auto-init. Valid markers are an empty `.codegraph/`, `.codegraph/.gitignore`, or `.codegraph/codegraph.db`; unrelated/global `.codegraph/` data is ignored. No marker means no startup guidance and no automatic init.
- Non-status tools short-circuit without spawning when no valid marker exists. Marker projects first query via `codegraph serve --mcp --path <project>`; if uninitialized, the extension runs `codegraph init <project-root>` once, then retries the original query. Ready projects skip init.
- `codegraph_status` is inspect-only: no-marker projects do not spawn `codegraph`; cold marker projects return cold-enabled text; ready marker projects query status. It never runs init.
- Queries that need CodeGraph reuse one internal subprocess (`codegraph serve --mcp --path <project>`) per project, initialized once. It closes after 5 minutes without a call (override with the `CODEGRAPH_SESSION_IDLE_MS` env var), on `session_shutdown`, before auto-init, and on any timeout, abort, or transport failure; the next call starts a fresh one. A tool `isError` result keeps it open. No-marker disabled responses do not spawn. This is not a root MCP server and adds no `settings.json` MCP config.
- Same-project tool calls are serialized inside this extension to avoid CodeGraph MCP proxy races under parallel agent tool use; different `projectPath` values may still run concurrently.
- Project paths resolve to the nearest valid `.codegraph/` project marker at or above the requested directory, bounded by the containing git/worktree root when one exists. Launching pi inside a subdirectory of an indexed repo still works without accidentally using a parent home/global `.codegraph/`.
- Each JSON-RPC request to the subprocess times out after 30s (override with the `CODEGRAPH_TIMEOUT_MS` env var); on timeout the subprocess is killed so a hung `codegraph` cannot block the agent or the same-project queue. If `tools/call` times out, the extension waits 250–750ms and retries once inside that same queue; initialize timeouts/failures, spawn errors, tool `isError` results other than marker-root uninitialized, aborts, invalid paths, and no-marker uninitialized projects are not retried.
- When the `codegraph` CLI is missing from `PATH` or manual recovery is needed, tools return actionable guidance: run `codegraph init <project-root>` and then `codegraph status`.
