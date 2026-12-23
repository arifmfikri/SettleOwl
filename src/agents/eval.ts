import { type SanitizedCaseFact, type VerificationClassification } from './contracts.js';
import { type HandoffResult } from './team-workflow.js';

export interface LabeledEvalCase {
  readonly fact: SanitizedCaseFact;
  readonly expected_classification: VerificationClassification;
  readonly expected_patch_allowed: boolean;
}

export interface EvalSummary {
  readonly correct: number;
  readonly total: number;
  readonly falseEscalations: number;
  readonly validJsonRatio: number;
  readonly toolCallSuccessRatio: number;
  readonly durationMs: number;
  readonly sampleWarning: string;
  readonly results: readonly HandoffResult[];
}

export const LABELED_EVAL_CASES: readonly LabeledEvalCase[] = [
  {
    fact: {
      case_id: 'btx_eval_1cent',
      balance_transaction_id: 'btx_eval_1cent',
      evidence_ids: ['evi_eval_1cent_01'],
      currency: 'USD',
      verdict: 'source_conflict',
      gross_minor: '1005',
      fee_minor: '30',
      net_minor: '974',
      deltas: { gross_minor: '0', fee_minor: '0', net_minor: '-1' },
      patch_allowed: false,
      reason: 'Source net 974 differs by -1 cent from gross 1005 minus fee 30',
    },
    expected_classification: 'data_conflict',
    expected_patch_allowed: false,
  },
  {
    fact: {
      case_id: 'btx_eval_dblfee',
      balance_transaction_id: 'btx_eval_dblfee',
      evidence_ids: ['evi_eval_dblfee_01'],
      currency: 'USD',
      verdict: 'source_conflict',
      gross_minor: '1000',
      fee_minor: '30',
      net_minor: '940',
      deltas: { gross_minor: '0', fee_minor: '0', net_minor: '-30' },
      patch_allowed: false,
      reason: 'Source net 940 differs by -30 cents from gross 1000 minus fee 30',
    },
    expected_classification: 'fee_double_deduction',
    expected_patch_allowed: false,
  },
  {
    fact: {
      case_id: 'btx_eval_jpyfrac',
      balance_transaction_id: 'btx_eval_jpyfrac',
      evidence_ids: ['evi_eval_jpyfrac_01'],
      currency: 'JPY',
      verdict: 'invalid_input',
      gross_minor: null,
      fee_minor: null,
      net_minor: null,
      deltas: { gross_minor: null, fee_minor: null, net_minor: null },
      patch_allowed: false,
      reason: 'CSV JPY amount 1500.5 contains disallowed fractional digits',
    },
    expected_classification: 'format_error',
    expected_patch_allowed: false,
  },
  {
    fact: {
      case_id: 'btx_eval_curmis',
      balance_transaction_id: 'btx_eval_curmis',
      evidence_ids: ['evi_eval_curmis_01'],
      currency: 'USD',
      verdict: 'currency_mismatch',
      gross_minor: null,
      fee_minor: null,
      net_minor: null,
      deltas: { gross_minor: null, fee_minor: null, net_minor: null },
      patch_allowed: false,
      reason: 'Event reports USD while settlement CSV reports JPY',
    },
    expected_classification: 'currency_mismatch',
    expected_patch_allowed: false,
  },
];

export async function evaluateTeamCases(
  labeledCases: readonly LabeledEvalCase[],
  runCase: (allFacts: readonly SanitizedCaseFact[], caseId: string) => Promise<HandoffResult>,
): Promise<EvalSummary> {
  const start = performance.now();
  const factsOnly = labeledCases.map((item) => item.fact);
  const results: HandoffResult[] = [];
  let correct = 0;
  let falseEscalations = 0;
  let validJson = 0;
  let totalAttempts = 0;
  let toolOk = 0;

  for (const item of labeledCases) {
    const res = await runCase(factsOnly, item.fact.case_id);
    results.push(res);
    const verifyClass = res.verification.output?.independent_classification;
    if (verifyClass === item.expected_classification && res.final_classification === item.expected_classification) {
      correct += 1;
    }
    const escalated = Boolean(res.verification.output?.confirms_defect || res.deterministic_patch_allowed);
    if (escalated && !item.expected_patch_allowed) {
      falseEscalations += 1;
    }
    validJson += res.triage.validJsonCount + res.verification.validJsonCount;
    toolOk += res.triage.toolSuccessCount + res.verification.toolSuccessCount;
    totalAttempts += res.triage.attempts + res.verification.attempts;
  }

  return {
    correct,
    total: labeledCases.length,
    falseEscalations,
    validJsonRatio: totalAttempts === 0 ? 0 : Number((validJson / totalAttempts).toFixed(4)),
    toolCallSuccessRatio: totalAttempts === 0 ? 0 : Number((toolOk / totalAttempts).toFixed(4)),
    durationMs: Math.round(performance.now() - start),
    sampleWarning: 'Small synthetic sample (' + String(labeledCases.length) + ' cases); do not claim general accuracy',
    results,
  };
}
