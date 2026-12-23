import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createProductionAdapter } from '../src/adapters/settlement-adapter.js';
import { type Currency, majorToMinorBigInt } from '../src/contracts/reconciliation.js';
import { csvHeaderLine, formatCsvRow, formatMinorToMajor } from '../src/fixtures/reference.js';
import { independentMajorToMinor } from '../src/reconcile/comparator.js';
import { replayBatches } from '../src/reconcile/evaluator.js';

const PROPERTY_SEED = 'p05-prop-v1';

function seededNext(seed: string, step: number): number {
  return createHash('sha256').update(seed + ':' + String(step)).digest().readUInt32BE(0);
}

function shuffleDeterministic<T>(items: readonly T[], seed: string): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = seededNext(seed, i) % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

describe('seeded property tests for BigInt round-trip and order invariance (seed=' + PROPERTY_SEED + ')', () => {
  it('preserves exact BigInt round-trip across 120 seeded USD/JPY amounts including > MAX_SAFE_INTEGER', () => {
    const decimals: readonly (0 | 1 | 2)[] = [0, 1, 2];
    for (let i = 0; i < 120; i += 1) {
      const currency: Currency = i % 2 === 0 ? 'USD' : 'JPY';
      const base = BigInt(seededNext(PROPERTY_SEED, i));
      const minor = i % 15 === 0 ? 900719925474099300n + (base % 10000n) : base % 1000000n;
      const decMode = decimals[i % 3];
      const formatted = formatMinorToMajor(minor, currency, decMode);
      const parsedContract = majorToMinorBigInt(formatted, currency);
      const parsedIndependent = independentMajorToMinor(formatted, currency);
      expect(parsedContract, 'seed=' + PROPERTY_SEED + ' step=' + String(i) + ' val=' + formatted).toBe(minor);
      expect(parsedIndependent, 'seed=' + PROPERTY_SEED + ' step=' + String(i) + ' val=' + formatted).toBe(minor);
    }
  });

  it('produces identical totals and verdicts across shuffled event and CSV row orders', () => {
    const events: string[] = [];
    const csvRows: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      const currency: Currency = i % 2 === 0 ? 'USD' : 'JPY';
      const gross = BigInt(500 + (seededNext(PROPERTY_SEED + ':ord', i) % 50000));
      const fee = gross / 20n;
      const net = gross - fee;
      const id = 'btx_prop_' + String(i).padStart(3, '0');
      events.push(JSON.stringify({ event_id: 'evt_prop_' + String(i), balance_transaction_id: id, currency, gross_minor: gross.toString(), fee_minor: fee.toString(), net_minor: net.toString(), occurred_at: '2026-12-20T00:00:00.000Z' }));
      csvRows.push(formatCsvRow(['batch_prop_01', id, currency, formatMinorToMajor(gross, currency, i % 3 === 0 ? 1 : 2), formatMinorToMajor(fee, currency, 2), formatMinorToMajor(net, currency, 2)]));
    }
    const baseReport = replayBatches([{ eventsJsonl: events.join('\n') + '\n', settlementCsv: [csvHeaderLine(), ...csvRows].join('\n') + '\n' }], { adapter: createProductionAdapter() });
    expect(baseReport.counts.match).toBe(20);
    expect(baseReport.parserDefectCandidates).toBe(0);

    for (let perm = 1; perm <= 5; perm += 1) {
      const shufEvt = shuffleDeterministic(events, PROPERTY_SEED + ':e' + String(perm));
      const shufCsv = shuffleDeterministic(csvRows, PROPERTY_SEED + ':c' + String(perm));
      const permReport = replayBatches([{ eventsJsonl: shufEvt.join('\n') + '\n', settlementCsv: [csvHeaderLine(), ...shufCsv].join('\n') + '\n' }], { adapter: createProductionAdapter() });
      expect(permReport.counts).toEqual(baseReport.counts);
      expect(permReport.totalsByCurrency).toEqual(baseReport.totalsByCurrency);
      expect(permReport.findings.map((f) => f.evidence_id)).toEqual(baseReport.findings.map((f) => f.evidence_id));
    }
  });
});
