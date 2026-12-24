# background-tasks

Run shell jobs outside the current turn, inspect their logs, and receive completion notifications.

## Upstream

- **Source:** [jlsalvador/pi-simple-background-tasks](https://github.com/jlsalvador/pi-simple-background-tasks/tree/34b807ea55a336a42f5e8e9e32cbf3093f09b9a6)
- **Version:** v0.6.0
- **License:** [ISC](LICENSE)
- **Adapted:** See [Local Tweaks](#local-tweaks).

## Usage

Start a job with `/bg` and inspect it with `/jobs`. [Registration](src/extension.ts) defines the commands, tools and notification behavior. [Configuration](src/core/config.ts) reads `pi-background-tasks.json` from the agent extensions directory and the project's `.pi/` directory.

## Local Tweaks

- [Tool guidance](src/extension.ts) chooses foreground or background execution by dependency, not duration.
- [Shell guidance](src/core/shell-policy.ts) uses Pi's named prompt section without replacing the system prompt.
- [The entrypoint](index.ts) uses the harness workspace dependencies. Node suites use `.node.ts` to stay separate from Vitest. The [spawner](tests/test-utils.ts) uses Node directly and resolves its fixture relative to the module. Tests use the registry's snapshot and cleanup contracts.
