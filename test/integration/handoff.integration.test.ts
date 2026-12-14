import { MODES } from "../../extensions/modes/src/constants.js";
import { describe, it, expect, afterEach } from "vitest";
import {
	createTestSession,
	when,
	calls,
	says,
	type TestSession,
} from "./helpers/faux-session.js";
import * as path from "node:path";

const PROJECT_ROOT = path.resolve(__dirname, "../..");
const EXTENSION = path.resolve(PROJECT_ROOT, "extensions/handoff/index.ts");

const MOCK_TOOLS = {
	bash: (params: Record<string, unknown>) => `$ ${params.command}\nok`,
	read: "mock file contents",
	write: "mock written",
	edit: "mock edited",
};

describe("handoff extension — integration", () => {
	let t: TestSession;
	afterEach(() => t?.dispose());

	// ── Loading ─────────────────────────────────────────────────

	it("loads and registers /handoff and /handoff:mode commands", async () => {
		// createTestSession throws on extension load errors
		t = await createTestSession({
			mode: "tui",
			extensions: [EXTENSION],
			mockTools: MOCK_TOOLS,
		});
		expect(t.session).toBeDefined();

		const runner = (t.session as any).extensionRunner;
		expect(runner).toBeDefined();

		const commands = runner.getRegisteredCommands() as Array<{ name: string }>;
		const commandNames = commands.map((c: { name: string }) => c.name);
		expect(commandNames).toContain("handoff");
		expect(commandNames).toContain("handoff:mode");
	});

	it("completes every canonical mode and seeds kuafu handoffs", async () => {
		t = await createTestSession({
			mode: "tui",
			extensions: [EXTENSION],
			mockTools: MOCK_TOOLS,
		});

		const runner = (t.session as any).extensionRunner;
		const commands = runner.getRegisteredCommands() as Array<{
			name: string;
			getArgumentCompletions?: (prefix: string) => Array<{ value: string; label: string }> | null;
			handler: (args: string, ctx: any) => Promise<void>;
		}>;
		const handoffModeCmd = commands.find((command) => command.name === "handoff:mode");
		expect(handoffModeCmd).toBeDefined();
		expect(handoffModeCmd!.getArgumentCompletions!("")?.map(({ value }) => value)).toEqual(MODES);
		const errors: string[] = [];
		await handoffModeCmd?.handler("bogus -no-summarize execute requirements", {
			ui: { notify: (_message: string, level: string) => errors.push(level) },
			newSession: async () => { throw new Error("Unknown mode must not create a session"); },
		});
		expect(errors).toEqual(["error"]);

		const seededEntries: Array<{ type: string; data: unknown }> = [];
		await handoffModeCmd!.handler("kuafu -no-summarize execute requirements", {
			hasUI: true,
			sessionManager: {
				getSessionFile: () => "/tmp/test.jsonl",
				getBranch: () => [],
			},
			waitForIdle: async () => {},
			newSession: async ({ setup }: { setup: (sessionManager: { appendCustomEntry: (type: string, data: unknown) => void }) => Promise<void> }) => {
				await setup({
					appendCustomEntry: (type, data) => seededEntries.push({ type, data }),
				});
				return { cancelled: false };
			},
			ui: { notify: () => {} },
		});

		expect(seededEntries).toEqual([{ type: "agent-mode", data: { mode: "kuafu" } }]);
	});

	it("parseHandoffArgs parses modes, aliases, and flags", async () => {
		const { parseHandoffArgs } = await import(
			"../../extensions/handoff/runtime.js"
		);

		// Verify parseHandoffArgs works with various inputs
		const result1 = parseHandoffArgs("-mode kuafu -no-summarize implement the plan");
		expect(result1.ok).toBe(true);
		if (result1.ok) {
			expect(result1.value.mode).toBe("kuafu");
			expect(result1.value.summarize).toBe(false);
			expect(result1.value.goal).toBe("implement the plan");
		}

		const result2 = parseHandoffArgs("-mode build fix the bug");
		expect(result2.ok).toBe(true);
		if (result2.ok) {
			expect(result2.value.mode).toBe("kuafu");
			expect(result2.value.summarize).toBe(true);
		}

		const result3 = parseHandoffArgs("");
		expect(result3.ok).toBe(false);

		const result4 = parseHandoffArgs("-mode invalid-mode do something");
		expect(result4.ok).toBe(false);
	});

	// ── /handoff command error paths ────────────────────────────
	// The /handoff command handler calls parseHandoffArgs and notifies on
	// error. Command handlers are invoked outside the playbook (they're
	// user-initiated slash commands). Testing them requires accessing
	// the command registry and invoking the handler directly.

	it("/handoff command handler notifies on empty args", async () => {
		t = await createTestSession({
			mode: "tui",
			extensions: [EXTENSION],
			mockTools: MOCK_TOOLS,
		});

		const runner = (t.session as any).extensionRunner;
		const commands = runner.getRegisteredCommands() as Array<{ name: string; handler: (args: string, ctx: any) => Promise<void> }>;
		const handoffCmd = commands.find((c) => c.name === "handoff");
		expect(handoffCmd).toBeDefined();

		// Create a mock ctx that captures notify calls
		const notifications: Array<{ message: string; level: string }> = [];
		const mockCtx = {
			ui: {
				notify: (message: string, level: string) => {
					notifications.push({ message, level });
				},
			},
		};

		await handoffCmd!.handler("", mockCtx);

		expect(notifications).toHaveLength(1);
		expect(notifications[0].level).toBe("error");
		expect(notifications[0].message).toContain("Usage:");
	});

	it("/handoff command handler notifies on invalid mode", async () => {
		t = await createTestSession({
			mode: "tui",
			extensions: [EXTENSION],
			mockTools: MOCK_TOOLS,
		});

		const runner = (t.session as any).extensionRunner;
		const commands = runner.getRegisteredCommands() as Array<{ name: string; handler: (args: string, ctx: any) => Promise<void> }>;
		const handoffCmd = commands.find((c) => c.name === "handoff");

		const notifications: Array<{ message: string; level: string }> = [];
		const mockCtx = {
			ui: {
				notify: (message: string, level: string) => {
					notifications.push({ message, level });
				},
			},
		};

		await handoffCmd!.handler("-mode bogus do something", mockCtx);

		expect(notifications).toHaveLength(1);
		expect(notifications[0].level).toBe("error");
		expect(notifications[0].message).toContain("Unknown mode");
		expect(notifications[0].message).toContain("bogus");
	});

	// ── /handoff command with valid args but no UI ──────────────

	it("/handoff command returns error when hasUI is false", async () => {
		t = await createTestSession({
			mode: "tui",
			extensions: [EXTENSION],
			mockTools: MOCK_TOOLS,
		});

		const runner = (t.session as any).extensionRunner;
		const commands = runner.getRegisteredCommands() as Array<{ name: string; handler: (args: string, ctx: any) => Promise<void> }>;
		const handoffCmd = commands.find((c) => c.name === "handoff");

		const notifications: Array<{ message: string; level: string }> = [];
		const mockCtx = {
			hasUI: false,
			sessionManager: {
				getSessionFile: () => "/tmp/test.jsonl",
				getBranch: () => [],
			},
			ui: {
				notify: (message: string, level: string) => {
					notifications.push({ message, level });
				},
			},
		};

		await handoffCmd!.handler("-mode kuafu fix the bug", mockCtx);

		expect(notifications).toHaveLength(1);
		expect(notifications[0].message).toContain("interactive mode");
	});
});
