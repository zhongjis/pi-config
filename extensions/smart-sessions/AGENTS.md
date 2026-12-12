## Purpose

Maintain LLM-generated session summaries and herdr-app pane names.

## Ownership

- Owns session summaries, terminal-host title integration, and tests.

## Local Contracts

- [Host titles](herdr.ts) MUST NOT add startup renames, extra model calls, title persistence, or shared-tab renames.

## Work Guidance

## Verification

- `pnpm exec vitest run --project unit extensions/smart-sessions/test`

## Child DOX Index

- None.
