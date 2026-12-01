# icm

Gives Pi the automatic memory lifecycle that [rtk-ai/icm](https://github.com/rtk-ai/icm) provides to other agents through hooks, using the shared ICM store and HTTP daemon.

## What It Does

- **Session start:** runs `icm --no-embeddings hook start` once per session and adds the wake-up pack as the `icm` system-prompt section on every turn of that session.
- **Each user prompt:** runs `icm --no-embeddings hook prompt` with the prompt and adds the recalled context as a hidden `icm-recall` message for that turn.
- **Before compaction:** captures the assistant text being compacted as a safety net. Raw `tool_result` scraping is intentionally disabled — agents store curated facts and memoirs on demand through the `icm` MCP server (`icm serve --compact --http-proxy`).
- **Session shutdown:** waits for the session-start wake-up, config probe, and any pending native compaction extraction and its sequential writes. Existing hook, extraction, and per-write deadlines apply; queue draining remains detached. See the lifecycle handlers in [index.ts](index.ts).

Compaction extraction runs in one of two ways:

- **Pi as provider:** used when `icm config` reports `[extraction] enabled = true` and `[extraction.summarizer] provider = auto`. icm has no Pi provider, and from Pi, `auto` would fall back to the `claude` CLI. Instead, Pi's own model extracts the facts through the `icm.extract` tool key (role `memory.extract`, see [tool-model-defaults.ts](../lib/tool-model-defaults.ts)). The extension uses icm's extraction prompt and stores each fact sequentially. [Native storage routing](daemon.ts) uses the local daemon only when its descriptor and the CLI's resolved database identify the same canonical file; otherwise it selects CLI storage before making any HTTP request. It never touches icm's shared queue. The captured text is sent to the resolved model provider unredacted.
- **icm's queue:** used for any other config. The extension queues the text with `icm extract --enqueue` and drains detached with `icm extract-pending`.

The extension is a no-op when `icm` is not on `PATH`. Turn-path calls are bounded by a short timeout; an `icm` failure or timeout only drops that injection or capture.

Failures are written as `panda:debug` session entries and console debug lines when `PANDA_DEBUG=icm` (or `*`) is set; see [lib/logger.ts](../lib/logger.ts).

Daemon writes use stateless MCP with the CLI's configured default importance. HTTP status, JSON-RPC and MCP errors all drop that fact with a sanitized debug diagnostic; later facts still run. A failed or timed-out daemon write is never retried or replayed through the CLI because it may already have committed.

## Configuration

The `icm.extract` model may be overridden in `tool_models.json`. icm reads its own config and `ICM_DB`; storing and recalling memories on demand happens through the `icm` MCP server (or `icm-mcp` / `icm` CLI fallback).

Automatic native storage reads the Nix-published `$XDG_CONFIG_HOME/icm/daemon.json` (default `~/.config/icm/daemon.json`) once per session alongside the CLI config probe. The [descriptor validator](daemon.ts) requires a loopback HTTP URL and an absolute, existing database path. Missing or invalid descriptors, unresolved database paths, and database mismatches select CLI storage.
