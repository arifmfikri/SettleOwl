import {
  createOmega,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from '@future-agi/omega-core';
import { z } from 'zod';
import { type ReplayReport } from '../reconcile/types.js';
import { type SanitizedCaseFact, type SymptomGroup, type VerificationClassification } from './contracts.js';
import { runTriageRole, type TriageRunOutcome } from './triage-agent.js';
import { runVerificationRole, type VerificationRunOutcome } from './verification-agent.js';

export const WORKFLOW_ID = 'settleowl-triage-verify-workflow';

export interface HandoffResult {
  readonly workflowId: string;
  readonly case_id: string;
  readonly evidence_ids: readonly string[];
  readonly model: string;
  readonly triage: TriageRunOutcome;
  readonly verification: VerificationRunOutcome;
  readonly agreement: boolean;
  readonly hypothesis_status: 'confirmed' | 'refuted' | 'unconfirmed_hypothesis';
  readonly deterministic_patch_allowed: boolean;
  readonly final_classification: VerificationClassification;
  readonly status: 'verified' | 'disagreement_needs_review' | 'needs_review';
  readonly durationMs: number;
}

const SYMPTOM_TO_CLASS: Record<SymptomGroup, VerificationClassification> = {
  unit_scale: 'parser_defect_candidate',
  math_mismatch: 'data_conflict',
  fee_double_deduction: 'fee_double_deduction',
  duplicate_delivery: 'duplicate_delivery',
  missing_counterpart: 'missing_counterpart',
  format_violation: 'format_error',
  currency_mismatch: 'currency_mismatch',
  clean: 'clean',
};

export function compareHandoff(
  fact: SanitizedCaseFact,
  triage: TriageRunOutcome,
  verification: VerificationRunOutcome,
  durationMs: number,
): HandoffResult {
  const detCheck = verification.checkResult;
  const deterministicPatchAllowed = Boolean(fact.patch_allowed && detCheck?.patch_allowed);
  if (!triage.ok || !triage.output || !verification.ok || !verification.output || !detCheck) {
    return {
      workflowId: WORKFLOW_ID,
      case_id: fact.case_id,
      evidence_ids: [...fact.evidence_ids],
      model: triage.model,
      triage,
      verification,
      agreement: false,
      hypothesis_status: 'unconfirmed_hypothesis',
      deterministic_patch_allowed: deterministicPatchAllowed,
      final_classification: 'needs_review',
      status: 'needs_review',
      durationMs,
    };
  }

  const triageMapped = SYMPTOM_TO_CLASS[triage.output.symptom_group];
  const verifyClass = verification.output.independent_classification;
  const roundingHypothesis = /round/i.test(triage.output.hypothesis);
  const refutedRounding = roundingHypothesis && detCheck.matches_double_fee_deduction;

  const agreement = !refutedRounding && triageMapped === verifyClass && verifyClass === detCheck.deterministic_classification;
  let hypothesisStatus: HandoffResult['hypothesis_status'] = 'unconfirmed_hypothesis';
  if (refutedRounding || (verifyClass !== triageMapped && verifyClass === detCheck.deterministic_classification)) {
    hypothesisStatus = 'refuted';
  } else if (agreement) {
    hypothesisStatus = 'confirmed';
  }

  return {
    workflowId: WORKFLOW_ID,
    case_id: fact.case_id,
    evidence_ids: [...fact.evidence_ids],
    model: triage.model,
    triage,
    verification,
    agreement,
    hypothesis_status: hypothesisStatus,
    deterministic_patch_allowed: deterministicPatchAllowed,
    final_classification: detCheck.deterministic_classification,
    status: agreement ? 'verified' : 'disagreement_needs_review',
    durationMs,
  };
}

export function buildCaseFactsFromReplay(report: ReplayReport): SanitizedCaseFact[] {
  return report.findings.map((f) => ({
    case_id: f.balance_transaction_id,
    balance_transaction_id: f.balance_transaction_id,
    evidence_ids: [f.evidence_id],
    currency: f.currency,
    verdict: f.verdict,
    gross_minor: null,
    fee_minor: null,
    net_minor: null,
    deltas: f.deltas,
    patch_allowed: f.patch_allowed,
    reason: f.reason,
  }));
}

export async function runTwoAgentWorkflow(
  cases: readonly SanitizedCaseFact[],
  priorityCaseId: string,
  runTag = 'run',
): Promise<HandoffResult> {
  const start = performance.now();
  const targetFact = cases.find((c) => c.case_id === priorityCaseId);
  if (!targetFact) {
    throw new Error('Unknown priority case_id: ' + priorityCaseId);
  }

  let triageOutcome: TriageRunOutcome | undefined;
  let verifyOutcome: VerificationRunOutcome | undefined;
  let finalResult: HandoffResult | undefined;

  const emptyArgs = z.object({});
  const triageStage = tool({
    name: 'stage_triage',
    description: 'Run SettlementTriageAgent on concise replay summary',
    schema: emptyArgs,
    execute: async () => {
      triageOutcome = await runTriageRole(cases, priorityCaseId, 'triage-' + runTag + '-' + priorityCaseId);
      return { case_id: priorityCaseId, triage_status: triageOutcome.status };
    },
  });

  const verifyStage = tool({
    name: 'stage_verify_isolated',
    description: 'Run SettlementVerificationAgent in a fresh session without Agent A conclusions',
    schema: emptyArgs,
    execute: async () => {
      verifyOutcome = await runVerificationRole(targetFact, 'verify-isolated-' + runTag + '-' + priorityCaseId);
      return { case_id: priorityCaseId, verify_status: verifyOutcome.status };
    },
  });

  const compareStage = tool({
    name: 'stage_compare_handoff',
    description: 'Compare sanitized Triage and Verification outputs deterministically',
    schema: emptyArgs,
    execute: () => {
      if (!triageOutcome || !verifyOutcome) {
        throw new Error('Missing stage outcomes');
      }
      finalResult = compareHandoff(targetFact, triageOutcome, verifyOutcome, Math.round(performance.now() - start));
      return { case_id: finalResult.case_id, status: finalResult.status, agreement: finalResult.agreement };
    },
  });

  const wf = defineWorkflow({
    id: WORKFLOW_ID,
    name: 'SettleOwl Triage and Isolated Verification Workflow',
    steps: [
      inputStep('start'),
      toolStep('triage', triageStage, { arguments: {} }),
      toolStep('verify_isolated', verifyStage, { arguments: {} }),
      toolStep('compare_handoff', compareStage, { arguments: {} }),
      outputStep('done'),
    ],
  });

  const app = createOmega({});
  await app.runWorkflow(wf, { priority_case_id: priorityCaseId }, { maxConcurrency: 1 });
  if (!finalResult) {
    throw new Error('Workflow completed without handoff result');
  }
  return finalResult;
}
