<!-- dox-source: agent0ai/dox@main sha256:e1123d740736d6792efc4d11afa5a6a0f34610131ee7714ccf592f007b9bc3ea -->
# DOX framework

- DOX is highly performant AGENTS.md hierarchy installed here
- Agent must follow DOX instructions across any edits

## Core Contract

- AGENTS.md files are binding work contracts for their subtrees
- Work products, source materials, instructions, records, assets, and durable docs must stay understandable from the nearest applicable AGENTS.md plus every parent AGENTS.md above it
- Encode before documenting: turn a rule a check can enforce into a test, type or lint whose error names the fix, then delete the prose it replaces
- AGENTS.md keeps only judgment calls, operational, security and policy guardrails, and pointers to owning files and checks

## Read Before Editing

1. Read the root AGENTS.md
2. Identify every file or folder you expect to touch
3. Walk from the repository root to each target path
4. Read every AGENTS.md found along each route
5. If a parent AGENTS.md lists a child AGENTS.md whose scope contains the path, read that child and continue from there
6. Use the nearest AGENTS.md as the local contract and parent docs for repo-wide rules
7. If docs conflict, the closer doc controls local work details, but no child doc may weaken DOX

Do not rely on memory. Re-read the applicable DOX chain in the current session before editing.

## Update After Editing

Every meaningful change requires a DOX pass before the task is done.

Update the closest owning AGENTS.md when a change affects any of the following and no check enforces it:

- purpose, scope, ownership, or responsibilities
- durable structure, contracts, workflows, or operating rules
- required inputs, outputs, permissions, constraints, side effects, or artifacts
- user preferences about behavior, communication, process, organization, or quality
- AGENTS.md creation, deletion, move, rename, or index contents

Update parent docs when parent-level structure, ownership, workflow, or child index changes. Update child docs when parent changes alter local rules. Remove stale or contradictory text immediately. Small edits that do not change behavior or contracts may leave docs unchanged, but the DOX pass still must happen.

## Hierarchy

- Root AGENTS.md is the DOX rail: project-wide instructions, global preferences, durable workflow rules, and the top-level Child DOX Index
- Child AGENTS.md files own domain-specific instructions and their own Child DOX Index
- Each parent explains what its direct children cover and what stays owned by the parent
- The closer a doc is to the work, the more specific and practical it must be

## Child Doc Shape

- Create a child AGENTS.md when a folder becomes a durable boundary with its own purpose, rules, responsibilities, workflow, materials, or quality standards
- Work Guidance must reflect the current standards of the project or user instructions; if there are no specific standards or instructions yet, leave it empty
- Verification must reflect an existing check; if no verification framework exists yet, leave it empty and update it when one exists

Default section order:
- Purpose
- Ownership
- Local Contracts
- Work Guidance
- Verification
- Child DOX Index

## Style

- Keep docs concise, current, and operational
- Document stable contracts, not diary entries
- Do not restate code, types, scripts, tests, or files that another doc or skill owns
- Put broad rules in parent docs and concrete details in child docs
- Prefer direct bullets with explicit names
- Do not duplicate rules across many files unless each scope needs a local version
- Delete stale notes instead of explaining history
- Trim obvious statements, repeated rules, misplaced detail, and warnings for risks that no longer exist

## Closeout

1. Re-check changed paths against the DOX chain
2. Update nearest owning docs and any affected parents or children
3. Refresh every affected Child DOX Index; [test/dox.test.ts](test/dox.test.ts) checks index entries and relative links
4. Remove stale or contradictory text
5. Run existing verification when relevant
6. Report any docs intentionally left unchanged and why

## User Preferences

When the user requests a durable behavior change, record it here or in the relevant child AGENTS.md

- Keep Panda Harness personal in scope; it is not a shared framework or CI-heavy template.
- Use `direnv` as the default development-shell loader; the flake remains the environment source of truth.
- Prefer behavior-preserving extension changes and small, localized refactors.
- Keep the `pnpm-workspace.yaml` catalog's `@earendil-works/*` packages at the Nix runtime pi version (`pi --version`, sourced from `~/personal/nix-config`) and `typebox` at the version `@earendil-works/pi-coding-agent` pins; bump them together when Nix updates pi.
- Keep global subagent defaults in root [subagents.json](subagents.json).
- Use [GLOSSARY-MAP.md](GLOSSARY-MAP.md) for terminology — the root [GLOSSARY.md](GLOSSARY.md) plus the [subagents context](extensions/subagents/GLOSSARY.md) — and [README.md](README.md) for repository entrypoints.
- When changing `modes/`, `agents/`, `extensions/`, or `agent-graphs/`, apply [docs/manifesto.md](docs/manifesto.md), the harness philosophy.
- NEVER put upstream attribution (source projects, or their agent names used as lineage) in LLM-visible content. [test/llm-visible-attribution.test.ts](test/llm-visible-attribution.test.ts) scans prompt, skill, and graph files; apply the same rule by hand to tool descriptions, prompt guidelines, and injected messages in code. Record provenance only in `AGENTS.md`, `README.md`, `docs/`, and code comments.

## Documentation Rules

- Docs MUST describe current state only: no dates, commit narratives, "previously" or "no longer" prose, migration notes, before/after stories, or implementation records. ADRs and `CHANGELOG.md` files are exempt.
- Code is the source of truth. Docs MUST link to owning code instead of copying tools, parameters, commands, hooks, events, config keys, defaults, model chains, type definitions, or file maps.
- You MUST delete specs, guides, and ideas that are shipped, superseded, or abandoned and no longer describe current or proposed behavior; git keeps history.
- When authoring docs, you MUST follow [docs/README.md](docs/README.md) for buckets, statuses, ADR lifecycle, and authority.

## Child DOX Index

- [.agents/AGENTS.md](.agents/AGENTS.md) — repository-owned maintenance skills and references.
- [agents/AGENTS.md](agents/AGENTS.md) — Subagent definitions and delegation contracts.
- [agent-graphs/AGENTS.md](agent-graphs/AGENTS.md) — the repo-committed reusable agent-graph portfolio, installed globally via `install.sh`.
- [docs/AGENTS.md](docs/AGENTS.md) — human-facing specifications, decisions, guides, diagrams, and reference material.
- [extensions/AGENTS.md](extensions/AGENTS.md) — extension implementation, shared integration contracts, and local extension indexes.
- [modes/AGENTS.md](modes/AGENTS.md) — Mode Agent prompts, model-family variants, and mode-owned skills.
- [scripts/AGENTS.md](scripts/AGENTS.md) — repository maintenance and validation helpers.
- [test/AGENTS.md](test/AGENTS.md) — shared test harness, stubs, fixtures, and real-runtime integration tests.
- [themes/AGENTS.md](themes/AGENTS.md) — local Pi theme assets.

Root owns files outside these subtrees, including installation, environment and package manifests, root documentation, and `.pi/` configuration and local artifacts.
