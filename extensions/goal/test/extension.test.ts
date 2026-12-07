import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { AgentToolResult, ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accountGoalUsage, amendGoal, goalFilePath, readGoal, updateGoal } from "../src/goal/store.js";
import type { GoalStoreRef } from "../src/goal/types.js";
import { goalFooterIndicator } from "../src/goal/ui.js";
import piGoalExtension from "../src/index.js";

type ToolResult = AgentToolResult<unknown>;

type GoalContext = {
	hasUI: boolean;
	signal?: AbortSignal;
	ui: MockUi;
	cwd: string;
	sessionManager: {
		getSessionFile(): string;
		getSessionDir(): string;
		getSessionId(): string;
	};
	isIdle(): boolean;
	hasPendingMessages(): boolean;
};

type RegisteredTool = {
	name: string;
	description: string;
	parameters: unknown;
	execute(
		toolCallId: string,
		params: Record<string, unknown>,
		signal: AbortSignal | undefined,
		onUpdate: undefined,
		ctx: GoalContext,
	): Promise<ToolResult>;
};

type RegisteredCommand = {
	handler(args: string, ctx: GoalContext): Promise<void>;
};

type EventPayload = {
	type: string;
	text?: string;
	source?: "interactive" | "rpc" | "extension";
	streamingBehavior?: "steer" | "followUp";
	reason?: string;
	messages?: unknown[];
};

type EventHandler = (event: EventPayload, ctx: GoalContext) => unknown | Promise<unknown>;

type NotifyType = "info" | "warning" | "error";
type SelectCall = { title: string; options: string[] };
type ConfirmCall = { title: string; message: string };
type NotifyCall = { message: string; type: NotifyType | undefined };
type MockUi = {
	selectCalls: SelectCall[];
	confirmCalls: ConfirmCall[];
	notifyCalls: NotifyCall[];
	select(title: string, options: string[]): Promise<string | undefined>;
	confirm(title: string, message: string): Promise<boolean>;
	notify(message: string, type?: NotifyType): void;
	setWidget(key: string, content: string[] | undefined): void;
	setStatus(key: string, text: string | undefined): void;
	setFooter(factory: unknown): void;
};
type SentMessage = {
	message: { customType: string; content: string; display: boolean };
	options: Record<string, unknown>;
};

const tempDirs: string[] = [];

let mockedClockMilliseconds: number | null = null;

// Bun's setSystemTime treats an epoch-0 Date as "reset to real time", so the
// fake clock is anchored at 2020-01-01T00:00:00Z and advanced from there.
const CLOCK_EPOCH_MILLISECONDS = 1_577_836_800_000;

function setClock(milliseconds: number): void {
	mockedClockMilliseconds = milliseconds;
	if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(CLOCK_EPOCH_MILLISECONDS + milliseconds));
}

function advanceClock(milliseconds: number): void {
	setClock((mockedClockMilliseconds ?? 0) + milliseconds);
}

function resetClock(): void {
	mockedClockMilliseconds = null;
	vi.useRealTimers();
}

describe("pi-goal extension tool contract", () => {
	it("exposes the goal tool names and parameter schemas", () => {
		const harness = createHarness();

		const getGoal = harness.tool("get_goal");
		expect(getGoal.name).toBe("get_goal");
		expect(getGoal.parameters).toMatchObject({
			type: "object",
			properties: {},
			additionalProperties: false,
		});

		const createGoal = harness.tool("create_goal");
		expect(createGoal.name).toBe("create_goal");
		expect(createGoal.parameters).toMatchObject({
			type: "object",
			required: ["objective"],
			properties: {
				objective: { type: "string" },
				token_budget: { type: "integer" },
			},
			additionalProperties: false,
		});

		const updateGoal = harness.tool("update_goal");
		expect(updateGoal.name).toBe("update_goal");
		expect(updateGoal.parameters).toMatchObject({
			type: "object",
			required: ["status"],
			properties: {
				status: {
					anyOf: [
						{ type: "string", const: "complete" },
						{ type: "string", const: "blocked" },
					],
				},
			},
			additionalProperties: false,
		});
	});
});

describe("pi-goal extension accounting", () => {
	afterEach(async () => {
		resetClock();
		await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
	});

	it("requires blocked reasons and refuses model updates after explicit pause", async () => {
		const harness = createHarness();
		const ctx = await createContext("thread-model-guards");
		await harness.tool("create_goal").execute("create", { objective: "Approval" }, undefined, undefined, ctx);
		await expect(
			harness.tool("update_goal").execute("block", { status: "blocked" }, undefined, undefined, ctx),
		).rejects.toThrow("nonempty");
		await harness
			.tool("update_goal")
			.execute("block", { status: "blocked", blockedReason: "  Approval unavailable  " }, undefined, undefined, ctx);
		expect(toolResultText(await harness.tool("get_goal").execute("get", {}, undefined, undefined, ctx))).toContain(
			'"blockedReason": "Approval unavailable"',
		);
		await harness.command("goal").handler("pause", ctx);
		await expect(
			harness.tool("update_goal").execute("complete", { status: "complete" }, undefined, undefined, ctx),
		).rejects.toThrow("model may only");
		expect(await readGoal(refForContext(ctx))).toMatchObject({ status: "paused" });
	});

	it("does not let an old model turn complete a user replacement", async () => {
		const harness = createHarness();
		const ctx = await createContext("thread-replaced-model");
		await harness.tool("create_goal").execute("create", { objective: "Original" }, undefined, undefined, ctx);
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		await harness.command("goal").handler("Replacement", ctx);
		const result = await harness
			.tool("update_goal")
			.execute("complete", { status: "complete" }, undefined, undefined, ctx);
		expect(toolResultText(result)).toContain("goal changed");
		await harness.emit("agent_end", { type: "agent_end", messages: [{ role: "assistant", usage: { input: 9 } }] }, ctx);
		expect(await readGoal(refForContext(ctx))).toMatchObject({
			objective: "Replacement",
			status: "active",
			tokensUsed: 0,
		});
	});

	it("finalizes aborted usage without replacing pause with budgetLimited", async () => {
		const harness = createHarness();
		const ctx = await createContext("thread-aborted-budget");
		const controller = new AbortController();
		ctx.signal = controller.signal;
		await harness
			.tool("create_goal")
			.execute("create", { objective: "Budget work", token_budget: 1 }, undefined, undefined, ctx);
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		controller.abort();
		await harness.emit(
			"agent_end",
			{ type: "agent_end", messages: [{ role: "assistant", stopReason: "aborted", usage: { input: 10, output: 2 } }] },
			ctx,
		);
		expect(await readGoal(refForContext(ctx))).toMatchObject({ status: "paused", tokensUsed: 12 });
		expect(harness.sentMessages).toHaveLength(0);
	});

	it("starts elapsed-time accounting when a goal is created during an active agent turn", async () => {
		setClock(0);
		const harness = createHarness();
		const ctx = await createContext("thread-create-during-turn");

		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		advanceClock(30_000);
		await harness
			.tool("create_goal")
			.execute("create-goal", { objective: "created after the turn started" }, undefined, undefined, ctx);
		advanceClock(10_000);

		await harness.emit("agent_end", { type: "agent_end", messages: [] }, ctx);

		const goal = await readGoal(refForContext(ctx));
		expect(goal?.timeUsedSeconds).toBe(10);
	});

	it("accounts resumed active goal time from session start without counting offline time", async () => {
		setClock(0);
		const harness = createHarness();
		const ctx = await createContext("thread-resume-active-accounting");

		// given
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		await harness.tool("create_goal").execute("create-goal", { objective: "Resume work" }, undefined, undefined, ctx);
		advanceClock(20_000);
		await harness.emit("agent_end", { type: "agent_end", messages: [] }, ctx);
		await harness.emit("session_shutdown", { type: "session_shutdown" }, ctx);
		advanceClock(80_000);

		// when
		await harness.emit("session_start", { type: "session_start", reason: "resume" }, ctx);
		advanceClock(7_000);
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		advanceClock(11_000);
		await harness.emit("agent_end", { type: "agent_end", messages: [] }, ctx);

		// then
		const goal = await readGoal(refForContext(ctx));
		expect(goal?.timeUsedSeconds).toBe(38);
	});

	it("finalizes elapsed time and usage when update_goal completes an active turn", async () => {
		setClock(0);
		const harness = createHarness();
		const ctx = await createContext("thread-complete-during-turn");

		await harness
			.tool("create_goal")
			.execute("create-goal", { objective: "finish in this turn" }, undefined, undefined, ctx);
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		advanceClock(65_000);

		const completion = await harness
			.tool("update_goal")
			.execute("complete-goal", { status: "complete" }, undefined, undefined, ctx);

		const completedGoal = await readGoal(refForContext(ctx));
		expect(completedGoal?.status).toBe("complete");
		expect(completedGoal?.timeUsedSeconds).toBe(65);
		expect(completedGoal === null ? "" : goalFooterIndicator(completedGoal).text).toBe("Goal achieved (1m)");
		expect(toolResultText(completion)).toContain('"timeUsedSeconds": 65');

		advanceClock(5_000);
		await harness.emit(
			"agent_end",
			{
				type: "agent_end",
				messages: [
					{
						role: "assistant",
						usage: { input: 100, output: 20, cacheRead: 60, cacheWrite: 0, totalTokens: 120 },
					},
				],
			},
			ctx,
		);

		const finalizedGoal = await readGoal(refForContext(ctx));
		expect(finalizedGoal?.tokensUsed).toBe(120);
		expect(finalizedGoal?.timeUsedSeconds).toBe(70);
	});

	it("does not check pending messages after a goal completes", async () => {
		const harness = createHarness();
		const ctx = await createContext("thread-complete-with-stale-pending");

		await harness
			.tool("create_goal")
			.execute("create-goal", { objective: "finish without continuation checks" }, undefined, undefined, ctx);
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		await harness.tool("update_goal").execute("complete-goal", { status: "complete" }, undefined, undefined, ctx);
		ctx.hasPendingMessages = () => {
			throw new Error("stale pending messages");
		};

		await expect(harness.emit("agent_end", { type: "agent_end", messages: [] }, ctx)).resolves.toBeUndefined();
	});

	it("does not fail completed accounting when the UI ctx is stale", async () => {
		const harness = createHarness();
		const ctx = await createContext("thread-complete-with-stale-ui");

		await harness
			.tool("create_goal")
			.execute("create-goal", { objective: "finish with stale ui" }, undefined, undefined, ctx);
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		await harness.tool("update_goal").execute("complete-goal", { status: "complete" }, undefined, undefined, ctx);
		Object.defineProperty(ctx, "hasUI", {
			get() {
				throw new Error("This extension ctx is stale after session replacement or reload.");
			},
		});

		await expect(
			harness.emit(
				"agent_end",
				{
					type: "agent_end",
					messages: [
						{
							role: "assistant",
							usage: { input: 100, output: 20, cacheRead: 60, cacheWrite: 0, totalTokens: 120 },
						},
					],
				},
				ctx,
			),
		).resolves.toBeUndefined();

		const goal = await readGoal(refForContext(ctx));
		expect(goal?.tokensUsed).toBe(120);
	});

	it("does not reread goal state during shutdown when no accounting is active", async () => {
		const harness = createHarness();
		const ctx = await createContext("thread-shutdown-no-accounting");
		const filePath = goalFilePath(refForContext(ctx));
		await mkdir(dirname(filePath), { recursive: true });
		await writeFile(filePath, "", "utf8");

		await expect(harness.emit("session_shutdown", { type: "session_shutdown" }, ctx)).resolves.toBeUndefined();
	});

	it("does not touch stale shutdown ctx when no accounting is active", async () => {
		const harness = createHarness();
		const ctx = await createContext("thread-shutdown-stale-ctx");
		Object.defineProperty(ctx, "hasUI", {
			get() {
				throw new Error("stale ctx");
			},
		});

		await expect(harness.emit("session_shutdown", { type: "session_shutdown" }, ctx)).resolves.toBeUndefined();
	});
});

describe("pi-goal extension command UI parity", () => {
	afterEach(async () => {
		resetClock();
		await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
	});

	it("shows Codex-style usage text for a bare /goal without a goal", async () => {
		const harness = createHarness();
		const ui = createMockUi();
		const ctx = await createContext("thread-show-no-goal", { hasUI: true, ui });

		await harness.command("goal").handler("", ctx);

		expect(ui.notifyCalls).toContainEqual({
			message: "Usage: /goal <objective>\nNo goal is currently set.",
			type: "warning",
		});
	});

	it("confirms a fresh goal minimally while keeping full inspection available", async () => {
		const harness = createHarness();
		const ui = createMockUi();
		const ctx = await createContext("thread-start-confirmation", { hasUI: true, ui });

		await harness.command("goal").handler("Fresh work", ctx);

		expect(ui.notifyCalls).toEqual([{ message: "Goal started\nObjective: Fresh work", type: "info" }]);
		await harness.command("goal").handler("", ctx);
		expect(ui.notifyCalls.at(-1)?.message).toBe("Objective: Fresh work\nStatus: active\nTime used: 0s\nTokens used: 0");
	});

	it.each([
		"Budget work",
		"resume",
	])("retains accumulated usage and budget when resuming via /goal %s", async (args) => {
		setClock(0);
		const harness = createHarness();
		const ui = createMockUi({ selectResponses: ["Replace current goal"] });
		const ctx = await createContext(`thread-usage-resume-${args}`, { hasUI: true, ui });
		await harness
			.tool("create_goal")
			.execute("create-goal", { objective: "Budget work", token_budget: 1000 }, undefined, undefined, ctx);
		const original = await readGoal(refForContext(ctx));
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		advanceClock(65_000);
		await harness.emit(
			"agent_end",
			{ type: "agent_end", messages: [{ role: "assistant", usage: { input: 100, output: 20 } }] },
			ctx,
		);
		await harness.command("goal").handler("pause", ctx);
		expect(ui.notifyCalls.at(-1)?.message).toContain("Time used: 1m\nTokens used: 120/1K");

		await harness.command("goal").handler(args, ctx);

		expect(await readGoal(refForContext(ctx))).toMatchObject({ id: original?.id, status: "active" });
		expect(ui.notifyCalls.at(-1)?.message).toContain("Goal active\nObjective: Budget work");
		expect(ui.notifyCalls.at(-1)?.message).toContain("Status: active\nTime used: 1m\nTokens used: 120/1K");
		await harness.command("goal").handler("", ctx);
		expect(ui.notifyCalls.at(-1)?.message).toBe(
			"Objective: Budget work\nStatus: active\nTime used: 1m\nTokens used: 120/1K",
		);
	});

	it("shows Codex-style clear feedback when no goal exists", async () => {
		const harness = createHarness();
		const ui = createMockUi();
		const ctx = await createContext("thread-clear-no-goal", { hasUI: true, ui });

		await harness.command("goal").handler("clear", ctx);

		expect(ui.notifyCalls).toContainEqual({
			message: "No goal to clear\nThis thread does not currently have a goal.",
			type: "warning",
		});
	});

	it("asks with Codex-style choices before replacing an existing goal", async () => {
		const harness = createHarness();
		const ui = createMockUi({ selectResponses: ["Cancel"] });
		const ctx = await createContext("thread-replace-cancel", { hasUI: true, ui });
		await harness.tool("create_goal").execute("create-goal", { objective: "Original" }, undefined, undefined, ctx);

		await harness.command("goal").handler("Replacement", ctx);

		expect(ui.selectCalls).toContainEqual({
			title: "Replace goal?\nNew objective: Replacement",
			options: ["Replace current goal", "Cancel"],
		});
		expect(ui.confirmCalls).toHaveLength(0);
		expect(await readGoal(refForContext(ctx))).toMatchObject({ objective: "Original" });
	});

	it("replaces an existing goal only after the replace choice is selected", async () => {
		const harness = createHarness();
		const ui = createMockUi({ selectResponses: ["Replace current goal"] });
		const ctx = await createContext("thread-replace-confirm", { hasUI: true, ui });
		await harness.tool("create_goal").execute("create-goal", { objective: "Original" }, undefined, undefined, ctx);

		await harness.command("goal").handler("Replacement", ctx);

		expect(await readGoal(refForContext(ctx))).toMatchObject({
			objective: "Replacement",
			status: "active",
			tokensUsed: 0,
			timeUsedSeconds: 0,
		});
		expect(ui.notifyCalls.at(-1)).toMatchObject({
			message: "Goal started\nObjective: Replacement",
			type: "info",
		});
	});

	it("keeps a reopened goal paused without a resume dialog", async () => {
		const harness = createHarness();
		const ui = createMockUi({ selectResponses: ["Resume goal"] });
		const ctx = await createContext("thread-resume-paused", { hasUI: true, ui });
		await harness.tool("create_goal").execute("create-goal", { objective: "Paused work" }, undefined, undefined, ctx);
		await harness.command("goal").handler("pause", ctx);

		await harness.emit("session_start", { type: "session_start", reason: "resume" }, ctx);

		expect(ui.selectCalls).toHaveLength(0);
		expect(await readGoal(refForContext(ctx))).toMatchObject({ objective: "Paused work", status: "paused" });
		expect(harness.sentMessages).toHaveLength(0);
	});

	it("does not prompt to resume a paused goal on non-resume session starts", async () => {
		const harness = createHarness();
		const ui = createMockUi({ selectResponses: ["Resume goal"] });
		const ctx = await createContext("thread-startup-paused", { hasUI: true, ui });
		await harness.tool("create_goal").execute("create-goal", { objective: "Paused work" }, undefined, undefined, ctx);
		await harness.command("goal").handler("pause", ctx);

		await harness.emit("session_start", { type: "session_start", reason: "startup" }, ctx);

		expect(ui.selectCalls).toHaveLength(0);
		expect(await readGoal(refForContext(ctx))).toMatchObject({ objective: "Paused work", status: "paused" });
		expect(harness.sentMessages).toHaveLength(0);
	});

	it("leaves a paused resumed-session goal paused when that choice is selected", async () => {
		const harness = createHarness();
		const ui = createMockUi({ selectResponses: ["Leave paused"] });
		const ctx = await createContext("thread-leave-paused", { hasUI: true, ui });
		await harness.tool("create_goal").execute("create-goal", { objective: "Paused work" }, undefined, undefined, ctx);
		await harness.command("goal").handler("pause", ctx);

		await harness.emit("session_start", { type: "session_start", reason: "resume" }, ctx);

		expect(await readGoal(refForContext(ctx))).toMatchObject({ objective: "Paused work", status: "paused" });
		expect(harness.sentMessages).toHaveLength(0);
	});
});

describe("Goal user input", () => {
	afterEach(async () => {
		resetClock();
		await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
	});

	async function cancelled(hasUI = true, choice?: string) {
		const harness = createHarness();
		const ctx = await createContext("input", { hasUI, ui: createMockUi({ selectResponses: [choice] }) });
		await harness.tool("create_goal").execute("create", { objective: "Original" }, undefined, undefined, ctx);
		const controller = new AbortController();
		ctx.signal = controller.signal;
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		controller.abort();
		await harness.emit("agent_end", { type: "agent_end", messages: [] }, ctx);
		ctx.signal = undefined;
		return { harness, ctx };
	}

	it.each([
		[true, "Keep paused"],
		[true, undefined],
		[false, undefined],
	] as const)("consumes cancellation choice with UI=%s choice=%s across restoration", async (hasUI, choice) => {
		const { harness, ctx } = await cancelled(hasUI, choice);
		const input: EventPayload = { type: "input", text: "Question", source: "interactive" };
		await harness.emit("input", input, ctx);
		expect(harness.results.at(-1)).toBeUndefined();
		expect(await readGoal(refForContext(ctx))).toMatchObject({ status: "paused" });
		expect((await readGoal(refForContext(ctx)))?.cancellationOffer).toBeUndefined();
		expect((await readGoal(refForContext(ctx)))?.amendments).toBeUndefined();
		const restored = createHarness();
		await restored.emit("session_start", { type: "session_start" }, ctx);
		await restored.emit("input", input, ctx);
		expect(ctx.ui.selectCalls).toHaveLength(hasUI ? 1 : 0);
		expect(harness.sentMessages).toHaveLength(0);
	});

	it("resumes once into the original user run with versioned context", async () => {
		const { harness, ctx } = await cancelled(true, "Continue existing goal");
		const original = await readGoal(refForContext(ctx));
		await harness.emit("input", { type: "input", text: "  A </amendment> & B  ", source: "rpc" }, ctx);
		expect(ctx.ui.selectCalls[0]?.options).toEqual(["Keep paused", "Continue existing goal"]);
		expect(ctx.ui.selectCalls[0]?.title).toContain("Original");
		expect(await readGoal(refForContext(ctx))).toMatchObject({
			id: original?.id,
			status: "active",
			amendments: ["  A </amendment> & B  "],
		});
		await harness.emit("before_agent_start", { type: "before_agent_start" }, ctx);
		expect(harness.results.at(-1)).toMatchObject({
			message: { customType: "pi-goal-continuation", details: { goalId: original?.id, amendmentVersion: 1 } },
		});
		await harness.emit("before_agent_start", { type: "before_agent_start" }, ctx);
		expect(harness.results.at(-1)).toBeUndefined();
		expect(harness.sentMessages).toHaveLength(0);
	});

	it.each(["clear", "Replacement", "pause"])("ignores a stale dialog after %s", async (command) => {
		const { harness, ctx } = await cancelled();
		let answer: (choice: string) => void = () => {};
		let entered: () => void = () => {};
		const waiting = new Promise<void>((resolve) => {
			entered = resolve;
		});
		ctx.ui.select = async () => {
			entered();
			return new Promise<string>((resolve) => {
				answer = resolve;
			});
		};
		const input = harness.emit("input", { type: "input", text: "Do not transfer", source: "interactive" }, ctx);
		await waiting;
		ctx.hasUI = false;
		await harness.command("goal").handler(command, ctx);
		answer("Continue existing goal");
		await input;
		const current = await readGoal(refForContext(ctx));
		expect(current?.amendments).toBeUndefined();
		if (command === "clear") expect(current).toBeNull();
		if (command === "pause") expect(current?.status).toBe("paused");
		if (command === "Replacement") expect(current?.objective).toBe(command);
		await harness.emit("before_agent_start", { type: "before_agent_start" }, ctx);
		expect(harness.results.at(-1)).toBeUndefined();
	});

	it("excludes extension inputs and commands without consuming the offer", async () => {
		const { harness, ctx } = await cancelled();
		for (const event of [
			{ type: "input", text: "Automatic", source: "extension" as const },
			{ type: "input", text: "/skill:fixture", source: "interactive" as const },
			{ type: "input", text: "Queued", source: "interactive" as const, streamingBehavior: "followUp" as const },
		])
			await harness.emit("input", event, ctx);
		expect(ctx.ui.selectCalls).toHaveLength(0);
		expect((await readGoal(refForContext(ctx)))?.cancellationOffer).toBeDefined();
	});

	it("does not offer on explicit pause, blocked or budget-limited state", async () => {
		const { harness, ctx } = await cancelled();
		for (const status of ["paused", "blocked", "budgetLimited"] as const) {
			await updateGoal(refForContext(ctx), { status, blockedReason: "External approval" });
			await harness.emit("input", { type: "input", text: "Ordinary", source: "rpc" }, ctx);
		}
		expect(ctx.ui.selectCalls).toHaveLength(0);
	});

	it("filters stale same-ID continuation context after amendment", async () => {
		const { harness, ctx } = await cancelled(true, "Continue existing goal");
		await harness.emit("input", { type: "input", text: "First", source: "interactive" }, ctx);
		const goal = await readGoal(refForContext(ctx));
		if (!goal) throw new Error("Missing fixture goal");
		await amendGoal(refForContext(ctx), "Second", { expectedGoalId: goal.id, isCurrent: () => true });
		const message = {
			role: "custom",
			customType: "pi-goal-continuation",
			content: "stale",
			details: { goalId: goal.id, amendmentVersion: 1 },
		};
		await harness.emit("context", { type: "context", messages: [message, message] }, ctx);
		expect(harness.results.at(-1)).toMatchObject({
			messages: [
				{
					customType: "pi-goal-continuation",
					details: { goalId: goal.id, amendmentVersion: 2 },
					content: expect.stringContaining("<objective>\nOriginal\n</objective>"),
				},
			],
		});
		await harness.emit(
			"context",
			{ type: "context", messages: [{ ...message, details: { goalId: "wrong", amendmentVersion: 1 } }] },
			ctx,
		);
		expect(harness.results.at(-1)).toEqual({ messages: [] });
		await harness.emit(
			"context",
			{
				type: "context",
				messages: [message, { ...message, content: "current", details: { goalId: goal.id, amendmentVersion: 2 } }],
			},
			ctx,
		);
		expect(harness.results.at(-1)).toEqual({
			messages: [{ ...message, content: "current", details: { goalId: goal.id, amendmentVersion: 2 } }],
		});
	});

	function readReturnedMessages(result: unknown): unknown[] {
		if (typeof result !== "object" || result === null || !("messages" in result) || !Array.isArray(result.messages)) {
			throw new Error("Expected context handler to return { messages: unknown[] }");
		}
		return result.messages;
	}

	async function emitContextMessages(
		harness: ReturnType<typeof createHarness>,
		ctx: GoalContext,
		messages: unknown[],
	): Promise<unknown[]> {
		await harness.emit("context", { type: "context", messages: structuredClone(messages) }, ctx);
		return readReturnedMessages(harness.results.at(-1));
	}

	async function startModelCreatedAmendedGoal(tokenBudget?: number) {
		setClock(1_000);
		const harness = createHarness();
		const ctx = await createContext("anchor-path-a");
		await harness.emit("session_start", { type: "session_start" }, ctx);
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		const params: Record<string, unknown> = { objective: "Finish the task" };
		if (tokenBudget !== undefined) params.token_budget = tokenBudget;
		await harness.tool("create_goal").execute("tc-create", params, undefined, undefined, ctx);
		await harness.emit(
			"input",
			{ type: "input", text: "Steered requirement 1", source: "interactive", streamingBehavior: "steer" },
			ctx,
		);
		const goal = await readGoal(refForContext(ctx));
		if (!goal) throw new Error("Missing model-created goal");
		return { harness, ctx, goal };
	}

	it("anchors Path A model-created continuation at a fixed prefix index across turns", async () => {
		const { harness, ctx, goal } = await startModelCreatedAmendedGoal();
		const turn1 = [
			{ role: "user", content: "Initial task", timestamp: 100 },
			{ role: "assistant", content: [{ type: "toolCall", id: "c1", name: "bash", arguments: {} }], timestamp: 200 },
			{ role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "ok" }], timestamp: 300 },
			{ role: "user", content: "Steered requirement 1", timestamp: 400 },
		];
		const out1 = await emitContextMessages(harness, ctx, turn1);
		advanceClock(5_000);
		const turn2 = [
			...turn1,
			{ role: "assistant", content: [{ type: "toolCall", id: "c2", name: "bash", arguments: {} }], timestamp: 500 },
			{ role: "toolResult", toolCallId: "c2", toolName: "bash", content: [{ type: "text", text: "ok2" }], timestamp: 600 },
		];
		const out2 = await emitContextMessages(harness, ctx, turn2);
		advanceClock(5_000);
		const turn3 = [
			...turn2,
			{ role: "assistant", content: [{ type: "toolCall", id: "c3", name: "bash", arguments: {} }], timestamp: 700 },
			{ role: "toolResult", toolCallId: "c3", toolName: "bash", content: [{ type: "text", text: "ok3" }], timestamp: 800 },
		];
		const out3 = await emitContextMessages(harness, ctx, turn3);

		expect(out1).toHaveLength(5);
		expect(out1[4]).toMatchObject({
			role: "custom",
			customType: "pi-goal-continuation",
			details: { goalId: goal.id, amendmentVersion: 1 },
		});
		expect(out2.slice(0, out1.length)).toEqual(out1);
		expect(out3.slice(0, out2.length)).toEqual(out2);
		expect(out2[4]).toEqual(out1[4]);
		expect(out3[4]).toEqual(out1[4]);
	});

	it("anchors Path B stale persisted continuation and preserves legacy missing amendmentVersion when run is null", async () => {
		setClock(2_000);
		const harness = createHarness();
		const ctx = await createContext("anchor-path-b");
		await harness.command("goal").handler("Original persisted objective", ctx);
		const created = await readGoal(refForContext(ctx));
		if (!created) throw new Error("Missing goal");
		await amendGoal(refForContext(ctx), "Steered v1", { expectedGoalId: created.id, isCurrent: () => true });

		// Legacy pre-amendment entry omits details.amendmentVersion (must normalize to 0) and run is null.
		const legacyStale = {
			role: "custom",
			customType: "pi-goal-continuation",
			content: "legacy v0",
			display: false,
			timestamp: 50,
			details: { goalId: created.id },
		};
		const turn1 = [
			{ role: "user", content: "Start", timestamp: 10 },
			legacyStale,
			{ role: "user", content: "Steered v1", timestamp: 100 },
		];
		const out1 = await emitContextMessages(harness, ctx, turn1);
		advanceClock(3_000);
		const turn2 = [
			...turn1,
			{ role: "assistant", content: [{ type: "text", text: "Working" }], timestamp: 200 },
		];
		const out2 = await emitContextMessages(harness, ctx, turn2);
		advanceClock(3_000);
		const turn3 = [
			...turn2,
			{ role: "assistant", content: [{ type: "text", text: "More work" }], timestamp: 300 },
		];
		const out3 = await emitContextMessages(harness, ctx, turn3);

		expect(out1).toHaveLength(3);
		expect(out1[2]).toMatchObject({
			role: "custom",
			customType: "pi-goal-continuation",
			details: { goalId: created.id, amendmentVersion: 1 },
			content: expect.stringContaining("<amendment>\nSteered v1\n</amendment>"),
		});
		expect(out2.slice(0, out1.length)).toEqual(out1);
		expect(out3.slice(0, out2.length)).toEqual(out2);
	});

	it("isolates cached anchor snapshot from downstream context handler mutations", async () => {
		const { harness, ctx, goal } = await startModelCreatedAmendedGoal();
		const turn1 = [{ role: "user", content: "Steered requirement 1", timestamp: 100 }];
		const out1 = await emitContextMessages(harness, ctx, turn1);
		const emitted1 = out1[1];
		if (
			typeof emitted1 !== "object" ||
			emitted1 === null ||
			!("content" in emitted1) ||
			!("details" in emitted1) ||
			typeof emitted1.details !== "object" ||
			emitted1.details === null
		) {
			throw new Error("Expected emitted continuation message");
		}
		const originalContent = emitted1.content;
		Object.assign(emitted1, { content: `${String(originalContent)} [mutated-1]` });
		Object.assign(emitted1.details, { amendmentVersion: 99 });

		const turn2 = [...turn1, { role: "assistant", content: "Step 1", timestamp: 200 }];
		const out2 = await emitContextMessages(harness, ctx, turn2);
		const emitted2 = out2[1];
		expect(emitted2).toMatchObject({
			content: originalContent,
			details: { goalId: goal.id, amendmentVersion: 1 },
		});
		if (typeof emitted2 === "object" && emitted2 !== null && "details" in emitted2 && typeof emitted2.details === "object" && emitted2.details !== null) {
			Object.assign(emitted2, { content: `${String(originalContent)} [mutated-2]` });
			Object.assign(emitted2.details, { amendmentVersion: 77 });
		}

		const turn3 = [...turn2, { role: "assistant", content: "Step 2", timestamp: 300 }];
		const out3 = await emitContextMessages(harness, ctx, turn3);
		expect(out3[1]).toMatchObject({
			content: originalContent,
			details: { goalId: goal.id, amendmentVersion: 1 },
		});
	});

	it("re-anchors on second amendment (v1 -> v2) and stabilizes thereafter", async () => {
		const { harness, ctx, goal } = await startModelCreatedAmendedGoal();
		const turn1 = [{ role: "user", content: "Steered requirement 1", timestamp: 100 }];
		const out1 = await emitContextMessages(harness, ctx, turn1);
		const turn2 = [...turn1, { role: "assistant", content: "Step 1", timestamp: 200 }];
		const out2 = await emitContextMessages(harness, ctx, turn2);
		expect(out2.slice(0, out1.length)).toEqual(out1);

		await harness.emit(
			"input",
			{ type: "input", text: "Steered requirement 2", source: "rpc", streamingBehavior: "steer" },
			ctx,
		);
		const turn3 = [...turn2, { role: "user", content: "Steered requirement 2", timestamp: 300 }];
		const out3 = await emitContextMessages(harness, ctx, turn3);
		const turn4 = [...turn3, { role: "assistant", content: "Step 2", timestamp: 400 }];
		const out4 = await emitContextMessages(harness, ctx, turn4);

		expect(out3).toHaveLength(4);
		expect(out3[3]).toMatchObject({
			customType: "pi-goal-continuation",
			details: { goalId: goal.id, amendmentVersion: 2 },
			content: expect.stringContaining("<amendment>\nSteered requirement 2\n</amendment>"),
		});
		expect(out4.slice(0, out3.length)).toEqual(out3);
	});

	it("keeps zero-index anchor at index 0 when filtered messages starts empty", async () => {
		const { harness, ctx } = await startModelCreatedAmendedGoal();
		const zeroOut1 = await emitContextMessages(harness, ctx, []);
		const zeroOut2 = await emitContextMessages(harness, ctx, [{ role: "assistant", content: "After empty", timestamp: 10 }]);
		expect(zeroOut1).toHaveLength(1);
		expect(zeroOut2.slice(0, zeroOut1.length)).toEqual(zeroOut1);
	});

	it("re-anchors cleanly after compaction or truncation and stabilizes thereafter", async () => {
		const { harness, ctx, goal } = await startModelCreatedAmendedGoal();
		const preCompact = [
			{ role: "user", content: "Old 1", timestamp: 1 },
			{ role: "user", content: "Old 2", timestamp: 2 },
			{ role: "user", content: "Anchor msg", timestamp: 3 },
		];
		const preOut = await emitContextMessages(harness, ctx, preCompact);
		expect(preOut[3]).toMatchObject({ customType: "pi-goal-continuation", details: { goalId: goal.id, amendmentVersion: 1 } });

		const compacted1 = [{ role: "compactionSummary", summary: "Compacted", timestamp: 4 }];
		const compactOut1 = await emitContextMessages(harness, ctx, compacted1);
		const compacted2 = [...compacted1, { role: "assistant", content: "Post-compact", timestamp: 5 }];
		const compactOut2 = await emitContextMessages(harness, ctx, compacted2);
		expect(compactOut1).toHaveLength(2);
		expect(compactOut1[1]).toMatchObject({ customType: "pi-goal-continuation", details: { goalId: goal.id, amendmentVersion: 1 } });
		expect(compactOut2.slice(0, compactOut1.length)).toEqual(compactOut1);
	});

	it("keeps deterministic placement after an earlier-message rewrite with unchanged predecessor", async () => {
		const { harness, ctx } = await startModelCreatedAmendedGoal();
		const withEarly = [
			{ role: "user", content: "Early original", timestamp: 10 },
			{ role: "user", content: "Same pred", timestamp: 11 },
		];
		const earlyOut1 = await emitContextMessages(harness, ctx, withEarly);
		const earlyEdited = [
			{ role: "user", content: "Early replaced", timestamp: 10 },
			{ role: "user", content: "Same pred", timestamp: 11 },
			{ role: "assistant", content: "Next", timestamp: 12 },
		];
		const earlyOut2 = await emitContextMessages(harness, ctx, earlyEdited);
		const earlyEditedNext = [...earlyEdited, { role: "assistant", content: "Next 2", timestamp: 13 }];
		const earlyOut3 = await emitContextMessages(harness, ctx, earlyEditedNext);
		expect(earlyOut2[2]).toEqual(earlyOut1[2]);
		expect(earlyOut3.slice(0, earlyOut2.length)).toEqual(earlyOut2);
	});

	it("keeps anchored placement without duplicating continuation when predecessor messages are identical", async () => {
		const { harness, ctx } = await startModelCreatedAmendedGoal();
		const dupPred = [
			{ role: "user", content: "Dup", timestamp: 20 },
			{ role: "user", content: "Dup", timestamp: 20 },
		];
		const dupOut1 = await emitContextMessages(harness, ctx, dupPred);
		const dupOut2 = await emitContextMessages(harness, ctx, [...dupPred, { role: "assistant", content: "After dup", timestamp: 21 }]);
		expect(
			dupOut2.filter((m) => typeof m === "object" && m !== null && "customType" in m && m.customType === "pi-goal-continuation"),
		).toHaveLength(1);
		expect(dupOut2.slice(0, dupOut1.length)).toEqual(dupOut1);
	});

	it("falls back safely on non-JSON-safe predecessors (BigInt and circular) and recovers once hashable", async () => {
		const { harness, ctx, goal } = await startModelCreatedAmendedGoal();
		const bigIntPred = { role: "custom", customType: "other", content: "x", display: false, timestamp: 30, details: { n: BigInt(42) } };
		await harness.emit("context", { type: "context", messages: [bigIntPred] }, ctx);
		expect(harness.results.at(-1)).toMatchObject({
			messages: [bigIntPred, { customType: "pi-goal-continuation", details: { goalId: goal.id, amendmentVersion: 1 } }],
		});

		const cyclicDetails: Record<string, unknown> = {};
		cyclicDetails.self = cyclicDetails;
		const cyclicPred = { role: "custom", customType: "other", content: "y", display: false, timestamp: 31, details: cyclicDetails };
		await harness.emit("context", { type: "context", messages: [cyclicPred] }, ctx);
		expect(harness.results.at(-1)).toMatchObject({
			messages: [cyclicPred, { customType: "pi-goal-continuation", details: { goalId: goal.id, amendmentVersion: 1 } }],
		});

		// Recovery at next JSON-serializable predecessor anchors and stabilizes.
		const recovered1 = [bigIntPred, { role: "assistant", content: "Hashable tail", timestamp: 32 }];
		await harness.emit("context", { type: "context", messages: [...recovered1] }, ctx);
		const recOut1 = readReturnedMessages(harness.results.at(-1));
		expect(recOut1[2]).toMatchObject({ customType: "pi-goal-continuation", details: { goalId: goal.id, amendmentVersion: 1 } });

		const recovered2 = [...recovered1, { role: "assistant", content: "Next hashable", timestamp: 33 }];
		await harness.emit("context", { type: "context", messages: [...recovered2] }, ctx);
		const recOut2 = readReturnedMessages(harness.results.at(-1));
		expect(recOut2.slice(0, recOut1.length)).toEqual(recOut1);
	});

	it("keeps anchored Budget snapshot frozen while persisted goal accounting remains live", async () => {
		const { harness, ctx, goal } = await startModelCreatedAmendedGoal(10_000);
		const turn1 = [{ role: "user", content: "Steered requirement 1", timestamp: 100 }];
		const out1 = await emitContextMessages(harness, ctx, turn1);
		expect(out1[1]).toMatchObject({
			content: expect.stringContaining("- Tokens used: 0"),
		});

		await accountGoalUsage(
			refForContext(ctx),
			{ input: 1_500, output: 500, cacheRead: 0, cacheWrite: 0, totalTokens: 2_000 },
			10,
			"active",
			goal.id,
		);
		expect((await readGoal(refForContext(ctx)))?.tokensUsed).toBe(2_000);

		const turn2 = [...turn1, { role: "assistant", content: "Step 1", timestamp: 200 }];
		const out2 = await emitContextMessages(harness, ctx, turn2);
		expect(out2.slice(0, out1.length)).toEqual(out1);
		expect(out2[1]).toMatchObject({
			content: expect.stringContaining("- Tokens used: 0"),
		});
	});

	it("clears transient anchor on persisted takeover, completion, and session resets (distinguishing Path A vs Path B on canceled switch)", async () => {
		const { harness, ctx, goal } = await startModelCreatedAmendedGoal();
		const turn1 = [{ role: "user", content: "Steered requirement 1", timestamp: 100 }];
		const anchored = await emitContextMessages(harness, ctx, turn1);
		expect(anchored).toHaveLength(2);

		// Persisted current-version continuation takes over cleanly without duplicating.
		const persistedCurrent = {
			role: "custom",
			customType: "pi-goal-continuation",
			content: "persisted v1",
			display: false,
			timestamp: 150,
			details: { goalId: goal.id, amendmentVersion: 1 },
		};
		const takeover = await emitContextMessages(harness, ctx, [...turn1, persistedCurrent]);
		expect(takeover).toEqual([...turn1, persistedCurrent]);

		// Re-anchor under Path A, then simulate canceled session_before_switch:
		// Path A does not inject until a matching agent_start, while Path B re-anchors run-independently.
		const anchoredAgain = await emitContextMessages(harness, ctx, turn1);
		expect(anchoredAgain).toHaveLength(2);
		const oldTimestamp =
			typeof anchoredAgain[1] === "object" && anchoredAgain[1] !== null && "timestamp" in anchoredAgain[1]
				? anchoredAgain[1].timestamp
				: undefined;
		advanceClock(5_000);
		await harness.emit("session_before_switch", { type: "session_before_switch" }, ctx);

		// Path A: run generation was invalidated by session_before_switch -> no Path A injection.
		const afterCanceledSwitchPathA = await emitContextMessages(harness, ctx, [
			...turn1,
			{ role: "assistant", content: "After canceled switch", timestamp: 200 },
		]);
		expect(afterCanceledSwitchPathA).toHaveLength(2);

		// Path B: stale persisted v0 still refreshes run-independently with a fresh anchor (not reusing old index).
		const staleV0 = {
			role: "custom",
			customType: "pi-goal-continuation",
			content: "stale v0",
			display: false,
			timestamp: 50,
			details: { goalId: goal.id, amendmentVersion: 0 },
		};
		const afterCanceledSwitchPathB = await emitContextMessages(harness, ctx, [
			staleV0,
			...turn1,
			{ role: "assistant", content: "After canceled switch", timestamp: 200 },
		]);
		expect(afterCanceledSwitchPathB).toHaveLength(3);
		expect(afterCanceledSwitchPathB[2]).toMatchObject({
			customType: "pi-goal-continuation",
			details: { goalId: goal.id, amendmentVersion: 1 },
		});

		// New agent_start re-enables Path A with a fresh timestamp (not reusing old anchor).
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		advanceClock(5_000);
		const freshPathA = await emitContextMessages(harness, ctx, turn1);
		expect(freshPathA).toHaveLength(2);
		expect(
			typeof freshPathA[1] === "object" && freshPathA[1] !== null && "timestamp" in freshPathA[1]
				? freshPathA[1].timestamp
				: undefined,
		).not.toBe(oldTimestamp);

		// session_shutdown clears anchor.
		await harness.emit("session_shutdown", { type: "session_shutdown" }, ctx);
		const afterShutdown = await emitContextMessages(harness, ctx, turn1);
		expect(afterShutdown).toEqual(turn1);

		// Completion clears anchor and stops injecting.
		await harness.emit("session_start", { type: "session_start" }, ctx);
		await harness.emit("agent_start", { type: "agent_start" }, ctx);
		await emitContextMessages(harness, ctx, turn1);
		await harness.tool("update_goal").execute("tc-done", { status: "complete" }, undefined, undefined, ctx);
		const afterComplete = await emitContextMessages(harness, ctx, turn1);
		expect(afterComplete).toEqual(turn1);
	});
});

function createHarness(): {
	tool(name: string): RegisteredTool;
	command(name: string): RegisteredCommand;
	emit(event: string, payload: EventPayload, ctx: GoalContext): Promise<void>;
	sentMessages: SentMessage[];
	results: unknown[];
} {
	const tools = new Map<string, RegisteredTool>();
	const commands = new Map<string, RegisteredCommand>();
	const handlers = new Map<string, EventHandler[]>();
	const sentMessages: SentMessage[] = [];
	const results: unknown[] = [];

	piGoalExtension(createExtensionApi(tools, commands, handlers, sentMessages));

	return {
		tool(name) {
			const tool = tools.get(name);
			if (tool === undefined) throw new Error(`tool not registered: ${name}`);
			return tool;
		},
		command(name) {
			const command = commands.get(name);
			if (command === undefined) throw new Error(`command not registered: ${name}`);
			return command;
		},
		async emit(event, payload, ctx) {
			for (const handler of handlers.get(event) ?? []) {
				results.push(await handler(payload, ctx));
			}
		},
		sentMessages,
		results,
	};
}

function createExtensionApi(
	tools: Map<string, RegisteredTool>,
	commands: Map<string, RegisteredCommand>,
	handlers: Map<string, EventHandler[]>,
	sentMessages: SentMessage[],
): ExtensionAPI {
	return {
		on(event, handler) {
			const eventHandlers = handlers.get(event) ?? [];
			eventHandlers.push((payload, ctx) => handler(payload as never, ctx as never));
			handlers.set(event, eventHandlers);
		},
		registerTool(tool) {
			tools.set(tool.name, {
				name: tool.name,
				description: tool.description,
				parameters: tool.parameters,
				execute(toolCallId, params, signal, onUpdate, ctx) {
					return tool.execute(toolCallId, params as never, signal, onUpdate, ctx as never);
				},
			});
		},
		registerCommand(name, options) {
			commands.set(name, {
				handler(args, ctx) {
					return options.handler(args, ctx as never);
				},
			});
		},
		registerShortcut() {},
		registerFlag() {},
		getFlag() {
			return undefined;
		},
		registerMessageRenderer() {},
		sendMessage(message, options) {
			sentMessages.push({
				message: {
					customType: message.customType,
					content: String(message.content),
					display: message.display,
				},
				options: options ?? {},
			});
		},
		sendUserMessage() {},
		appendEntry() {},
		setSessionName() {},
		getSessionName() {
			return undefined;
		},
		setLabel() {},
		async exec() {
			return { stdout: "", stderr: "", code: 0, killed: false };
		},
		getActiveTools() {
			return [];
		},
		getAllTools() {
			return [];
		},
		setActiveTools() {},
		getCommands() {
			return [];
		},
		async setModel() {
			return false;
		},
		getThinkingLevel() {
			return "medium";
		},
		setThinkingLevel() {},
		registerProvider() {},
		unregisterProvider() {},
		events: {
			emit() {},
			on() {
				return () => {};
			},
		},
	};
}

type ContextOptions = {
	hasUI?: boolean;
	ui?: MockUi;
	isIdle?: boolean;
	hasPendingMessages?: boolean;
};

async function createContext(threadId: string, options: ContextOptions = {}): Promise<GoalContext> {
	const sessionDir = await mkdtemp(join(tmpdir(), "pi-goal-extension-"));
	tempDirs.push(sessionDir);
	return {
		hasUI: options.hasUI ?? false,
		ui: options.ui ?? createMockUi(),
		cwd: sessionDir,
		sessionManager: {
			getSessionFile: () => join(sessionDir, "session.json"),
			getSessionDir: () => sessionDir,
			getSessionId: () => threadId,
		},
		isIdle: () => options.isIdle ?? true,
		hasPendingMessages: () => options.hasPendingMessages ?? false,
	};
}

function createMockUi(
	options: { selectResponses?: (string | undefined)[]; confirmResponses?: boolean[] } = {},
): MockUi {
	const selectResponses = [...(options.selectResponses ?? [])];
	const confirmResponses = [...(options.confirmResponses ?? [])];
	return {
		selectCalls: [],
		confirmCalls: [],
		notifyCalls: [],
		async select(title, choices) {
			this.selectCalls.push({ title, options: choices });
			return selectResponses.shift();
		},
		async confirm(title, message) {
			this.confirmCalls.push({ title, message });
			return confirmResponses.shift() ?? false;
		},
		notify(message, type) {
			this.notifyCalls.push({ message, type });
		},
		setWidget() {},
		setStatus() {},
		setFooter() {},
	};
}

function refForContext(ctx: GoalContext): GoalStoreRef {
	return {
		baseDir: join(ctx.sessionManager.getSessionDir(), "extensions", "goal"),
		threadId: ctx.sessionManager.getSessionId(),
	};
}

function toolResultText(result: ToolResult): string {
	const firstContent = result.content[0];
	if (firstContent?.type !== "text") throw new Error("tool result had no text content");
	return firstContent.text;
}
