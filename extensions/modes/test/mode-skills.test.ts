import { existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { MODES } from "../src/constants.js";
import { registerModeHooks } from "../src/hooks.js";
import { ModeStateManager } from "../src/mode-state.js";
import type { Mode } from "../src/types.js";

function createMockPi() {
	const handlers = new Map<string, Array<(event: unknown, ctx: unknown) => unknown | Promise<unknown>>>();

	return {
		pi: {
			on(event: string, handler: (event: unknown, ctx: unknown) => unknown | Promise<unknown>) {
				const next = handlers.get(event) ?? [];
				next.push(handler);
				handlers.set(event, next);
			},
			getAllTools: () => [],
			getActiveTools: () => [],
			setActiveTools: vi.fn(),
			setModel: vi.fn(),
			appendEntry: vi.fn(),
			getFlag: vi.fn(() => undefined),
			sendUserMessage: vi.fn(),
			getThinkingLevel: vi.fn(() => "off"),
			setThinkingLevel: vi.fn(),
		},
		async fire(event: string, payload: unknown, ctx: unknown) {
			const results: unknown[] = [];
			for (const handler of handlers.get(event) ?? []) {
				results.push(await handler(payload, ctx));
			}
			return results;
		},
	};
}

function createContext(mode: string) {
	return {
		hasUI: false,
		ui: { setStatus: vi.fn(), setEditorComponent: vi.fn(), notify: vi.fn() },
		modelRegistry: { getAll: () => [], getAvailable: () => [] },
		sessionManager: {
			getSessionId: () => "session-1",
			getEntries: () => [
				{ type: "custom", customType: "agent-mode", data: { mode } },
			],
		},
	};
}

describe("mode skill discovery", () => {
	it("discovers only the active mode skill directory", async () => {
		const mock = createMockPi();
		const state = new ModeStateManager(mock.pi as never);
		registerModeHooks(mock.pi as never, state);
		for (const mode of MODES) {
			const skillsDir = fileURLToPath(new URL(`../../../modes/${mode}/skills`, import.meta.url));
			const expected = existsSync(skillsDir) && statSync(skillsDir).isDirectory() ? [skillsDir] : [];
			state.currentMode = mode;
			const [discover] = await mock.fire("resources_discover", {}, createContext(mode));

			expect(discover).toEqual({ skillPaths: expected });
		}
	});

	it.each(MODES)("returns only existing skill directories for active mode %s", async (mode: Mode) => {
		const mock = createMockPi();
		const state = new ModeStateManager(mock.pi as never);
		state.currentMode = mode;
		registerModeHooks(mock.pi as never, state);
		const skillsDir = fileURLToPath(new URL(`../../../modes/${mode}/skills`, import.meta.url));
		const hasSkills = existsSync(skillsDir) && statSync(skillsDir).isDirectory();

		const [discover] = await mock.fire("resources_discover", {}, createContext(mode));
		const skillPaths = (discover as { skillPaths: string[] }).skillPaths;

		expect(skillPaths).toHaveLength(hasSkills ? 1 : 0);
		expect(skillPaths.every((path) => statSync(path).isDirectory())).toBe(true);
	});

	it("does not eagerly inject skill content into context", async () => {
		const mock = createMockPi();
		const state = new ModeStateManager(mock.pi as never);
		registerModeHooks(mock.pi as never, state);
		const ctx = createContext("kuafu");

		expect(await mock.fire("context", { messages: [] }, ctx)).toEqual([]);
		await mock.fire("session_compact", {}, ctx);
		expect(await mock.fire("context", { messages: [{ role: "compactionSummary" }] }, ctx)).toEqual([]);
	});


});
