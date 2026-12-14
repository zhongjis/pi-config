# Agent Orchestration

High-level map of how the **Kua Fu** mode gets work done by delegating to
**subagents**. This is an overview — it links to the authoritative detail rather
than restating it.

Where the details live:

| Topic | Source of truth |
|-------|-----------------|
| Workflow lifecycles and how-to | [`docs/guides/orchistration.md`](orchistration.md) |
| Delegation authorization internals | [`docs/specs/mode-scoped-subagent-delegation.md`](../specs/mode-scoped-subagent-delegation.md) |
| Mode switching, restrictions | [`docs/specs/modes.md`](../specs/modes.md) · [`extensions/modes/README.md`](../../extensions/modes/README.md) |
| `subagent` tool API (spawn / resume / supervise) | [`extensions/subagents/README.md`](../../extensions/subagents/README.md) |
| Frontmatter fields (`delegation`, `prompt_mode`, …) | [`docs/guides/agent-frontmatter.md`](agent-frontmatter.md) |

---

## Mode at a glance

| Mode | Alias | Orchestration role |
|------|-------|--------------------|
| **Kua Fu 夸父** | `build` | Default build orchestrator. Intent-gates the request, routes bounded work to specialists, verifies. Uses `xuannv` for tactical planning and the [`deep-plan`](../../agent-graphs/README.md#deep-plan) agent graph for big or complicated features. |

Details of the mode's lifecycle, restrictions, and gates are in
[`orchistration.md`](orchistration.md) and
[`modes.md`](../specs/modes.md).

---

## Subagent roster (delegation targets)

Orchestrators route to these specialists. Subagents do not delegate further, except that agents marked "research only" may run the read-only research Subagents `chengfeng` and `wenchang` through `delegate_research` ([delegation](agent-frontmatter.md#delegation-fields)).

| Agent | Role | Writes code? | Can delegate? |
|-------|------|:---:|:---:|
| `chengfeng` | Codebase recon / tracing | no | no |
| `wenchang` | External docs / web research | no | no |
| `cangjie` | Standalone human-facing documentation / technical prose | no | no |
| `taishang` | Architecture + debugging consult, plan-compliance; Kua Fu finish-gate Standards reviewer | no | research only |
| `direnjie` | Gap analysis (assumptions, guardrails, scope); Kua Fu finish-gate Spec reviewer | no | research only |
| `yanluo` | High-accuracy finalized-plan review | no | research only |
| `xuannv` | Tactical planning advisor (returns plan text) | no | research only |
| `guangguang` | Quick, deterministic, naturally single-file implementation | yes | no |
| [`jintong`](../../agents/jintong/default.md) | Default general non-UI worker: investigates, implements, and verifies scoped work | yes | no |
| [`juling`](../../agents/juling/default.md) | Complex non-UI worker: implements and verifies coupled changes and difficult correctness/debugging problems | yes | no |
| [`yunu`](../../agents/yunu/default.md) | Frontend/web design, implementation, and bounded rendered self-checks; orchestrator owns integrated browser QA and acceptance | yes | no |
| `huayan` | Screenshot-grounded visual review and optional UI-source critique; Yunu fixes, orchestrator owns browser QA and acceptance | no | no |

Roles and tool posture are defined in the [agent definitions](../../agents/AGENTS.md); see
[agent-frontmatter.md](agent-frontmatter.md).

---

## Delegation matrix

Each mode's `delegation` frontmatter defines
which subagents it may delegate to: [`kuafu`](../../modes/kuafu/default.md).

Delegation is **mode-scoped and fail-closed**: `delegation` rules fold left to
right into the permitted set, and any target outside the resolved set is denied at every
spawn ingress (a denial reports the permitted targets). Full model:
[mode-scoped-subagent-delegation.md](../specs/mode-scoped-subagent-delegation.md).

---

## Verification

Every mode owns verification: the delegating mode reads changed files and runs
diagnostics/tests/build itself — a subagent's self-report is never sufficient.
The orchestrator owns final acceptance in every mode. Kua Fu and ultrawork add a
finish gate, the [gate-review](../../modes/kuafu/skills/gate-review/SKILL.md) skill
([ADR 0006](../adr/0006-kuafu-finish-gate-uses-two-isolated-review-axes.md)):
`direnjie` reviews the change against the agreed spec and `taishang` against
documented standards, in parallel.
