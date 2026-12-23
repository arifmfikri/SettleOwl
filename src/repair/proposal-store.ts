import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { BoundedIdSchema } from '../contracts/reconciliation.js';
import { writeFileAtomicSync } from '../runtime/state-store.js';

export interface SavedProposalResult {
  readonly proposalDir: string;
  readonly patchPath: string;
  readonly proposalHash: string;
  readonly patchSha256: string;
  readonly reconciledExisting: boolean;
}

export function saveProposalIdempotent(
  rootDir: string,
  caseKey: string,
  patchText: string,
  metadata: Record<string, unknown>,
  reproduceSteps: readonly string[],
): SavedProposalResult {
  const safeKey = BoundedIdSchema.parse(caseKey);
  const proposalsRoot = resolve(rootDir, '.local', 'proposals');
  const proposalDir = resolve(proposalsRoot, safeKey);
  if (!proposalDir.startsWith(proposalsRoot + sep)) throw new Error('Proposal path outside .local/proposals');

  const patchPath = join(proposalDir, 'proposal.patch');
  const metaPath = join(proposalDir, 'proposal.json');
  const summaryPath = join(proposalDir, 'summary.md');
  const patchSha256 = createHash('sha256').update(patchText).digest('hex');
  const proposalHash = createHash('sha256').update(patchSha256 + '|' + JSON.stringify(metadata)).digest('hex');

  if (existsSync(metaPath) && existsSync(patchPath)) {
    try {
      const prev = JSON.parse(readFileSync(metaPath, 'utf8')) as { proposalHash?: string; patchSha256?: string };
      const diskSha = createHash('sha256').update(readFileSync(patchPath, 'utf8')).digest('hex');
      if (prev.proposalHash === proposalHash && prev.patchSha256 === patchSha256 && diskSha === patchSha256) {
        return { proposalDir, patchPath, proposalHash, patchSha256, reconciledExisting: true };
      }
    } catch { /* overwrite malformed prior record */ }
  }

  writeFileAtomicSync(patchPath, patchText);
  writeFileAtomicSync(metaPath, JSON.stringify({ ...metadata, reproduceSteps, patchSha256, proposalHash }, null, 2) + '\n');
  const lines = [
    '# Proposal ' + safeKey,
    '',
    '- Mode: `' + String(metadata.mode ?? 'unknown') + '`',
    '- Status: `' + String(metadata.status ?? 'unknown') + '`',
    '- Gate Decision: `' + String(metadata.gateDecision ?? 'awaiting_ci') + '`',
    '- Snapshot Hash: `' + String(metadata.snapshotHash ?? '') + '`',
    '- Patch SHA-256: `' + patchSha256 + '`',
    '- Proposal Hash: `' + proposalHash + '`',
    '',
    '## Reproduction',
    ...reproduceSteps.map((s) => '- `' + s + '`'),
  ];
  writeFileAtomicSync(summaryPath, lines.join('\n') + '\n');
  return { proposalDir, patchPath, proposalHash, patchSha256, reconciledExisting: false };
}
