import { join } from 'node:path';
import { decideFromQualityEvidence, type QualityEvidenceStatus } from '../repair/quality-decision.js';
import { resolveBaselineSha } from '../runtime/state-schema.js';
import { writeFileAtomicSync } from '../runtime/state-store.js';
import { auditRunLog, type RunAuditResult } from './audit.js';

export interface MorningReportResult {
  readonly run_id: string;
  readonly reportPath: string;
  readonly markdown: string;
  readonly audit: RunAuditResult;
  readonly baselineStatus: QualityEvidenceStatus;
  readonly candidateStatus: string;
}

export function generateMorningReport(
  rootDir: string,
  runId: string,
  options?: {
    readonly baselineSha?: string;
    readonly evidenceFile?: string;
    readonly qualityVerifier?: (r: string, f: string, s: string) => QualityEvidenceStatus;
  },
): MorningReportResult {
  const audit = auditRunLog(rootDir, runId);
  const expectedSha = resolveBaselineSha(rootDir, options?.baselineSha) ?? '0'.repeat(40);
  const evidenceFile = options?.evidenceFile ?? join(rootDir, '.local', 'inbox', 'quality.json');
  const baselineGate = decideFromQualityEvidence({
    rootDir,
    evidenceFile,
    expectedSha,
    hasLocalCandidateChanges: false,
    verifier: options?.qualityVerifier,
  });
  const candidateGate = decideFromQualityEvidence({
    rootDir,
    evidenceFile,
    expectedSha,
    hasLocalCandidateChanges: true,
    verifier: options?.qualityVerifier,
  });

  const sonarDeferred = baselineGate.evidenceStatus !== 'PASSED' || candidateGate.gateDecision === 'awaiting_ci';
  const actions: string[] = [];
  if (audit.conflicts > 0) actions.push('Review ' + String(audit.conflicts) + ' source conflict / currency mismatch findings before any adapter change.');
  if (audit.patches > 0) actions.push('Inspect ' + String(audit.patches) + ' isolated proposal patch(es) under .local/proposals/.');
  if (audit.agentErrors > 0) actions.push('Inspect ' + String(audit.agentErrors) + ' agent error / halt event(s) in events.jsonl.');
  if (sonarDeferred) actions.push('Run manual Git push and SonarQube Cloud verification (G03B) for candidate revision before publication.');
  if (actions.length === 0) actions.push('No anomalies or escalations; review synthetic run summary and archive report.');

  const lines = [
    '# SettleOwl Morning Report (SYNTHETIC DATA)',
    '',
    '> Notice: All transaction inputs and reconciliation metrics below are **synthetic** test data. No financial savings claims are made.',
    '',
    '## Run Overview',
    '- Run ID: `' + audit.run_id + '`',
    '- Mode: `' + audit.mode + '`',
    '- Start Time (ISO 8601): `' + (audit.startedAt ?? 'n/a') + '`',
    '- End Time (ISO 8601): `' + (audit.endedAt ?? 'n/a') + '`',
    '- Total Wall Duration: `' + String(audit.totalDurationMs) + ' ms`',
    '- Active Work Duration: `' + String(audit.workDurationMs) + ' ms`',
    '- Idle Wait Duration: `' + String(audit.waitDurationMs) + ' ms`',
    '- Unique Completed Batches: `' + String(audit.uniqueBatches) + '`',
    '- Log Audit Status: `' + (audit.ok ? 'OK' : 'ANOMALIES_FOUND') + '` (`' + String(audit.anomalies.length) + '` anomalies)',
    '',
    '## Reconciliation Totals (from Actual Log)',
    '| Metric | Count |',
    '|---|---:|',
    '| Total Inputs | ' + String(audit.totalInputs) + ' |',
    '| Valid Matched Pairs | ' + String(audit.validPairs) + ' |',
    '| Duplicates | ' + String(audit.duplicates) + ' |',
    '| Pending | ' + String(audit.pending) + ' |',
    '| Conflicts / Currency Mismatches | ' + String(audit.conflicts) + ' |',
    '| Agent Errors / Halts | ' + String(audit.agentErrors) + ' |',
    '| Proposals / Patches | ' + String(audit.patches) + ' |',
    '| Isolated Tests Verified | ' + String(audit.testsVerified) + ' |',
    '',
    '## Per-Currency Totals (Never Summed Across Currencies)',
    '| Currency | Unit | Matched Count | Net Minor Total |',
    '|---|---|---:|---:|',
    '| USD | cents | ' + String(audit.currencies.USD.count) + ' | `' + audit.currencies.USD.net_minor + '` |',
    '| JPY | yen | ' + String(audit.currencies.JPY.count) + ' | `' + audit.currencies.JPY.net_minor + '` |',
    '',
    '## Quality Gate Status (Baseline vs Candidate)',
    '- Baseline SHA: `' + expectedSha + '`',
    '- Baseline Sonar Evidence Status: `' + baselineGate.evidenceStatus + '` (`' + baselineGate.gateDecision + '`)',
    '- Candidate Sonar Status: `' + candidateGate.gateDecision + '` (`publishAllowed=' + String(candidateGate.publishAllowed) + '`)',
    '- Sonar Deferred Note: ' + (sonarDeferred ? 'Sonar gate for local candidate changes is deferred (`awaiting_ci` / G03B required).' : 'Baseline matches verified evidence.'),
    '',
    '## Top Key Evidence (Max 2)',
    ...(audit.topEvidence.length > 0
      ? audit.topEvidence.map((e) => '- `' + e.evidence_id + '` (`' + e.case_id + '`, `' + e.verdict + '`): ' + e.reason)
      : ['- None (no non-match findings in log).']),
    '',
    '## Failure Examples',
    ...(audit.failureExamples.length > 0 ? audit.failureExamples.map((f) => '- ' + f) : ['- None.']),
    '',
    '## Top Reviewer Actions',
    ...actions.map((a, idx) => String(idx + 1) + '. ' + a),
  ];

  const markdown = lines.join('\n') + '\n';
  const reportPath = join(rootDir, '.local', 'runs', audit.run_id, 'morning-report.md');
  writeFileAtomicSync(reportPath, markdown);
  return { run_id: audit.run_id, reportPath, markdown, audit, baselineStatus: baselineGate.evidenceStatus, candidateStatus: candidateGate.gateDecision };
}
