## Purpose

Own the harness's consolidated session UI and built-in write presentation.

## Ownership

- Owns startup header, shared footer, prompt URL widget, session/exit commands, and over-limit compaction guard.
- Goal, LSP, and subagents supply status/accounting through existing bridge contracts.

## Local Contracts

- Footer bridge symbols MUST remain compatible.

## Work Guidance

- [README](README.md) owns footer symbols and command behavior; [src/](src/) owns lifecycle hooks.
- Startup header configuration SHOULD avoid duplicate default resource listings.

## Verification

- From repository root: `pnpm exec vitest run --project unit extensions/qol/test`.

## Child DOX Index

- None; this document owns the entire subtree.
