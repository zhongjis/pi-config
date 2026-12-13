/**
 * Policy lint over the real mode and agent frontmatter: tool grants, delegation
 * targets, and fallback-chain providers that saved graphs and roles depend on.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { type AccessRule, resolveToolAccess } from "../../lib/active-tools.js";
import { parseAgentMarkdown } from "../../lib/agent-frontmatter.js";

const ROOT = resolve(import.meta.dirname, "../../..");
const load = (kind: "modes" | "agents", name: string) =>
  parseAgentMarkdown(readFileSync(join(ROOT, kind, name, "default.md"), "utf8"), { kind: kind === "modes" ? "mode" : "subagent" });
const names = (kind: "modes" | "agents") =>
  readdirSync(join(ROOT, kind), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

const CANDIDATES = [
  { name: "imagegen", extensionIds: ["imagegen"] },
  ...["agent_graph", "get_agent_result", "resolve_agent_graph_gate"].map((name) => ({ name, extensionIds: ["subagents"] })),
  { name: "edit", extensionIds: [] },
  { name: "write", extensionIds: [] },
];
const tools = (rules: AccessRule[]) => resolveToolAccess(rules, CANDIDATES, { allowNesting: true }).allowed;

function delegates(rules: AccessRule[], agent: string): boolean {
  let allowed = false;
  for (const rule of rules) if (rule.selector === "@all" || rule.selector === agent) allowed = rule.sign === "+";
  return allowed;
}

const GRAPH_AGENTS = ["wenchang", "chengfeng", "cangjie"];
const DEEP_PLAN_AGENTS = ["xuannv", "direnjie", "yanluo", "taishang"];

describe("mode frontmatter policy", () => {
  it.each(["kuafu", "houtu"])("%s grants imagegen and graph tools and the saved-graph agents", (mode) => {
    const config = load("modes", mode);
    const allowed = tools(config.toolRules);
    for (const name of ["imagegen", "agent_graph", "get_agent_result", "resolve_agent_graph_gate"]) expect(allowed).toContain(name);
    for (const agent of GRAPH_AGENTS) expect(delegates(config.delegationRules, agent), agent).toBe(true);
  });

  it("kuafu delegates to every deep-plan agent", () => {
    const { delegationRules } = load("modes", "kuafu");
    for (const agent of DEEP_PLAN_AGENTS) expect(delegates(delegationRules, agent), agent).toBe(true);
  });

  it("fuxi denies imagegen, graph launch, graph gates, and cangjie", () => {
    const config = load("modes", "fuxi");
    const allowed = tools(config.toolRules);
    for (const name of ["imagegen", "agent_graph", "resolve_agent_graph_gate"]) expect(allowed).not.toContain(name);
    expect(delegates(config.delegationRules, "cangjie")).toBe(false);
  });
});

describe("fleet frontmatter policy", () => {
  const fleet = [...names("modes").map((n) => ["modes", n] as const), ...names("agents").map((n) => ["agents", n] as const)];

  it.each(fleet)("%s/%s tools start from +@all and models avoid openai-codex", (kind, name) => {
    const config = load(kind, name);
    expect(config.toolRules[0]).toEqual({ sign: "+", selector: "@all" });
    expect(config.model ?? "", "use cliproxyapi for Codex models").not.toMatch(/(^|,)\s*openai-codex\//);
  });

  it.each(names("agents"))("agents/%s: read-only guard means no edit/write; programming workers never delegate", (name) => {
    const config = load("agents", name);
    if (config.smartGuard === "bash-read-only-v1") {
      const allowed = tools(config.toolRules);
      expect(allowed).not.toContain("edit");
      expect(allowed).not.toContain("write");
    }
    if (config.preloadSkills.includes("programming")) expect(config.delegationRules).toEqual([]);
  });

  it.each(names("agents"))("agents/%s: system_instructions prompt mode and tool-providing extensions only", (name) => {
    const config = load("agents", name);
    const loads = (id: string) => delegates(config.extensionRules, id);
    expect(config.promptMode, "custom Subagents inherit AGENTS.md without parent identity").toBe("system_instructions");
    expect(loads("filter-outputs")).toBe(true);
    for (const id of ["smart-tool-guards", "session-local", "fast"]) expect(loads(id), `${id} is runner-injected`).toBe(false);
    const allowed = resolveToolAccess(config.toolRules, [{ name: "bash", extensionIds: [] }], { allowNesting: true }).allowed;
    if (allowed.has("bash")) for (const id of ["better-bash-tool", "rtk", "direnv"]) expect(loads(id), `bash needs ${id}`).toBe(true);
    if (loads("pi-web-access")) expect(loads("profiles"), "external research tools need profiles").toBe(true);
  });
});
