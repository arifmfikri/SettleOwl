import {
  omegaDurableTaskScheduleRunKey,
  planOmegaDurableTaskSchedule,
  type OmegaDurableTaskSchedule,
  type OmegaDurableTaskSchedulePlan,
} from '@future-agi/omega-core';

export type ScheduleMode = 'smoke' | 'demo_crash' | 'overnight';

export type BatchFocus =
  | 'precision'
  | 'bounds'
  | 'csv_format'
  | 'duplicate'
  | 'delayed_pair'
  | 'conflict'
  | 'pending_recheck'
  | 'property_regression';

export interface ScheduledBatchSpec {
  readonly batchIndex: number;
  readonly batchId: string;
  readonly scheduledMinute: number;
  readonly seed: string;
  readonly focus: BatchFocus;
  readonly invokeQwen: boolean;
}

const FOCUSES: readonly BatchFocus[] = [
  'precision',
  'bounds',
  'csv_format',
  'duplicate',
  'delayed_pair',
  'conflict',
  'pending_recheck',
  'property_regression',
];

export function buildBatchPlan(mode: ScheduleMode, baseSeed = 'settleowl-p09'): ScheduledBatchSpec[] {
  if (mode === 'smoke') {
    return [
      { batchIndex: 0, batchId: 'b00_delayed_pair', scheduledMinute: 0, seed: baseSeed + '-m0', focus: 'delayed_pair', invokeQwen: false },
      { batchIndex: 1, batchId: 'b01_precision_conflict', scheduledMinute: 0, seed: baseSeed + '-m1', focus: 'conflict', invokeQwen: true },
      { batchIndex: 2, batchId: 'b02_pending_recheck', scheduledMinute: 0, seed: baseSeed + '-m2', focus: 'pending_recheck', invokeQwen: false },
    ];
  }
  if (mode === 'demo_crash') {
    return [
      { batchIndex: 0, batchId: 'b00_precision', scheduledMinute: 0, seed: baseSeed + '-d0', focus: 'precision', invokeQwen: false },
      { batchIndex: 1, batchId: 'b01_delayed_pair', scheduledMinute: 0, seed: baseSeed + '-d1', focus: 'delayed_pair', invokeQwen: true },
      { batchIndex: 2, batchId: 'b02_pending_recheck', scheduledMinute: 0, seed: baseSeed + '-d2', focus: 'pending_recheck', invokeQwen: false },
      { batchIndex: 3, batchId: 'b03_bounds', scheduledMinute: 0, seed: baseSeed + '-d3', focus: 'bounds', invokeQwen: false },
    ];
  }
  const batches: ScheduledBatchSpec[] = [];
  for (let i = 0; i < 27; i += 1) {
    const minute = i * 15;
    const focus = i >= 25 ? (i === 25 ? 'pending_recheck' : 'property_regression') : FOCUSES[i % FOCUSES.length];
    const pad = String(i).padStart(2, '0');
    batches.push({
      batchIndex: i,
      batchId: 'b' + pad + '_m' + String(minute) + '_' + focus,
      scheduledMinute: minute,
      seed: baseSeed + '-o' + pad,
      focus,
      invokeQwen: i % 3 === 1 || i >= 25,
    });
  }
  return batches;
}

export function buildOmegaSchedule(runId: string, mode: ScheduleMode, intervalMs: number, lastRunAt?: string): OmegaDurableTaskSchedule {
  return {
    scheduleId: 'sched-' + runId,
    taskId: 'settleowl-' + mode,
    cadence: 'interval',
    intervalMs: Math.max(1, intervalMs),
    ...(lastRunAt ? { lastRunAt } : {}),
    epochPrefix: runId,
    expectedStepIds: ['replay', 'reconcile_pending', 'cluster_symptoms', 'checkpoint'],
  };
}

export function evaluateOmegaSchedulePlan(
  schedule: OmegaDurableTaskSchedule,
  nowIso: string,
  force = false,
): { plan: OmegaDurableTaskSchedulePlan; scheduleRunKey: string } {
  const plan = planOmegaDurableTaskSchedule({ schedule, now: nowIso, force });
  return { plan, scheduleRunKey: omegaDurableTaskScheduleRunKey(plan) };
}
