import type { Mode } from "./types.js";

export const MODES: Mode[] = ["kuafu"];

export const MODE_ALIASES: Record<string, Mode> = {
  build: "kuafu",
};

export const MODE_META: Record<Mode, { alias?: string; label: string }> = {
  kuafu: { alias: "build", label: "Kua Fu 夸父 (build)" },
};

// Color scheme (24-bit ANSI)
export const MODE_COLORS: Record<Mode, string> = {
  kuafu: "\x1b[38;2;0;206;209m", // #00CED1 — dark turquoise (夸父)
};

export const RESET = "\x1b[0m";

/** Modes-owned, always-active policy tool that hides ungranted tool declarations. */
export const MODE_TOOL_CEILING_NAME = "mode_tool_ceiling";
