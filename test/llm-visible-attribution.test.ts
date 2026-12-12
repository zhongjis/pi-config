import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Upstream provenance belongs only in maintainer-facing files (AGENTS.md, README.md, docs/, code comments).
const ROOT = resolve(import.meta.dirname, "..");
const MAINTAINER_FILES = new Set(["AGENTS.md", "README.md", "MODEL-FAMILIES.md"]);
const LLM_VISIBLE = /^(agents|modes|agent-graphs)\/.*\.(md|json|ya?ml)$|^extensions\/[^/]+\/skills\/.*\.md$/;
const BANNED: RegExp[] = [
  /oh-my-openagent/i,
  /(?<![.\w/-])omo(?![\w/-])/i,
  /opencode(?!-go\/)/i,
  /senpi/i,
  /\b(oracle|prometheus|sisyphus|hephaestus)\b/i,
  /inspired by/i,
];

// Frontmatter keys other than `description` are loader metadata, not prompt text.
function promptText(text: string): string {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return text;
  const description = match[1].split("\n").filter((line) => /^description:/.test(line));
  return [...description, text.slice(match[0].length)].join("\n");
}

const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((file) => LLM_VISIBLE.test(file) && !MAINTAINER_FILES.has(basename(file)) && !file.includes("/agents/openai.yaml"));

describe("LLM-visible content carries no upstream attribution", () => {
  it("scans prompt files", () => expect(files.length).toBeGreaterThan(20));

  it.each(files)("%s", (file) => {
    const lines = promptText(readFileSync(resolve(ROOT, file), "utf8")).split("\n");
    const hits = lines.flatMap((line, index) =>
      BANNED.some((pattern) => pattern.test(line)) ? [`${index + 1}: ${line.trim()}`] : [],
    );
    expect(hits, "Move upstream provenance to AGENTS.md, README.md, docs/, or a code comment").toEqual([]);
  });
});
