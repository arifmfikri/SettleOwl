import { tool } from '@future-agi/omega-core';
import { z } from 'zod';
import { BoundedIdSchema } from '../contracts/reconciliation.js';
import {
  AllowedCheckSchema,
  type AllowedCheck,
  type SanitizedCaseFact,
  type VerificationClassification,
} from '../agents/contracts.js';

export const InspectArgsSchema = z.strictObject({
  case_id: BoundedIdSchema,
});

export const SafeCheckArgsSchema = z.strictObject({
  case_id: BoundedIdSchema,
  check_name: AllowedCheckSchema,
});

export interface DeterministicCheckResult {
  readonly case_id: string;
  readonly check_name: AllowedCheck;
  readonly passed: boolean;
  readonly deterministic_classification: VerificationClassification;
  readonly matches_double_fee_deduction: boolean;
  readonly expected_net_minor: string | null;
  readonly actual_net_minor: string | null;
  readonly patch_allowed: boolean;
  readonly note: string;
}

export function runDeterministicCheck(
  fact: SanitizedCaseFact,
  checkName: AllowedCheck,
): DeterministicCheckResult {
  const base = {
    case_id: fact.case_id,
    check_name: checkName,
    patch_allowed: fact.patch_allowed,
    actual_net_minor: fact.net_minor,
  };

  if (fact.verdict === 'invalid_input') {
    return { ...base, passed: false, deterministic_classification: 'format_error', matches_double_fee_deduction: false, expected_net_minor: null, note: 'Deterministic input format/precision violation' };
  }
  if (fact.verdict === 'currency_mismatch') {
    return { ...base, passed: false, deterministic_classification: 'currency_mismatch', matches_double_fee_deduction: false, expected_net_minor: null, note: 'Event and CSV currencies differ' };
  }
  if (fact.verdict === 'missing' || fact.verdict === 'pending') {
    return { ...base, passed: false, deterministic_classification: 'missing_counterpart', matches_double_fee_deduction: false, expected_net_minor: null, note: 'Counterpart record absent' };
  }
  if (fact.verdict === 'duplicate') {
    return { ...base, passed: true, deterministic_classification: 'duplicate_delivery', matches_double_fee_deduction: false, expected_net_minor: fact.net_minor, note: 'Idempotent duplicate delivery counted once' };
  }
  if (fact.verdict === 'parser_defect_candidate' && fact.patch_allowed) {
    return { ...base, passed: false, deterministic_classification: 'parser_defect_candidate', matches_double_fee_deduction: false, expected_net_minor: fact.net_minor, note: 'Reproducible adapter discrepancy against independent comparator' };
  }

  if (fact.gross_minor !== null && fact.fee_minor !== null && fact.net_minor !== null) {
    const gross = BigInt(fact.gross_minor);
    const fee = BigInt(fact.fee_minor);
    const actualNet = BigInt(fact.net_minor);
    const expectedNet = gross - fee;
    const doubleFeeNet = gross - fee * 2n;
    const isDoubleFee = fee > 0n && actualNet !== expectedNet && actualNet === doubleFeeNet;

    if (isDoubleFee) {
      return {
        ...base,
        passed: false,
        deterministic_classification: 'fee_double_deduction',
        matches_double_fee_deduction: true,
        expected_net_minor: expectedNet.toString(),
        note: 'Actual net equals gross minus 2*fee (double fee deduction, not rounding)',
      };
    }
    if (actualNet !== expectedNet || fact.verdict === 'source_conflict') {
      return {
        ...base,
        passed: false,
        deterministic_classification: 'data_conflict',
        matches_double_fee_deduction: false,
        expected_net_minor: expectedNet.toString(),
        note: 'Source data discrepancy; adapter patch blocked',
      };
    }
    return {
      ...base,
      passed: true,
      deterministic_classification: 'clean',
      matches_double_fee_deduction: false,
      expected_net_minor: expectedNet.toString(),
      note: 'gross - fee = net holds and matches reference',
    };
  }

  return { ...base, passed: false, deterministic_classification: 'data_conflict', matches_double_fee_deduction: false, expected_net_minor: null, note: 'Data conflict without numeric triple' };
}

export function makeReplayCaseInspectTool(
  caseMap: ReadonlyMap<string, SanitizedCaseFact>,
  onInspect: (fact: SanitizedCaseFact) => void,
) {
  return tool({
    name: 'replay_case_inspect',
    description: 'Read-only inspection of one replay case by case_id',
    schema: InspectArgsSchema,
    execute: ({ case_id }) => {
      const fact = caseMap.get(case_id);
      if (!fact) {
        throw new Error('Unknown case_id: ' + case_id);
      }
      onInspect(fact);
      return {
        case_id: fact.case_id,
        balance_transaction_id: fact.balance_transaction_id,
        evidence_ids: [...fact.evidence_ids],
        currency: fact.currency,
        verdict: fact.verdict,
        gross_minor: fact.gross_minor,
        fee_minor: fact.fee_minor,
        net_minor: fact.net_minor,
        deltas: { ...fact.deltas },
        patch_allowed: fact.patch_allowed,
        reason: fact.reason,
      };
    },
  });
}

export function makeRunSafeCheckTool(
  fact: SanitizedCaseFact,
  onRun: (result: DeterministicCheckResult) => void,
) {
  return tool({
    name: 'run_safe_check',
    description: 'Execute one allowlisted deterministic BigInt check on the target case_id',
    schema: SafeCheckArgsSchema,
    execute: ({ case_id, check_name }) => {
      if (case_id !== fact.case_id) {
        throw new Error('case_id mismatch in run_safe_check');
      }
      const result = runDeterministicCheck(fact, check_name);
      onRun(result);
      return { ...result };
    },
  });
}
