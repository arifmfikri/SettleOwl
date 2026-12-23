import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runScheduleCli } from '../src/cli/schedule.js';
import { runWorkerCli } from '../src/cli/worker.js';
import { auditRunLog } from '../src/schedule/audit.js';
import { generateMorningReport } from '../src/schedule/report.js';
import { runScheduledCycle } from '../src/schedule/runner.js';

const temps: string[] = [];

function makeTmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'settleowl-srun-'));
  temps.push(dir);
  writeFileSync(join(dir, 'package.json'), '{"name":"tmp"}\n');
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('Omega scheduled cycle runner, crash resume, wait tracking, and CLI', () => {
  it('runs smoke mode with 3 diverse batches and matches audit totals with morning report', async () => {
    const root = makeTmp();
    const res = await runScheduledCycle({ rootDir: root, runId: 'smoke-t1', mode: 'smoke', baseSeed: 's1' });
    expect(res.state.status).toBe('completed');
    expect(res.state.completedBatchIds.length).toBe(3);
    expect(existsSync(join(root, '.local', 'state', 'smoke-t1', 'omega-journal.json'))).toBe(true);

    const audit = auditRunLog(root, 'smoke-t1');
    const rep = generateMorningReport(root, 'smoke-t1', { qualityVerifier: () => 'STALE' });
    expect(audit.ok).toBe(true);
    expect(audit.uniqueBatches).toBe(3);
    expect(rep.audit.totalInputs).toBe(audit.totalInputs);
    expect(rep.audit.validPairs).toBe(audit.validPairs);
    expect(rep.markdown).toContain('| Total Inputs | ' + String(audit.totalInputs) + ' |');
  });

  it('supports demo:crash mid-run stop, status/resume via worker CLI, and records wait duration separately', async () => {
    const root = makeTmp();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await runScheduleCli(['demo:crash', '--run-id', 'demo-t1', '--seed', 'd1'], root)).toBe(0);
    expect(await runWorkerCli(['status', '--run-id', 'demo-t1'], root)).toBe(0);
    expect(await runWorkerCli(['resume', '--run-id', 'demo-t1'], root)).toBe(0);
    expect(await runScheduleCli(['audit:run', '--run-id', 'demo-t1'], root)).toBe(0);
    expect(await runScheduleCli(['report', '--run-id', 'demo-t1'], root)).toBe(0);

    const audit = auditRunLog(root, 'demo-t1');
    expect(audit.ok).toBe(true);
    expect(audit.uniqueBatches).toBe(4);

    const waited = await runScheduledCycle({ rootDir: root, runId: 'wait-t1', mode: 'overnight', intervalMs: 500, stopAfterBatches: 2 });
    expect(waited.processedThisRun).toBe(2);
    const waitAudit = auditRunLog(root, 'wait-t1');
    expect(waitAudit.waitDurationMs).toBeGreaterThan(0);
    expect(waitAudit.workDurationMs).toBeGreaterThan(0);

    expect(await runScheduleCli(['badcmd'], root)).toBe(1);
    await expect(runScheduleCli(['smoke', '--unknown'], root)).rejects.toThrow(/Unknown argument/);
  });
});
