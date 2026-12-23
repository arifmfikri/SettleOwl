import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { BoundedIdSchema } from '../contracts/reconciliation.js';

export const STATE_SCHEMA_VERSION = 1 as const;
export const ADAPTER_VERSION = 'production-settlement-adapter@1';
const SHA_RE = /^[0-9a-f]{40}$/;

export const ArtifactRecordSchema = z.strictObject({
  artifact_id: BoundedIdSchema,
  case_id: BoundedIdSchema,
  batch_id: BoundedIdSchema,
  patch_key: BoundedIdSchema,
  rel_path: z.string().min(1).max(160),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export type ArtifactRecord = z.infer<typeof ArtifactRecordSchema>;

export const RunStateSchema = z.strictObject({
  schemaVersion: z.literal(STATE_SCHEMA_VERSION),
  run_id: BoundedIdSchema,
  mode: z.enum(['deterministic', 'model']),
  status: z.enum(['running', 'completed', 'halted_corrupt', 'halted_version_mismatch']),
  contractVersion: z.number().int().min(1),
  adapterVersion: z.string().min(1).max(64),
  baselineSha: z.string().regex(SHA_RE).nullable(),
  codeFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  seed: BoundedIdSchema,
  batchCount: z.number().int().min(1).max(50),
  cursor: z.strictObject({ nextBatchIndex: z.number().int().nonnegative(), nextCaseIndex: z.number().int().nonnegative() }),
  completedBatches: z.array(BoundedIdSchema),
  completedStages: z.record(z.string(), z.array(z.string())),
  toolOutputs: z.record(z.string(), z.record(z.string(), z.unknown())),
  artifacts: z.record(z.string(), ArtifactRecordSchema),
  omegaCheckpointCount: z.number().int().nonnegative(),
  lastOmegaCheckpointId: z.string().max(128).nullable(),
  invocations: z.number().int().nonnegative(),
  haltedReason: z.string().max(200).nullable(),
  updatedAt: z.iso.datetime(),
});

export type RunState = z.infer<typeof RunStateSchema>;

export function makePatchKey(adapterVersion: string, defectKind: string): string {
  return 'patch_' + createHash('sha256').update([adapterVersion, defectKind].join('|')).digest('hex').slice(0, 12);
}

export function computeContentFingerprint(rootDir: string): string {
  const hash = createHash('sha256');
  const walk = (relDir: string): string[] => {
    const abs = join(rootDir, relDir);
    if (!existsSync(abs) || !lstatSync(abs).isDirectory()) return [];
    const found: string[] = [];
    for (const name of readdirSync(abs)) {
      if (name.startsWith('.')) continue;
      const rel = relDir + '/' + name;
      const st = lstatSync(join(rootDir, rel));
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) found.push(...walk(rel));
      else if (/\.(?:ts|mjs|json|csv|jsonl)$/i.test(name)) found.push(rel);
    }
    return found;
  };
  const files = ['package.json', ...walk('src'), ...walk('fixtures')].toSorted((a, b) => a.localeCompare(b, 'en'));
  for (const rel of files) {
    const full = join(rootDir, rel);
    if (!existsSync(full) || !lstatSync(full).isFile()) continue;
    const bytes = readFileSync(full);
    hash.update(rel + '|' + String(bytes.length) + '\n');
    hash.update(bytes);
  }
  return hash.digest('hex');
}

export function resolveBaselineSha(rootDir: string, explicitSha?: string): string | null {
  if (explicitSha !== undefined) {
    if (!SHA_RE.test(explicitSha)) throw new Error('Invalid --baseline-sha (expected 40 lowercase hex chars)');
    return explicitSha;
  }
  const inboxPath = resolve(rootDir, '.local', 'inbox', 'quality.json');
  if (!existsSync(inboxPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(inboxPath, 'utf8')) as { sha?: unknown };
    return typeof parsed.sha === 'string' && SHA_RE.test(parsed.sha) ? parsed.sha : null;
  } catch {
    return null;
  }
}

export function resolveRunStatePaths(rootDir: string, runId: string) {
  const safeId = BoundedIdSchema.parse(runId);
  const stateRoot = resolve(rootDir, '.local', 'state');
  const runStateDir = resolve(stateRoot, safeId);
  const runsRoot = resolve(rootDir, '.local', 'runs');
  const artifactsDir = resolve(runsRoot, safeId, 'artifacts');
  if (!runStateDir.startsWith(stateRoot + sep) || !artifactsDir.startsWith(runsRoot + sep)) {
    throw new Error('Resolved path escaped .local sandbox');
  }
  return {
    runStateDir,
    stateFile: join(runStateDir, 'state.json'),
    omegaStoreFile: join(runStateDir, 'omega-runs.json'),
    haltEvidenceFile: join(runStateDir, 'halt-evidence.json'),
    artifactsDir,
  };
}
