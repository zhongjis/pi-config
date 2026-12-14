## Purpose

Transfer focused context into a new session.

## Ownership

- Owns summary generation, handoff documents, and session creation.
- Modes owns mode selection.

## Local Contracts

- File briefs MUST preserve evidence, authorization limits, and secret redaction.

## Work Guidance

- [README](README.md) owns command grammar and summary-model configuration.
- Shared callers SHOULD reuse [runtime utilities](runtime.ts), not duplicate transfer logic.

## Verification

- From repository root: `pnpm exec vitest run --project unit extensions/handoff/test`.

## Child DOX Index

- None; this document owns the entire subtree.
