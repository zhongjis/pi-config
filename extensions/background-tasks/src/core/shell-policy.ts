import type { BeforeAgentStartEvent } from '@earendil-works/pi-coding-agent';
import {
  type ResolvedShellPolicy,
  resolveShellPolicy,
  type ShellPolicySnapshot,
} from './common.ts';

export const SHELL_POLICY_SECTION = 'pi_background_shell_policy';

export interface ShellPolicyInitializationOptions {
  readonly platform?: NodeJS.Platform | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly activationCwd?: string | undefined;
}

function displayedArgs(policy: ShellPolicySnapshot): string[] {
  if (policy.commandTransport === 'script') return ['<wrapper-script>'];
  return [...policy.argvPrefix, policy.dialect === 'cmd' ? '"<command>"' : '<command>'];
}

/** Stable, non-secret guidance generated from the same selection used for spawning. */
export function shellPolicyGuidance(policy: ShellPolicySnapshot): string {
  const launch = JSON.stringify({
    policy: policy.policy,
    executable: policy.executable,
    dialect: policy.dialect,
    args: displayedArgs(policy),
  });
  const lines = [
    `bg_run and /bg execute commands with the activation shell policy ${launch}.`,
    'The executable and arguments are passed directly to process spawn; the executable path is never interpolated into another shell command.',
  ];

  if (policy.dialect === 'user-non-posix') {
    lines.push(
      'This inherited user shell is not classified as POSIX or Bash. Do not generate Bash/POSIX syntax or assume Bash startup files for bg_run or /bg.',
      'Bash remediation: set PI_BG_POSIX_SHELL=bash before starting or reloading Pi; optionally set PI_BG_POSIX_SHELL_PATH to an absolute executable Bash path.',
    );
  } else if (policy.dialect === 'bash') {
    lines.push(
      policy.commandTransport === 'script'
        ? 'Generate Bash syntax for bg_run and /bg. The command runs from a wrapper script (never -lc), so it is not truncated by the Windows shell command line.'
        : 'Generate Bash syntax for bg_run and /bg. Commands use Bash -c, never -lc, so login-shell startup files are not loaded implicitly.',
    );
  } else if (policy.dialect === 'posix') {
    lines.push(
      'Generate portable POSIX shell syntax for bg_run and /bg; do not assume Bash-only syntax. Commands use -c and do not request login-shell startup.',
    );
  } else {
    lines.push(
      'Generate Windows cmd.exe syntax for bg_run and /bg. The POSIX shell-selection variables do not change Windows execution.',
    );
  }

  return lines.join('\n');
}

export function createShellPolicyGuidanceHandler(policy: ResolvedShellPolicy) {
  return (event: BeforeAgentStartEvent): void => {
    event.systemPromptOptions.sections[SHELL_POLICY_SECTION] = shellPolicyGuidance(policy);
  };
}

/** Resolve once at extension activation; the returned object is deeply frozen. */
export function initializeShellPolicy(
  options: ShellPolicyInitializationOptions = {},
): ResolvedShellPolicy {
  return resolveShellPolicy(
    options.platform ?? process.platform,
    options.env ?? process.env,
    options.activationCwd ?? process.cwd(),
  );
}
