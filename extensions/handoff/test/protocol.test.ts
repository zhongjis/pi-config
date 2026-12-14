import { describe, expect, it, vi } from "vitest";

vi.mock("@earendil-works/pi-ai", () => ({
  complete: vi.fn(),
}));

vi.mock("@earendil-works/pi-coding-agent", () => ({
  BorderedLoader: class {},
  convertToLlm: (messages: unknown) => messages,
  serializeConversation: () => "[]",
}));

import { parseHandoffArgs } from "../runtime.js";

describe("handoff argument parsing", () => {
  it("parses named flags and defaults", () => {
    const parsed = parseHandoffArgs('-mode build -no-summarize "ship feature"');
    expect(parsed).toEqual({
      ok: true,
      value: {
        goal: "ship feature",
        mode: "kuafu",
        summarize: false,
      },
    });
  });

  it("decodes JSON-stringified goals for command-ready handoff prompts", () => {
    const goal = "Line one\nLine two";
    const parsed = parseHandoffArgs(`-mode kuafu -no-summarize ${JSON.stringify(goal)}`);
    expect(parsed).toEqual({
      ok: true,
      value: {
        goal,
        mode: "kuafu",
        summarize: false,
      },
    });
  });
});
