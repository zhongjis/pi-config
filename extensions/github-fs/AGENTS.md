## Purpose

Expose GitHub issues, PRs, diffs, and repository contents as read-only file views.

## Ownership

- Owns URI parsing, host/account resolution, fetching, rendering, and cached read interception.
- The `gh` CLI owns authenticated GitHub transport; mutations remain outside virtual paths.

## Local Contracts

- Bump the render version in [cache.ts](cache.ts) whenever rendered output changes.
- Account selection MUST use per-spawn credentials; NEVER switch global auth or log tokens.
- Cache directories/files MUST retain owner-only permissions.

## Work Guidance

- [README](README.md) owns URI grammar, host precedence, auth probing, and cache lifetimes.
- Search and mutations SHOULD use `gh`, not new virtual-path operations.

## Verification

- From repository root: `pnpm exec vitest run --project unit extensions/github-fs/test`.

## Child DOX Index

- None; this document owns the entire subtree.
