## Purpose

Expose native indexed-code tools backed by a per-project CodeGraph MCP subprocess.

## Ownership

- Owns tool schemas, project-root resolution, subprocess requests, and serialization.
- The external CodeGraph CLI owns indexing; this adapter adds no root MCP configuration.

## Local Contracts

- The per-project MCP subprocess MUST also close on auto-init and any thrown failure so the project daemon can idle out.
- [Injected guidance and tool descriptions](index.ts) present CodeGraph as an on-demand option for cross-file flow and impact, not the default for code search.

## Work Guidance

- [README provenance](README.md#provenance) records the base vendor and absorbed/local changes; this is not a single-upstream fork.
- You MUST preserve [LICENSE](LICENSE) and the recorded origins when syncing.
- [README](README.md) owns tool/configuration details; NEVER add engine dependencies to fix adapter documentation.

## Verification

- From repository root: `pnpm exec vitest run --project unit extensions/codegraph/test/index.test.ts`.

## Child DOX Index

- None; this document owns the entire subtree.
