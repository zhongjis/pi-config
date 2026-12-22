import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createMockContext } from "../../../test/fixtures/mock-context.js";
import { createMockPi } from "../../../test/fixtures/mock-pi.js";
import { GOAL_ACCESS_ENTRY, GOAL_TOOL_NAMES, goalToolAccess } from "../src/goal/access.js";
import { goalStoreRef } from "../src/goal/context.js";
import { createGoal, goalFilePath, updateGoal } from "../src/goal/store.js";
import { GOAL_STATUS_VALUES } from "../src/goal/types.js";
import goalExtension from "../src/index.js";

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });
async function context() {
	const dir = await mkdtemp(join(tmpdir(), "goal-access-"));
	dirs.push(dir);
	const entries: Array<{ type: "custom"; customType: string; data: unknown }> = [];
	const ctx = createMockContext();
	ctx.sessionManager.getSessionDir = () => dir;
	ctx.sessionManager.getSessionFile = () => join(dir, "session.jsonl");
	return { ...ctx, sessionManager: { ...ctx.sessionManager, getEntries: () => entries }, entries };
}

describe("Goal-owned tool access", () => {
	it("requires session-matching activation, never inherited access", async () => {
		const ctx = await context();
		expect(await goalToolAccess(ctx as never)).toEqual([]);
		ctx.entries.push({ type: "custom", customType: GOAL_ACCESS_ENTRY, data: { sessionId: "other" } });
		expect(await goalToolAccess(ctx as never)).toEqual([]);
		ctx.entries.push({ type: "custom", customType: GOAL_ACCESS_ENTRY, data: { sessionId: ctx.sessionManager.getSessionId() } });
		expect(await goalToolAccess(ctx as never)).toEqual(GOAL_TOOL_NAMES);
	});
	it.each(GOAL_STATUS_VALUES)("restores %s without changing lifecycle", async (status) => {
		const ctx = await context();
		const ref = goalStoreRef(ctx);
		await createGoal(ref, "Fixture");
		await updateGoal(ref, { status, ...(status === "blocked" ? { blockedReason: "Fixture blocker" } : {}) });
		expect(await goalToolAccess(ctx as never)).toEqual(status === "complete" ? [] : ["get_goal", "update_goal"]);
	});
	it("propagates lookup errors rather than inventing fresh state", async () => {
		const ctx = await context();
		const ref = goalStoreRef(ctx);
		await createGoal(ref, "Fixture");
		await writeFile(goalFilePath(ref), "invalid");
		await expect(goalToolAccess(ctx as never)).rejects.toThrow(SyntaxError);
	});
	it("never replays legacy bootstrap messages", async () => {
		const ctx = await context();
		const mock = createMockPi();
		goalExtension(mock.pi as never);
		await mock.fireLifecycle("session_start", {}, ctx);
		const user = { role: "user", content: "task" };
		const messages = [{ role: "custom", customType: "pi-goal-bootstrap", content: "legacy", display: false }, user];
		const contextHook = mock.lifecycleHandlers.get("context")![0];
		expect(await contextHook({ messages }, ctx)).toEqual({ messages: [user] });
	});
});
