import { describe, expect, it, vi } from "vitest";
import { type HerdrAppExec, resolveHerdrAppPaneName } from "../herdr-app.mjs";

const block = (terminal: string, id: string, title?: string) => ({ type: "block", id, content: { terminal }, ...(title === undefined ? {} : { title }) });
const document = (nodes: readonly unknown[]) => JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: { spaces: [{ tabs: [{ root: { children: nodes } }] }] }, version: 3 } });
const result = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });

describe("resolveHerdrAppPaneName", () => {
  it.each([undefined, "", "[w] investigating", "personal name"])("reads the exact nested pane and its title %j", async (name) => {
    const exec = vi.fn<HerdrAppExec>().mockResolvedValue(result(document([
      block("t-focused", "p-focused", "different name"),
      { children: [{ children: [block("t-current", "p-current", name)] }] },
    ])));
    expect(await resolveHerdrAppPaneName(exec, "t-current")).toEqual({ paneId: "p-current", name });
    expect(exec.mock.calls[0]?.[1].at(-1)).toBe(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "doc.get", params: { name: "herdr-app" } }));
  });
  it.each([
    "not json", "null", "{}", '{"error":{"code":-1}}',
    document([block("t-other", "p-other")]),
    document([block("t-current", "p-first"), block("t-current", "p-second")]),
    document([block("t-current", "")]),
    document([{ ...block("t-current", "p-current"), title: 42 }]),
  ])("skips missing, ambiguous or malformed pane data %s", async (stdout) => {
    const exec = vi.fn<HerdrAppExec>().mockResolvedValue(result(stdout));
    expect(await resolveHerdrAppPaneName(exec, "t-current")).toBeUndefined();
  });
  it("skips a refused document read", async () => {
    const exec = vi.fn<HerdrAppExec>().mockResolvedValue(result(document([block("t-current", "p-current")]), 1));
    expect(await resolveHerdrAppPaneName(exec, "t-current")).toBeUndefined();
  });
});
