import { readAndRecoverRunLog } from '../runtime/runlog.js';

export interface AuditAnomaly {
  readonly kind: 'truncated_log' | 'backwards_timestamp' | 'missing_stage' | 'repeated_action';
  readonly detail: string;
}

export interface EvidenceHighlight {
  readonly case_id: string;
  readonly evidence_id: string;
  readonly verdict: string;
  readonly reason: string;
}

export interface RunAuditResult {
  readonly run_id: string;
  readonly ok: boolean;
  readonly mode: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly totalDurationMs: number;
  readonly workDurationMs: number;
  readonly waitDurationMs: number;
  readonly eventCount: number;
  readonly uniqueBatches: number;
  readonly totalInputs: number;
  readonly validPairs: number;
  readonly duplicates: number;
  readonly pending: number;
  readonly conflicts: number;
  readonly agentErrors: number;
  readonly patches: number;
  readonly testsVerified: number;
  readonly currencies: {
    readonly USD: { readonly count: number; readonly unit: 'cents'; readonly net_minor: string };
    readonly JPY: { readonly count: number; readonly unit: 'yen'; readonly net_minor: string };
  };
  readonly topEvidence: readonly EvidenceHighlight[];
  readonly failureExamples: readonly string[];
  readonly anomalies: readonly AuditAnomaly[];
}

function num(rec: Record<string, unknown> | undefined, key: string): number {
  const v = rec?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function big(rec: Record<string, unknown> | undefined, key: string): bigint {
  const v = rec?.[key];
  return typeof v === 'string' && /^-?\d+$/.test(v) ? BigInt(v) : 0n;
}

export function auditRunLog(rootDir: string, runId: string): RunAuditResult {
  const log = readAndRecoverRunLog(rootDir, runId, false);
  const anomalies: AuditAnomaly[] = [];
  if (log.truncatedTailRemoved) anomalies.push({ kind: 'truncated_log', detail: 'Incomplete trailing JSONL line detected' });
  if (log.corruptMiddleLine !== null) anomalies.push({ kind: 'truncated_log', detail: 'Corrupt JSONL line at ' + String(log.corruptMiddleLine) });

  const startedBatches = new Set<string>();
  const completedBatches = new Set<string>();
  const seenActions = new Set<string>();
  const topEvidence: EvidenceHighlight[] = [];
  const seenEvidence = new Set<string>();
  const failureExamples: string[] = [];

  let prevTs = -Infinity;
  let batchWorkMs = 0;
  let otherWorkMs = 0;
  let waitDurationMs = 0;
  let totalInputs = 0;
  let validPairs = 0;
  let duplicates = 0;
  let pending = 0;
  let conflicts = 0;
  let agentErrors = 0;
  let patches = 0;
  let testsVerified = 0;
  let usdCount = 0;
  let usdNet = 0n;
  let jpyCount = 0;
  let jpyNet = 0n;
  let sawCompleted = false;

  for (const ev of log.events) {
    const ts = Date.parse(ev.timestamp);
    if (ts < prevTs) anomalies.push({ kind: 'backwards_timestamp', detail: 'Timestamp regressed at ' + ev.event_type + ' (' + ev.timestamp + ')' });
    prevTs = ts;

    if (ev.event_type === 'wait.recorded') waitDurationMs += ev.duration_ms;
    else if (ev.event_type === 'batch.completed') batchWorkMs += ev.duration_ms;
    else otherWorkMs += ev.duration_ms;

    if (ev.event_type === 'batch.started' && ev.result !== 'skipped_duplicate') startedBatches.add(ev.batch_id);
    if (ev.event_type === 'batch.completed') {
      completedBatches.add(ev.batch_id);
      totalInputs += num(ev.metrics, 'totalInputs');
      validPairs += num(ev.metrics, 'validPairs');
      duplicates += num(ev.metrics, 'duplicates');
      pending = num(ev.metrics, 'pending');
      conflicts += num(ev.metrics, 'conflicts');
      testsVerified += num(ev.metrics, 'testsVerified');
      usdCount += num(ev.metrics, 'usdCount');
      usdNet += big(ev.metrics, 'usdNetMinor');
      jpyCount += num(ev.metrics, 'jpyCount');
      jpyNet += big(ev.metrics, 'jpyNetMinor');
      const evList = ev.metrics?.topEvidence;
      if (Array.isArray(evList)) {
        for (const item of evList as EvidenceHighlight[]) {
          if (item && typeof item.evidence_id === 'string' && !seenEvidence.has(item.evidence_id) && topEvidence.length < 2) {
            seenEvidence.add(item.evidence_id);
            topEvidence.push(item);
          }
        }
      }
    }
    if (ev.event_type === 'proposal.recorded' && ev.result === 'ok') patches += 1;
    if (ev.event_type === 'agent.error' || ev.result === 'error' || ev.result === 'halted') {
      agentErrors += 1;
      if (failureExamples.length < 5) failureExamples.push(ev.event_type + ' [' + ev.batch_id + ']: ' + ev.detail);
    }
    if (ev.event_type === 'run.completed') sawCompleted = true;

    if (ev.result === 'ok' && (ev.event_type === 'batch.completed' || ev.event_type === 'artifact.written' || ev.event_type === 'proposal.recorded')) {
      const key = ev.event_type + '::' + ev.stable_id;
      if (seenActions.has(key)) anomalies.push({ kind: 'repeated_action', detail: 'Repeated completed action ' + key });
      seenActions.add(key);
    }
  }

  for (const b of startedBatches) {
    if (!completedBatches.has(b)) anomalies.push({ kind: 'missing_stage', detail: 'batch.started without batch.completed for ' + b });
  }
  if (sawCompleted && completedBatches.size === 0 && log.events.every((e) => e.event_type !== 'artifact.written')) {
    anomalies.push({ kind: 'missing_stage', detail: 'run.completed recorded with zero completed batches or artifacts' });
  }

  const startedAt = log.events[0]?.timestamp ?? null;
  const endedAt = log.events.at(-1)?.timestamp ?? null;
  const totalDurationMs = startedAt && endedAt ? Math.max(0, Date.parse(endedAt) - Date.parse(startedAt)) : 0;
  const workDurationMs = completedBatches.size > 0 ? batchWorkMs : otherWorkMs;

  return {
    run_id: runId,
    ok: anomalies.length === 0 && log.events.length > 0,
    mode: log.events[0]?.mode ?? 'unknown',
    startedAt,
    endedAt,
    totalDurationMs,
    workDurationMs,
    waitDurationMs,
    eventCount: log.events.length,
    uniqueBatches: completedBatches.size,
    totalInputs,
    validPairs,
    duplicates,
    pending,
    conflicts,
    agentErrors,
    patches,
    testsVerified,
    currencies: {
      USD: { count: usdCount, unit: 'cents', net_minor: usdNet.toString() },
      JPY: { count: jpyCount, unit: 'yen', net_minor: jpyNet.toString() },
    },
    topEvidence,
    failureExamples,
    anomalies,
  };
}
