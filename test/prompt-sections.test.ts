import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

// Extension prompt text goes in a named snake_case section; returning `systemPrompt` freezes the prompt.
const ROOT = resolve(import.meta.dirname, "..");
const SYSTEM_PROMPT_REPLAY = new Set(["extensions/herdr-btw/index.ts"]);
const sources = execFileSync("git", ["ls-files", "extensions/*.ts", "extensions/**/*.ts"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((file) => file && !/\.test\.ts$|\/test\//.test(file));

it("checks prompt sections in every tracked extension source", () => {
  expect(sources.length).toBeGreaterThan(0);
  for (const file of sources) {
    const text = readFileSync(resolve(ROOT, file), "utf8");
    const keys = [...text.matchAll(/sections(?:\.(\w+)|\[\s*["']([^"']+)["']\s*\])\s*=[^=]/g)].map((m) => m[1] ?? m[2]);
    for (const key of keys) expect.soft(key, `${file}: name prompt sections in snake_case after the extension id`).toMatch(/^[a-z]+(_[a-z]+)*$/);
    if (text.includes("before_agent_start") && !SYSTEM_PROMPT_REPLAY.has(file)) {
      expect.soft(text, `${file}: set event.systemPromptOptions.sections.<id>; never return systemPrompt`).not.toMatch(/return\s*\{[^}]*\bsystemPrompt\s*:/);
    }
  }
});
