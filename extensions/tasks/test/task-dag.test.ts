import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskStore } from "../src/task-store.js";

function task(id: string, blocks: string[] = [], blockedBy: string[] = []) {
  return {
    id,
    subject: `Task ${id}`,
    description: "Desc",
    status: "pending",
    metadata: {},
    blocks,
    blockedBy,
    createdAt: 1,
    updatedAt: 1,
  };
}

function pandaWarnPayloads(spy: ReturnType<typeof vi.spyOn>): Array<Record<string, unknown>> {
  return spy.mock.calls
    .filter((args) => args[0] === "[panda-warn]")
    .map((args) => JSON.parse(args[1] as string));
}

describe("TaskStore DAG load-time quarantine", () => {
  let tempDir: string;
  let filePath: string;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "pi-tasks-dag-"));
    filePath = join(tempDir, "state.json");
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("drops bad stored edges, preserves good edges, and writes forensic artifact", () => {
    writeFileSync(filePath, JSON.stringify({
      nextId: 5,
      tasks: [
        task("1", ["2", "999"]),
        task("2", ["3", "2"]),
        task("3", ["1"]),
        task("4", [], ["999"]),
      ],
    }), "utf-8");

    const store = new TaskStore(filePath);

    expect(store.list().map((item) => item.id)).toEqual(["1", "2", "3", "4"]);
    expect(store.get("1")!.blocks).toEqual(["2"]);
    expect(store.get("2")!.blockedBy).toEqual(["1"]);
    expect(store.get("2")!.blocks).toEqual(["3"]);
    expect(store.get("3")!.blockedBy).toEqual(["2"]);
    expect(store.get("3")!.blocks).toEqual([]);
    expect(store.get("4")!.blockedBy).toEqual([]);

    const artifactPath = `${filePath}.quarantined-edges.json`;
    expect(existsSync(artifactPath)).toBe(true);
    const artifact = JSON.parse(readFileSync(artifactPath, "utf-8"));
    expect(artifact.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: "1", to: "999", reason: "dangling-target", source: "blocks" }),
      expect.objectContaining({ from: "2", to: "2", reason: "self-loop", source: "blocks" }),
      expect.objectContaining({ from: "3", to: "1", reason: "cycle", source: "blocks" }),
      expect.objectContaining({ from: "999", to: "4", reason: "dangling-target", source: "blockedBy" }),
    ]));

    const persisted = JSON.parse(readFileSync(filePath, "utf-8"));
    expect(persisted.tasks.find((item: { id: string }) => item.id === "3").blocks).toEqual([]);

    const warnPayloads = pandaWarnPayloads(warnSpy);
    expect(warnPayloads).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "tasks.dag.edge-quarantine", from: "3", to: "1", reason: "cycle" }),
      expect.objectContaining({ code: "tasks.dag.edge-quarantine", from: "1", to: "999", reason: "dangling-target" }),
    ]));
  });
});

describe("TaskStore DAG self-loop rejection", () => {
  let store: TaskStore;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    store = new TaskStore();
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("rejects addBlocks self-loops before persistence", () => {
    store.create("Self", "Desc");

    const { changedFields, warnings } = store.update("1", { addBlocks: ["1"] });

    expect(store.get("1")!.blocks).toEqual([]);
    expect(store.get("1")!.blockedBy).toEqual([]);
    expect(changedFields).not.toContain("blocks");
    expect(warnings).toContain("edge rejected: self-loop #1 -> #1");
    expect(pandaWarnPayloads(warnSpy)).toContainEqual(expect.objectContaining({
      code: "tasks.dag.edge-rejected",
      from: "1",
      to: "1",
      reason: "self-loop",
    }));
  });

  it("rejects addBlockedBy self-loops before persistence", () => {
    store.create("Self", "Desc");

    const { changedFields, warnings } = store.update("1", { addBlockedBy: ["1"] });

    expect(store.get("1")!.blocks).toEqual([]);
    expect(store.get("1")!.blockedBy).toEqual([]);
    expect(changedFields).not.toContain("blockedBy");
    expect(warnings).toContain("edge rejected: self-loop #1 -> #1");
    expect(pandaWarnPayloads(warnSpy)).toContainEqual(expect.objectContaining({
      code: "tasks.dag.edge-rejected",
      from: "1",
      to: "1",
      reason: "self-loop",
    }));
  });
});

/**
 * Regression: transitive dependency cycle detection.
 *
 * This test asserts that creating the closing edge of a transitive cycle is
 * rejected (edge NOT persisted).
 *
 * Uses TaskStore directly: this is the same public-path wrapper that
 * task-store.test.ts uses to exercise TaskCreate/TaskUpdate tool surfaces
 * (the tools in src/index.ts are thin adapters over store.create/store.update).
 */

describe("TaskStore transitive cycle rejection (regression)", () => {
  let store: TaskStore;

  beforeEach(() => {
    store = new TaskStore(); // in-memory, fast
  });

  it("rejects insertion that closes a transitive 3-cycle A→B→C→A", () => {
    // TaskCreate path: build three tasks.
    const a = store.create("A", "node A");
    const b = store.create("B", "node B");
    const c = store.create("C", "node C");
    expect([a.id, b.id, c.id]).toEqual(["1", "2", "3"]);

    // TaskUpdate.addBlocks path: build chain A→B→C with no cycle.
    const r1 = store.update(a.id, { addBlocks: [b.id] });
    expect(r1.warnings).toEqual([]);
    const r2 = store.update(b.id, { addBlocks: [c.id] });
    expect(r2.warnings).toEqual([]);

    // Closing edge C→A creates transitive cycle A→B→C→A.
    // Expected: rejected — edge not added AND warning surfaced.
    const r3 = store.update(c.id, { addBlocks: [a.id] });

    // Primary assertion: closing edge must NOT be persisted.
    expect(store.get(c.id)!.blocks).not.toContain(a.id);
    expect(store.get(a.id)!.blockedBy).not.toContain(c.id);

    // Secondary assertion: a cycle warning must mention transitive/cycle.
    expect(r3.warnings.some(w => /cycle/i.test(w))).toBe(true);
  });
});
