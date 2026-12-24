/**
 * Platform test suite for the detached background-task registry.
 *
 * Run it with the Node test runner on the platform whose behavior you want to verify:
 * - POSIX (Linux/macOS): own process group, wrapper exit marker, group-kill
 *   machinery.
 * - Windows: WMI-created processes, cmd runner with exit marker, taskkill /T /F
 *   tree ownership. Windows-only pieces skip on POSIX and vice versa.
 *
 * One suite, `node:test` runner, no new dependencies.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { type BgTaskSnapshot, formatSnapshotList, resolveShellPolicy } from '../src/core/common.ts';
import {
  awaitSettled,
  IS_WIN,
  killOrphanTree,
  makeRegistry,
  pidAlive,
  runSpawner,
  sleep,
  sleeperCommand,
} from './test-utils.ts';

const dir = join(mkdtempSync(join(tmpdir(), 'bg-registry-tests-')), 'tasks');
const ctx = { cwd: dir, sessionId: 'bg-test' };

/**
 * Run-dir pruning is best-effort by design (Windows keeps a deleted file
 * visible while a dying process still holds it open), so a cleanup assertion
 * waits for the directory to drain instead of sampling it once.
 */
async function waitForEmptyTasksDir(tasksDir: string, timeoutMs = 10_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (readdirSync(tasksDir).length === 0) return true;
    if (Date.now() > deadline) return false;
    await sleep(100);
  }
}

test('shell policy resolves for this platform', () => {
  const policy = resolveShellPolicy();
  assert.equal(policy.policy, IS_WIN ? 'cmd' : 'inherit');
  assert.ok(!IS_WIN || policy.dialect === 'cmd');
});

test('completion: wrapper marker, exit code, notification and captured output', async () => {
  const { registry, notes } = makeRegistry(dir);
  const command = IS_WIN
    ? 'echo bgtest-completion& exit 0'
    : 'sh -c "echo bgtest-completion; exit 0"';
  const task = await registry.startTask(ctx, command);
  const snapshot = await awaitSettled(registry, task);
  assert.equal(snapshot.status, 'completed');
  assert.equal(snapshot.exitCode, 0);
  assert.equal(notes.length, 1);
  assert.match(notes[0] ?? '', new RegExp(task.id));
  assert.ok(readFileSync(task.outputAbsPath, 'utf8').includes('bgtest-completion'));
});

test('failed exit code is read from the wrapper marker', async () => {
  const { registry } = makeRegistry(dir);
  const command = IS_WIN ? 'echo bgtest-failing& exit 3' : 'sh -c "echo bgtest-failing; exit 3"';
  const task = await registry.startTask(ctx, command);
  const snapshot = await awaitSettled(registry, task);
  assert.equal(snapshot.status, 'failed');
  assert.equal(snapshot.exitCode, 3);
});

test('special characters survive the shell wrapper', async () => {
  const { registry } = makeRegistry(dir);
  const command = IS_WIN
    ? 'echo (parens-1) and "quo ted" & echo done-flip & exit 0'
    : `echo '(parens-1)' && echo "quo ted" && echo done-flip && exit 0`;
  const task = await registry.startTask(ctx, command);
  const snapshot = await awaitSettled(registry, task);
  assert.equal(snapshot.status, 'completed');
  const output = readFileSync(task.outputAbsPath, 'utf8');
  assert.ok(output.includes('parens-1'), output);
  assert.ok(output.includes('quo ted'), output);
  assert.ok(output.includes('done-flip'), output);
});

test('timeout kill terminates the tree and reports "Timed out"', async () => {
  const { registry } = makeRegistry(dir);
  const task = await registry.startTask(ctx, sleeperCommand(125, 'timeoutsleeper'), {
    timeoutSeconds: 2,
  });
  const snapshot = await awaitSettled(registry, task, 15_000);
  assert.equal(snapshot.status, 'failed');
  assert.ok((snapshot.error ?? '').includes('Timed out after 2s'));
  if (task.pid === undefined) throw new Error('no pid recorded');
  assert.equal(pidAlive(task.pid), false);
});

// Endless flooder: writes without bound; with no size cap only a timeout or a kill
// can stop it, and its output file grows without limit.
const FLOODER_COMMAND = IS_WIN
  ? 'for /l %%i in (1,1,9999999) do @echo flooder-xxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
  : "sh -c 'while true; do echo flooder-xxxxxxxxxxxxxxxxxxxxxxxxxxxxx; done'";

test('unbounded flood with a timeout terminates the tree and keeps the full output', async () => {
  const { registry } = makeRegistry(dir);
  const task = await registry.startTask(ctx, FLOODER_COMMAND, { timeoutSeconds: 2 });
  const snapshot = await awaitSettled(registry, task, 15_000);
  assert.equal(snapshot.status, 'failed');
  assert.ok((snapshot.error ?? '').includes('Timed out after 2s'));
  if (task.pid === undefined) throw new Error('no pid recorded');
  assert.equal(pidAlive(task.pid), false);
  // No size cap: the file accumulates the full output up to the timeout rather than
  // being cut off; assert it is well past the model-visible log bound.
  const content = readFileSync(task.outputAbsPath, 'utf8');
  assert.ok(content.length > 100_000, `expected >100 KB of output, got ${content.length}`);
  assert.ok(content.includes('flooder-'));
});

test('windows: runner script nests the command under cmd /s /c', {
  skip: IS_WIN ? false : 'windows-only',
}, async () => {
  const { registry } = makeRegistry(dir);
  const task = await registry.startTask(ctx, 'echo bgtest-nested& exit 0');
  // The runner exists (and must be read) while the task is running; completion sweeps it.
  assert.ok(task.runnerScriptFile !== undefined && existsSync(task.runnerScriptFile));
  assert.ok(readFileSync(task.runnerScriptFile ?? '', 'utf8').includes('cmd.exe" /d /s /c "'));
  assert.ok(readFileSync(task.runnerScriptFile ?? '', 'utf8').includes('echo bgtest-nested'));
  const snapshot = await awaitSettled(registry, task);
  assert.equal(snapshot.status, 'completed');
});

test('posix: group cleanup does not leave wrappers behind', {
  skip: !IS_WIN ? false : 'posix-only',
}, async () => {
  const { registry } = makeRegistry(dir);
  const task = await registry.startTask(ctx, sleeperCommand(125, 'posixsleeper'));
  await registry.stopTask(registry.resolveTask(task.id), 'user', 'posix cleanup test');
  assert.equal(registry.snapshot(registry.resolveTask(task.id)).status, 'killed');
});

test('detachment across a real parent exit, then adoption, external kill and deliberate stop', async () => {
  const { registry, notes } = makeRegistry(dir);
  const spawnIds = runSpawner(dir);

  // The spawner process has long exited; both tasks must still be running.
  assert.equal(pidAlive(spawnIds.aPid), true);
  assert.equal(pidAlive(spawnIds.bPid), true);
  assert.equal(await registry.reconcileTasksFromDisk(ctx), 2);
  // 1: externally killed orphan -> failed, no completion marker.
  killOrphanTree(spawnIds.aPid);
  const orphan = await awaitSettled(registry, { id: spawnIds.a });
  assert.equal(orphan.status, 'failed');
  assert.ok((orphan.error ?? '').includes('without writing a completion marker'));

  // 2: adoptee stopped by its new owner -> killed + notification delivered.
  const adoptee = registry.resolveTask(spawnIds.b);
  await registry.stopTask(adoptee, 'user', 'Adoptee stopped by the new owner');
  assert.equal(adoptee.status, 'killed');
  assert.ok(notes.some((note) => note.includes(spawnIds.b)));
  assert.equal(pidAlive(spawnIds.bPid), false);

  // 3: everything terminal on disk -> nothing left to adopt.
  const nextGeneration = makeRegistry(dir);
  assert.equal(await nextGeneration.registry.reconcileTasksFromDisk(ctx), 0);

  // 4: cleanup removes records together with their owner artifacts
  // (.exit marker, runner script): no file survives, run dirs are pruned.
  const summary = await registry.cleanupFinishedTasks('all');
  assert.ok(summary.deleted.length >= 2, JSON.stringify(summary));
  assert.ok(await waitForEmptyTasksDir(dir), 'run dirs survived cleanup');
});

test('cleanup prunes the run dir and the next startTask recreates it', async () => {
  // Own tasks dir: the assertion below counts the tasks this test deleted, and
  // earlier tests in this file share `dir`.
  const ownDir = join(mkdtempSync(join(tmpdir(), 'bg-cleanup-tests-')), 'tasks');
  const { registry } = makeRegistry(ownDir);
  const command = IS_WIN ? 'echo post-prune& exit 0' : 'sh -c "echo post-prune; exit 0"';
  const first = await registry.startTask(ctx, command);
  const firstSnapshot = await awaitSettled(registry, first);
  assert.equal(firstSnapshot.status, 'completed');

  // Deleting the last task prunes the now-empty run dir (the design), which
  // leaves the registry's cached runtimeDir pointing at a deleted path.
  const summary = await registry.cleanupFinishedTasks('all');
  assert.equal(summary.deleted.length, 1, JSON.stringify(summary));
  assert.ok(await waitForEmptyTasksDir(ownDir), 'run dirs survived cleanup');

  // Regression: startTask must recreate the pruned run dir instead of
  // failing ENOENT on the metadata temp file.
  const second = await registry.startTask(ctx, command);
  const secondSnapshot = await awaitSettled(registry, second);
  assert.equal(secondSnapshot.status, 'completed');
});

test('resolveTask accepts the task name, unique name prefixes and the ID', async () => {
  const { registry } = makeRegistry(dir);
  const task = await registry.startTask(ctx, sleeperCommand(125, 'named-resolve'), {
    name: 'Two Discs Diag',
  });
  try {
    assert.equal(registry.resolveTask(task.id).id, task.id, 'exact ID');
    assert.equal(registry.resolveTask(task.id.slice(0, 5)).id, task.id, 'unique ID prefix');
    assert.equal(registry.resolveTask('Two Discs Diag').id, task.id, 'exact name');
    assert.equal(registry.resolveTask('two discs diag').id, task.id, 'case-insensitive name');
    assert.equal(registry.resolveTask('two discs').id, task.id, 'unique name prefix');
  } finally {
    await registry.stopTask(registry.resolveTask(task.id), 'user');
  }
});

test('resolveTask reports ambiguous names and unknown queries', async () => {
  const { registry } = makeRegistry(dir);
  const a = await registry.startTask(ctx, sleeperCommand(125, 'ambig-a'), {
    name: 'Diag Pair One',
  });
  const b = await registry.startTask(ctx, sleeperCommand(125, 'ambig-b'), {
    name: 'Diag Pair Two',
  });
  try {
    assert.throws(() => registry.resolveTask('diag pair'), /Ambiguous task name prefix/);
    assert.throws(() => registry.resolveTask('no such task name'), /Unknown background task/);
  } finally {
    await registry.stopTask(registry.resolveTask(a.id), 'user');
    await registry.stopTask(registry.resolveTask(b.id), 'user');
  }
});

test('adoption is session-scoped: other sessions never see this session tasks', async () => {
  const { registry } = makeRegistry(dir);
  const task = await registry.startTask(ctx, sleeperCommand(125, 'cross-session'));
  const other = makeRegistry(dir);
  assert.equal(
    await other.registry.reconcileTasksFromDisk({ cwd: dir, sessionId: 'bg-test-other' }),
    0,
  );
  assert.equal(other.registry.allTasks().length, 0);
  await registry.stopTask(registry.resolveTask(task.id), 'user');
});

test('formatSnapshotList orders by endTime ?? startTime, oldest first', () => {
  const fixture = (id: string, startTime: number, endTime?: number): BgTaskSnapshot => ({
    id,
    command: `cmd-${id}`,
    status: 'completed',
    outputPath: `/tmp/${id}.output`,
    cwd: '/tmp',
    startTime,
    endTime,
    bytesWritten: 0,
    notified: true,
    notifyOnCompletion: true,
    triggerOnCompletion: false,
  });
  const base = 1_000;
  const list = formatSnapshotList([
    fixture('bbb', base + 100),
    fixture('ccc', base + 50, base + 60),
    fixture('aaa', base),
  ]);
  assert.ok(list.indexOf('aaa') < list.indexOf('ccc'), list);
  assert.ok(list.indexOf('ccc') < list.indexOf('bbb'), list);
});
