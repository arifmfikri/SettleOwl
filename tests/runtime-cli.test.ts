import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWorkerCli } from '../src/cli/worker.js';
import { resolveBaselineSha } from '../src/runtime/state-schema.js';

const temps: string[] = [];
const SHA = 'cb83843e0c2501f9354534824808c3008b8a3f90';

afterEach(() => {
  vi.restoreAllMocks();
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('worker CLI in-process subcommands and baseline SHA lookup', () => {
  it('runs start, status, resume in-process and resolves baselineSha from .local/inbox/quality.json', async () => {
    const root = mkdtempSync(join(tmpdir(), 'settleowl-cli-'));
    temps.push(root);
    mkdirSync(join(root, 'src', 'sub'), { recursive: true });
    mkdirSync(join(root, '.local', 'inbox'), { recursive: true });
    writeFileSync(join(root, 'package.json'), '{"name":"tmp"}\n');
    writeFileSync(join(root, 'src', 'sub', 'a.ts'), 'export const x = 1;\n');
    writeFileSync(join(root, '.local', 'inbox', 'quality.json'), JSON.stringify({ sha: SHA }));

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(resolveBaselineSha(root)).toBe(SHA);
    expect(() => resolveBaselineSha(root, 'not-a-sha')).toThrow(/Invalid --baseline-sha/);
    expect(await runWorkerCli(['unknown'], root)).toBe(1);

    expect(await runWorkerCli(['start', '--run-id', 'cli-r1', '--seed', 'p07-seed', '--batches', '1', '--mode', 'deterministic', '--stop-after', '2'], root)).toBe(0);
    expect(await runWorkerCli(['status', '--run-id', 'cli-r1'], root)).toBe(0);
    expect(await runWorkerCli(['resume', '--run-id', 'cli-r1'], root)).toBe(0);

    const lastOut = JSON.parse(String(logSpy.mock.calls.at(-1)?.[0]));
    expect(lastOut.status).toBe('completed');
    expect(lastOut.baselineSha).toBe(SHA);

    await expect(runWorkerCli(['start', '--run-id', 'cli-r2', '--batches', '0'], root)).rejects.toThrow(/Invalid integer/);
    await expect(runWorkerCli(['start', '--run-id', 'cli-r2', '--mode', 'bad'], root)).rejects.toThrow(/Invalid --mode/);
    await expect(runWorkerCli(['start', '--run-id', 'cli-r2', '--unknown'], root)).rejects.toThrow(/Unknown argument/);
  });
});
