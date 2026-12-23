import { join } from 'node:path';
import { acquireWorkerLocks, defaultProcessProbe, type ProcessProbe } from '../runtime/lock.js';
import { resolveBaselineSha } from '../runtime/state-schema.js';
import { selectRepairMode, verifyIsolatedCandidate, type CandidateVerification, type RepairMode } from './candidate-verify.js';
import { saveProposalIdempotent } from './proposal-store.js';
import { decideFromQualityEvidence, type QualityDecisionResult, type QualityEvidenceStatus } from './quality-decision.js';
import { runTirionSupervised, type TirionRunOptions, type TirionRunOutcome } from './tirion-runner.js';
import { applyUnifiedPatchOnCleanMap, buildUnifiedDiff } from './unified-diff.js';
import { snapshotWorkspace, stageIsolatedWorkspace, verifySnapshotChanges } from './workspace.js';

export { selectRepairMode, verifyIsolatedCandidate, type CandidateVerification, type RepairMode };

export interface RepairWorkflowInput {
  readonly rootDir?: string;
  readonly caseKey: string;
  readonly evidenceIds: readonly string[];
  readonly confirmedAdapterDefect: boolean;
  readonly hasCoverageGap: boolean;
  readonly hasUnresolvedConflict?: boolean;
  readonly prompt: string;
  readonly baselineSha?: string;
  readonly evidenceFile?: string;
  readonly maxAttempts?: number;
  readonly timeoutSec?: number;
  readonly probe?: ProcessProbe;
  readonly tirionExecutor?: (opts: TirionRunOptions) => Promise<TirionRunOutcome>;
  readonly candidateVerifier?: (workDir: string, rootDir: string) => CandidateVerification;
  readonly qualityVerifier?: (rootDir: string, evidenceFile: string, expectedSha: string) => QualityEvidenceStatus;
}

export interface RepairWorkflowResult {
  readonly caseKey: string;
  readonly mode: RepairMode;
  readonly status: 'proposed' | 'needs_review';
  readonly attempts: number;
  readonly snapshotHash: string;
  readonly changedPaths: readonly string[];
  readonly violations: readonly string[];
  readonly patchAppliedCleanly: boolean;
  readonly reconciledExisting: boolean;
  readonly proposalPath: string;
  readonly proposalHash: string;
  readonly gateDecision: QualityDecisionResult;
  readonly tirionOutcome: TirionRunOutcome | null;
  readonly reason: string;
}

export async function runRepairWorkflow(input: RepairWorkflowInput): Promise<RepairWorkflowResult> {
  const rootDir = input.rootDir ?? process.cwd();
  const mode = selectRepairMode(input);
  const expectedSha = resolveBaselineSha(rootDir, input.baselineSha) ?? '0'.repeat(40);
  const evidenceFile = input.evidenceFile ?? join(rootDir, '.local', 'inbox', 'quality.json');
  const gateDecision = decideFromQualityEvidence({ rootDir, evidenceFile, expectedSha, hasLocalCandidateChanges: mode !== 'needs_review', verifier: input.qualityVerifier });

  if (mode === 'needs_review') {
    const saved = saveProposalIdempotent(rootDir, input.caseKey, '', { mode, status: 'needs_review', evidenceIds: input.evidenceIds, gateDecision: gateDecision.gateDecision, snapshotHash: '' }, ['Escalate for manual review; do not patch code']);
    return { caseKey: input.caseKey, mode, status: 'needs_review', attempts: 0, snapshotHash: '', changedPaths: [], violations: [], patchAppliedCleanly: false, reconciledExisting: saved.reconciledExisting, proposalPath: saved.patchPath, proposalHash: saved.proposalHash, gateDecision, tirionOutcome: null, reason: 'Unresolved conflict or unconfirmed defect escalated to needs_review' };
  }

  const locks = acquireWorkerLocks(rootDir, 'repair-' + input.caseKey, input.probe ?? defaultProcessProbe);
  try {
    const allowedPrefixes = mode === 'proposed_fix' ? ['src/adapters/', 'tests/'] : ['tests/'];
    const maxAttempts = Math.min(Math.max(input.maxAttempts ?? 2, 1), 2);
    const execute = input.tirionExecutor ?? runTirionSupervised;
    const verify = input.candidateVerifier ?? verifyIsolatedCandidate;
    let lastOutcome: TirionRunOutcome | null = null;
    let lastReason = 'No safe candidate produced';
    let lastViolations: readonly string[] = [];
    let lastSnapshotHash = '';

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const staged = stageIsolatedWorkspace(rootDir, input.caseKey);
      lastSnapshotHash = staged.snapshotHash;
      const sessionStoreFile = join(rootDir, '.local', 'state', 'repair-' + input.caseKey, 'subagent-sessions.json');
      lastOutcome = await execute({ workDir: staged.workDir, sessionStoreFile, prompt: input.prompt, allowedTools: ['read_slice', 'write_file'], timeoutSec: input.timeoutSec ?? 150, maxModelRequests: 1, instructionsFile: join(rootDir, '.local', 'tirion-headless.md') });

      let after;
      try { after = snapshotWorkspace(staged.workDir); } catch (err) {
        lastReason = 'Isolation check failed before test execution: ' + (err instanceof Error ? err.message : String(err));
        lastViolations = [lastReason];
        break;
      }

      const diff = verifySnapshotChanges(staged.files, after.files, allowedPrefixes);
      if (!diff.ok) { lastViolations = diff.violations; lastReason = 'Unauthorized changes blocked: ' + diff.violations.join('; '); break; }
      if (diff.changedPaths.length === 0) { lastReason = 'Attempt ' + String(attempt) + ' produced no changes'; continue; }
      const check = verify(staged.workDir, rootDir);
      if (!check.ok) { lastReason = 'Attempt ' + String(attempt) + ' verification failed: ' + check.detail; continue; }

      const patchText = buildUnifiedDiff(staged.files, after.files, diff.changedPaths);
      const cleanMap: Record<string, string> = {};
      for (const [k, v] of Object.entries(staged.files)) cleanMap[k] = v.content;
      const applied = applyUnifiedPatchOnCleanMap(cleanMap, patchText);
      if (!applied.ok) { lastReason = 'Clean-copy patch apply failed: ' + (applied.error ?? 'unknown'); continue; }

      const saved = saveProposalIdempotent(rootDir, input.caseKey, patchText, { mode, status: 'proposed', attempts: attempt, evidenceIds: input.evidenceIds, changedPaths: diff.changedPaths, snapshotHash: staged.snapshotHash, gateDecision: gateDecision.gateDecision, baselineStatus: gateDecision.evidenceStatus }, ['Inspect .local/proposals/' + input.caseKey + '/proposal.patch', 'Apply to clean copy and run npm run check']);
      return { caseKey: input.caseKey, mode, status: 'proposed', attempts: attempt, snapshotHash: staged.snapshotHash, changedPaths: diff.changedPaths, violations: [], patchAppliedCleanly: true, reconciledExisting: saved.reconciledExisting, proposalPath: saved.patchPath, proposalHash: saved.proposalHash, gateDecision, tirionOutcome: lastOutcome, reason: check.detail };
    }

    const saved = saveProposalIdempotent(rootDir, input.caseKey, '', { mode, status: 'needs_review', attempts: maxAttempts, evidenceIds: input.evidenceIds, violations: lastViolations, snapshotHash: lastSnapshotHash, gateDecision: gateDecision.gateDecision, reason: lastReason }, ['Inspect failure reason in proposal.json']);
    return { caseKey: input.caseKey, mode, status: 'needs_review', attempts: maxAttempts, snapshotHash: lastSnapshotHash, changedPaths: [], violations: lastViolations, patchAppliedCleanly: false, reconciledExisting: saved.reconciledExisting, proposalPath: saved.patchPath, proposalHash: saved.proposalHash, gateDecision, tirionOutcome: lastOutcome, reason: lastReason };
  } finally {
    locks.releaseAll();
  }
}
