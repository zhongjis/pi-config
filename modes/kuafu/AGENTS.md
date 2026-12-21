## Purpose

Kua Fu's build-orchestrator prompt family.

## Ownership

- This document owns `default.md`, `gpt.md`, `gemini.md`, the [gate-review](skills/gate-review/SKILL.md) skill, and family-local assets.

## Local Contracts

- Spoken intent is mandatory for every user message, exactly once at the start of the direct reply and before tools; tool results, agent completions, and progress within that reply do not repeat it. The line carries a binding `Done when` outcome whose checks come from the repository. The staged gate in [default](default.md) and [GPT](gpt.md) separates lookup triggers, requested-outcome classification, authorization, and blocking ambiguity; [Gemini](gemini.md) follows the same steps. GPT's [communication](gpt.md#working-with-the-user) has three voices: the intent line, a [Handoff](gpt.md#handoff) block anchored to `Done when` at Task phase, blocker, or plan changes and as the final message of a change, and plain answers, with brief progress notes between them only when something changes.
- Variants MUST share one session-scoped, approval-last authorization gate: a change request, approval of the previous proposal, or resuming named earlier work authorizes that work for the session; approval lands last on deploys, external writes, merges, and destructive commands; a question or doubt about in-progress work authorizes no new edits, while running workers continue; explicit human Stop/pause/cancel suspends work, and a `STOPPED BY THE USER` worker is NEVER auto-resumed.
- Prompts MUST NOT restate harness mechanics owned by extensions.
- Kua Fu variants MUST pass checks by fixing code, never by loosening assertions, and MUST defer test keep/move/delete decisions to the `programming` skill's present-contract rule rather than restating it.
- Variants using `{{agentRoster}}` MUST NOT restate agent descriptions; they carry only Kua Fu routing policy (thresholds, ownership, gate roles).
- GPT's [routing](gpt.md#do-it-yourself-or-delegate) defaults to self-execution after required specialist boundaries and delegates only side tracks, except discovery that meets its exploration rules, which is delegated to preserve orchestrator context; its [exploration](gpt.md#exploration-rules) and [tactical planning](gpt.md#specialists-and-implementation-workers) are conditional. Preserve specialist ownership and the separate complex self-execution planning and approval contract when tuning them. GPT guidance targets GPT-6.3 Astra ([MODEL-FAMILIES](../MODEL-FAMILIES.md#gpt-quirks)).
- Research-enabled handoffs follow the delegation-packet guidance in [default.md](default.md) and [gpt.md](gpt.md): distinguish supplied and assigned research from unresolved gaps while preserving recipient reasoning and personal-inspection duties. The [gate-review launch guidance](skills/gate-review/SKILL.md) applies the same boundary to both review axes.
- Verification and UI work sections in [default.md](default.md#verification-before-completion) and [gpt.md](gpt.md) (`# Done and verification`, `## UI work`) own fidelity checks, user-requested Huayan review, and parent integrated-QA/acceptance boundaries. Handoffs preserve the original request in the existing packet. UI handoffs distinguish user-pinned from open design decisions and leave design-skill routing to Yunu; mode prompts remain normally skill-aware without naming a particular design skill.
- Pre-review readiness and the finish gate live in [gate-review](skills/gate-review/SKILL.md) ([ADR 0006](../../docs/adr/0006-kuafu-finish-gate-uses-two-isolated-review-axes.md)): `direnjie` reviews Spec and `taishang` reviews Standards from [reviewer.md](skills/gate-review/reviewer.md); the orchestrator owns final acceptance.
- Follow the [parity rule](../MODEL-FAMILIES.md#parity-rule): author GPT instructions independently rather than translating `default.md`. Shared-contract changes apply across variants; model-specific execution and communication tuning need not be copied to other families. Gemini remains a corrective overlay.

## Verification

- Use the [shared mode checks](../AGENTS.md#verification) for family and runtime-sensitive changes.

## Child DOX Index

- None; this document owns the family assets.
