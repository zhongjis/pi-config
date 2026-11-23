import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockContext } from "../../../test/fixtures/mock-context.js";
import { createMockPi } from "../../../test/fixtures/mock-pi.js";
import { getPaneContext, parseHerdrSummary } from "../herdr.js";
import sessionSummaryExtension from "../index.js";

const summary = "Investigate railway deployment failure and identify the next debugging step";
beforeEach(() => {
	vi.stubEnv("HC_TERMINAL_ID", "t-current");
	vi.stubEnv("PI_CODING_AGENT_DIR", "/nonexistent-smart-sessions-test");
	vi.stubEnv("HERDR_ENV", "1");
	vi.stubEnv("HERDR_PANE_ID", "stale-native");
});
afterEach(() => vi.unstubAllEnvs());

describe("separate host title output", () => {
	it.each([
		["railway issue", "railway issue"],
		["user-managed-wayfinder", "user managed wayfinder"],
		["  user-managed-wayfinder railway issue  ", "user managed wayfinder railway"],
		["one\ttwo\nthree four five", "one two three four"],
	])("bounds whitespace and hyphen separated words in %s", (title, expected) => {
		expect(parseHerdrSummary(JSON.stringify({ summary, title }))).toEqual({ summary, title: expected });
	});
	it.each(["not json", "{}", '{"summary": 1, "title": "issue"}'])("rejects malformed model output %s", (text) => {
		expect(parseHerdrSummary(text)).toBeUndefined();
	});
});

function app(initialName?: string) {
	let name = initialName;
	return { exec: vi.fn<ExtensionAPI["exec"]>(async (command, args) => {
		if (command === "herdr-app") {
			const request: unknown = JSON.parse(args[2]);
			if (request && typeof request === "object" && "name" in request && typeof request.name === "string") name = request.name;
		}
		const stdout = command === "sh" ? JSON.stringify({ result: { value: { spaces: [{ tabs: [{ root: {
			children: [{ type: "block", id: "p-current", content: { terminal: "t-current" }, title: name }],
		} }] }] } } }) : '{"ok":true}';
		return { code: 0, stderr: "", killed: false, truncated: false, stdout };
	}) };
}

async function surface(exec = app().exec) {
	const insideHost = getPaneContext() !== undefined;
	const mock = createMockPi();
	const setSessionName = vi.fn();
	const streamSimple = vi.fn(() => ({ result: async () => ({
		stopReason: "stop", content: [{ type: "text", text: insideHost
			? JSON.stringify({ summary, title: "railway issue" }) : summary }],
	}) }));
	const base = createMockContext();
	const ctx = {
		...base, mode: "tui", cwd: "/nonexistent-smart-sessions-test",
		sessionManager: { ...base.sessionManager, getBranch: () => [{ type: "message", message: { role: "user", content: "Debug the railway deployment" } }] },
		modelRegistry: { ...base.modelRegistry, find: () => base.model, hasConfiguredAuth: () => true, streamSimple },
	};
	Reflect.apply(sessionSummaryExtension, undefined, [{ ...mock.pi, exec, setSessionName, getSessionName: () => "" }]);
	await mock.fireLifecycle("session_start", {}, ctx);
	expect(streamSimple).not.toHaveBeenCalled();
	expect(exec).not.toHaveBeenCalled();
	await mock.fireLifecycle("agent_end", {}, ctx);
	for (let i = 0; i < 20; i++) await Promise.resolve();
	return { mock, ctx, exec, streamSimple, setSessionName };
}

describe("mocked lifecycle surface", () => {
	it("updates app and Pi separately in one existing call, retaining debounce", async () => {
		const { mock, ctx, exec, streamSimple, setSessionName } = await surface();
		expect(setSessionName).toHaveBeenCalledWith(summary);
		expect(exec).toHaveBeenLastCalledWith("herdr-app", ["do", "pane.rename", JSON.stringify({ pane: "p-current", name: "[w] railway issue" })], { timeout: 3000 });
		await mock.fireLifecycle("agent_end", {}, ctx);
		expect(streamSimple).toHaveBeenCalledTimes(1);
	});
	it("names a debounced final turn once the debounce window ends", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
		try {
			const { mock, ctx, streamSimple } = await surface();
			await mock.fireLifecycle("agent_end", {}, ctx);
			await mock.fireLifecycle("agent_end", {}, ctx);
			expect(streamSimple).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(61_000);
			expect(streamSimple).toHaveBeenCalledTimes(2);
			await mock.fireLifecycle("session_shutdown", { reason: "quit" });
		} finally {
			vi.useRealTimers();
		}
	});
	it("drops the trailing summary on shutdown", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
		try {
			const { mock, ctx, streamSimple } = await surface();
			await mock.fireLifecycle("agent_end", {}, ctx);
			await mock.fireLifecycle("session_shutdown", { reason: "quit" });
			await vi.advanceTimersByTimeAsync(61_000);
			expect(streamSimple).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});
	it("uses plain summaries when only stale native environment variables remain", async () => {
		vi.stubEnv("HC_TERMINAL_ID", "");
		expect(getPaneContext()).toBeUndefined();
		const { exec, streamSimple, setSessionName } = await surface();
		expect(setSessionName).toHaveBeenCalledWith(summary);
		expect(streamSimple).toHaveBeenCalledTimes(1);
		expect(exec).not.toHaveBeenCalled();
	});
});

describe("pane name cleanup on shutdown", () => {
	it.each(["quit", "new", "resume", "fork"])("clears its own name on %s", async (reason) => {
		const { mock, exec } = await surface();
		await mock.fireLifecycle("session_shutdown", { reason });
		expect(exec).toHaveBeenLastCalledWith("herdr-app", ["do", "pane.rename", JSON.stringify({ pane: "p-current", name: "" })], { timeout: 3000 });
	});
	it("leaves a person-named pane untouched throughout the session", async () => {
		const { mock, exec } = await surface(app("personal workspace").exec);
		const calls = exec.mock.calls.length;
		await mock.fireLifecycle("session_shutdown", { reason: "quit" });
		expect(exec).toHaveBeenCalledTimes(calls);
		expect(exec.mock.calls.every(call => call[0] === "sh")).toBe(true);
	});
	it("keeps the name across reload", async () => {
		const { mock, exec } = await surface();
		const calls = exec.mock.calls.length;
		await mock.fireLifecycle("session_shutdown", { reason: "reload" });
		expect(exec).toHaveBeenCalledTimes(calls);
	});
	it("never touches the host when it never named", async () => {
		const { exec } = app();
		const mock = createMockPi();
		Reflect.apply(sessionSummaryExtension, undefined, [{ ...mock.pi, exec }]);
		await mock.fireLifecycle("session_shutdown", { reason: "quit" });
		expect(exec).not.toHaveBeenCalled();
	});
});
