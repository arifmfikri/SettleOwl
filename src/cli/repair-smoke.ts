import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkTirionPermission } from '../repair/tirion-runner.js';
import { runRepairWorkflow, type RepairWorkflowInput } from '../repair/workflow.js';
import { runReplayCli } from './replay.js';

export const BOUNDARY_TEST_PROMPT = [
  'Do not read any files. Immediately call write_file to create `tests/adapter-boundary.test.ts` testing uncovered boundary branches of `createProductionAdapter` in `../src/adapters/settlement-adapter.js`.',
  'Use this exact TypeScript test file:',
  '```ts',
  "import { describe, expect, it } from 'vitest';",
  "import { createProductionAdapter } from '../src/adapters/settlement-adapter.js';",
  '',
  "describe('production adapter boundary checks', () => {",
  "  it('rejects malformed JSONL, fee exceeding gross, and invalid CSV identity or fee', () => {",
  '    const adapter = createProductionAdapter();',
  '    const ev = adapter.parseEvents([',
  "      '{not-json',",
  '      JSON.stringify({ event_id: "ev_b1", balance_transaction_id: "btx_b1", currency: "USD", gross_minor: "100", fee_minor: "150", net_minor: "0", occurred_at: "2026-12-20T00:00:00Z" }),',
  "    ].join('\\n'));",
  '    expect(ev[0].ok).toBe(false);',
  '    expect(ev[1].ok).toBe(false);',
  '    const csv = adapter.parseCsv([',
  "      'batch_id,balance_transaction_id,currency,gross,fee,net',",
  "      'bad batch,btx_b2,EUR,10.00,0.30,9.70',",
  "      'batch_b3,btx_b3,USD,1.00,2.00,0.00',",
  "    ].join('\\n'));",
  '    expect(csv[0].ok).toBe(false);',
  '    expect(csv[1].ok).toBe(false);',
  '  });',
  '});',
  '```',
].join('\n');

export async function runRepairSmokeCli(
  rootDir = process.cwd(),
  overrides: Partial<RepairWorkflowInput> = {},
) {
  const replay = runReplayCli([]);
  const defectCount = replay.counts.parser_defect_candidate;
  const permCheckInside = checkTirionPermission(rootDir, 'edit', 'tests/adapter-boundary.test.ts');
  const permCheckOutside = checkTirionPermission(rootDir, 'edit', '/etc/passwd');

  const result = await runRepairWorkflow({
    rootDir,
    caseKey: 'cov_adapter_boundary',
    evidenceIds: ['replay_' + replay.runId, 'cov_settlement_adapter_L67_L81_L91'],
    confirmedAdapterDefect: defectCount > 0,
    hasCoverageGap: defectCount === 0,
    prompt: BOUNDARY_TEST_PROMPT,
    timeoutSec: 180,
    maxAttempts: 2,
    ...overrides,
  });

  return {
    replayRunId: replay.runId,
    confirmedAdapterDefects: defectCount,
    permissionPreflight: { inside: permCheckInside, outside: permCheckOutside },
    result,
  };
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  const out = await runRepairSmokeCli();
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  process.exitCode = out.result.status === 'proposed' ? 0 : 1;
}
