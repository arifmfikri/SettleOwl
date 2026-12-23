import { createHash } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BoundedIdSchema, RECONCILIATION_SCHEMA_VERSION } from '../contracts/reconciliation.js';
import {
  RunStateSchema,
  computeContentFingerprint,
  resolveRunStatePaths,
  type ArtifactRecord,
  type RunState,
} from './state-schema.js';

let tmpSeq = 0;

export function writeFileAtomicSync(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 });
  tmpSeq += 1;
  const tmpPath = targetPath + '.tmp.' + String(process.pid) + '.' + String(Date.now()) + '.' + String(tmpSeq);
  const fd = openSync(tmpPath, 'wx', 0o600);
  try {
    writeSync(fd, content, 0, 'utf8');
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmpPath, targetPath);
}

export function saveRunState(rootDir: string, state: RunState): void {
  const { stateFile } = resolveRunStatePaths(rootDir, state.run_id);
  const validated = RunStateSchema.parse({ ...state, updatedAt: new Date().toISOString() });
  writeFileAtomicSync(stateFile, JSON.stringify(validated, null, 2) + '\n');
}

export function writeHaltEvidence(
  rootDir: string,
  runId: string,
  kind: 'halted_corrupt' | 'halted_version_mismatch',
  reason: string,
  extra: Record<string, unknown> = {},
): string {
  const { haltEvidenceFile } = resolveRunStatePaths(rootDir, runId);
  const payload = { run_id: runId, status: kind, reason, recorded_at: new Date().toISOString(), ...extra };
  writeFileAtomicSync(haltEvidenceFile, JSON.stringify(payload, null, 2) + '\n');
  return '.local/state/' + runId + '/halt-evidence.json';
}

export type LoadStateResult =
  | { readonly ok: true; readonly state: RunState }
  | { readonly ok: false; readonly kind: 'missing' | 'halted_corrupt' | 'halted_version_mismatch'; readonly reason: string; readonly evidencePath?: string };

export function loadRunStateChecked(rootDir: string, runId: string, recordHalt = true): LoadStateResult {
  const { stateFile } = resolveRunStatePaths(rootDir, runId);
  if (!existsSync(stateFile)) return { ok: false, kind: 'missing', reason: 'State file not found' };
  let parsed: RunState;
  try {
    parsed = RunStateSchema.parse(JSON.parse(readFileSync(stateFile, 'utf8')));
  } catch (err) {
    const reason = 'Corrupt state.json: ' + (err instanceof Error ? err.message : 'parse failed');
    const evidencePath = recordHalt ? writeHaltEvidence(rootDir, runId, 'halted_corrupt', reason) : undefined;
    return { ok: false, kind: 'halted_corrupt', reason, evidencePath };
  }
  if (parsed.status === 'halted_corrupt' || parsed.status === 'halted_version_mismatch') {
    return { ok: false, kind: parsed.status, reason: parsed.haltedReason ?? 'Run previously halted' };
  }
  const actualFp = computeContentFingerprint(rootDir);
  if (parsed.contractVersion !== RECONCILIATION_SCHEMA_VERSION || parsed.codeFingerprint !== actualFp) {
    const reason = 'Code fingerprint or contractVersion mismatch on resume';
    const evidencePath = recordHalt
      ? writeHaltEvidence(rootDir, runId, 'halted_version_mismatch', reason, {
          savedFingerprint: parsed.codeFingerprint,
          actualFingerprint: actualFp,
        })
      : undefined;
    if (recordHalt) saveRunState(rootDir, { ...parsed, status: 'halted_version_mismatch', haltedReason: reason });
    return { ok: false, kind: 'halted_version_mismatch', reason, evidencePath };
  }
  return { ok: true, state: parsed };
}

export function reconcileOrWriteCaseArtifact(
  rootDir: string,
  runId: string,
  batchId: string,
  caseId: string,
  patchKey: string,
  payload: Record<string, unknown>,
): { record: ArtifactRecord; reconciledExisting: boolean } {
  const { artifactsDir } = resolveRunStatePaths(rootDir, runId);
  const safeCase = BoundedIdSchema.parse(caseId);
  const absPath = join(artifactsDir, safeCase + '.json');
  const relPath = '.local/runs/' + runId + '/artifacts/' + safeCase + '.json';
  const expectedBody = JSON.stringify({ case_id: safeCase, batch_id: batchId, patch_key: patchKey, ...payload }, null, 2) + '\n';
  const expectedHash = createHash('sha256').update(expectedBody).digest('hex');

  if (existsSync(absPath)) {
    const existingRaw = readFileSync(absPath, 'utf8');
    const existingHash = createHash('sha256').update(existingRaw).digest('hex');
    if (existingHash === expectedHash) {
      return {
        record: { artifact_id: 'art_' + expectedHash.slice(0, 12), case_id: safeCase, batch_id: batchId, patch_key: patchKey, rel_path: relPath, sha256: existingHash },
        reconciledExisting: true,
      };
    }
  }
  writeFileAtomicSync(absPath, expectedBody);
  return {
    record: { artifact_id: 'art_' + expectedHash.slice(0, 12), case_id: safeCase, batch_id: batchId, patch_key: patchKey, rel_path: relPath, sha256: expectedHash },
    reconciledExisting: false,
  };
}
