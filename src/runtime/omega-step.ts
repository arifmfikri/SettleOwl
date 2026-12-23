import {
  FileWorkflowRunStore,
  createOmega,
  createWorkflowCheckpointer,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from '@future-agi/omega-core';
import { z } from 'zod';
import { type SanitizedCaseFact } from '../agents/contracts.js';
import { runDeterministicCheck } from '../tools/investigation.js';
import { appendRunLog } from './runlog.js';
import { makePatchKey, type ArtifactRecord, type RunState } from './state-schema.js';
import { reconcileOrWriteCaseArtifact } from './state-store.js';

export interface CaseStepOutput {
  readonly artifact: ArtifactRecord;
  readonly reconciledExisting: boolean;
  readonly classification: string;
  readonly patchAllowed: boolean;
  readonly omegaCheckpointsAdded: number;
  readonly lastCheckpointId: string | null;
}

export async function executeCheckpointedCaseStep(
  rootDir: string,
  omegaStoreFile: string,
  state: RunState,
  batchKey: string,
  fact: SanitizedCaseFact,
): Promise<CaseStepOutput> {
  const start = performance.now();
  const check = runDeterministicCheck(fact, 'check_gross_fee_net');
  const patchKey = makePatchKey(state.adapterVersion, check.deterministic_classification);
  const store = new FileWorkflowRunStore(omegaStoreFile);
  const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync', maxCheckpoints: Infinity });
  const app = createOmega({});

  let artRecord: ArtifactRecord | undefined;
  let reconciledExisting = false;
  let omegaCheckpointsAdded = 0;
  let lastCheckpointId: string | null = state.lastOmegaCheckpointId;

  const persistTool = tool({
    name: 'persist_case_artifact',
    description: 'Reconcile or write case artifact idempotently',
    schema: z.object({}),
    execute: () => {
      const res = reconcileOrWriteCaseArtifact(rootDir, state.run_id, batchKey, fact.case_id, patchKey, {
        verdict: fact.verdict,
        classification: check.deterministic_classification,
        patch_allowed: check.patch_allowed,
        deltas: fact.deltas,
        evidence_ids: fact.evidence_ids,
      });
      artRecord = res.record;
      reconciledExisting = res.reconciledExisting;
      return { artifact_id: res.record.artifact_id, reconciled: res.reconciledExisting };
    },
  });

  const wf = defineWorkflow({
    id: 'settleowl-case-checkpoint-wf',
    name: 'SettleOwl Case Checkpoint Workflow',
    steps: [inputStep('in'), toolStep('persist', persistTool, { arguments: {} }), outputStep('out')],
  });

  await app.runWorkflow(wf, { case_id: fact.case_id }, {
    threadId: state.run_id + '-' + fact.case_id,
    checkpointer,
    maxConcurrency: 1,
    onEvent: (ev) => {
      if (ev.kind === 'workflow.checkpointed') {
        omegaCheckpointsAdded += 1;
        lastCheckpointId = ev.workflowRunId + ':s' + String(ev.superstep ?? 0);
        appendRunLog(rootDir, {
          mode: state.mode,
          run_id: state.run_id,
          batch_id: batchKey,
          agent: 'omega-workflow',
          tool: 'checkpointer',
          event_type: 'workflow.checkpointed',
          attempt: state.invocations,
          duration_ms: Math.round(performance.now() - start),
          result: 'ok',
          checkpoint_ref: lastCheckpointId,
          artifact_ref: artRecord?.rel_path ?? null,
          stable_id: fact.case_id,
          detail: 'Omega sync checkpoint saved',
        });
      }
    },
  });

  if (!artRecord) throw new Error('Artifact step produced no record');
  return {
    artifact: artRecord,
    reconciledExisting,
    classification: check.deterministic_classification,
    patchAllowed: check.patch_allowed,
    omegaCheckpointsAdded,
    lastCheckpointId,
  };
}
