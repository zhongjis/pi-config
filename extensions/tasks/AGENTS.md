## Purpose

Maintain persistent task tracking, dependencies, and task supervision state.

## Ownership

- Owns the `Task` tool, task store, widget, continuation state, and task RPC handlers.
- Planning producers and handoff callers retain their own orchestration responsibilities.

## Local Contracts

- Batch creation MUST remain all-or-nothing on malformed input.
- Persistence MUST retain advisory locking and atomic replacement.
- Schema-v1 migration MUST occur on first write under lock, preserving pre-v2 snapshots.
- Automatic follow-ups MUST respect child, user/mode, worker/process waits and clean settlement; asynchronous decisions MUST recheck live state.
- Nudges NEVER mutate tasks.
- Nudge prompts MUST bound task summaries and require dependency order plus verification before completion.

## Work Guidance

- [README](README.md) owns tool semantics and storage; [config](src/tasks-config.ts) and [RPC handlers](src/bridge/rpc-handlers.ts) own settings and RPC names.
- You MUST preserve [upstream provenance and adaptations](README.md#upstream) and [LICENSE](LICENSE).
- Store changes SHOULD use existing DAG and corruption regressions.

## Verification

- From repository root: `pnpm exec vitest run --project unit extensions/tasks/test`.

## Child DOX Index

- None; this document owns the entire subtree, including migrations and regressions.
