# Orchestration Guide

Kua Fu handles all work in the current session. It classifies the current request, delegates bounded work, and verifies the result. For big or complicated features, it plans first with the `deep-plan` agent graph.

This guide is task-oriented. Runtime behavior and prompt contracts remain authoritative; see [Further reading](#further-reading). For the agent roster and delegation matrix, use [Agent Orchestration](agent-orchestration.md).

## Choose a workflow

| Path | When it fits |
|---|---|
| **Build** | The requested implementation is concrete enough to begin, or you want an investigation, explanation, or assessment before deciding |
| **Deep plan** | A big or complicated feature Kua Fu executes itself: several independent components, or cross-module or architecture-level change |

Both paths stay in the current session. For multi-packet build work, Kua Fu may consult `xuannv` for a tactical plan and continue in the same session; the trigger differs by model family ([gpt.md](../../modes/kuafu/gpt.md), [default.md](../../modes/kuafu/default.md)).

## Decision and lifecycle

```mermaid
flowchart TD
    U[Current user request] --> K[Kua Fu intent gate]
    K --> C{Request type}
    C -->|Explain, investigate, assess| R[Research or answer; no implementation]
    C -->|Authorized implementation| B[Create tasks, delegate, supervise, verify]
    C -->|Large or unclear build| X[Consult Xuannv, then create tasks]
    X --> B

    C -->|Big or complicated feature| G[Ground request; user approves planning brief]
    G --> DP[Run deep-plan graph]
    DP --> P[Present plan; user approves in chat]
    P --> E[Execute todos as Task waves]
    E --> GR[Final wave through gate-review]
```

The workflow combines protocol requirements with runtime-enforced mechanics:

| Layer | What it controls |
|---|---|
| **Prompt/protocol** | Kua Fu's routing and supervision; brief and plan approval; Task waves and verification order |
| **Runtime** | Mode-scoped delegation authorization and agent-graph delegation preflight; `deep-plan` node order and output schemas |

The runtime does not independently prove that a prompt-level review or verification step occurred. The runtime and mode prompts are authoritative where this guide differs.

## Build with Kua Fu

Kua Fu is the default workflow and remains in the current session.

Every Kua Fu body shares one authorization gate ([`default.md`](../../modes/kuafu/default.md); GPT-family runs use [`gpt.md`](../../modes/kuafu/gpt.md), which restates it). Authorization lasts the session: a change request, approval of Kua Fu's previous proposal, or resuming named earlier work (`continue`) authorizes that work without asking again, and approval lands last on deploys, external writes, merges, and destructive commands. Questions or doubts about in-progress work, explanation, investigation, comparison, or review requests, and explicit pause or review-before-proceeding requests do not authorize edits; running workers continue unless you say stop. Canceled, superseded, or completed tasks do not revive authority.

1. **Classify the active task and current message.** Kua Fu states its intent line, with a binding `Done when` outcome, once at the start of every reply to a user message. A direct implementation or fix request can begin work once scope and verification are clear.
2. **Gather only needed context.** Kua Fu fires Chengfeng in the background when relevant locations across 2+ modules are unknown and Wenchang when an external library or source comes up. It uses direct tools for known files and single searches, and never repeats a search it delegated ([explore rules](../../modes/kuafu/default.md#tool-use-policy)).
3. **Plan at the right scale.** Non-trivial work becomes pi-tasks. Kua Fu asks Xuannv for a tactical plan when its model-family prompt calls for one, and converts the plan into tasks. Big or complicated features take the [deep-plan path](#plan-big-features-with-deep-plan).
4. **Do it or delegate it.** Kua Fu does trivial and moderate single-domain work itself and delegates complex, specialist, or UI work, one deliverable per worker. Independent packets run in parallel; dependent work remains sequential.
5. **Supervise continuity.** Kua Fu collects background results when notified, steers drifting work, and resumes salvageable sessions instead of duplicating them.
6. **Verify personally.** Kua Fu reads changed files, reviews the applicable diff, runs one integration check and real-surface QA for the combined change, and runs the [gate-review](../../modes/kuafu/skills/gate-review/SKILL.md) finish gate when it applies.

## Plan big features with deep-plan

For a big or complicated feature that Kua Fu executes itself, Kua Fu plans with the [`deep-plan`](../../agent-graphs/README.md#deep-plan) agent graph before any implementation:

1. **Approve the planning brief.** Kua Fu grounds the request, settles only owner decisions with you, and asks you to approve the brief. Brief approval starts planning; implementation waits for plan approval.
2. **Kua Fu runs the graph.** `deep-plan` gathers context, drafts the plan with Xuannv, runs one Di Renjie gap analysis, and refines the plan. When Kua Fu marks review as required, Yan Luo and Taishang review the plan in parallel, once. The graph never edits files and never contacts you.
3. **Approve the plan.** Kua Fu repairs review blockers itself, presents the plan, and waits for your go-ahead in chat.
4. **Kua Fu executes and verifies.** Kua Fu executes the plan's todos as Task items, running independent waves in parallel. The final wave runs through the [gate-review](../../modes/kuafu/skills/gate-review/SKILL.md) finish gate: Di Renjie reviews the change against the spec and Taishang against documented standards.

## Troubleshooting

| Symptom | What to do |
|---|---|
| Kua Fu presented a plan, but implementation did not start | Approve the plan in chat. Kua Fu waits for your go-ahead before executing a `deep-plan` plan. |
| Kua Fu is analyzing instead of editing | Make the current message request the implementation or fix with a concrete scope, approve Kua Fu's proposal, or say `continue` to resume earlier work; standalone explanation, investigation, comparison, review, or an explicit pause/review-before-proceeding request does not authorize edits. |

## Further reading

- [Agent Orchestration](agent-orchestration.md) — agent roster and delegation matrix
- [Modes Extension](../specs/modes.md) — shipped mode switching, restrictions, and state
- [Mode-scoped Subagent Delegation](../specs/mode-scoped-subagent-delegation.md) — delegation authorization contract
- [Agent frontmatter](agent-frontmatter.md) — mode and agent configuration fields
- [Subagents extension](../../extensions/subagents/README.md) — `subagent` execution and supervision tools
