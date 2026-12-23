import { describe, expect, it } from 'vitest';
import { createProductionAdapter, type SettlementAdapter } from '../src/adapters/settlement-adapter.js';
import { replayBatches } from '../src/reconcile/evaluator.js';

describe('unit test evaluator (test doubles separated from product demo)', () => {
  it('rejects JPY 150000 - 5000 = 145000 from buggy test double even when arithmetic is balanced', () => {
    const base = createProductionAdapter();
    const buggyJpyDouble: SettlementAdapter = {
      name: 'test-double-buggy-jpy-x100',
      parseEvents: (jsonl) => base.parseEvents(jsonl),
      parseCsv: (csv) =>
        base.parseCsv(csv).map((row) =>
          row.ok && row.currency === 'JPY'
            ? { ...row, gross_minor: row.gross_minor * 100n, fee_minor: row.fee_minor * 100n, net_minor: row.net_minor * 100n }
            : row,
        ),
    };

    const eventsJsonl = JSON.stringify({
      event_id: 'evt_eval_jpy_1',
      balance_transaction_id: 'btx_eval_jpy_1',
      currency: 'JPY',
      gross_minor: '1500',
      fee_minor: '50',
      net_minor: '1450',
      occurred_at: '2026-12-20T00:00:00.000Z',
    }) + '\n';
    const settlementCsv = 'batch_id,balance_transaction_id,currency,gross,fee,net\nbatch_eval_01,btx_eval_jpy_1,JPY,1500,50,1450\n';

    const report = replayBatches([{ eventsJsonl, settlementCsv }], { adapter: buggyJpyDouble });
    expect(report.counts.parser_defect_candidate).toBe(1);
    expect(report.parserDefectCandidates).toBe(1);
    const finding = report.findings[0];
    expect(finding.verdict).toBe('parser_defect_candidate');
    expect(finding.diagnosis_kind).toBe('code_defect_candidate');
    expect(finding.patch_allowed).toBe(true);
    expect(finding.deltas).toEqual({ gross_minor: '148500', fee_minor: '4950', net_minor: '143550' });
  });

  it('blocks adapter patch on USD 10.05 - 0.30 = 9.74 data error when parser reads text faithfully', () => {
    const eventsJsonl = JSON.stringify({
      event_id: 'evt_eval_usd_1',
      balance_transaction_id: 'btx_eval_usd_1',
      currency: 'USD',
      gross_minor: '1005',
      fee_minor: '30',
      net_minor: '975',
      occurred_at: '2026-12-20T00:00:00.000Z',
    }) + '\n';
    const settlementCsv = 'batch_id,balance_transaction_id,currency,gross,fee,net\nbatch_eval_01,btx_eval_usd_1,USD,10.05,0.30,9.74\n';

    const report = replayBatches([{ eventsJsonl, settlementCsv }], { adapter: createProductionAdapter() });
    expect(report.parserDefectCandidates).toBe(0);
    expect(report.counts.source_conflict).toBe(1);
    expect(report.findings[0].patch_allowed).toBe(false);
    expect(report.findings[0].deltas).toEqual({ gross_minor: '0', fee_minor: '0', net_minor: '-1' });
  });

  it('requires defect reproducibility before confirming parser_defect_candidate', () => {
    const base = createProductionAdapter();
    let calls = 0;
    const flakyDouble: SettlementAdapter = {
      name: 'test-double-flaky-once',
      parseEvents: (jsonl) => base.parseEvents(jsonl),
      parseCsv: (csv) => {
        calls += 1;
        return base.parseCsv(csv).map((row) =>
          calls === 1 && row.ok ? { ...row, net_minor: row.net_minor + 1n } : row,
        );
      },
    };
    const eventsJsonl = JSON.stringify({
      event_id: 'evt_flaky_1',
      balance_transaction_id: 'btx_flaky_1',
      currency: 'USD',
      gross_minor: '1050',
      fee_minor: '0',
      net_minor: '1050',
      occurred_at: '2026-12-20T00:00:00.000Z',
    }) + '\n';
    const settlementCsv = 'batch_id,balance_transaction_id,currency,gross,fee,net\nbatch_eval_01,btx_flaky_1,USD,10.5,0,10.50\n';

    const report = replayBatches([{ eventsJsonl, settlementCsv }], { adapter: flakyDouble });
    expect(report.parserDefectCandidates).toBe(0);
    expect(report.findings[0].verdict).toBe('source_conflict');
    expect(report.findings[0].patch_allowed).toBe(false);
  });
});
