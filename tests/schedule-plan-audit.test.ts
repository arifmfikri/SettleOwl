import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appendRunLog, resolveRunLogPath } from '../src/runtime/runlog.js';
import { auditRunLog } from '../src/schedule/audit.js';
import { buildBatchPlan, buildOmegaSchedule, evaluateOmegaSchedulePlan } from '../src/schedule/plan.js';
import { generateMorningReport } from '../src/schedule/report.js';

const temps: string[] = [];
const SHA = 'cb838432073c9af3921f99c213eca9e97a037530';

function makeTmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'settleowl-sched-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('Omega schedule plan, log audit anomaly detection, and morning reports', () => {
  it('plans 27 unique overnight batches from minute 0 to 390 including post-360 work and Omega due states', () => {
    const overnight = buildBatchPlan('overnight');
    expect(overnight.length).toBe(27);
    expect(new Set(overnight.map((b) => b.batchId)).size).toBe(27);
    expect(new Set(overnight.map((b) => b.seed)).size).toBe(27);
    expect(overnight[0].scheduledMinute).toBe(0);
    expect(overnight.at(-1)?.scheduledMinute).toBe(390);
    expect(overnight.filter((b) => b.scheduledMinute > 360).length).toBe(2);

    const s0 = buildOmegaSchedule('r1', 'overnight', 900_000);
    expect(evaluateOmegaSchedulePlan(s0, '2026-12-23T00:00:00.000Z').plan.due).toBe(true);
    const s1 = buildOmegaSchedule('r1', 'overnight', 900_000, '2026-12-23T00:00:00.000Z');
    expect(evaluateOmegaSchedulePlan(s1, '2026-12-23T00:05:00.000Z').plan.due).toBe(false);
    expect(evaluateOmegaSchedulePlan(s1, '2026-12-23T00:15:01.000Z').plan.due).toBe(true);
  });

  it('detects truncated logs, backwards timestamps, missing stages, and repeated actions', () => {
    const root = makeTmp();
    const id = 'audit-bad';
    appendRunLog(root, { timestamp: '2026-12-23T01:00:10.000Z', mode: 'deterministic', run_id: id, batch_id: 'b1', agent: 'scheduler', tool: 'omega_durable_task', event_type: 'batch.started', attempt: 1, duration_ms: 0, result: 'ok', checkpoint_ref: null, artifact_ref: null, stable_id: 'b1', detail: 'start b1' });
    appendRunLog(root, { timestamp: '2026-12-23T01:00:05.000Z', mode: 'deterministic', run_id: id, batch_id: 'b1', agent: 'scheduler', tool: 'omega_durable_task', event_type: 'batch.completed', attempt: 1, duration_ms: 12, result: 'ok', checkpoint_ref: null, artifact_ref: null, stable_id: 'b1', detail: 'done b1' });
    appendRunLog(root, { timestamp: '2026-12-23T01:00:15.000Z', mode: 'deterministic', run_id: id, batch_id: 'b1', agent: 'scheduler', tool: 'omega_durable_task', event_type: 'batch.completed', attempt: 2, duration_ms: 10, result: 'ok', checkpoint_ref: null, artifact_ref: null, stable_id: 'b1', detail: 'dup b1' });
    appendRunLog(root, { timestamp: '2026-12-23T01:00:20.000Z', mode: 'deterministic', run_id: id, batch_id: 'b2', agent: 'scheduler', tool: 'omega_durable_task', event_type: 'batch.started', attempt: 1, duration_ms: 0, result: 'ok', checkpoint_ref: null, artifact_ref: null, stable_id: 'b2', detail: 'missing done' });
    appendFileSync(resolveRunLogPath(root, id), '{"timestamp":"2026-12-23T01:00:25Z","broken');

    const audit = auditRunLog(root, id);
    expect(audit.ok).toBe(false);
    const kinds = new Set(audit.anomalies.map((a) => a.kind));
    expect(kinds.has('truncated_log')).toBe(true);
    expect(kinds.has('backwards_timestamp')).toBe(true);
    expect(kinds.has('missing_stage')).toBe(true);
    expect(kinds.has('repeated_action')).toBe(true);
  });

  it('generates morning reports for both zero-finding logs and failure logs with separate work/wait and Sonar status', () => {
    const root = makeTmp();
    appendRunLog(root, { timestamp: '2026-12-23T02:00:00.000Z', mode: 'deterministic', run_id: 'clean-run', batch_id: 'b0', agent: 'scheduler', tool: 'omega_durable_task', event_type: 'batch.started', attempt: 1, duration_ms: 0, result: 'ok', checkpoint_ref: null, artifact_ref: null, stable_id: 'b0', detail: 'start' });
    appendRunLog(root, { timestamp: '2026-12-23T02:00:01.000Z', mode: 'deterministic', run_id: 'clean-run', batch_id: 'b0', agent: 'scheduler', tool: 'omega_durable_task', event_type: 'batch.completed', attempt: 1, duration_ms: 25, result: 'ok', checkpoint_ref: null, artifact_ref: null, stable_id: 'b0', detail: 'ok', metrics: { totalInputs: 4, validPairs: 2, duplicates: 0, pending: 0, conflicts: 0, testsVerified: 1, usdCount: 1, usdNetMinor: '975', jpyCount: 1, jpyNetMinor: '1450', topEvidence: [] } });
    const cleanRep = generateMorningReport(root, 'clean-run', { baselineSha: SHA, qualityVerifier: () => 'STALE' });
    expect(cleanRep.audit.ok).toBe(true);
    expect(cleanRep.markdown).toContain('SYNTHETIC DATA');
    expect(cleanRep.markdown).toContain('None (no non-match findings in log)');
    expect(cleanRep.markdown).toContain('| USD | cents | 1 | `975` |');
    expect(cleanRep.markdown).toContain('| JPY | yen | 1 | `1450` |');
    expect(cleanRep.candidateStatus).toBe('awaiting_ci');

    appendRunLog(root, { timestamp: '2026-12-23T03:00:00.000Z', mode: 'model', run_id: 'fail-run', batch_id: 'b0', agent: 'scheduler', tool: 'omega_durable_task', event_type: 'wait.recorded', attempt: 1, duration_ms: 120, result: 'ok', checkpoint_ref: null, artifact_ref: null, stable_id: 'w0', detail: 'Queue empty' });
    appendRunLog(root, { timestamp: '2026-12-23T03:00:02.000Z', mode: 'model', run_id: 'fail-run', batch_id: 'b0', agent: 'omega-team', tool: 'runTwoAgentWorkflow', event_type: 'agent.error', attempt: 1, duration_ms: 40, result: 'error', checkpoint_ref: null, artifact_ref: null, stable_id: 'err0', detail: 'Ollama request timed out' });
    appendRunLog(root, { timestamp: '2026-12-23T03:00:03.000Z', mode: 'model', run_id: 'fail-run', batch_id: 'b0', agent: 'repair', tool: 'proposal', event_type: 'proposal.recorded', attempt: 1, duration_ms: 10, result: 'ok', checkpoint_ref: null, artifact_ref: null, stable_id: 'prop0', detail: 'test_only proposal saved' });
    const failRep = generateMorningReport(root, 'fail-run', { baselineSha: SHA, qualityVerifier: () => 'PASSED' });
    expect(failRep.audit.waitDurationMs).toBe(120);
    expect(failRep.audit.workDurationMs).toBe(50);
    expect(failRep.audit.agentErrors).toBe(1);
    expect(failRep.audit.patches).toBe(1);
    expect(failRep.markdown).toContain('Ollama request timed out');
    expect(failRep.baselineStatus).toBe('PASSED');
    expect(failRep.candidateStatus).toBe('awaiting_ci');
  });
});
