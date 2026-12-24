# Background tasks

## Ownership

[Registration](src/extension.ts) owns shell job routing guidance. Preserve the terminal event and task identifiers consumed by Goal and Herdr.

## Work Guidance

Read [Local Tweaks](README.md#local-tweaks) before syncing upstream. Keep the [license](LICENSE) and source revision together with the vendored code.

## Verification

Run `node --experimental-transform-types --test extensions/background-tasks/tests/*.node.ts` from the repository root for detached process and recovery coverage.
