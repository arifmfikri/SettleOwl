import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runAgent } from '@future-agi/omega-core';
import { parseAndValidateTriage, parseAndValidateVerification } from '../src/agents/contracts.js';
import { LABELED_EVAL_CASES } from '../src/agents/eval.js';
import { WORKFLOW_ID, runTwoAgentWorkflow } from '../src/agents/team-workflow.js';
import { runAgentsSmokeCli } from '../src/cli/agents-smoke.js';

vi.mock('@future-agi/omega-core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@future-agi/omega-core')>();
  return { ...original, runAgent: vi.fn() };
});

function mockToolAndAnswer(toolName: string, args: Record<string, unknown>, answer: Record<string, unknown>) {
  return async (agentLike: { tools?: Array<{ name: string; execute: (input: unknown, ctx: unknown) => unknown }> }) => {
    const t = agentLike.tools?.find((x) => x.name === toolName);
    if (!t) throw new Error('Tool not registered: ' + toolName);
    await t.execute(args, {});
    return {
      content: JSON.stringify(answer),
      messages: [{ role: 'assistant', content: '', toolCalls: [{ id: 'tc1', name: toolName, arguments: args }] }],
      toolResults: [{ ok: true, name: toolName, output: {} }],
    };
  };
}

describe('two-agent Omega workflow (CI mock tests)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs Triage then isolated Verification in a fresh session without leaking Agent A conclusion', async () => {
    const facts = LABELED_EVAL_CASES.map((c) => c.fact);
    const seenPrompts: string[] = [];
    const seenSessions: string[] = [];

    vi.mocked(runAgent)
      .mockImplementationOnce(async (a, input, opts) => {
        seenPrompts.push(String(input));
        seenSessions.push(String(opts?.run?.sessionId ?? ''));
        return (await mockToolAndAnswer('replay_case_inspect', { case_id: 'btx_eval_1cent' }, {
          case_id: 'btx_eval_1cent',
          evidence_ids: ['evi_eval_1cent_01'],
          symptom_group: 'math_mismatch',
          hypothesis: 'UNIQUE_AGENT_A_SECRET_HYPOTHESIS',
          recommended_check: 'check_gross_fee_net',
        })(a as never)) as never;
      })
      .mockImplementationOnce(async (a, input, opts) => {
        seenPrompts.push(String(input));
        seenSessions.push(String(opts?.run?.sessionId ?? ''));
        return (await mockToolAndAnswer('run_safe_check', { case_id: 'btx_eval_1cent', check_name: 'check_gross_fee_net' }, {
          case_id: 'btx_eval_1cent',
          evidence_ids: ['evi_eval_1cent_01'],
          executed_check: 'check_gross_fee_net',
          independent_classification: 'data_conflict',
          confirms_defect: false,
          summary: 'Deterministic check shows source net off by 1 cent',
        })(a as never)) as never;
      });

    const handoff = await runTwoAgentWorkflow(facts, 'btx_eval_1cent', 'ci1');
    expect(handoff.workflowId).toBe(WORKFLOW_ID);
    expect(handoff.status).toBe('verified');
    expect(handoff.agreement).toBe(true);
    expect(handoff.deterministic_patch_allowed).toBe(false);
    expect(seenSessions[0]).not.toBe(seenSessions[1]);
    expect(seenPrompts[1]).not.toContain('UNIQUE_AGENT_A_SECRET_HYPOTHESIS');
    expect(seenPrompts[1]).not.toContain('recommended_check');
    expect(seenPrompts[1]).not.toContain('symptom_group');
  });

  it('repairs one broken JSON output and falls back to needs_review when repair also fails', async () => {
    const facts = LABELED_EVAL_CASES.map((c) => c.fact);
    vi.mocked(runAgent)
      .mockImplementationOnce(async (a) => (await mockToolAndAnswer('replay_case_inspect', { case_id: 'btx_eval_1cent' }, { broken: true })(a as never)) as never)
      .mockImplementationOnce(async (a) => (await mockToolAndAnswer('replay_case_inspect', { case_id: 'btx_eval_1cent' }, {
        case_id: 'btx_eval_1cent',
        evidence_ids: ['evi_eval_1cent_01'],
        symptom_group: 'math_mismatch',
        hypothesis: 'Source 1-cent mismatch',
        recommended_check: 'check_gross_fee_net',
      })(a as never)) as never)
      .mockResolvedValue({ content: 'not-json', messages: [], toolResults: [] } as never);

    const handoff = await runTwoAgentWorkflow(facts, 'btx_eval_1cent', 'ci2');
    expect(handoff.triage.ok).toBe(true);
    expect(handoff.triage.attempts).toBe(2);
    expect(handoff.verification.status).toBe('needs_review');
    expect(handoff.status).toBe('needs_review');
  });

  it('blocks unknown IDs, fabricated evidence_ids, and unauthorized confirms_defect', async () => {
    const fact = LABELED_EVAL_CASES[0].fact;
    const map = new Map([[fact.case_id, fact]]);
    expect(() => parseAndValidateTriage(JSON.stringify({ case_id: 'unknown', evidence_ids: ['evi_eval_1cent_01'], symptom_group: 'clean', hypothesis: 'x', recommended_check: 'check_gross_fee_net' }), map, fact.case_id)).toThrow();
    expect(() => parseAndValidateTriage(JSON.stringify({ case_id: fact.case_id, evidence_ids: ['evi_fake'], symptom_group: 'clean', hypothesis: 'x', recommended_check: 'check_gross_fee_net' }), map, fact.case_id)).toThrow();
    expect(() => parseAndValidateVerification(JSON.stringify({ case_id: fact.case_id, evidence_ids: ['evi_eval_1cent_01'], executed_check: 'check_gross_fee_net', independent_classification: 'parser_defect_candidate', confirms_defect: true, summary: 'bad escalation' }), fact, 'check_gross_fee_net', false)).toThrow();

    vi.mocked(runAgent).mockResolvedValue({ content: '{}', messages: [], toolResults: [] } as never);
    const smoke = await runAgentsSmokeCli(['--case', 'btx_a3fd14_109']);
    expect(smoke.mode).toBe('smoke');
  });
});
