import { pathToFileURL } from 'node:url';
import { BoundedIdSchema } from '../contracts/reconciliation.js';
import { executeWorkerRun, getRunStatus } from '../runtime/worker.js';
import { getScheduleStatus, runScheduledCycle } from '../schedule/runner.js';

function parsePosInt(val: string | undefined, flag: string): number {
  if (!val || !/^[1-9]\d*$/.test(val)) throw new Error('Invalid integer for ' + flag);
  return Number.parseInt(val, 10);
}

export async function runWorkerCli(argv: readonly string[], defaultRoot = process.cwd()): Promise<number> {
  const [action, ...rest] = argv;
  if (action !== 'start' && action !== 'status' && action !== 'resume') {
    console.error('Usage: worker <start|status|resume> --run-id <id> [--seed <id>] [--batches <n>] [--baseline-sha <40hex>] [--mode deterministic|model] [--stop-after <n>] [--crash-after-artifact]');
    return 1;
  }

  let runId: string | undefined;
  let seed: string | undefined;
  let batchCount: number | undefined;
  let baselineSha: string | undefined;
  let mode: 'deterministic' | 'model' | undefined;
  let stopAfterCases: number | undefined;
  let crashAfterArtifactBeforeCheckpoint = false;
  let rootDir = defaultRoot;

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--run-id') runId = rest[++i];
    else if (arg === '--seed') seed = rest[++i];
    else if (arg === '--batches') batchCount = parsePosInt(rest[++i], '--batches');
    else if (arg === '--baseline-sha') baselineSha = rest[++i];
    else if (arg === '--mode') {
      const m = rest[++i];
      if (m !== 'deterministic' && m !== 'model') throw new Error('Invalid --mode');
      mode = m;
    } else if (arg === '--stop-after') stopAfterCases = parsePosInt(rest[++i], '--stop-after');
    else if (arg === '--crash-after-artifact') crashAfterArtifactBeforeCheckpoint = true;
    else if (arg === '--root') rootDir = rest[++i] ?? defaultRoot;
    else throw new Error('Unknown argument: ' + arg);
  }

  const safeRunId = BoundedIdSchema.parse(runId);
  const safeSeed = seed !== undefined ? BoundedIdSchema.parse(seed) : undefined;

  if (action === 'status') {
    const sched = getScheduleStatus(rootDir, safeRunId);
    if (sched) {
      console.log(JSON.stringify({ kind: 'schedule', run_id: safeRunId, stateOk: true, state: sched }, null, 2));
      return 0;
    }
    const status = getRunStatus(rootDir, safeRunId);
    console.log(JSON.stringify(status, null, 2));
    return status.stateOk ? 0 : 1;
  }

  if (action === 'resume' && getScheduleStatus(rootDir, safeRunId)) {
    const resumed = await runScheduledCycle({ rootDir, runId: safeRunId, action: 'resume' });
    console.log(JSON.stringify({ kind: 'schedule', ...resumed }, null, 2));
    return 0;
  }

  const summary = await executeWorkerRun({
    rootDir,
    runId: safeRunId,
    action,
    seed: safeSeed,
    batchCount,
    baselineSha,
    mode,
    stopAfterCases,
    crashAfterArtifactBeforeCheckpoint,
  });
  console.log(JSON.stringify(summary, null, 2));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runWorkerCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
