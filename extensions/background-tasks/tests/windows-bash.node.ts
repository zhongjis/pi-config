/**
 * Windows Git Bash tasks: the command travels in a wrapper script file instead
 * of a `-c` argument, because the Cygwin runtime behind Git Bash, MSYS2 and
 * Cygwin truncates a quoted argument after about 8 KB and splits unquoted ones
 * at newlines (the bug pi fixed for its own bash tool in 1.8).
 *
 * The pure pieces run everywhere; the process-level checks run only on Windows
 * with PI_BG_TEST_WINDOWS_BASH pointing at a real bash.exe, for example
 * `C:\Users\me\mingit\bin\bash.exe`, and skip otherwise.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { resolveShellPolicy } from '../src/core/common.ts';
import { buildBashRunnerScript, runnerScriptPath, toBashPath } from '../src/core/detached-spawn.ts';
import { shellPolicyGuidance } from '../src/core/shell-policy.ts';
import { awaitSettled, IS_WIN, makeRegistry } from './test-utils.ts';

const WINDOWS_BASH = process.env.PI_BG_TEST_WINDOWS_BASH;
const skipIntegration = !IS_WIN
  ? 'windows-only'
  : WINDOWS_BASH === undefined || !existsSync(WINDOWS_BASH)
    ? 'set PI_BG_TEST_WINDOWS_BASH to a bash.exe path'
    : false;

const dir = join(mkdtempSync(join(tmpdir(), 'bg-windows-bash-tests-')), 'tasks');
const ctx = { cwd: dir, sessionId: 'bg-windows-bash-test' };

function windowsBashPolicy() {
  if (WINDOWS_BASH === undefined) throw new Error('PI_BG_TEST_WINDOWS_BASH is not set');
  return resolveShellPolicy(
    'win32',
    { PI_BG_SHELL: 'bash', PI_BG_SHELL_PATH: WINDOWS_BASH },
    process.cwd(),
  );
}

test('the bash runner carries the wrapped command and a bash-readable marker path', () => {
  const script = buildBashRunnerScript(
    "echo one\necho 'two words'",
    toBashPath('C:\\Users\\me\\.pi\\agent\\tasks\\run\\t1.exit'),
  );
  // LF only: a CR would join the last command of every line.
  assert.ok(!script.includes('\r'), JSON.stringify(script));
  // The command is in the file, and the epilogue records the real exit code.
  assert.ok(script.includes("echo 'two words'"), script);
  assert.ok(
    script.includes("printf '%s\\n' \"$bgCode\" > 'C:/Users/me/.pi/agent/tasks/run/t1.exit'"),
  );
  assert.ok(script.trimEnd().endsWith('exit "$bgCode"'), script);
});

test('runner script names are dialect-specific', () => {
  const taskDir = join('C:', 'tasks');
  assert.ok(runnerScriptPath(taskDir, 't1').endsWith('t1.runner.cmd'));
  assert.ok(runnerScriptPath(taskDir, 't1', 'cmd').endsWith('t1.runner.cmd'));
  assert.ok(runnerScriptPath(taskDir, 't1', 'bash').endsWith('t1.runner.sh'));
});

test('guidance for a wrapper-script bash policy does not claim -c', () => {
  const guidance = shellPolicyGuidance({
    policy: 'bash',
    executable: 'C:\\Program Files\\Git\\bin\\bash.exe',
    argvPrefix: [],
    dialect: 'bash',
    commandTransport: 'script',
  });
  assert.ok(guidance.includes('"args":["<wrapper-script>"]'), guidance);
  assert.ok(guidance.includes('wrapper script'), guidance);
  assert.ok(!guidance.includes('Bash -c'), guidance);
});

test('windows bash policy selects the wrapper-script transport', {
  skip: skipIntegration,
}, () => {
  const policy = windowsBashPolicy();
  assert.equal(policy.dialect, 'bash');
  assert.equal(policy.commandTransport, 'script');
  assert.deepEqual(policy.argvPrefix, []);
});

test('windows bash: a command beyond the Cygwin argv limit runs whole and reports its exit code', {
  skip: skipIntegration,
}, async () => {
  const policy = windowsBashPolicy();
  const { registry } = makeRegistry(dir, { shellPolicy: policy });
  // Newline-separated words with no spaces plus >8 KB total: the exact shapes
  // the Cygwin argument parser truncates.
  const lineCount = 900;
  const command = [
    ...Array.from({ length: lineCount }, (_, index) => `echo bash-line-${index}`),
    'echo done-windows-bash',
    'exit 7',
  ].join('\n');
  assert.ok(command.length > 8 * 1024, `command is only ${command.length} bytes`);

  const task = await registry.startTask(ctx, command);
  assert.ok(task.runnerScriptFile !== undefined, 'a bash task uses a runner script');
  assert.ok(task.runnerScriptFile.endsWith('.runner.sh'), task.runnerScriptFile);
  assert.ok(existsSync(task.runnerScriptFile), 'runner exists while the task runs');
  const runner = task.runnerScriptFile;

  const snapshot = await awaitSettled(registry, task, 60_000);
  assert.equal(snapshot.status, 'failed');
  assert.equal(snapshot.exitCode, 7);
  const output = readFileSync(task.outputAbsPath, 'utf8');
  assert.ok(output.includes('bash-line-0'), output.slice(0, 400));
  assert.ok(output.includes(`bash-line-${lineCount - 1}`), 'the last line of the command ran');
  assert.ok(output.includes('done-windows-bash'));
  assert.equal(existsSync(runner), false, 'the runner script is swept on settlement');
});

test('windows bash: an adopted running task keeps its runner script path', {
  skip: skipIntegration,
}, async () => {
  const policy = windowsBashPolicy();
  const { registry } = makeRegistry(dir, { shellPolicy: policy });
  const task = await registry.startTask(ctx, 'echo started-bash\nsleep 120');
  const runner = task.runnerScriptFile;
  assert.ok(runner !== undefined, 'a bash task uses a runner script');
  try {
    const nextGeneration = makeRegistry(dir, { shellPolicy: policy });
    assert.equal(await nextGeneration.registry.reconcileTasksFromDisk(ctx), 1);
    const adopted = nextGeneration.registry.resolveTask(task.id);
    assert.ok(adopted.runnerScriptFile !== undefined, 'adoption must restore the runner path');
    assert.ok(adopted.runnerScriptFile.endsWith('.runner.sh'), adopted.runnerScriptFile);
    assert.equal(adopted.runnerScriptFile, runner);
    await nextGeneration.registry.stopTask(adopted, 'user', 'bash adoption test');
    assert.equal(existsSync(runner), false);
  } finally {
    const current = registry.resolveTask(task.id);
    if (registry.snapshot(current).status === 'running') {
      await registry.stopTask(current, 'user', 'bash adoption cleanup');
    }
  }
});

test('windows bash: cleanup removes the runner script of a finished task', {
  skip: skipIntegration,
}, async () => {
  const policy = windowsBashPolicy();
  const { registry } = makeRegistry(dir, { shellPolicy: policy });
  const task = await registry.startTask(ctx, 'echo cleanup-bash');
  const snapshot = await awaitSettled(registry, task);
  assert.equal(snapshot.status, 'completed');
  const runDir = dirname(task.metadataAbsPath);
  const expectedRunner = runnerScriptPath(runDir, task.id, 'bash');
  assert.equal(existsSync(expectedRunner), false, 'the runner script must not survive');
  await registry.cleanupFinishedTasks('one', task.id);
  assert.equal(existsSync(runDir), false, 'cleanup prunes the run dir');
});
