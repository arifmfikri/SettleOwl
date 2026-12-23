import { describe, expect, it } from 'vitest';
import { parseCsvWithHeaders } from '../src/adapters/csv.js';
import { createProductionAdapter } from '../src/adapters/settlement-adapter.js';
import { CSV_HEADERS } from '../src/contracts/reconciliation.js';
import { createReplayEngine, replayBatches } from '../src/reconcile/evaluator.js';
import { runReplayCli } from '../src/cli/replay.js';

describe('RFC 4180 CSV parser, production adapter, and multi-batch replay', () => {
  it('handles quotes, escaped quotes, blank lines, CRLF, and malformed rows', () => {
    const q = String.fromCharCode(34);
    const csv = '\uFEFFbatch_id,balance_transaction_id,currency,gross,fee,net\r\n\r\n'
      + q + 'b1' + q + ',' + q + 't1' + q + ',USD,' + q + '10.5' + q + ',0,10.50\r\n'
      + 'b1,t2,JPY,1500,50,1450\r\n';
    const rows = parseCsvWithHeaders(csv, CSV_HEADERS);
    expect(rows).toHaveLength(2);
    expect(rows[0].ok && rows[0].record.gross).toBe('10.5');
    expect(rows[1].ok && rows[1].record.gross).toBe('1500');
    expect(parseCsvWithHeaders('wrong,header\n1,2\n', CSV_HEADERS)[0].ok).toBe(false);
    expect(parseCsvWithHeaders('batch_id,balance_transaction_id,currency,gross,fee,net\n' + q + 'unclosed\n', CSV_HEADERS)[0].ok).toBe(false);
    expect(parseCsvWithHeaders('batch_id,balance_transaction_id,currency,gross,fee,net\n' + q + 'a' + q + 'x,b,USD,1,0,1\n', CSV_HEADERS)[0].ok).toBe(false);
    expect(parseCsvWithHeaders('batch_id,balance_transaction_id,currency,gross,fee,net\nonly,two\n', CSV_HEADERS)[0].ok).toBe(false);
  });

  it('replays P04 fixtures cleanly with zero parser defect candidates and separate currency totals', () => {
    const report = runReplayCli([]);
    expect(report.schemaVersion).toBe(1);
    expect(report.deltaConvention).toBe('actual_minus_reference');
    expect(report.parserDefectCandidates).toBe(0);
    expect(report.counts).toEqual({
      match: 9,
      duplicate: 1,
      pending: 0,
      missing: 2,
      invalid_input: 2,
      source_conflict: 2,
      currency_mismatch: 1,
      parser_defect_candidate: 0,
    });
    const oneCent = report.findings.find((f) => f.balance_transaction_id === 'btx_a3fd14_109');
    expect(oneCent?.verdict).toBe('source_conflict');
    expect(oneCent?.patch_allowed).toBe(false);
    expect(oneCent?.deltas.net_minor).toBe('-1');
    const usdEquiv = report.findings.find((f) => f.balance_transaction_id === 'btx_ref_003');
    expect(usdEquiv?.verdict).toBe('match');
    const jpyStd = report.findings.find((f) => f.balance_transaction_id === 'btx_ref_002');
    expect(jpyStd?.verdict).toBe('match');
    expect(BigInt(report.totalsByCurrency.USD.gross_minor) > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(report.totalsByCurrency.JPY.matched_count).toBe(3);
  });

  it('keeps totals identical when replaying the same batch twice', () => {
    const once = runReplayCli([]);
    const twice = runReplayCli(['--replay-twice']);
    expect(twice.parserDefectCandidates).toBe(0);
    expect(twice.counts.duplicate).toBe(10);
    expect(twice.counts.match).toBe(0);
    expect(twice.totalsByCurrency).toEqual(once.totalsByCurrency);
    expect(() => runReplayCli(['--events', '../outside.jsonl'])).toThrow();
  });

  it('holds CSV arriving before event as pending, then matches when event arrives in next batch', () => {
    const engine = createReplayEngine(createProductionAdapter());
    const csvBatch1 = 'batch_id,balance_transaction_id,currency,gross,fee,net\nbatch_01,btx_cross_01,USD,10.5,0.00,10.50\nbatch_01,btx_cross_02,JPY,1500,50,1450\n';
    const evtBatch2 = JSON.stringify({ event_id: 'evt_c1', balance_transaction_id: 'btx_cross_01', currency: 'USD', gross_minor: '1050', fee_minor: '0', net_minor: '1050', occurred_at: '2026-12-20T00:00:00.000Z' }) + '\n';
    engine.ingestBatch({ settlementCsv: csvBatch1 });
    const mid = engine.snapshot(false);
    expect(mid.counts.pending).toBe(2);
    expect(mid.counts.missing).toBe(0);
    engine.ingestBatch({ eventsJsonl: evtBatch2 });
    const end = engine.finalize();
    expect(end.counts.match).toBe(1);
    expect(end.counts.missing).toBe(1);
    expect(end.counts.pending).toBe(0);
    expect(end.parserDefectCandidates).toBe(0);
    const badJson = replayBatches([{ eventsJsonl: '{bad\n', settlementCsv: 'batch_id,balance_transaction_id,currency,gross,fee,net\nb,x,USD,10.00,11.00,0.00\n' }]);
    expect(badJson.counts.invalid_input).toBe(2);
  });
});
