## Purpose

Maintain LLM-generated session summaries and herdr-app pane names.

## Ownership

- Owns session summaries, terminal-host title integration, and tests.

## Local Contracts

- [smart-sessions](herdr.ts) MUST generate host titles separately within the existing summary call and preserve Pi summaries, without startup renames, additional model calls, or title persistence. Write `[w] <title>` only to the pane matching the exact HC terminal, and only when its live name is empty or starts with `[w] `; never overwrite person-set names or rename shared tabs. If herdr-app is unavailable, skip the host title without falling back to terminal labels.
- Summary model calls MUST NOT reuse the foreground chat session ID. Each request includes its own summary context.
- On `session_shutdown` for any reason except `reload`, re-read the pane name and clear it only if this process named it and it still starts with `[w] `.
- An `agent_end` inside the debounce window schedules one trailing summary at the window's end, so the final turn is always named; the next `agent_end` or `session_shutdown` cancels it.

## Work Guidance

## Verification

- `pnpm exec vitest run --project unit extensions/smart-sessions/test`

## Child DOX Index

- None.
