import { z } from 'zod';
import { BoundedIdSchema, type Currency } from '../contracts/reconciliation.js';
import { type ColumnDeltas, type Verdict } from '../reconcile/types.js';

export const ALLOWED_CHECKS = [
  'check_gross_fee_net',
  'check_currency_scale',
  'check_duplicate_idempotency',
  'check_counterpart_presence',
  'check_format_bounds',
] as const;

export const AllowedCheckSchema = z.enum(ALLOWED_CHECKS);
export type AllowedCheck = z.infer<typeof AllowedCheckSchema>;

export const SYMPTOM_GROUPS = [
  'unit_scale',
  'math_mismatch',
  'fee_double_deduction',
  'duplicate_delivery',
  'missing_counterpart',
  'format_violation',
  'currency_mismatch',
  'clean',
] as const;

export const SymptomGroupSchema = z.enum(SYMPTOM_GROUPS);
export type SymptomGroup = z.infer<typeof SymptomGroupSchema>;

export const VERIFICATION_CLASSIFICATIONS = [
  'data_conflict',
  'format_error',
  'fee_double_deduction',
  'currency_mismatch',
  'missing_counterpart',
  'duplicate_delivery',
  'parser_defect_candidate',
  'clean',
  'needs_review',
] as const;

export const VerificationClassificationSchema = z.enum(VERIFICATION_CLASSIFICATIONS);
export type VerificationClassification = z.infer<typeof VerificationClassificationSchema>;

export const TriageOutputSchema = z.strictObject({
  case_id: BoundedIdSchema,
  evidence_ids: z.array(BoundedIdSchema).min(1).max(16),
  symptom_group: SymptomGroupSchema,
  hypothesis: z.string().min(1).max(200),
  recommended_check: AllowedCheckSchema,
});

export type TriageOutput = z.infer<typeof TriageOutputSchema>;

export const VerificationOutputSchema = z.strictObject({
  case_id: BoundedIdSchema,
  evidence_ids: z.array(BoundedIdSchema).min(1).max(16),
  executed_check: AllowedCheckSchema,
  independent_classification: VerificationClassificationSchema,
  confirms_defect: z.boolean(),
  summary: z.string().min(1).max(200),
});

export type VerificationOutput = z.infer<typeof VerificationOutputSchema>;

export interface SanitizedCaseFact {
  readonly case_id: string;
  readonly balance_transaction_id: string;
  readonly evidence_ids: readonly string[];
  readonly currency: Currency | null;
  readonly verdict: Verdict;
  readonly gross_minor: string | null;
  readonly fee_minor: string | null;
  readonly net_minor: string | null;
  readonly deltas: ColumnDeltas;
  readonly patch_allowed: boolean;
  readonly reason: string;
}

export function parseAndValidateTriage(
  rawText: string,
  caseMap: ReadonlyMap<string, SanitizedCaseFact>,
  inspectedCaseId: string,
): TriageOutput {
  const parsed = TriageOutputSchema.parse(JSON.parse(rawText));
  const fact = caseMap.get(parsed.case_id);
  if (!fact || parsed.case_id !== inspectedCaseId) {
    throw new Error('Unknown or uninspected case_id in triage output');
  }
  const allowedEvidence = new Set(fact.evidence_ids);
  if (parsed.evidence_ids.some((id) => !allowedEvidence.has(id))) {
    throw new Error('Fabricated evidence_id in triage output');
  }
  return parsed;
}

export function parseAndValidateVerification(
  rawText: string,
  fact: SanitizedCaseFact,
  executedCheck: AllowedCheck,
  deterministicPatchAllowed: boolean,
): VerificationOutput {
  const parsed = VerificationOutputSchema.parse(JSON.parse(rawText));
  if (parsed.case_id !== fact.case_id) {
    throw new Error('Mismatched case_id in verification output');
  }
  const allowedEvidence = new Set(fact.evidence_ids);
  if (parsed.evidence_ids.some((id) => !allowedEvidence.has(id))) {
    throw new Error('Fabricated evidence_id in verification output');
  }
  if (parsed.executed_check !== executedCheck) {
    throw new Error('Executed check mismatch in verification output');
  }
  if (parsed.confirms_defect && !deterministicPatchAllowed) {
    throw new Error('AI cannot confirm defect or allow patch without deterministic confirmation');
  }
  return parsed;
}
