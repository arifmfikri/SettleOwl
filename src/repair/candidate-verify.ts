import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

export type RepairMode = 'test_only' | 'proposed_fix' | 'needs_review';

export interface CandidateVerification {
  readonly ok: boolean;
  readonly typecheckExit: number;
  readonly testExit: number;
  readonly detail: string;
}

export function selectRepairMode(input: {
  readonly confirmedAdapterDefect: boolean;
  readonly hasCoverageGap: boolean;
  readonly hasUnresolvedConflict?: boolean;
}): RepairMode {
  if (input.hasUnresolvedConflict) return 'needs_review';
  if (input.confirmedAdapterDefect) return 'proposed_fix';
  if (input.hasCoverageGap) return 'test_only';
  return 'needs_review';
}

export function verifyIsolatedCandidate(workDir: string, rootDir: string): CandidateVerification {
  const tscBin = resolve(rootDir, 'node_modules', '.bin', 'tsc');
  const vitestBin = resolve(rootDir, 'node_modules', '.bin', 'vitest');
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', NODE_ENV: 'test' };
  const tsc = spawnSync(tscBin, [], { cwd: workDir, env, encoding: 'utf8', timeout: 30_000 });
  if (tsc.status !== 0) {
    return { ok: false, typecheckExit: tsc.status ?? 1, testExit: -1, detail: (tsc.stdout + tsc.stderr).slice(0, 300) };
  }
  const vitest = spawnSync(vitestBin, ['run', '--exclude', 'tests/quality/**'], { cwd: workDir, env, encoding: 'utf8', timeout: 60_000 });
  return {
    ok: vitest.status === 0,
    typecheckExit: 0,
    testExit: vitest.status ?? 1,
    detail: vitest.status === 0 ? 'typecheck and isolated product test suite passed' : (vitest.stdout + vitest.stderr).slice(0, 300),
  };
}
