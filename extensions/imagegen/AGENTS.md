## Purpose

Provide the complete vendored imagegen tool, `/img` workflows and local browser studio.

## Ownership

- Owns runtime source, local tests and upstream provenance.

## Local Contracts

- You MUST preserve upstream workflows and studio structure; limit studio changes to provider/model controls and their request/history wiring.
- NEVER replay a request or switch providers implicitly.
- Model visibility MUST NOT use session fallback, fuzzy resolution, credential refresh or network discovery.
- You MUST preserve [license evidence](UPSTREAM-LICENSE.md) and the pinned [README provenance](README.md#upstream).
- You MUST use `index.ts` as the sole extension discovery entrypoint.
- The studio token/Host/Origin browser boundary is not a sandbox against local same-user processes.
- You NEVER use live credentials or subscription requests in automated regression tests.

## Work Guidance

- On upstream sync, you MUST preserve every divergence in the [README Local Tweaks checklist](README.md#local-tweaks).
- You SHOULD preserve upstream style; restrict patches to provider/model support, runtime compatibility and studio access checks.
- You MUST isolate tests in a temporary agent directory and restore mocks.

## Verification

- `pnpm exec vitest run --project unit extensions/imagegen/index.test.ts`
- `pnpm exec tsc --noEmit --target ES2023 --module NodeNext --moduleResolution NodeNext --strict --skipLibCheck --types node extensions/imagegen/index.ts extensions/imagegen/index.test.ts`
- `biome check extensions/imagegen/index.ts extensions/imagegen/index.test.ts` (repository formatter is disabled).

## Child DOX Index

- None.
