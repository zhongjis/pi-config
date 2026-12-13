## Purpose

Shared test harness, smoke coverage, fixtures, stubs, and runtime integration tests.

## Ownership

- This document owns root tests, `fixtures/`, `stubs/`, and shared setup.
- The integration child owns real-runtime tests and their helpers.
- Extension-specific unit tests belong beside their extension, not here.
- [../vitest.config.ts](../vitest.config.ts) owns project selection and aliases.

## Local Contracts

- You MUST follow the [testing guide](../docs/guides/testing/README.md).
- Unit tests use local Pi stubs; integration tests use real packages.
- Repository testing infrastructure stays outside runtime installation.
- [Vitest](../vitest.config.ts) caches transformed modules on disk. Every run still executes each selected test in its isolated file worker.
- Smoke coverage checks loading and registration, not behavioral correctness.
- [setup-git-env.ts](setup-git-env.ts) MUST stay in every Vitest project's `setupFiles` so fixture git commands never touch the host repository.

## Work Guidance

- You MUST follow [unit conventions](../docs/guides/testing/unit-test.md) for shared unit coverage.
- You SHOULD keep smoke tests cheap and behavioral assertions focused.
- You MUST add stub capabilities to the appropriate existing module.

## Verification

- Before committing: `pnpm test` (all projects).
- Unit project: `pnpm test:extensions`.
- Real-runtime project: `pnpm test:integration`.

## Child DOX Index

- [integration/AGENTS.md](integration/AGENTS.md) — real Pi sessions, boundaries, and cleanup.
