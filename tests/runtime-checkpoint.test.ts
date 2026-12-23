import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runWorkerCli } from '../src/cli/worker.js';
import { readAndRecoverRunLog } from '../src/runtime/runlog.js';
import { resolveRunStatePaths } from '../src/runtime/state-schema.js';
import { executeWorkerRun, getRunStatus, type WorkerSummary } from '../src/runtime/worker.js';

const CLI_JS = resolve(process.cwd(), 'dist', 'src', 'cli', 'worker.js');
const BASE_SHA = 'cb83843e0c2501f9354534824808c3008b8a3f90';
const temps: string[] = [];

function makeRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'settleowl-ckpt-'));
  temps.push(dir);
  writeFileSync(join(dir, 'package.json'), '{"name":"tmp","version":"1.0.0"}\n');
  return dir;
}

function runCliProc(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync(process.execPath, [CLI_JS, ...args], { encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('runtime Omega checkpointing, cross-process resume, and recovery', () => {
  it('matches normal vs cross-process resumed outputs identically and skips duplicate batches', () => {
    const root = makeRoot();
    const normRes = runCliProc(['start', '--root', root, '--run-id', 'run-norm', '--seed', 'p07-seed', '--batches', '1', '--baseline-sha', BASE_SHA]);
    expect(normRes.status).toBe(0);
    const norm = JSON.parse(normRes.stdout) as WorkerSummary;
    expect(norm.status).toBe('completed');
    expect(norm.omegaCheckpointCount).toBeGreaterThan(0);
    expect(norm.baselineSha).toBe(BASE_SHA);

    const p1 = runCliProc(['start', '--root', root, '--run-id', 'run-res', '--seed', 'p07-seed', '--batches', '1', '--stop-after', '4', '--baseline-sha', BASE_SHA]);
    expect(p1.status).toBe(0);
    expect((JSON.parse(p1.stdout) as WorkerSummary).status).toBe('running');

    const st = runCliProc(['status', '--root', root, '--run-id', 'run-res']);
    expect(st.status).toBe(0);
    expect(JSON.parse(st.stdout).diskArtifactCount).toBe(4);

    const p2 = runCliProc(['resume', '--root', root, '--run-id', 'run-res']);
    expect(p2.status).toBe(0);
    const resumed = JSON.parse(p2.stdout) as WorkerSummary;
    expect(resumed.status).toBe('completed');
    expect(resumed.invocations).toBe(2);
    expect(resumed.uniqueArtifactsOnDisk).toBe(norm.uniqueArtifactsOnDisk);
    expect(resumed.artifactHashes).toEqual(norm.artifactHashes);
    expect(existsSync(resolveRunStatePaths(root, 'run-res').omegaStoreFile)).toBe(true);

    const dup = runCliProc(['resume', '--root', root, '--run-id', 'run-res']);
    expect(dup.status).toBe(0);
    const dupSum = JSON.parse(dup.stdout) as WorkerSummary;
    expect(dupSum.processedThisRun).toBe(0);
    expect(dupSum.skippedDuplicates).toBe(norm.uniqueArtifactsOnDisk);
    expect(dupSum.uniqueArtifactsOnDisk).toBe(norm.uniqueArtifactsOnDisk);
  }, 20_000);

  it('reconciles an existing artifact when crash happens before checkpoint save', async () => {
    const root = makeRoot();
    await expect(
      executeWorkerRun({ rootDir: root, runId: 'run-crash', action: 'start', seed: 'p07-seed', batchCount: 1, crashAfterArtifactBeforeCheckpoint: true }),
    ).rejects.toThrow(/SIMULATED_CRASH/);

    const paths = resolveRunStatePaths(root, 'run-crash');
    expect(readdirSync(paths.artifactsDir).filter((n) => n.endsWith('.json')).length).toBe(1);
    expect(Object.keys(getRunStatus(root, 'run-crash').state!.artifacts).length).toBe(0);

    const recovered = await executeWorkerRun({ rootDir: root, runId: 'run-crash', action: 'resume' });
    expect(recovered.status).toBe('completed');
    expect(recovered.reconciledArtifacts).toBe(1);
    expect(recovered.uniqueArtifactsOnDisk).toBe(Object.keys(recovered.artifactHashes).length);
  });

  it('repairs truncated trailing JSONL log lines and halts on corrupt state or version mismatch', async () => {
    const root = makeRoot();
    await executeWorkerRun({ rootDir: root, runId: 'run-trunc', action: 'start', seed: 'p07-seed', batchCount: 1, stopAfterCases: 2 });
    const logPath = join(root, '.local', 'runs', 'run-trunc', 'events.jsonl');
    appendFileSync(logPath, '{"timestamp":"2026-12-23T00:00:00Z","partial');
    expect(getRunStatus(root, 'run-trunc').truncatedLogTail).toBe(true);
    const afterTrunc = await executeWorkerRun({ rootDir: root, runId: 'run-trunc', action: 'resume' });
    expect(afterTrunc.status).toBe('completed');
    expect(readAndRecoverRunLog(root, 'run-trunc', false).events.some((e) => e.event_type === 'log.tail_repaired')).toBe(true);

    await executeWorkerRun({ rootDir: root, runId: 'run-corrupt', action: 'start', seed: 'p07-seed', batchCount: 1, stopAfterCases: 1 });
    writeFileSync(resolveRunStatePaths(root, 'run-corrupt').stateFile, '{corrupt');
    await expect(executeWorkerRun({ rootDir: root, runId: 'run-corrupt', action: 'resume' })).rejects.toThrow(/halted_corrupt/);
    expect(existsSync(resolveRunStatePaths(root, 'run-corrupt').haltEvidenceFile)).toBe(true);

    await executeWorkerRun({ rootDir: root, runId: 'run-ver', action: 'start', seed: 'p07-seed', batchCount: 1, stopAfterCases: 1 });
    writeFileSync(join(root, 'package.json'), '{"name":"tmp","version":"2.0.0"}\n');
    await expect(executeWorkerRun({ rootDir: root, runId: 'run-ver', action: 'resume' })).rejects.toThrow(/halted_version_mismatch/);
    expect(existsSync(resolveRunStatePaths(root, 'run-ver').haltEvidenceFile)).toBe(true);

    await expect(runWorkerCli(['status', '--run-id', '../bad'], root)).rejects.toThrow();
  });
});
