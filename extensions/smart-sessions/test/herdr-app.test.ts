import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPaneName, getPaneContext, namePane } from "../herdr.js";
import { parseHerdrAppPanes } from "../../lib/herdr-app.mjs";

beforeEach(() => {
  vi.stubEnv("HC_TERMINAL_ID", "t-current");
  vi.stubEnv("HERDR_ENV", "1");
  vi.stubEnv("HERDR_PANE_ID", "stale-native");
});
afterEach(() => vi.unstubAllEnvs());
const layout = (name: string, terminal = "t-current", app?: string) => JSON.stringify({ spaces: [{ tabs: [
  { id: "tab-focused", name: "manual focused", terminals: [{ terminal: "t-other", pane: "p-other" }] },
  { id: "tab-current", name, terminals: [{ terminal, pane: "p-current", app }] },
] }] });

describe("herdr-app layout parsing", () => {
  it.each([
    { id: "", terminal: "t-current", pane: "p-current" },
    { id: "tab-current", terminal: "", pane: "p-current" },
    { id: "tab-current", terminal: "t-current", pane: "" },
  ])("rejects empty identifiers: %j", ({ id, terminal, pane }) => {
    expect(parseHerdrAppPanes(JSON.stringify({ spaces: [{ tabs: [{ id, name: "1", terminals: [{ terminal, pane }] }] }] }))).toBeUndefined();
  });
  it("accepts an empty display name with usable identifiers", () => {
    expect(parseHerdrAppPanes(layout(""))?.[1]).toEqual({ terminalId: "t-current", paneId: "p-current", tabId: "tab-current", tabName: "" });
  });
  it("rejects malformed nested terminal data", () => {
    expect(parseHerdrAppPanes('{"spaces":[{"tabs":[{"id":"tab","name":"1","terminals":[{}]}]}]}')).toBeUndefined();
  });
});

const document = (name?: string, terminal = "t-current") => JSON.stringify({ result: { value: { spaces: [{ tabs: [{ root: {
  children: [{ type: "block", id: "p-current", content: { terminal }, title: name }],
} }] }] } } });
const result = (stdout: string, code = 0) => ({ code, stdout, stderr: "", killed: false, truncated: false });
const context = { host: "herdr-app" as const, terminalId: "t-current" };

describe("per-pane session name", () => {
  it("targets the current HC terminal inside herdr-app", () => {
    expect(getPaneContext()).toEqual(context);
  });
  it.each([undefined, "", "[w] old title"])("names its own unnamed or agent-named pane %j", async (name) => {
    const exec = vi.fn<ExtensionAPI["exec"]>().mockResolvedValueOnce(result(document(name))).mockResolvedValue(result('{"ok":true}'));
    expect(await namePane({ exec }, context, "fix deployment")).toBe(true);
    expect(exec).toHaveBeenLastCalledWith("herdr-app", ["do", "pane.rename", JSON.stringify({ pane: "p-current", name: "[w] fix deployment" })], { timeout: 3000 });
  });
  it("clears an agent-written pane name with an explicit empty JSON name", async () => {
    const exec = vi.fn<ExtensionAPI["exec"]>().mockResolvedValueOnce(result(document("[w] fix deployment"))).mockResolvedValue(result('{"ok":true}'));
    await clearPaneName({ exec }, context);
    expect(exec).toHaveBeenLastCalledWith("herdr-app", ["do", "pane.rename", JSON.stringify({ pane: "p-current", name: "" })], { timeout: 3000 });
  });
  it.each(["personal name", "[w]", "[o] orchestrating"])("never renames or clears a person-set name %j", async (name) => {
    const exec = vi.fn<ExtensionAPI["exec"]>().mockResolvedValue(result(document(name)));
    expect(await namePane({ exec }, context, "fix deployment")).toBe(false);
    await clearPaneName({ exec }, context);
    expect(exec.mock.calls.every(call => call[0] === "sh")).toBe(true);
  });
  it("re-reads ownership before clearing after someone renames the pane", async () => {
    const exec = vi.fn<ExtensionAPI["exec"]>()
      .mockResolvedValueOnce(result(document()))
      .mockResolvedValueOnce(result('{"ok":true}'))
      .mockResolvedValueOnce(result(document("person took over")));
    await namePane({ exec }, context, "fix deployment");
    await clearPaneName({ exec }, context);
    expect(exec.mock.calls.filter(call => call[0] === "herdr-app")).toHaveLength(1);
  });
  it("skips an empty title without reading the host", async () => {
    const exec = vi.fn<ExtensionAPI["exec"]>();
    expect(await namePane({ exec }, context, "")).toBe(false);
    expect(exec).not.toHaveBeenCalled();
  });
  it.each([document(undefined, "t-other"), "not json"])("skips naming and clearing an unresolved pane %s", async (stdout) => {
    const exec = vi.fn<ExtensionAPI["exec"]>().mockResolvedValue(result(stdout));
    expect(await namePane({ exec }, context, "fix deployment")).toBe(false);
    await clearPaneName({ exec }, context);
    expect(exec.mock.calls.every(call => call[0] === "sh")).toBe(true);
  });
  it.each([1, 127])("reports an unavailable or refused rename (%i) without another host command", async (code) => {
    const exec = vi.fn<ExtensionAPI["exec"]>().mockResolvedValueOnce(result(document())).mockResolvedValue(result("", code));
    expect(await namePane({ exec }, context, "fix deployment")).toBe(false);
    expect(exec).toHaveBeenCalledTimes(2);
    expect(exec).toHaveBeenLastCalledWith("herdr-app", expect.any(Array), { timeout: 3000 });
  });
});
