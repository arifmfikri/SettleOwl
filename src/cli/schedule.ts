import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BoundedIdSchema } from '../contracts/reconciliation.js';
import { auditRunLog } from '../schedule/audit.js';
import { generateMorningReport } from '../schedule/report.js';
import { runScheduledCycle } from '../schedule/runner.js';

function parsePosInt(val: string | undefined, flag: string): number {
  if (!val || !/^[1-9]\d*$/.test(val)) throw new Error('Invalid positive integer for ' + flag);
  return Number.parseInt(val, 10);
}

export async function runScheduleCli(argv: readonly string[], defaultRoot = process.cwd()): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || !['smoke', 'demo:crash', 'overnight', 'report', 'audit:run'].includes(cmd)) {
    console.error('Usage: schedule <smoke|demo:crash|overnight|report|audit:run> [--run-id <id>] [--seed <id>] [--stop-after <n>] [--interval-ms <ms>] [--with-model]');
    return 1;
  }

  let runId: string | undefined;
  let baseSeed: string | undefined;
  let stopAfterBatches: number | undefined;
  let intervalMs: number | undefined;
  let withModel = false;
  let rootDir = defaultRoot;

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--run-id') runId = rest[++i];
    else if (arg === '--seed') baseSeed = BoundedIdSchema.parse(rest[++i]);
    else if (arg === '--stop-after') stopAfterBatches = parsePosInt(rest[++i], '--stop-after');
    else if (arg === '--interval-ms') intervalMs = parsePosInt(rest[++i], '--interval-ms');
    else if (arg === '--with-model') withModel = true;
    else if (arg === '--root') rootDir = rest[++i] ?? defaultRoot;
    else throw new Error('Unknown argument: ' + arg);
  }

  if (cmd === 'report') {
    const safeId = BoundedIdSchema.parse(runId);
    const rep = generateMorningReport(rootDir, safeId);
    console.log(rep.markdown);
    return 0;
  }

  if (cmd === 'audit:run') {
    const safeId = BoundedIdSchema.parse(runId);
    const audit = auditRunLog(rootDir, safeId);
    console.log(JSON.stringify(audit, null, 2));
    return audit.ok ? 0 : 1;
  }

  const mode = cmd === 'demo:crash' ? 'demo_crash' : (cmd as 'smoke' | 'overnight');
  const safeId = BoundedIdSchema.parse(runId ?? mode + '_' + String(Date.now()));
  const out = await runScheduledCycle({
    rootDir,
    runId: safeId,
    mode,
    action: 'start',
    baseSeed,
    intervalMs,
    withModel,
    stopAfterBatches: stopAfterBatches ?? (cmd === 'demo:crash' && !withModel ? 2 : undefined),
  });
  const rep = generateMorningReport(rootDir, safeId);
  console.log(JSON.stringify({
    run_id: safeId,
    mode,
    status: out.state.status,
    processedThisRun: out.processedThisRun,
    totalPlannedBatches: out.totalPlannedBatches,
    reportPath: rep.reportPath,
    auditOk: rep.audit.ok,
    anomalies: rep.audit.anomalies.length,
    baselineStatus: rep.baselineStatus,
    candidateStatus: rep.candidateStatus,
  }, null, 2));
  return 0;
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  runScheduleCli(process.argv.slice(2))
    .then((code) => { process.exitCode = code; })
    .catch((err) => { console.error(err instanceof Error ? err.message : String(err)); process.exitCode = 1; });
}
