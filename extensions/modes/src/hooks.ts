import { createToolCeilingTool } from "../../lib/active-tools.js";
import { registerRuntimeModelFallback } from "../../lib/runtime-model-fallback.js";
import { assertFastSupported } from "../../lib/fast.js";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CustomEditor } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey } from "@earendil-works/pi-tui";
import { dropDeniedMcpServers, listedMcpNamespaces, MCP_SERVERS_SECTION } from "../../lib/mcp-servers-section.js";
import { isTui } from "../../lib/mode.js";
import { findLatestModeStateEntry, isModeStateEntry } from "../../lib/mode-state-entry.js";
import {
	hasGuardCapability,
	registerGuardScopeProvider,
	SMART_TOOL_GUARDS_BASH_GUARD_CAPABILITY,
} from "../../lib/guard-registration.js";
import { MODES, MODE_ALIASES, MODE_TOOL_CEILING_NAME } from "./constants.js";
import { expandAgentRoster } from "./agent-roster.js";
import { getModeSkillPaths } from "./mode-skills.js";
import type { ModeStateManager } from "./mode-state.js";
import type { Mode, ModeState } from "./types.js";


// ─── Subagent detection ────────────────────────────────────────────────────

function isSubagentSession(ctx: ExtensionContext): boolean {
	const sessionManager: { getSessionFile?: unknown } | undefined = ctx.sessionManager;
	if (!sessionManager || typeof sessionManager.getSessionFile !== "function") return false;
	const sessionFile = sessionManager.getSessionFile();
	return typeof sessionFile === "string" && sessionFile.includes("subagent-sessions");
}
// ─── Session start sub-steps ─────────────────────────────────────────────────

function setupModeEditor(ctx: ExtensionContext, state: ModeStateManager): void {
	if (!isTui(ctx)) return;

	ctx.ui.setEditorComponent((tui, theme, keybindings) => {
		const BaseEditor = CustomEditor as unknown as new (...args: unknown[]) => {
			handleInput(data: string): void;
			getText(): string;
			onSubmit?: (text: string) => void | Promise<void>;
		};
		class ModeEditor extends BaseEditor {
			handleInput(data: string): void {
				if (matchesKey(data, Key.ctrlShift("m"))) {
					void this.onSubmit?.(`/mode:${state.nextMode()}`);
					return;
				}

				if (matchesKey(data, Key.tab) && !this.getText().trim()) {
					void this.onSubmit?.(`/mode:${state.nextMode()}`);
					return;
				}
				super.handleInput(data);
			}
		}
		return new ModeEditor(tui, theme, keybindings) as any;
	});
}

// ponytail: Pi does not expose the CLI model choice to extensions, so argv is the only signal.
function hasCliModelFlag(): boolean {
	return process.argv.slice(2).some((arg) => arg === "--model" || arg.startsWith("--model="));
}

function resolveInitialMode(pi: ExtensionAPI, state: ModeStateManager, ctx: ExtensionContext): void {
	const flagValue = pi.getFlag("mode");
	if (typeof flagValue === "string" && flagValue && flagValue !== "kuafu") {
		const resolved = MODE_ALIASES[flagValue] ?? (MODES.includes(flagValue as Mode) ? (flagValue as Mode) : null);
		if (resolved) {
			state.currentMode = resolved;
		}
	}

	if (!flagValue || flagValue === "kuafu") {
		// Full-history filter: skips holes, throws on any nullish entry or non-array result.
		const modeEntry = findLatestModeStateEntry(ctx.sessionManager.getEntries().filter(isModeStateEntry)) as { data?: ModeState } | undefined;

		if (modeEntry && !MODES.some((mode) => mode === modeEntry.data?.mode)) {
			state.currentMode = "kuafu";
			state.modelOverride = undefined;
			state.thinkingOverride = undefined;
			state.clearAwaitingUserAction();
		} else if (modeEntry?.data) {
			state.currentMode = modeEntry.data.mode;
			state.awaitingUserAction = modeEntry.data.awaitingUserAction;
			state.modelOverride = modeEntry.data.modelOverride;
			state.thinkingOverride = modeEntry.data.thinkingOverride;
		}
	}
}

// ─── Hook registration ───────────────────────────────────────────────────────

export function registerModeGuardScope(pi: ExtensionAPI, state: ModeStateManager): void {
	for (const mode of MODES) {
		registerGuardScopeProvider(pi, `modes:${mode}`, () => {
			if (state.currentMode !== mode) return "abstain";
			const profile = state.loadConfig(mode).smartGuard;
			return profile === undefined ? "abstain" : {
				decision: "guard",
				reason: `Mode ${mode} requires read-only Bash.`,
				profile,
			};
		});
	}
}

export function registerModeHooks(pi: ExtensionAPI, state: ModeStateManager): void {
	const hasToolCeiling = () => pi.getAllTools().some((tool) => tool.name === MODE_TOOL_CEILING_NAME);
	let cliPin: { model: string; thinking: ReturnType<ExtensionAPI["getThinkingLevel"]> } | undefined;

	pi.on("tool_call", async (event, ctx) => {
		// Pi and owning extensions decide what is active (registration, defaultTools,
		// loaders, tool_search); codemode scripts call tools that are never declared.
		// Hold every call, top-level and nested, to the mode's rules. Subagents scope
		// their own calls from frontmatter.
		if (!isSubagentSession(ctx) && !(await state.isToolCallAllowed(ctx, event.toolName))) {
			return { block: true, reason: `Mode ${state.currentMode}: tool "${event.toolName}" is not available.` };
		}

		if (event.toolName === "bash" && state.loadConfig(state.currentMode).smartGuard !== undefined &&
			!hasGuardCapability(pi, SMART_TOOL_GUARDS_BASH_GUARD_CAPABILITY)) {
			return {
				block: true,
				reason: `Mode ${state.currentMode}: built-in bash blocked because smart guard capability is not registered.`,
			};
		}
	});

	pi.on("resources_discover", async () => {
		return { skillPaths: getModeSkillPaths(state.currentMode) };
	});

	pi.on("before_agent_start", async (event, ctx) => {
		if (isSubagentSession(ctx)) return; // subagents have their own model config
		// First pass: load default config to get model spec from frontmatter
		const baseConfig = state.loadConfig(state.currentMode);

		// Apply the model and refresh the tool loadout before the first request.
		await state.applyModelFromConfig(baseConfig, ctx);
		await state.applyToolAccess(ctx);

		// Second pass: reload with resolved family (picks up gpt.md body or gemini.md overlays)
		const config = state.loadConfig(state.currentMode, state.resolvedFamily);

		if (config.body) {
			event.systemPromptOptions.sections.modes = expandAgentRoster(config.body, ctx, event.systemPromptOptions);
		}

		// Pi lists every configured MCP server; drop the ones this mode denies entirely.
		const { sections } = event.systemPromptOptions;
		const listed = sections[MCP_SERVERS_SECTION];
		if (listed !== undefined) dropDeniedMcpServers(sections, state.deniedMcpNamespaces(listedMcpNamespaces(listed)));
	});

	// Another extension may replace the active set mid-run; keep the ceiling active,
	// since it is what hides ungranted declarations.
	pi.on("turn_end", async (_event, ctx) => {
		if (isSubagentSession(ctx) || !hasToolCeiling()) return;
		const active = pi.getActiveTools();
		if (!active.includes(MODE_TOOL_CEILING_NAME)) pi.setActiveTools([...active, MODE_TOOL_CEILING_NAME]);
	});

	pi.on("model_select", async (event, ctx) => {
		if (event.source === "restore") {
			const config = state.loadConfig(state.currentMode);
			await state.applyModelFromConfig(config, ctx);
			return;
		}
		if (state.applyingModelConfig) return;
		const spec = `${event.model.provider}/${event.model.id}`;
		if (spec === state.modelOverride) return;
		state.modelOverride = spec;
		state.persistState();
	});

	pi.on("thinking_level_select", async (event) => {
		if (state.applyingModelConfig) return;
		if (event.level === state.appliedThinkingLevel) return;
		state.thinkingOverride = event.level;
		state.persistState();
	});

	pi.on("session_start", async (_event, ctx) => {
		if (isSubagentSession(ctx)) {
			// Subagents self-configure from their own agent frontmatter.
			// Skip mode model/tool overrides but keep editor and session state.
			setupModeEditor(ctx, state);
			resolveInitialMode(pi, state, ctx);
			state.persistState();
			return;
		}

		setupModeEditor(ctx, state);
		resolveInitialMode(pi, state, ctx);

		// An explicit `--model` pins the session model and thinking level, beating mode
		// models, saved overrides, and runtime fallback, for every session in this process.
		if (ctx.model && hasCliModelFlag()) {
			cliPin ??= { model: `${ctx.model.provider}/${ctx.model.id}`, thinking: pi.getThinkingLevel() };
			state.modelOverride = cliPin.model;
			state.thinkingOverride = cliPin.thinking;
		}

		if (!hasToolCeiling()) pi.registerTool(createToolCeilingTool(MODE_TOOL_CEILING_NAME, () => state.allowedToolNames()));
		await state.applyMode(ctx);
		state.persistState();
	});

	registerRuntimeModelFallback(pi, {
		chain: (ctx) => isSubagentSession(ctx) ? undefined : state.modelOverride ?? state.loadConfig(state.currentMode).model,
		validate: (candidate, ctx) => { if (candidate.fast) assertFastSupported(candidate.model, ctx.modelRegistry.isUsingOAuth(candidate.model)); },
		apply: (candidate, ctx) => state.applyRuntimeModel(candidate, ctx),
	});
}
