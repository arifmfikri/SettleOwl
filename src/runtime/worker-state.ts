import { existsSync, readdirSync } from 'node:fs';
import { RECONCILIATION_SCHEMA_VERSION } from '../contracts/reconciliation.js';
import { type ProcessProbe } from './lock.js';
import { appendRunLog, readAndRecoverRunLog, type RunLogEvent } from './runlog.js';
import {
  ADAPTER_VERSION,
  STATE_SCHEMA_VERSION,
  computeContentFingerprint,
  resolveBaselineSha,
  resolveRunStatePaths,
  type RunState,
} from './state-schema.js';
import { loadRunStateChecked, saveRunState, writeHaltEvidence } from './state-store.js';

export interface WorkerRunOptions {
  readonly rootDir?: string;
  readonly runId: string;
  readonly action: 'start' | 'resume';
  readonly seed?: string;
  readonly batchCount?: number;
  readonly mode?: 'deterministic' | 'model';
  readonly baselineSha?: string;
  readonly stopAfterCases?: number;
  readonly crashAfterArtifactBeforeCheckpoint?: boolean;
  readonly probe?: ProcessProbe;
}

export interface WorkerSummary {
  readonly run_id: string;
  readonly status: RunState['status'];
  readonly mode: RunState['mode'];
  readonly seed: string;
  readonly baselineSha: string | null;
  readonly codeFingerprint: string;
  readonly invocations: number;
  readonly processedThisRun: number;
  readonly skippedDuplicates: number;
  readonly reconciledArtifacts: number;
  readonly uniqueArtifactsOnDisk: number;
  readonly omegaCheckpointCount: number;
  readonly logEventCount: number;
  readonly artifactHashes: Record<string, string>;
}

export function logWorkerEvent(
  rootDir: string,
  runId: string,
  mode: RunState['mode'],
  batchId: string,
  eventType: RunLogEvent['event_type'],
  attempt: number,
  result: RunLogEvent['result'],
  stableId: string,
  detail: string,
  checkpointRef: string | null = null,
  artifactRef: string | null = null,
  durationMs = 0,
): void {
  appendRunLog(rootDir, {
    mode,
    run_id: runId,
    batch_id: batchId,
    agent: 'worker',
    tool: 'worker',
    event_type: eventType,
    attempt,
    duration_ms: durationMs,
    result,
    checkpoint_ref: checkpointRef,
    artifact_ref: artifactRef,
    stable_id: stableId,
    detail,
  });
}

export function getRunStatus(rootDir: string, runId: string) {
  const paths = resolveRunStatePaths(rootDir, runId);
  const loaded = loadRunStateChecked(rootDir, runId, false);
  const log = readAndRecoverRunLog(rootDir, runId, false);
  const disk = existsSync(paths.artifactsDir)
    ? readdirSync(paths.artifactsDir).filter((n) => n.endsWith('.json')).length
    : 0;
  return {
    run_id: runId,
    stateOk: loaded.ok,
    state: loaded.ok ? loaded.state : null,
    errorKind: loaded.ok ? null : loaded.kind,
    errorReason: loaded.ok ? null : loaded.reason,
    diskArtifactCount: disk,
    logEventCount: log.events.length,
    truncatedLogTail: log.truncatedTailRemoved,
    corruptLogMiddleLine: log.corruptMiddleLine,
  };
}

export function initOrResumeState(rootDir: string, options: WorkerRunOptions): RunState {
  const paths = resolveRunStatePaths(rootDir, options.runId);
  const mode = options.mode ?? 'deterministic';
  if (options.action === 'resume') {
    const loaded = loadRunStateChecked(rootDir, options.runId, true);
    if (!loaded.ok) {
      logWorkerEvent(rootDir, options.runId, mode, 'init', 'run.halted', 1, 'halted', options.runId, loaded.reason, null, loaded.evidencePath ?? null);
      throw new Error(loaded.kind + ': ' + loaded.reason);
    }
    const logCheck = readAndRecoverRunLog(rootDir, options.runId, true);
    if (logCheck.corruptMiddleLine !== null) {
      const reason = 'Corrupt runlog middle line ' + String(logCheck.corruptMiddleLine);
      writeHaltEvidence(rootDir, options.runId, 'halted_corrupt', reason);
      saveRunState(rootDir, { ...loaded.state, status: 'halted_corrupt', haltedReason: reason });
      throw new Error('halted_corrupt: ' + reason);
    }
    const state: RunState = { ...loaded.state, invocations: loaded.state.invocations + 1 };
    if (logCheck.truncatedTailRemoved) {
      logWorkerEvent(rootDir, state.run_id, state.mode, 'resume', 'log.tail_repaired', state.invocations, 'reconciled', state.run_id, 'Removed incomplete trailing JSONL line', state.lastOmegaCheckpointId);
    }
    logWorkerEvent(rootDir, state.run_id, state.mode, 'resume', 'run.resumed', state.invocations, 'ok', state.run_id, 'Resumed at cursor ' + String(state.cursor.nextCaseIndex), state.lastOmegaCheckpointId);
    return state;
  }
  if (existsSync(paths.stateFile)) throw new Error('Run already exists for ' + options.runId + '; use resume');
  const state: RunState = {
    schemaVersion: STATE_SCHEMA_VERSION,
    run_id: options.runId,
    mode,
    status: 'running',
    contractVersion: RECONCILIATION_SCHEMA_VERSION,
    adapterVersion: ADAPTER_VERSION,
    baselineSha: resolveBaselineSha(rootDir, options.baselineSha),
    codeFingerprint: computeContentFingerprint(rootDir),
    seed: options.seed ?? 'settleowl-p07-v1',
    batchCount: options.batchCount ?? 1,
    cursor: { nextBatchIndex: 0, nextCaseIndex: 0 },
    completedBatches: [],
    completedStages: {},
    toolOutputs: {},
    artifacts: {},
    omegaCheckpointCount: 0,
    lastOmegaCheckpointId: null,
    invocations: 1,
    haltedReason: null,
    updatedAt: new Date().toISOString(),
  };
  saveRunState(rootDir, state);
  logWorkerEvent(rootDir, state.run_id, state.mode, 'init', 'run.started', 1, 'ok', state.run_id, 'Started seed=' + state.seed);
  return state;
}
