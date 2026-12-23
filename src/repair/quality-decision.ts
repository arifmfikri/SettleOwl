import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

export type QualityEvidenceStatus = 'PASSED' | 'FAILED' | 'STALE' | 'MISSING' | 'UNKNOWN';
export type OmegaGateDecision = 'baseline_passed' | 'awaiting_ci' | 'limited_fix_allowed' | 'needs_review';
export type GateFollowUpAction = 'none' | 'defer_until_g03b' | 'request_single_limited_fix' | 'needs_review';

export interface QualityDecisionInput {
  readonly rootDir: string;
  readonly evidenceFile: string;
  readonly expectedSha: string;
  readonly hasLocalCandidateChanges: boolean;
  readonly revisionFindings?: readonly string[];
  readonly verifier?: (rootDir: string, evidenceFile: string, expectedSha: string) => QualityEvidenceStatus;
}

export interface QualityDecisionResult {
  readonly evidenceStatus: QualityEvidenceStatus;
  readonly gateDecision: OmegaGateDecision;
  readonly publishAllowed: boolean;
  readonly followUpAction: GateFollowUpAction;
  readonly reason: string;
  readonly expectedSha: string;
  readonly checkedAt: string;
}

const VALID_STATUSES = new Set<QualityEvidenceStatus>(['PASSED', 'FAILED', 'STALE', 'MISSING', 'UNKNOWN']);

export function runP03Verifier(rootDir: string, evidenceFile: string, expectedSha: string): QualityEvidenceStatus {
  if (!/^[0-9a-f]{40}$/.test(expectedSha)) return 'UNKNOWN';
  const scriptPath = resolve(rootDir, 'scripts', 'quality', 'verify.mjs');
  const res = spawnSync(process.execPath, [scriptPath, '--file', evidenceFile, '--sha', expectedSha], {
    cwd: rootDir,
    encoding: 'utf8',
    timeout: 15_000,
  });
  const out = (res.stdout ?? '').trim() as QualityEvidenceStatus;
  return VALID_STATUSES.has(out) ? out : 'UNKNOWN';
}

export function decideFromQualityEvidence(input: QualityDecisionInput): QualityDecisionResult {
  const verify = input.verifier ?? runP03Verifier;
  const evidenceStatus = verify(input.rootDir, input.evidenceFile, input.expectedSha);
  const checkedAt = new Date().toISOString();

  if (input.hasLocalCandidateChanges) {
    return {
      evidenceStatus,
      gateDecision: 'awaiting_ci',
      publishAllowed: false,
      followUpAction: 'defer_until_g03b',
      reason: 'Local candidate verified offline only; awaiting CI/Sonar evidence for candidate revision (G03B). Baseline evidence status: ' + evidenceStatus,
      expectedSha: input.expectedSha,
      checkedAt,
    };
  }

  if (evidenceStatus === 'PASSED') {
    return {
      evidenceStatus,
      gateDecision: 'baseline_passed',
      publishAllowed: false,
      followUpAction: 'none',
      reason: 'Baseline revision matches verified P03 quality evidence',
      expectedSha: input.expectedSha,
      checkedAt,
    };
  }

  if (evidenceStatus === 'STALE') {
    return {
      evidenceStatus,
      gateDecision: 'awaiting_ci',
      publishAllowed: false,
      followUpAction: 'defer_until_g03b',
      reason: 'Quality evidence is STALE for current revision/fingerprint; defer publication decision until G03B',
      expectedSha: input.expectedSha,
      checkedAt,
    };
  }

  if (evidenceStatus === 'FAILED') {
    const hasDetails = (input.revisionFindings?.length ?? 0) > 0;
    return {
      evidenceStatus,
      gateDecision: hasDetails ? 'limited_fix_allowed' : 'needs_review',
      publishAllowed: false,
      followUpAction: hasDetails ? 'request_single_limited_fix' : 'needs_review',
      reason: hasDetails
        ? 'Quality gate FAILED for matching revision with actionable findings; one bounded local fix allowed'
        : 'Quality gate FAILED without sufficient revision findings; escalated to needs_review',
      expectedSha: input.expectedSha,
      checkedAt,
    };
  }

  return {
    evidenceStatus,
    gateDecision: 'needs_review',
    publishAllowed: false,
    followUpAction: 'needs_review',
    reason: 'Quality evidence unavailable or unverified (' + evidenceStatus + '); escalated without waiting for human input',
    expectedSha: input.expectedSha,
    checkedAt,
  };
}
