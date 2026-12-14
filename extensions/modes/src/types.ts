import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { AccessRule } from "../../lib/active-tools.js";
import type { GuardProfileId } from "../../lib/guard-registration.js";

type ThinkingLevel = ReturnType<ExtensionAPI["getThinkingLevel"]>;

export type Mode = "kuafu";

export interface ModeConfig {
  body: string;
  /** Signed `tools:` rules; `[]` grants no tools. */
  toolRules: AccessRule[];
  /** Error diagnostics of an invalid mode file, which grants no tools. */
  errors?: string[];
  delegationRules?: AccessRule[];
  model?: string;
  readonly smartGuard?: GuardProfileId;
}


export interface AwaitingUserActionState {
	kind: string;
	suppressContinuationReminder?: boolean;
}

export interface VersionedDelegationPolicy {
	version: 2;
	rules: AccessRule[];
}


export interface ModeState {
	mode: Mode;
	awaitingUserAction?: AwaitingUserActionState;
	modelOverride?: string;
	thinkingOverride?: ThinkingLevel;
	delegationPolicy: VersionedDelegationPolicy;
}
