import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Type } from "typebox";
import { createTestSession, says, when, type TestSession } from "./helpers/faux-session.js";

describe("faux-session tool registry mocks", () => {
	const sessions: TestSession[] = [];

	afterEach(() => {
		for (const session of sessions) session.dispose();
		sessions.length = 0;
	});

	it("reuses only a disposed session’s empty workspace", async () => {
		const first = await createTestSession();
		sessions.push(first);
		const marker = join(first.cwd, "marker");
		writeFileSync(marker, "first");
		const second = await createTestSession();
		sessions.push(second);
		expect(second.cwd).not.toBe(first.cwd);

		first.dispose();
		const next = await createTestSession();
		sessions.push(next);
		expect(next.cwd).toBe(first.cwd);
		expect(existsSync(marker)).toBe(false);
		first.dispose();
		expect(existsSync(next.cwd)).toBe(true);
	});

	it("rejects when an extension rebuilds the tool registry during the turn", async () => {
		const session = await createTestSession({
			mockTools: { bash: "mocked" },
			extensionFactories: [
				(pi) => {
					pi.on("before_agent_start", () => {
						pi.registerTool({
							name: "registry_rebuild_probe",
							label: "registry rebuild probe",
							description: "Registered during the turn to rebuild the tool registry.",
							parameters: Type.Object({}),
							execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} }),
						});
					});
				},
			],
		});
		sessions.push(session);

		await expect(session.run(when("probe", [says("ok")]))).rejects.toThrow(
			/pi rebuilt the tool registry during the turn so mocks may have been bypassed/,
		);
	});
});
