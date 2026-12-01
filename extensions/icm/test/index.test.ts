import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockContext } from "../../../test/fixtures/mock-context.js";
import { createMockPi } from "../../../test/fixtures/mock-pi.js";
import icmExtension from "../index.js";

// Fake icm: logs "<argv>\t<stdin>" one record per call, answers --no-embeddings hook start/prompt with canned text.
const FAKE_ICM = `#!/bin/sh
input=$(cat)
case "$1 $2 $3" in
  "--no-embeddings hook prompt") [ -n "$FAKE_ICM_SLOW_PROMPT" ] && sleep 5 ;;
esac
printf '%s\\t%s\\n' "$*" "$(printf '%s' "$input" | tr '\\n' ' ')" >> "$FAKE_ICM_LOG"
case "$1 $2 $3" in
  "--no-embeddings hook start") printf '# ICM Wake-up\\n- wake fact\\n' ;;
  "--no-embeddings hook prompt") printf 'recalled: prompt fact\\n' ;;
  "config  ") printf '[extraction]\\n  enabled = %s\\n\\n[extraction.conversation]\\n  enabled = false\\n\\n[extraction.summarizer]\\n  provider = %s\\n\\n[consolidate.summarizer]\\n  provider = none\\n' "\${FAKE_ICM_EXTRACTION:-true}" "\${FAKE_ICM_PROVIDER:-none}" ;;
esac
`;

const ENV_KEYS = ["PATH", "FAKE_ICM_LOG", "FAKE_ICM_SLOW_PROMPT", "FAKE_ICM_PROVIDER", "FAKE_ICM_EXTRACTION"] as const;
let bin: string;
let dir: string;
let savedEnv: Record<string, string | undefined>;
let activeShutdown: (() => Promise<unknown>) | undefined;

function calls(): string[] {
	const log = join(dir, "icm.log");
	return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
}

async function setup(withIcm: boolean, overrides: Record<string, unknown> = {}) {
	if (withIcm) {
		process.env.PATH = [bin, savedEnv.PATH].join(delimiter);
	} else {
		process.env.PATH = ["/usr/bin", "/bin"].join(delimiter);
	}
	const mock = createMockPi();
	icmExtension(mock.pi as never);
	const ctx = { ...createMockContext(), cwd: dir, ...overrides };
	const handler = (name: string) => (mock.lifecycleHandlers.get(name) ?? [])[0];
	await handler("session_start")({ type: "session_start", reason: "startup" }, ctx);
	const beforeAgentStart = async (prompt: string) => {
		const event = { type: "before_agent_start", messageType: "user", prompt, systemPromptOptions: { sections: {} as Record<string, string> } };
		const result = await handler("before_agent_start")(event, ctx);
		return { sections: event.systemPromptOptions.sections, result };
	};
	const compact = (messages: unknown[]) =>
		handler("session_before_compact")({ type: "session_before_compact", preparation: { messagesToSummarize: messages, turnPrefixMessages: [] } }, ctx);
	const shutdown = () => handler("session_shutdown")({ type: "session_shutdown" }, ctx);
	activeShutdown = shutdown;
	return { beforeAgentStart, compact, shutdown };
}

beforeAll(() => {
	bin = mkdtempSync(join(tmpdir(), "icm-bin-"));
	writeFileSync(join(bin, "icm"), FAKE_ICM);
	chmodSync(join(bin, "icm"), 0o755);
	// Warm up: macOS scans a new executable on first exec, which can exceed the hook timeout.
	execFileSync(join(bin, "icm"), ["--version"], { input: "", env: { ...process.env, FAKE_ICM_LOG: "/dev/null" } });
});

afterAll(() => rmSync(bin, { recursive: true, force: true }));

beforeEach(() => {
	savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
	dir = mkdtempSync(join(tmpdir(), "icm-ext-"));
	process.env.FAKE_ICM_LOG = join(dir, "icm.log");
});

afterEach(async () => {
	await activeShutdown?.();
	activeShutdown = undefined;
	for (const key of ENV_KEYS) {
		if (savedEnv[key] === undefined) delete process.env[key];
		else process.env[key] = savedEnv[key];
	}
	rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe("icm extension", () => {
	it("is a complete no-op when icm is not on PATH", async () => {
		const { beforeAgentStart, compact } = await setup(false);
		const { sections, result } = await beforeAgentStart("what did we decide?");
		expect(sections).toStrictEqual({});
		expect(result).toBeUndefined();
		expect(compact([{ role: "assistant", content: [{ type: "text", text: "y".repeat(100) }] }])).toBeUndefined();
	});

	it("injects the wake-up pack as a prompt section and recalled context as a hidden message", async () => {
		const { beforeAgentStart } = await setup(true);
		const first = await beforeAgentStart("what did we decide about MCP?");
		expect(first.sections.icm).toBe("# ICM Wake-up\n- wake fact");
		expect(first.result).toStrictEqual({ message: { customType: "icm-recall", content: "recalled: prompt fact", display: false } });

		const second = await beforeAgentStart("next prompt");
		expect(second.sections.icm).toBe("# ICM Wake-up\n- wake fact");

		const log = calls();
		expect(log.filter((line) => line.startsWith("--no-embeddings hook start"))).toHaveLength(1);
		expect(log.find((line) => line.startsWith("--no-embeddings hook start"))).toContain(`"cwd":"${dir}"`);
		const prompts = log.filter((line) => line.startsWith("--no-embeddings hook prompt"));
		expect(prompts).toHaveLength(2);
		expect(prompts[0]).toContain('"prompt":"what did we decide about MCP?"');
	});

	it("bounds a hung prompt recall and still lets the turn start", async () => {
		process.env.FAKE_ICM_SLOW_PROMPT = "1";
		const { beforeAgentStart } = await setup(true);
		const { sections, result } = await beforeAgentStart("slow");
		expect(sections.icm).toContain("wake fact");
		expect(result).toBeUndefined();
		// ponytail: real 2 s HOOK_TIMEOUT_MS, not injectable; inject the timeout to drop this wait
	}, 10_000);

	it("queues the assistant transcript before compaction and drains it detached", async () => {
		const { compact } = await setup(true);
		const result = compact([
			{ role: "user", content: [{ type: "text", text: "user words ".repeat(10) }] },
			{ role: "assistant", content: [{ type: "text", text: "We decided to keep the icm extension lean." }, { type: "toolCall", id: "t", name: "bash", arguments: {} }] },
			{ role: "assistant", content: [{ type: "text", text: "Extraction never sends text to an LLM." }] },
		]);
		expect(result).toBeUndefined();

		await vi.waitFor(() => expect(calls().some((line) => line.startsWith("extract-pending --limit 30"))).toBe(true), { timeout: 5000 });
		const [enqueued] = calls().filter((line) => line.startsWith("extract --enqueue"));
		expect(enqueued).toContain("lean.");
		expect(enqueued).toContain("never sends text to an LLM");
		expect(enqueued).not.toContain("user words");
	});

	describe("with icm's summarizer set to auto", () => {
		const REPLY = [
			"Here are the durable facts:",
			"- The api service retries uploads three times.",
			"* (none)",
			"2. Builds run with `pnpm turbo build`.",
			"- No durable facts beyond these.",
		].join("\n");

		function modelRegistry(reply: string) {
			const prompts: string[] = [];
			const complete = vi.fn(async (_model: unknown, context: { messages: { content: { text: string }[] }[] }) => {
				prompts.push(context.messages[0].content[0].text);
				return { stopReason: "stop", content: [{ type: "text", text: reply }] };
			});
			return { prompts, complete, registry: { ...createMockContext().modelRegistry, hasConfiguredAuth: () => true, complete } };
		}

		const stores = () => calls().filter((line) => line.startsWith("store "));

		beforeEach(() => {
			process.env.FAKE_ICM_PROVIDER = "auto";
		});

		it("extracts the compacted assistant text natively without draining icm's queue", async () => {
			const { prompts, registry } = modelRegistry(REPLY);
			const { compact, shutdown } = await setup(true, { modelRegistry: registry });
			compact([{ role: "assistant", content: [{ type: "text", text: "We decided Pi acts as the icm extraction provider for its own sessions." }] }]);

			await shutdown();
			const topic = `context-${basename(dir)}`;
			expect(stores().map((line) => line.trimEnd())).toStrictEqual([
				`store -t ${topic} -c The api service retries uploads three times.`,
				`store -t ${topic} -c Builds run with \`pnpm turbo build\`.`,
			]);
			expect(prompts).toHaveLength(1);
			expect(prompts[0]).toContain("=== tool=compaction");
			expect(calls().some((line) => line.startsWith("extract"))).toBe(false);
		});

		it("runs one compaction extraction at a time", async () => {
			const storesSeenAtCall: number[] = [];
			const { complete, registry } = modelRegistry("- One durable fact.");
			complete.mockImplementation(async () => {
				storesSeenAtCall.push(stores().length);
				return { stopReason: "stop", content: [{ type: "text", text: "- One durable fact." }] };
			});
			const { compact, shutdown } = await setup(true, { modelRegistry: registry });
			compact([{ role: "assistant", content: [{ type: "text", text: "First compacted summary with enough characters to trigger extraction." }] }]);
			compact([{ role: "assistant", content: [{ type: "text", text: "Second compacted summary with enough characters to trigger extraction." }] }]);

			await shutdown();
			expect(stores()).toHaveLength(2);
			expect(storesSeenAtCall).toStrictEqual([0, 1]);
		});

		it("stores nothing for items saying nothing durable was found", async () => {
			const { registry } = modelRegistry("- (none)\n- Marker fact proves the reply was stored.");
			const { compact, shutdown } = await setup(true, { modelRegistry: registry });
			compact([{ role: "assistant", content: [{ type: "text", text: "Compacted assistant text with enough characters to trigger extraction." }] }]);

			await shutdown();
			expect(stores()).toHaveLength(1);
			expect(stores()[0]).toContain("-c Marker fact proves the reply was stored.");
		});

		it("skips models without configured auth", async () => {
			const { complete, registry } = modelRegistry(REPLY);
			const hasConfiguredAuth = vi.fn(() => false);
			const { compact, shutdown } = await setup(true, { modelRegistry: { ...registry, hasConfiguredAuth } });
			compact([{ role: "assistant", content: [{ type: "text", text: "Compacted assistant text with enough characters to trigger extraction." }] }]);

			await shutdown();
			expect(hasConfiguredAuth).toHaveBeenCalled();
			expect(complete).not.toHaveBeenCalled();
		});

		it("keeps queueing through icm when extraction is disabled", async () => {
			process.env.FAKE_ICM_EXTRACTION = "false";
			const { complete, registry } = modelRegistry(REPLY);
			const { compact } = await setup(true, { modelRegistry: registry });
			compact([{ role: "assistant", content: [{ type: "text", text: "Compacted assistant text with enough characters to trigger extraction." }] }]);

			await vi.waitFor(() => expect(calls().filter((line) => line.startsWith("extract --enqueue"))).toHaveLength(1), { timeout: 5000 });
			expect(complete).not.toHaveBeenCalled();
		});
	});
});
