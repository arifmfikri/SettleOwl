import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { saveProposalIdempotent } from '../src/repair/proposal-store.js';
import { decideFromQualityEvidence, runP03Verifier } from '../src/repair/quality-decision.js';
import { applyUnifiedPatchOnCleanMap, buildUnifiedDiff } from '../src/repair/unified-diff.js';
import { resolveWorkDir, snapshotWorkspace, stageIsolatedWorkspace, verifySnapshotChanges } from '../src/repair/workspace.js';

const temps: string[] = [];
const SHA = 'cb838432073c9af3921f99c213eca9e97a037530';

function makeTmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'settleowl-rep-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('P03 quality gate decisions, isolated workspace, unified diff, and proposal store', () => {
  it('maps P03 evidence statuses to Omega decisions without claiming pre-merge candidate pass', () => {
    const base = { rootDir: process.cwd(), evidenceFile: '.local/inbox/quality.json', expectedSha: SHA };
    const cand = decideFromQualityEvidence({ ...base, hasLocalCandidateChanges: true, verifier: () => 'PASSED' });
    expect(cand.gateDecision).toBe('awaiting_ci');
    expect(cand.publishAllowed).toBe(false);

    expect(decideFromQualityEvidence({ ...base, hasLocalCandidateChanges: false, verifier: () => 'PASSED' }).gateDecision).toBe('baseline_passed');
    expect(decideFromQualityEvidence({ ...base, hasLocalCandidateChanges: false, verifier: () => 'STALE' }).gateDecision).toBe('awaiting_ci');
    expect(decideFromQualityEvidence({ ...base, hasLocalCandidateChanges: false, revisionFindings: ['L42: unused var'], verifier: () => 'FAILED' }).gateDecision).toBe('limited_fix_allowed');
    expect(decideFromQualityEvidence({ ...base, hasLocalCandidateChanges: false, verifier: () => 'FAILED' }).gateDecision).toBe('needs_review');
    expect(decideFromQualityEvidence({ ...base, hasLocalCandidateChanges: false, verifier: () => 'MISSING' }).gateDecision).toBe('needs_review');

    expect(runP03Verifier(process.cwd(), '.local/inbox/quality.json', 'bad-sha')).toBe('UNKNOWN');
    if (existsSync(join(process.cwd(), '.local', 'inbox', 'quality.json'))) {
      expect(runP03Verifier(process.cwd(), '.local/inbox/quality.json', SHA)).toBe('STALE');
    }
  });

  it('stages isolated work copy without secrets or symlinks and rejects protected or unauthorized edits', () => {
    const root = makeTmp();
    mkdirSync(join(root, 'src', 'adapters'), { recursive: true });
    mkdirSync(join(root, 'src', 'reconcile'), { recursive: true });
    mkdirSync(join(root, 'tests'), { recursive: true });
    mkdirSync(join(root, '.git'), { recursive: true });
    writeFileSync(join(root, 'package.json'), '{"name":"t"\n');
    writeFileSync(join(root, '.env'), 'SECRET=1\n');
    writeFileSync(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(join(root, 'src', 'adapters', 'a.ts'), 'export const a = 1;\n');
    writeFileSync(join(root, 'src', 'reconcile', 'c.ts'), 'export const c = 1;\n');
    writeFileSync(join(root, 'tests', 'old.test.ts'), 'export {};\n');
    symlinkSync(join(root, '.env'), join(root, 'src', 'leak.ts'));

    expect(() => resolveWorkDir(root, '../escape')).toThrow();
    const staged = stageIsolatedWorkspace(root, 'case_iso');
    expect(existsSync(join(staged.workDir, '.git'))).toBe(false);
    expect(existsSync(join(staged.workDir, '.env'))).toBe(false);
    expect(existsSync(join(staged.workDir, 'src', 'leak.ts'))).toBe(false);

    writeFileSync(join(staged.workDir, 'tests', 'new.test.ts'), 'export const t = 1;\n');
    writeFileSync(join(staged.workDir, 'src', 'reconcile', 'c.ts'), 'export const c = 2;\n');
    writeFileSync(join(staged.workDir, 'tests', 'old.test.ts'), 'export const changed = true;\n');
    const after = snapshotWorkspace(staged.workDir);
    const diff = verifySnapshotChanges(staged.files, after.files, ['tests/']);
    expect(diff.ok).toBe(false);
    expect(diff.violations.some((v) => v.includes('Protected path'))).toBe(true);
    expect(diff.violations.some((v) => v.includes('Existing baseline test'))).toBe(true);
  });

  it('builds Git-free unified diffs, applies cleanly to clean copies, and saves proposals idempotently', () => {
    const root = makeTmp();
    const before = { 'src/adapters/a.ts': { sha256: '1', content: 'const x = 1;\nconst y = 2;\n' } };
    const after = {
      'src/adapters/a.ts': { sha256: '2', content: 'const x = 1;\nconst y = 3;\n' },
      'tests/new.test.ts': { sha256: '3', content: 'export const ok = true;\n' },
    };
    const patch = buildUnifiedDiff(before, after, ['src/adapters/a.ts', 'tests/new.test.ts']);
    expect(patch).toContain('--- a/src/adapters/a.ts');
    expect(patch).toContain('+++ b/tests/new.test.ts');

    const applied = applyUnifiedPatchOnCleanMap({ 'src/adapters/a.ts': before['src/adapters/a.ts'].content }, patch);
    expect(applied.ok).toBe(true);
    expect(applied.files['src/adapters/a.ts']).toBe(after['src/adapters/a.ts'].content);
    expect(applied.files['tests/new.test.ts']).toBe(after['tests/new.test.ts'].content);
    expect(applyUnifiedPatchOnCleanMap({ 'src/adapters/a.ts': 'different\n' }, patch).ok).toBe(false);

    const p1 = saveProposalIdempotent(root, 'case_p1', patch, { mode: 'test_only', gateDecision: 'awaiting_ci', snapshotHash: 'abc' }, ['npm test']);
    const p2 = saveProposalIdempotent(root, 'case_p1', patch, { mode: 'test_only', gateDecision: 'awaiting_ci', snapshotHash: 'abc' }, ['npm test']);
    expect(p1.reconciledExisting).toBe(false);
    expect(p2.reconciledExisting).toBe(true);
    expect(p2.proposalHash).toBe(p1.proposalHash);
  });
});
