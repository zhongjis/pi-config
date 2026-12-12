## Purpose

Provide the vendored session-recap extension.

## Ownership

- Owns recap lifecycle state, rendering, settings, model fallback, tests, and vendoring records.

## Local Contracts

- Model selection uses `recap.generate` through `tool_models.json`; `recap.model` is not supported.
- Preserve upstream provenance in README and Apache-2.0 LICENSE. Record local deltas in README.

## Work Guidance

- Keep content, settings, model resolution, and lifecycle responsibilities separate.

## Verification

- `pnpm exec vitest run --project unit extensions/recap extensions/lib/test/tool-models.test.ts`

## Child DOX Index

- None.
