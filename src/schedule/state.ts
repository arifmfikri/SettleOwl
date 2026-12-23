import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ReplayBatchInput } from '../reconcile/evaluator.js';
import { type ProcessProbe } from '../runtime/lock.js';
import { appendRunLog, type RunLogEvent } from '../runtime/runlog.js';
import { computeContentFingerprint, resolveBaselineSha, resolveRunStatePaths } from '../runtime/state-schema.js';
import { writeFileAtomicSync } from '../runtime/state-store.js';
import { type ScheduleMode } from './plan.js';

export interface ScheduleState {
  readonly schemaVersion: 1;
  readonly run_id: string;
  readonly scheduleMode: ScheduleMode;
  readonly status: 'running' | 'completed';
  readonly intervalMs: number;
  readonly baseSeed: string;
  readonly withModel: boolean;
  readonly startedAt: string;
  readonly lastRunAt: string | null;
  readonly nextBatchIndex: number;
  readonly completedBatchIds: readonly string[];
  readonly queuedScheduleKeys: readonly string[];
  readonly baselineSha: string | null;
  readonly codeFingerprint: string;
  readonly invocations: number;
  readonly symptomClusters: Record<string, number>;
  readonly delayedBatchInput: ReplayBatchInput | null;
}

export interface RunScheduleOptions {
  readonly rootDir?: string;
  readonly runId: string;
  readonly mode?: ScheduleMode;
  readonly action?: 'start' | 'resume';
  readonly baseSeed?: string;
  readonly intervalMs?: number;
  readonly stopAfterBatches?: number;
  readonly withModel?: boolean;
  readonly baselineSha?: string;
  readonly probe?: ProcessProbe;
  readonly sleepMs?: (ms: number) => Promise<void>;
}

export function scheduleStatePath(rootDir: string, runId: string): string {
  return join(resolveRunStatePaths(rootDir, runId).runStateDir, 'schedule-state.json');
}

export function getScheduleStatus(rootDir: string, runId: string): ScheduleState | null {
  const file = scheduleStatePath(rootDir, runId);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as ScheduleState;
}

export function logSched(
  rootDir: string,
  state: Pick<ScheduleState, 'run_id' | 'withModel' | 'invocations'>,
  batchId: string,
  eventType: RunLogEvent['event_type'],
  result: RunLogEvent['result'],
  stableId: string,
  detail: string,
  durationMs = 0,
  metrics?: Record<string, unknown>,
  artifactRef: string | null = null,
): void {
  appendRunLog(rootDir, {
    mode: state.withModel ? 'model' : 'deterministic',
    run_id: state.run_id,
    batch_id: batchId,
    agent: 'scheduler',
    tool: 'omega_durable_task',
    event_type: eventType,
    attempt: state.invocations,
    duration_ms: durationMs,
    result,
    checkpoint_ref: batchId,
    artifact_ref: artifactRef,
    stable_id: stableId,
    detail,
    ...(metrics ? { metrics } : {}),
  });
}

export function initOrResumeSchedule(rootDir: string, options: RunScheduleOptions): ScheduleState {
  const stateFile = scheduleStatePath(rootDir, options.runId);
  if (options.action === 'resume') {
    const existing = getScheduleStatus(rootDir, options.runId);
    if (!existing) throw new Error('Scheduled run not found: ' + options.runId);
    if (existing.codeFingerprint !== computeContentFingerprint(rootDir)) {
      throw new Error('halted_version_mismatch: code fingerprint changed');
    }
    const next: ScheduleState = { ...existing, invocations: existing.invocations + 1 };
    logSched(rootDir, next, 'resume', 'run.resumed', 'ok', next.run_id, 'Resumed ' + next.scheduleMode + ' at batch ' + String(next.nextBatchIndex));
    return next;
  }
  if (existsSync(stateFile)) throw new Error('Scheduled run already exists: ' + options.runId);
  const scheduleMode = options.mode ?? 'smoke';
  const state: ScheduleState = {
    schemaVersion: 1,
    run_id: options.runId,
    scheduleMode,
    status: 'running',
    intervalMs: options.intervalMs ?? (scheduleMode === 'overnight' ? 15 * 60_000 : 1),
    baseSeed: options.baseSeed ?? 'settleowl-p09',
    withModel: options.withModel ?? false,
    startedAt: new Date().toISOString(),
    lastRunAt: null,
    nextBatchIndex: 0,
    completedBatchIds: [],
    queuedScheduleKeys: [],
    baselineSha: resolveBaselineSha(rootDir, options.baselineSha),
    codeFingerprint: computeContentFingerprint(rootDir),
    invocations: 1,
    symptomClusters: {},
    delayedBatchInput: null,
  };
  writeFileAtomicSync(stateFile, JSON.stringify(state, null, 2) + '\n');
  logSched(rootDir, state, 'init', 'run.started', 'ok', state.run_id, 'Started mode=' + state.scheduleMode + ' intervalMs=' + String(state.intervalMs));
  return state;
}
