import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import initExtension from "../src/index.js";
import { TaskStore } from "../src/task-store.js";
import { createMockPi } from "../../../test/fixtures/mock-pi.js";

// Drive the production entry without installing the real file sink so [panda-warn]
// output stays observable on the console.warn spy (and avoids writing to the real agent dir).
vi.mock("../../lib/warn.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/warn.js")>()),
  installPandaWarnFileSink: vi.fn(),
}));

beforeEach(() => { vi.stubEnv("PI_TASKS", "off"); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

function mockCtx() {
  return {
    model: { id: "test-model", name: "Test" },
    modelRegistry: {},
    sessionManager: {
      getSessionId: () => "session-1",
      getEntries: () => [],
    },
    ui: {
      setWidget() {},
      setStatus() {},
      notify() {},
    },
  };
}

function setup() {
  const { pi, tools } = createMockPi();
  initExtension(pi as never);
  const tool = tools.get("Task") as any;
  if (!tool) throw new Error("Task not registered");
  return { pi, execute: (params: unknown) => tool.execute("call-1", params, undefined, undefined, mockCtx()) };
}

function parsePandaWarns(warnSpy: ReturnType<typeof vi.spyOn>) {
  return warnSpy.mock.calls
    .filter((call: unknown[]) => call[0] === "[panda-warn]")
    .map((call: unknown[]) => JSON.parse(String(call[1])));
}

describe("claim-time blocker rejection", () => {
  it("rejects TaskUpdate claim when blocker is pending", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { execute } = setup();

    await execute({ op: "create", tasks: [{ subject: "Blocker", description: "Desc" }] });
    await execute({ op: "create", tasks: [{ subject: "Blocked", description: "Desc" }] });
    await execute({ op: "update", tasks: [{ taskId: "2", addBlockedBy: ["1"] }] });

    const statusClaim = await execute({ op: "update", tasks: [{ taskId: "2", status: "in_progress" }] });
    expect(statusClaim.isError).toBe(true);
    expect(statusClaim.content[0].text).toContain("tasks.claim.blocker-not-satisfied");
    const ownerClaim = await execute({ op: "update", tasks: [{ taskId: "2", owner: "agent-1" }] });
    expect(ownerClaim.isError).toBe(true);
    expect(ownerClaim.content[0].text).toContain("tasks.claim.blocker-not-satisfied");

    const task = await execute({ op: "get", taskId: "2" });
    expect(task.content[0].text).toContain("Status: pending");

    expect(parsePandaWarns(warnSpy)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "tasks.claim.rejected",
        taskId: "2",
        blockerId: "1",
        reason: "pending",
      }),
    ]));
  });
});

describe("dangling blocker claim semantics", () => {
  it("rejects TaskUpdate claim when blocker ID is missing", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const create = vi.spyOn(TaskStore.prototype, "create");
    const { execute } = setup();

    await execute({ op: "create", tasks: [{ subject: "Blocked", description: "Desc" }] });
    const created = create.mock.results[0];
    if (created.type !== "return") throw new Error("Task creation failed");
    created.value.blockedBy.push("999");

    const rejected = await execute({ op: "update", tasks: [{ taskId: "1", status: "in_progress" }] });
    expect(rejected.isError).toBe(true);
    expect(rejected.content[0].text).toContain("tasks.claim.blocker-not-satisfied");

    const task = await execute({ op: "get", taskId: "1" });
    expect(task.content[0].text).toContain("Status: pending");
    expect(parsePandaWarns(warnSpy)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "tasks.claim.rejected",
        taskId: "1",
        blockerId: "999",
        reason: "dangling",
      }),
    ]));
  });
});

async function callUpdateRpc(pi: ReturnType<typeof createMockPi>["pi"], params: Record<string, unknown>) {
  const requestId = "late-reply-test";
  return new Promise<any>((resolve) => {
    const unsubscribe = pi.events.on(`tasks:rpc:update:reply:${requestId}`, (reply: unknown) => {
      unsubscribe();
      resolve(reply);
    });
    pi.events.emit("tasks:rpc:update", { requestId, ...params });
  });
}

describe("tasks:rpc:update late reply guard", () => {
  it("drops RPC status regression after internal completion cleanup", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { pi, execute } = setup();

    await execute({
      op: "create",
      tasks: [{ subject: "Completed task", description: "Desc" }],
    });
    await execute({ op: "update", tasks: [{ taskId: "1", status: "completed" }] });

    const reply = await callUpdateRpc(pi, { taskId: "1", status: "pending" });

    expect(reply.success).toBe(true);
    expect(reply.data.changedFields).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(
      "[panda-warn]",
      expect.stringContaining("tasks.fsm.late-reply-dropped"),
    );

    const result = await execute({ op: "get", taskId: "1" });
    expect(result.content[0].text).toContain("Status: completed");
  });
});
