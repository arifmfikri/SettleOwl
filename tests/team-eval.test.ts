import { describe, expect, it } from 'vitest';
import { LABELED_EVAL_CASES, evaluateTeamCases } from '../src/agents/eval.js';
import { compareHandoff, type HandoffResult } from '../src/agents/team-workflow.js';
import { runDeterministicCheck } from '../src/tools/investigation.js';

describe('labeled evaluation metrics and false rounding vs double-fee refutation', () => {
  it('refutes false rounding hypothesis when BigInt numbers match double fee deduction', () => {
    const dblFeeCase = LABELED_EVAL_CASES.find((c) => c.fact.case_id === 'btx_eval_dblfee')!;
    const detCheck = runDeterministicCheck(dblFeeCase.fact, 'check_gross_fee_net');
    expect(detCheck.matches_double_fee_deduction).toBe(true);
    expect(detCheck.deterministic_classification).toBe('fee_double_deduction');
    expect(detCheck.expected_net_minor).toBe('970');
    expect(detCheck.actual_net_minor).toBe('940');
    expect(detCheck.patch_allowed).toBe(false);

    const handoff = compareHandoff(
      dblFeeCase.fact,
      {
        ok: true,
        status: 'ok',
        role: 'SettlementTriageAgent',
        model: 'qwen3.5:4b',
        tool: 'replay_case_inspect',
        sessionId: 't-1',
        output: {
          case_id: dblFeeCase.fact.case_id,
          evidence_ids: [...dblFeeCase.fact.evidence_ids],
          symptom_group: 'math_mismatch',
          hypothesis: 'Possible rounding error in USD major unit conversion',
          recommended_check: 'check_gross_fee_net',
        },
        attempts: 1,
        validJsonCount: 1,
        toolSuccessCount: 1,
        durationMs: 10,
      },
      {
        ok: true,
        status: 'ok',
        role: 'SettlementVerificationAgent',
        model: 'qwen3.5:4b',
        tool: 'run_safe_check',
        sessionId: 'v-1',
        output: {
          case_id: dblFeeCase.fact.case_id,
          evidence_ids: [...dblFeeCase.fact.evidence_ids],
          executed_check: 'check_gross_fee_net',
          independent_classification: 'fee_double_deduction',
          confirms_defect: false,
          summary: 'Net 940 equals 1000 minus 2*30, consistent with double fee deduction',
        },
        checkResult: detCheck,
        attempts: 1,
        validJsonCount: 1,
        toolSuccessCount: 1,
        durationMs: 10,
      },
      20,
    );

    expect(handoff.hypothesis_status).toBe('refuted');
    expect(handoff.agreement).toBe(false);
    expect(handoff.final_classification).toBe('fee_double_deduction');
    expect(handoff.deterministic_patch_allowed).toBe(false);
    expect(handoff.status).toBe('disagreement_needs_review');
  });

  it('computes labeled eval summary metrics without exposing labels to prompts', async () => {
    const summary = await evaluateTeamCases(LABELED_EVAL_CASES, async (facts, caseId) => {
      const fact = facts.find((f) => f.case_id === caseId)!;
      expect('expected_classification' in fact).toBe(false);
      const det = runDeterministicCheck(fact, 'check_gross_fee_net');
      const res: HandoffResult = compareHandoff(
        fact,
        {
          ok: true,
          status: 'ok',
          role: 'SettlementTriageAgent',
          model: 'qwen3.5:4b',
          tool: 'replay_case_inspect',
          sessionId: 't-' + caseId,
          output: {
            case_id: fact.case_id,
            evidence_ids: [...fact.evidence_ids],
            symptom_group: det.deterministic_classification === 'fee_double_deduction' ? 'fee_double_deduction' : det.deterministic_classification === 'format_error' ? 'format_violation' : det.deterministic_classification === 'currency_mismatch' ? 'currency_mismatch' : 'math_mismatch',
            hypothesis: 'Deterministic test hypothesis',
            recommended_check: 'check_gross_fee_net',
          },
          attempts: 1,
          validJsonCount: 1,
          toolSuccessCount: 1,
          durationMs: 5,
        },
        {
          ok: true,
          status: 'ok',
          role: 'SettlementVerificationAgent',
          model: 'qwen3.5:4b',
          tool: 'run_safe_check',
          sessionId: 'v-' + caseId,
          output: {
            case_id: fact.case_id,
            evidence_ids: [...fact.evidence_ids],
            executed_check: 'check_gross_fee_net',
            independent_classification: det.deterministic_classification,
            confirms_defect: false,
            summary: det.note,
          },
          checkResult: det,
          attempts: 1,
          validJsonCount: 1,
          toolSuccessCount: 1,
          durationMs: 5,
        },
        10,
      );
      return res;
    });

    expect(summary.correct).toBe(4);
    expect(summary.total).toBe(4);
    expect(summary.falseEscalations).toBe(0);
    expect(summary.validJsonRatio).toBe(1);
    expect(summary.toolCallSuccessRatio).toBe(1);
    expect(summary.sampleWarning).toContain('Small synthetic sample');
  });
});
