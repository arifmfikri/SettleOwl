import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTwoAgentWorkflow } from '../src/agents/team-workflow.js';
import { auditRunLog } from '../src/schedule/audit.js';
import { buildBatchPlan } from '../src/schedule/plan.js';
import { generateMorningReport } from '../src/schedule/report.js';
import { runScheduledCycle } from '../src/schedule/runner.js';

vi.mock('../src/agents/team-workflow.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/agents/team-workflow.js')>();
  return { ...original, runTwoAgentWorkflow: vi.fn() };
});

const temps: string[] = [];

afterEach(() => {
  vi.clearAllMocks();
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('isolated model fault simulation without stopping Ollama', () => {
  it('records agent.error cleanly on simulated Ollama timeout and completes remaining durable batches', async () => {
    const root = mkdtempSync(join(tmpdir(), 'settleowl-fault-'));
    temps.push(root);
    writeFileSync(join(root, 'package.json'), '{"name":"tmp"}\n');

    const demoPlan = buildBatchPlan('demo_crash');
    expect(demoPlan[0].invokeQwen).toBe(false);
    expect(demoPlan[1].invokeQwen).toBe(true);

    vi.mocked(runTwoAgentWorkflow).mockRejectedValueOnce(new Error('Simulated Ollama 127.0.0.1:11434 timeout'));

    const res = await runScheduledCycle({
      rootDir: root,
      runId: 'fault-sim-1',
      mode: 'demo_crash',
      withModel: true,
    });

    expect(res.state.status).toBe('completed');
    expect(res.state.completedBatchIds.length).toBe(4);
    expect(runTwoAgentWorkflow).toHaveBeenCalledTimes(1);

    const audit = auditRunLog(root, 'fault-sim-1');
    expect(audit.ok).toBe(true);
    expect(audit.agentErrors).toBe(1);
    expect(audit.failureExamples[0]).toContain('Simulated Ollama');

    const rep = generateMorningReport(root, 'fault-sim-1', { qualityVerifier: () => 'STALE' });
    expect(rep.markdown).toContain('Simulated Ollama 127.0.0.1:11434 timeout');
  });
});
