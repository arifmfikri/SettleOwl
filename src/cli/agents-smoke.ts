import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { LABELED_EVAL_CASES, evaluateTeamCases } from '../agents/eval.js';
import {
  WORKFLOW_ID,
  buildCaseFactsFromReplay,
  runTwoAgentWorkflow,
} from '../agents/team-workflow.js';
import { runReplayCli } from './replay.js';

export async function runAgentsSmokeCli(argv: readonly string[] = []) {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      mode: { type: 'string', default: 'smoke' },
      case: { type: 'string', default: 'btx_a3fd14_109' },
    },
    strict: true,
  });

  if (values.mode === 'eval') {
    const summary = await evaluateTeamCases(LABELED_EVAL_CASES, (facts, caseId) =>
      runTwoAgentWorkflow(facts, caseId, 'eval'),
    );
    return { mode: 'eval', workflowId: WORKFLOW_ID, summary };
  }

  const replay = runReplayCli([]);
  const replayFacts = buildCaseFactsFromReplay(replay).map((f) =>
    f.case_id === 'btx_a3fd14_109'
      ? { ...f, gross_minor: '1005', fee_minor: '30', net_minor: '974' }
      : f,
  );
  const priorityCase = values.case;
  const handoff = await runTwoAgentWorkflow(replayFacts, priorityCase, 'smoke');

  return {
    mode: 'smoke',
    workflowId: WORKFLOW_ID,
    replayRunId: replay.runId,
    case_id: handoff.case_id,
    evidence_ids: handoff.evidence_ids,
    model: handoff.model,
    triage_role: handoff.triage.role,
    triage_tool: handoff.triage.tool,
    triage_status: handoff.triage.status,
    triage_output: handoff.triage.output ?? null,
    verification_role: handoff.verification.role,
    verification_tool: handoff.verification.tool,
    verification_status: handoff.verification.status,
    verification_output: handoff.verification.output ?? null,
    agreement: handoff.agreement,
    hypothesis_status: handoff.hypothesis_status,
    deterministic_patch_allowed: handoff.deterministic_patch_allowed,
    final_classification: handoff.final_classification,
    status: handoff.status,
    durationMs: handoff.durationMs,
  };
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  const out = await runAgentsSmokeCli(process.argv.slice(2));
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}
