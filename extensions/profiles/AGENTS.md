## Purpose

Constrain model availability to the active provider profile.

## Ownership

- Owns registry filtering, profile activation, journal persistence, and local offline guards.
- Agent/mode frontmatter owns model fallback chains; profiles filters their available providers.

## Local Contracts

- Registry filtering MUST apply consistently to model menus and subagent resolution.

## Work Guidance

- [README](README.md) owns frontmatter compatibility; [index.ts](index.ts) owns provider lists and profile fields.
- Model assignments SHOULD stay in frontmatter, not duplicate profile-specific agent definitions.

## Verification

- From repository root: `pnpm exec vitest run --project unit extensions/profiles/profiles.test.ts`.

## Child DOX Index

- None; this document owns the entire subtree.
