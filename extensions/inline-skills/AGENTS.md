## Purpose

Provide vendored `$skill:` and `$graph:` prompt tokens for inline skill loading and explicit saved-graph selection.

## Ownership

- Owns token autocomplete, skill injection (prompt input including extension-sent input, and `ask` tool results, matched only by tool name and result text), session-bound graph authorization (user input only), tests, and vendoring records.
- [index.ts](index.ts) owns the hook inventory; [README](README.md) owns upstream provenance.
- Saved-graph resolution belongs to [subagents](../subagents/AGENTS.md).

## Local Contracts


## Work Guidance

## Verification

- From repository root: `pnpm exec vitest run --project unit extensions/inline-skills`.

## Child DOX Index

- None; this document owns the entire subtree.
