/**
 * Agent Modes Extension — Kua Fu (build).
 * Select via /mode, --mode, Tab, or Ctrl+Shift+M.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerModeCommands } from "./commands.js";
import { registerModeGuardScope, registerModeHooks } from "./hooks.js";
import { ModeStateManager } from "./mode-state.js";
export default function modesExtension(pi: ExtensionAPI): void {
	const state = new ModeStateManager(pi);
	registerModeGuardScope(pi, state);

	registerModeCommands(pi, state);
	registerModeHooks(pi, state);
}
