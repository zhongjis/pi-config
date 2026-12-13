import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const docs = tracked.filter((file) => file === "AGENTS.md" || file.endsWith("/AGENTS.md"));
const markdown = tracked.filter((file) => file.endsWith(".md") && !file.includes("/fixtures/"));

function nearestParentDoc(doc: string): string | undefined {
  for (let dir = dirname(dirname(doc)); ; dir = dirname(dir)) {
    const candidate = dir === "." ? "AGENTS.md" : join(dir, "AGENTS.md");
    if (docs.includes(candidate)) return candidate;
    if (dir === ".") return undefined;
  }
}

function childIndex(doc: string): string {
  const text = readFileSync(resolve(ROOT, doc), "utf8");
  const start = text.indexOf("## Child DOX Index");
  return start < 0 ? "" : text.slice(start);
}

function relativeLinks(file: string): string[] {
  const text = readFileSync(resolve(ROOT, file), "utf8").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((match) => match[1].split("#")[0])
    .filter((target) => target && !/^[a-z]+:/i.test(target));
}

describe("DOX hierarchy", () => {
  it("lists each child in its nearest parent's Child DOX Index", () => {
    expect(docs).toContain("AGENTS.md");
    for (const doc of docs) {
      if (doc === "AGENTS.md") continue;
      const parent = nearestParentDoc(doc);
      if (!parent) throw new Error(`Missing parent for ${doc}`);
      const link = relative(dirname(parent), doc);
      expect.soft(childIndex(parent), `Add [${link}](${link}) to ${parent} Child DOX Index`).toContain(`(${link})`);
    }
  });

  it("checks relative links in every tracked Markdown file outside fixtures", () => {
    for (const file of markdown) {
      const broken = relativeLinks(file).filter((target) => !existsSync(resolve(ROOT, dirname(file), decodeURI(target))));
      expect.soft(broken, file).toEqual([]);
    }
  });
});
