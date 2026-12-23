import { join } from 'node:path';
import {
  FileOmegaDurableTaskJournalStore,
  runDueOmegaDurableTaskSchedules,
  runOmegaDurableTaskEpoch,
} from '@future-agi/omega-core';
import { buildCaseFactsFromReplay, runTwoAgentWorkflow } from '../agents/team-workflow.js';
import { acquireWorkerLocks, defaultProcessProbe } from '../runtime/lock.js';
import { resolveRunStatePaths } from '../runtime/state-schema.js';
import { writeFileAtomicSync } from '../runtime/state-store.js';
import { executeScheduledBatchWork } from './batch-work.js';
import { buildBatchPlan, buildOmegaSchedule } from './plan.js';
import {
  getScheduleStatus,
  initOrResumeSchedule,
  logSched,
  scheduleStatePath,
  type RunScheduleOptions,
  type ScheduleState,
} from './state.js';

export { getScheduleStatus, scheduleStatePath, type RunScheduleOptions, type ScheduleState };

const defaultSleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

export async function runScheduledCycle(options: RunScheduleOptions) {
  const rootDir = options.rootDir ?? process.cwd();
  const locks = acquireWorkerLocks(rootDir, options.runId, options.probe ?? defaultProcessProbe);
  const paths = resolveRunStatePaths(rootDir, options.runId);
  const stateFile = scheduleStatePath(rootDir, options.runId);
  const journal = new FileOmegaDurableTaskJournalStore(join(paths.runStateDir, 'omega-journal.json'));
  const sleep = options.sleepMs ?? defaultSleep;

  try {
    let state = initOrResumeSchedule(rootDir, options);
    const plan = buildBatchPlan(state.scheduleMode, state.baseSeed);
    const queued = new Set(state.queuedScheduleKeys);
    let processedThisRun = 0;

    for (let i = state.nextBatchIndex; i < plan.length; i += 1) {
      const spec = plan[i];
      if (state.completedBatchIds.includes(spec.batchId)) continue;

      const schedule = buildOmegaSchedule(state.run_id, state.scheduleMode, state.intervalMs, state.lastRunAt ?? undefined);
      let due = false;
      while (!due) {
        const receipt = await runDueOmegaDurableTaskSchedules({
          schedules: [schedule],
          now: new Date().toISOString(),
          force: state.scheduleMode !== 'overnight' || i === 0,
          queue: {
            queueDueTask: async (_p, ctx) => {
              if (queued.has(ctx.scheduleRunKey)) return false;
              queued.add(ctx.scheduleRunKey);
              return true;
            },
          },
        });
        if (receipt.counts.due > 0) {
          due = true;
        } else {
          const w0 = performance.now();
          await sleep(Math.min(state.intervalMs, 30_000));
          logSched(rootDir, state, spec.batchId, 'wait.recorded', 'ok', spec.batchId + '_wait_' + String(Date.now()), 'Queue empty until next Omega schedule interval', Math.max(1, Math.round(performance.now() - w0)));
        }
      }

      const t0 = performance.now();
      const delayMs = Math.max(0, Date.now() - (Date.parse(state.startedAt) + spec.scheduledMinute * 60_000));
      logSched(rootDir, state, spec.batchId, 'batch.started', 'ok', spec.batchId, 'focus=' + spec.focus + ' delayMs=' + String(delayMs));

      let workOut!: ReturnType<typeof executeScheduledBatchWork>;
      await runOmegaDurableTaskEpoch({
        taskId: 'settleowl-' + state.scheduleMode,
        epochId: spec.batchId,
        journal,
        steps: [{
          stepId: 'replay',
          stepKind: 'compute',
          handler: () => {
            workOut = executeScheduledBatchWork(spec, state.delayedBatchInput ?? undefined);
            return { result: { batchId: spec.batchId, validPairs: workOut.summary.validPairs, pending: workOut.summary.pending } };
          },
        }],
      });

      if (state.withModel && spec.invokeQwen && workOut.summary.topEvidence.length > 0) {
        const m0 = performance.now();
        try {
          const facts = buildCaseFactsFromReplay(workOut.summary.replay);
          const handoff = await runTwoAgentWorkflow(facts, workOut.summary.topEvidence[0].case_id, 'scheduled');
          logSched(rootDir, state, spec.batchId, 'agent.decision', handoff.status === 'verified' ? 'ok' : 'needs_review', spec.batchId + '_' + handoff.case_id, 'class=' + handoff.final_classification + ' status=' + handoff.status, Math.round(performance.now() - m0));
        } catch (err) {
          logSched(rootDir, state, spec.batchId, 'agent.error', 'error', spec.batchId + '_err', err instanceof Error ? err.message : String(err), Math.round(performance.now() - m0));
        }
      }

      const workMs = Math.max(1, Math.round(performance.now() - t0));
      const clusters = { ...state.symptomClusters };
      for (const f of workOut.summary.replay.findings) clusters[f.verdict] = (clusters[f.verdict] ?? 0) + 1;
      const s = workOut.summary;
      logSched(rootDir, state, spec.batchId, 'batch.completed', 'ok', spec.batchId, 'focus=' + spec.focus + ' valid=' + String(s.validPairs) + ' conflicts=' + String(s.conflicts), workMs, { totalInputs: s.totalInputs, validPairs: s.validPairs, duplicates: s.duplicates, pending: s.pending, conflicts: s.conflicts, testsVerified: 1, usdCount: s.usdCount, usdNetMinor: s.usdNetMinor, jpyCount: s.jpyCount, jpyNetMinor: s.jpyNetMinor, delayMs, topEvidence: s.topEvidence }, '.local/state/' + state.run_id + '/omega-journal.json');

      state = {
        ...state,
        lastRunAt: new Date().toISOString(),
        nextBatchIndex: i + 1,
        completedBatchIds: [...state.completedBatchIds, spec.batchId],
        queuedScheduleKeys: [...queued],
        symptomClusters: clusters,
        delayedBatchInput: spec.focus === 'delayed_pair' ? workOut.input : (spec.focus === 'pending_recheck' ? null : state.delayedBatchInput),
      };
      writeFileAtomicSync(stateFile, JSON.stringify(state, null, 2) + '\n');
      processedThisRun += 1;
      if (options.stopAfterBatches !== undefined && processedThisRun >= options.stopAfterBatches) break;
    }

    if (state.completedBatchIds.length >= plan.length) {
      state = { ...state, status: 'completed' };
      writeFileAtomicSync(stateFile, JSON.stringify(state, null, 2) + '\n');
      logSched(rootDir, state, 'final', 'run.completed', 'ok', state.run_id, 'Completed ' + String(state.completedBatchIds.length) + ' batches', 0, undefined, '.local/state/' + state.run_id + '/schedule-state.json');
    }
    return { state, processedThisRun, totalPlannedBatches: plan.length };
  } finally {
    locks.releaseAll();
  }
}
