import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileOmegaDurableTaskJournalStore, runOmegaDurableTaskEpoch } from '@future-agi/omega-core';
import { afterEach, describe, expect, it } from 'vitest';
import { auditRunLog } from '../src/schedule/audit.js';
import { executeScheduledBatchWork } from '../src/schedule/batch-work.js';
import { buildBatchPlan } from '../src/schedule/plan.js';
import { generateMorningReport } from '../src/schedule/report.js';
import { runScheduledCycle } from '../src/schedule/runner.js';

const temps: string[] = [];

function makeTmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'settleowl-r01-'));
  temps.push(dir);
  writeFileSync(join(dir, 'package.json'), '{"name":"tmp"}\n');
  return dir;
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('R01 regressions: mid-batch journal crash resume and separate USD/JPY minor totals', () => {
  it('resumes cleanly when omega-journal already recorded replay before schedule-state saved', async () => {
    const root = makeTmp();
    const runId = 'r01-midbatch-crash';
    const seed = 'r01-seed-1';

    const first = await runScheduledCycle({ rootDir: root, runId, mode: 'demo_crash', baseSeed: seed, stopAfterBatches: 1 });
    expect(first.state.completedBatchIds).toEqual(['b00_precision']);

    const plan = buildBatchPlan('demo_crash', seed);
    const journal = new FileOmegaDurableTaskJournalStore(join(root, '.local', 'state', runId, 'omega-journal.json'));
    await runOmegaDurableTaskEpoch({
      taskId: 'settleowl-demo_crash',
      epochId: plan[1].batchId,
      journal,
      steps: [{
        stepId: 'replay',
        stepKind: 'compute',
        handler: () => {
          const w = executeScheduledBatchWork(plan[1]);
          return { result: { batchId: plan[1].batchId, validPairs: w.summary.validPairs, pending: w.summary.pending } };
        },
      }],
    });

    const resumed = await runScheduledCycle({ rootDir: root, runId, action: 'resume' });
    expect(resumed.state.status).toBe('completed');
    expect(resumed.state.completedBatchIds).toEqual(['b00_precision', 'b01_delayed_pair', 'b02_pending_recheck', 'b03_bounds']);

    const audit = auditRunLog(root, runId);
    expect(audit.ok).toBe(true);
    expect(audit.anomalies).toEqual([]);

    let expectedUsd = 0n;
    let expectedJpy = 0n;
    let delayed: ReturnType<typeof executeScheduledBatchWork>['input'] | undefined;
    for (const spec of plan) {
      const out = executeScheduledBatchWork(spec, delayed);
      if (spec.focus === 'delayed_pair') delayed = out.input;
      if (spec.focus === 'pending_recheck') delayed = undefined;
      expectedUsd += BigInt(out.summary.usdNetMinor);
      expectedJpy += BigInt(out.summary.jpyNetMinor);
    }

    expect(audit.currencies.USD.net_minor).toBe(expectedUsd.toString());
    expect(audit.currencies.JPY.net_minor).toBe(expectedJpy.toString());
    expect(audit.currencies.USD.net_minor).not.toBe(audit.currencies.JPY.net_minor);

    const report = generateMorningReport(root, runId, { qualityVerifier: () => 'STALE' });
    expect(report.markdown).toContain('| USD | cents | ' + String(audit.currencies.USD.count) + ' | `' + expectedUsd.toString() + '` |');
    expect(report.markdown).toContain('| JPY | yen | ' + String(audit.currencies.JPY.count) + ' | `' + expectedJpy.toString() + '` |');
  });
});
