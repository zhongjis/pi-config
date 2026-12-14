# Mode Prompt Parity Spec

Status: shipped

Purpose: record accepted Oh My OpenAgent (omo) synchronization baselines and local behavioral invariants. This is a behavior-parity guide, not an exact-copy mandate.

## Upstream Baseline

- Accepted omo release baseline: `v4.19.0`.
- Upstream repo: `https://github.com/code-yeongyu/oh-my-openagent`.

Required upstream paths (verified at commit `f7ec55526b2a3603665c5c0308b031a4f14900b0`):

- `packages/omo-opencode/src/agents/sisyphus-agent-factory.ts`

## Agent Mappings

Accepted agent adaptations use [upstream source at `9eaaedfb24e421c29561767b143ec1ce9ae08570`](https://github.com/code-yeongyu/oh-my-openagent/tree/9eaaedfb24e421c29561767b143ec1ce9ae08570/packages/omo-opencode/src). The mode baseline above is separate.

| Local definition | Upstream role or category | GPT source |
| --- | --- | --- |
| [Chengfeng](../../agents/chengfeng/default.md) | Explore | Shared `agents/explore.ts` prompt |
| [Wenchang](../../agents/wenchang/default.md) | Librarian | Shared `agents/librarian.ts` prompt |
| [Taishang](../../agents/taishang/default.md) | Oracle | `ORACLE_GPT_5_5_PROMPT` in `agents/oracle.ts` |
| [Direnjie](../../agents/direnjie/default.md) | Metis | Shared `agents/metis.ts` prompt |
| [Yanluo](../../agents/yanluo/default.md) | Momus | `agents/momus-gpt-5-6.ts` |
| [Guangguang](../../agents/guangguang/default.md) | Quick | Junior GPT execution guidance with quick-task boundaries |
| [Jintong](../../agents/jintong/default.md) | Unspecified-low | Junior GPT execution guidance with general-worker boundaries |
| [Juling](../../agents/juling/default.md) | Unspecified-high | Junior GPT execution guidance with coupled-correctness boundaries |
| [Yunu](../../agents/yunu/default.md) | Visual-engineering | Junior GPT execution guidance with local design and rendered-check contracts |
| [Cangjie](../../agents/cangjie/default.md) | Writing | Writing traits in `tools/delegate-task/kimi-categories.ts` |
| [Huayan](../../agents/huayan/default.md) | Artistry | Artistry traits in `tools/delegate-task/google-categories.ts`, constrained to read-only visual review |
| [Xuannv](../../agents/xuannv/default.md) | Local tactical planning | Local-only GPT authoring |

Junior GPT execution guidance lives in `agents/sisyphus-junior/gpt-5-5.ts`. Shared source prompts and category traits are not upstream GPT-specific variants. Each local `gpt.md` preserves its role's authority, tool access, evidence standards, and output contracts; source mappings do not grant upstream permissions. Deep-low, deep-high, and ultrabrain have no dedicated local adaptations.

Model chains live in each agent's frontmatter.

## Local Construction Semantics

- `default.md`: default body. Frontmatter + body parsed. Default/unknown family uses this body unchanged.
- `gpt.md`: body-only replacement. If present and non-empty, it replaces the `default.md` body while retaining parsed frontmatter config from `default.md`. A mode without a `gpt.md` uses the `default.md` body for GPT-family runs.
- `gemini.md`: body-only overlay. If present and non-empty, it is injected into the `default.md` body before `<critical>`, else after `</role>`, else appended.
- Hook behavior: resolved model family is applied before prompt injection. The active mode body becomes the `modes` system-prompt section, so switching modes replaces it.

## File Matrix

Kuafu maps to Sisyphus. [`modes/README.md`](../../modes/README.md) owns which variant files each mode has.

## Upstream-to-Local Map

### Kuafu <- Sisyphus

Evidence:

- `sisyphus-agent-factory.ts` selects full Sisyphus prompt families by model: Kimi, GPT, Claude/Fable/Opus, GLM, fallback.
- `sisyphus/default.ts` defines senior-engineer orchestrator identity, intent gate, task/todo tracking, delegation, exploration, verification, failure recovery, and concise communication.
- `sisyphus/gpt-5-5.ts` is a complete GPT-native orchestration prompt, not a reminder fragment.
- `sisyphus/gemini.ts` is corrective Gemini guidance for tool use, delegation, intent gate, and verification.
- `sisyphus/claude-opus-5.ts` gates delegation by domain and size, yet keeps explore agents reachable through Phase 0 key triggers (`explore.ts`, `librarian.ts` `keyTrigger`) and the explore use/avoid lists in `dynamic-agent-core-sections.ts` (verified at commit `5275771d`). Kua Fu's [default](../../modes/kuafu/default.md#tool-use-policy) and [GPT](../../modes/kuafu/gpt.md#exploration-rules) own local exploration and nonduplication policy.
- `dynamic-agent-core-sections.ts` `buildNonClaudePlannerSection` makes every non-Claude Sisyphus consult the Plan Agent (OpenCode `plan`, demoted with Prometheus's model) before multi-step work; Claude variants plan inline. Kua Fu's [GPT tactical consultation](../../modes/kuafu/gpt.md#specialists-and-implementation-workers) instead depends on unresolved execution choices and preserves its separate complex self-execution planning and approval workflow.

Local invariants:

- Kuafu remains Pi build mode: senior engineer/orchestrator with bounded direct implementation under its family routing policy.
- Every family must include intent gate, explicit implementation authorization gate, scope discipline, delegation policy, continuation/supervision, and verification gates.
- GPT replacement must be self-contained; it cannot depend on missing `default.md` body text.
- Gemini overlay must reinforce tool use, delegation, read-before-claim, and verify-before-completion without replacing the full prompt.
- Preserve Pi tool/agent mapping: `chengfeng`, `wenchang`, `taishang`, `jintong`, `yunu`, `guangguang`, pi `Task*`, `subagent`, CodeGraph, LSP, read/rg/fd, and guarded built-in `bash` for protected read-only agents.

## Non-Goals

- No model families beyond local default/GPT/Gemini.
- No model-chain, provider, auth, or registry changes.
- No wholesale upstream prompt clone.
- No exact-copy claim. Target final injected behavior parity where applicable, with Pi-native tools and constraints.
- Audit-only proposals remain unapplied until separately approved.
