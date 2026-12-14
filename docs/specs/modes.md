# Modes Extension

Status: shipped

The modes extension implements agent persona switching. Its only mode is **Kua Fu 夸父** (build). It manages mode-specific tool restrictions, system prompt injection, and model selection.

For the practical build lifecycle, see [orchistration.md](../guides/orchistration.md).

---

## Modes

| Mode | Alias | Purpose |
|------|-------|---------|
| `kuafu` | `build` | Default. General-purpose coding and implementation. |

---

## Mode Switching

Six ways to switch modes:

| Method | Example | Notes |
|--------|---------|-------|
| **`/mode` command** | `/mode kuafu` | Interactive selector when called with no arguments. Accepts mode names or aliases. |
| **`/mode:<name>` shortcut** | `/mode:build do the thing` | Switches mode, then delivers any trailing text as a follow-up message. Works with names (`kuafu`) and aliases (`build`). |
| **Keyboard shortcut** | `Ctrl+Shift+M` | Cycles through the registered modes in order; with only `kuafu` registered, the cycle stays on `kuafu`. |
| **Tab in empty editor** | Press `Tab` with no text | Same cycle behavior as Ctrl+Shift+M. |
| **Bare word input** | Type `kuafu` or `build` | Transformed into `/mode:kuafu` before submission. Recognized words: all mode names and aliases. |
| **CLI `--mode` flag** | `pi --mode build` | Sets the initial mode at startup. Overrides session-restored mode. |

---

## Model Override

The `/mode-model` command provides a session-scoped model override that takes precedence over the mode's frontmatter `model` chain:

| Command | Behavior |
|---------|----------|
| `/mode-model` | Displays current mode, active override (if any), configured fallback chain, and active model. |
| `/mode-model <spec>` | Sets override to `<spec>`. Validates against the model registry before applying. Example: `/mode-model anthropic/claude-sonnet-4:high`. |
| `/mode-model --reset` | Clears the override and re-applies the mode's configured `model` chain. |

The override is persisted in the session JSONL as `modelOverride` and survives `/reload`. It does **not** modify the mode's frontmatter. When switching modes, the override persists across the switch — use `--reset` to revert.

---

## Mode Configuration

Each mode reads its prompt and settings from `~/.pi/agent/modes/<mode>/default.md` (repo source `modes/<mode>/default.md`). The file uses YAML frontmatter for configuration and a markdown body for the system prompt injection. Model-family variants (`gpt.md`, `gemini.md`) live beside it and reuse the `default.md` frontmatter.

### Frontmatter Fields

[`agent-frontmatter.ts`](../../extensions/lib/agent-frontmatter.ts) defines the frontmatter fields and how they are parsed. The [agent frontmatter guide](../guides/agent-frontmatter.md) explains how to author them. Mode-specific rules:

- `prompt_mode` has no effect on modes; see [Prompt Injection](#prompt-injection). Modes always run with project AGENTS.md present.
- `tools` is the mode's permission ceiling, not activation: Pi and owning extensions decide what's active; unpermitted tools are hidden from the model by `mode_tool_ceiling`, and every unpermitted call is blocked, top-level and nested. A mode file without `tools` permits no tools, and so does a missing or invalid mode file (whose errors are notified). `extensions` is an error in a mode file.
- `delegation` is a signed rule list of permitted agent types; nested subagent controls are permitted only when `tools` grants them and the rules resolve to at least one available agent; otherwise the user is warned once ([delegation](../guides/agent-frontmatter.md#delegation-fields)).
- `model` is a model chain; the first available match wins ([model selection](model-selection-and-fallback.md)).

### Prompt Injection

On every top-level prompt, the active mode's body, with model-family overlays applied, becomes the `modes` system-prompt section (`<modes>…</modes>`), following the [extension prompt-section contract](../../extensions/AGENTS.md). Switching modes replaces that section. Pi records the change as a transcript delta instead of rewriting the prompt head. Subagent sessions get no mode section.

---

## Mode Restrictions

### Bash Restrictions

A mode whose frontmatter sets `smart_guard` runs built-in `bash` under that guard profile. The modes extension registers one scope provider per mode; each requests `smart-tool-guards` guarding only while its mode is active and sets `smart_guard`, and abstains otherwise. Positive `smart-tool-guards:bash` capability registration is required, so missing or failed guard loading blocks that mode's `bash` before execution.

For guarded calls, malformed input and deterministic danger block first, exact trimmed `pwd` allows without model use, and all other commands defer to `smart-tool-guards.classifier`. Missing selection/model/auth, timeout or cancellation, provider errors, and malformed verdicts fail closed.

The guard preserves native command, cwd, timeout, and execution behavior after approval. It is an authorization guard, not a shell sandbox or security boundary.

### Delegation Restrictions

Mode frontmatter delegation rules are persisted in versioned `agent-mode` policy state. The subagent runtime consumes that policy for direct `subagent` and RPC authorization; the modes hook does not guard `subagent` calls.

---

## State Tracking

The extension tracks mode state in memory via `ModeStateManager` and persists it to the session JSONL via `appendEntry("agent-mode", ...)`. `ModeState` in [`types.ts`](../../extensions/modes/src/types.ts) defines the tracked fields.

---

## Session Persistence

Mode state survives pi restarts through session JSONL entries.

### Session JSONL Entries

`appendEntry("agent-mode", state)` writes the persisted `ModeState` object to the session file. On `session_start`, the extension restores the latest `agent-mode` entry, including the mode, waiting state, and `modelOverride`. An entry whose mode is not registered restores as clean `kuafu` and discards its model override and waiting state.

### CLI Flag Override

The `--mode` flag takes precedence over session-restored mode. If a flag is provided and is not the default `kuafu`, the session-restored mode is ignored.

### Model Restoration


On session start, the mode's model is applied via `applyModelFromConfig`. If pi then restores the session's saved model (for example, when resuming a session), the `model_select` hook detects `source === "restore"` and re-applies the mode's model — ensuring the mode's configured chain (or active override) takes precedence over the session's last-used model.

---

## Source

The implementation lives in [`extensions/modes/src/`](../../extensions/modes/src/).
