import { existsSync, readdirSync } from 'node:fs';
import { buildCaseFactsFromReplay } from '../agents/team-workflow.js';
import { generateReconciliationCorpus } from '../fixtures/generator.js';
import { replayBatches } from '../reconcile/evaluator.js';
import { acquireWorkerLocks, defaultProcessProbe } from './lock.js';
import { executeCheckpointedCaseStep } from './omega-step.js';
import { readAndRecoverRunLog } from './runlog.js';
import { resolveRunStatePaths } from './state-schema.js';
import { saveRunState } from './state-store.js';
import {
  getRunStatus,
  initOrResumeState,
  logWorkerEvent,
  type WorkerRunOptions,
  type WorkerSummary,
} from './worker-state.js';

export { getRunStatus, type WorkerRunOptions, type WorkerSummary };

export async function executeWorkerRun(options: WorkerRunOptions): Promise<WorkerSummary> {
  const rootDir = options.rootDir ?? process.cwd();
  const locks = acquireWorkerLocks(rootDir, options.runId, options.probe ?? defaultProcessProbe);
  const paths = resolveRunStatePaths(rootDir, options.runId);
  let processedThisRun = 0;
  let skippedDuplicates = 0;
  let reconciledArtifacts = 0;

  try {
    let state = initOrResumeState(rootDir, options);
    const corpus = generateReconciliationCorpus({
      seed: state.seed,
      batchCount: state.batchCount,
      includeReference: true,
    });
    const cases = buildCaseFactsFromReplay(
      replayBatches([{ eventsJsonl: corpus.eventsJsonl, settlementCsv: corpus.settlementCsv }]),
    );
    const batchKey = 'batch_' + state.seed + '_b' + String(state.batchCount);

    if (state.completedBatches.includes(batchKey) && state.status === 'completed') {
      skippedDuplicates += cases.length;
      logWorkerEvent(rootDir, state.run_id, state.mode, batchKey, 'batch.started', state.invocations, 'skipped_duplicate', batchKey, 'Batch already completed', state.lastOmegaCheckpointId);
    } else {
      for (let i = 0; i < cases.length; i += 1) {
        const fact = cases[i];
        if (state.artifacts[fact.case_id] && state.completedStages[fact.case_id]?.includes('artifact')) {
          skippedDuplicates += 1;
          continue;
        }
        const t0 = performance.now();
        const step = await executeCheckpointedCaseStep(rootDir, paths.omegaStoreFile, state, batchKey, fact);
        if (step.reconciledExisting) reconciledArtifacts += 1;
        logWorkerEvent(
          rootDir, state.run_id, state.mode, batchKey,
          step.reconciledExisting ? 'artifact.reconciled' : 'artifact.written',
          state.invocations,
          step.reconciledExisting ? 'reconciled' : 'ok',
          step.artifact.artifact_id,
          'case=' + fact.case_id + ' patch=' + step.artifact.patch_key + ' class=' + step.classification,
          step.lastCheckpointId,
          step.artifact.rel_path,
          Math.round(performance.now() - t0),
        );
        if (options.crashAfterArtifactBeforeCheckpoint) {
          throw new Error('SIMULATED_CRASH_AFTER_ARTIFACT_BEFORE_CHECKPOINT');
        }
        state = {
          ...state,
          cursor: { nextBatchIndex: 0, nextCaseIndex: i + 1 },
          completedStages: { ...state.completedStages, [fact.case_id]: ['check', 'artifact'] },
          toolOutputs: { ...state.toolOutputs, [fact.case_id]: { classification: step.classification, patch_allowed: step.patchAllowed } },
          artifacts: { ...state.artifacts, [fact.case_id]: step.artifact },
          omegaCheckpointCount: state.omegaCheckpointCount + step.omegaCheckpointsAdded,
          lastOmegaCheckpointId: step.lastCheckpointId,
        };
        saveRunState(rootDir, state);
        processedThisRun += 1;
        if (options.stopAfterCases !== undefined && processedThisRun >= options.stopAfterCases) break;
      }

      if (Object.keys(state.artifacts).length >= cases.length) {
        state = { ...state, status: 'completed', completedBatches: [...new Set([...state.completedBatches, batchKey])] };
        saveRunState(rootDir, state);
        logWorkerEvent(rootDir, state.run_id, state.mode, batchKey, 'run.completed', state.invocations, 'ok', state.run_id, 'Completed cases=' + String(cases.length), state.lastOmegaCheckpointId);
      }
    }

    const diskFiles = existsSync(paths.artifactsDir)
      ? readdirSync(paths.artifactsDir).filter((n) => n.endsWith('.json'))
      : [];
    const logFinal = readAndRecoverRunLog(rootDir, state.run_id, false);
    const artifactHashes: Record<string, string> = {};
    for (const k of Object.keys(state.artifacts).toSorted((a, b) => a.localeCompare(b, 'en'))) {
      artifactHashes[k] = state.artifacts[k].sha256;
    }
    return {
      run_id: state.run_id,
      status: state.status,
      mode: state.mode,
      seed: state.seed,
      baselineSha: state.baselineSha,
      codeFingerprint: state.codeFingerprint,
      invocations: state.invocations,
      processedThisRun,
      skippedDuplicates,
      reconciledArtifacts,
      uniqueArtifactsOnDisk: diskFiles.length,
      omegaCheckpointCount: state.omegaCheckpointCount,
      logEventCount: logFinal.events.length,
      artifactHashes,
    };
  } finally {
    locks.releaseAll();
  }
}
