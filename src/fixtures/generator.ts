import { createHash } from 'node:crypto';
import {
  BoundedIdSchema,
  RECONCILIATION_SCHEMA_VERSION,
  type Currency,
  type ExpectedCase,
  type ExpectedManifest,
  type RawSettlementEvent,
} from '../contracts/reconciliation.js';
import { MANUAL_REFERENCE_CASES, csvHeaderLine, formatCsvRow, formatMinorToMajor } from './reference.js';
import { buildSeededAnomalies } from './anomalies.js';

export interface GeneratorOptions {
  readonly seed: string;
  readonly batchCount?: number;
  readonly includeReference?: boolean;
}

export interface GeneratedCorpus {
  readonly eventsJsonl: string;
  readonly settlementCsv: string;
  readonly expected: ExpectedManifest;
  readonly summary: {
    readonly schemaVersion: typeof RECONCILIATION_SCHEMA_VERSION;
    readonly seed: string;
    readonly batchCount: number;
    readonly eventLines: number;
    readonly csvRows: number;
    readonly expectedCases: number;
  };
}

function createRng(seed: string) {
  let counter = 0;
  const nextUint32 = (): number => {
    const digest = createHash('sha256').update(seed + ':' + String(counter)).digest();
    counter += 1;
    return digest.readUInt32BE(0);
  };
  const nextBigInt = (min: bigint, max: bigint): bigint => min + (BigInt(nextUint32()) % (max - min + 1n));
  const tag = createHash('sha256').update('tag:' + seed).digest('hex').slice(0, 6);
  return { nextUint32, nextBigInt, tag };
}

function isoAt(dayOffset: number, minuteOffset: number): string {
  return new Date(Date.UTC(2026, 11, 20, 0, 0, 0) + dayOffset * 86_400_000 + minuteOffset * 60_000).toISOString();
}

export function generateReconciliationCorpus(options: GeneratorOptions): GeneratedCorpus {
  const seed = BoundedIdSchema.parse(options.seed);
  const batchCount = options.batchCount ?? 2;
  if (!Number.isInteger(batchCount) || batchCount < 1 || batchCount > 50) {
    throw new Error('batchCount must be an integer between 1 and 50');
  }
  const includeReference = options.includeReference ?? true;
  const rng = createRng(seed);

  const events: RawSettlementEvent[] = [];
  const csvRows: string[] = [];
  const cases: ExpectedCase[] = [];

  if (includeReference) {
    for (const ref of MANUAL_REFERENCE_CASES) {
      events.push({ event_id: ref.eventId, balance_transaction_id: ref.balanceTransactionId, currency: ref.currency, gross_minor: ref.grossMinor.toString(), fee_minor: ref.feeMinor.toString(), net_minor: ref.netMinor.toString(), occurred_at: ref.occurredAt });
      csvRows.push(formatCsvRow([ref.batchId, ref.balanceTransactionId, ref.currency, ref.csvGross, ref.csvFee, ref.csvNet], ref.quoteAllCsv));
      cases.push({ case_id: ref.caseId, balance_transaction_id: ref.balanceTransactionId, currency: ref.currency, expected_gross_minor: ref.grossMinor.toString(), expected_fee_minor: ref.feeMinor.toString(), expected_net_minor: ref.netMinor.toString(), expected_outcome: 'match', category: 'clean', reason: ref.reason });
    }
  }

  let seq = 1;
  for (let b = 1; b <= batchCount; b += 1) {
    const batchId = 'batch_' + rng.tag + '_' + String(b).padStart(2, '0');
    const currencies: readonly Currency[] = ['USD', 'JPY'];
    for (let i = 0; i < currencies.length; i += 1) {
      const currency = currencies[i];
      const gross = currency === 'USD' ? rng.nextBigInt(500n, 95000n) : rng.nextBigInt(300n, 45000n);
      const fee = rng.nextBigInt(0n, gross / 10n);
      const net = gross - fee;
      const num = String(seq).padStart(3, '0');
      seq += 1;
      const btxId = 'btx_' + rng.tag + '_' + num;
      events.push({ event_id: 'evt_' + rng.tag + '_' + num, balance_transaction_id: btxId, currency, gross_minor: gross.toString(), fee_minor: fee.toString(), net_minor: net.toString(), occurred_at: isoAt(0, b * 10 + i) });
      const usdDec: 0 | 1 | 2 = rng.nextUint32() % 2 === 0 ? 2 : 1;
      csvRows.push(formatCsvRow([batchId, btxId, currency, formatMinorToMajor(gross, currency, usdDec), formatMinorToMajor(fee, currency, 2), formatMinorToMajor(net, currency, 2)]));
      cases.push({ case_id: 'case_' + rng.tag + '_' + num, balance_transaction_id: btxId, currency, expected_gross_minor: gross.toString(), expected_fee_minor: fee.toString(), expected_net_minor: net.toString(), expected_outcome: 'match', category: 'clean', reason: 'Seeded clean ' + currency + ' pair in ' + batchId });
    }
  }

  const anomalies = buildSeededAnomalies(rng.tag, isoAt, rng.nextBigInt);
  events.push(...anomalies.events);
  csvRows.push(...anomalies.csvRows);
  cases.push(...anomalies.cases);

  const eventsJsonl = events.map((e) => JSON.stringify(e)).join('\n') + '\n';
  const settlementCsv = [csvHeaderLine(), ...csvRows].join('\n') + '\n';
  const expected: ExpectedManifest = { schemaVersion: RECONCILIATION_SCHEMA_VERSION, seed, batchCount, cases };

  return {
    eventsJsonl,
    settlementCsv,
    expected,
    summary: {
      schemaVersion: RECONCILIATION_SCHEMA_VERSION,
      seed,
      batchCount,
      eventLines: events.length,
      csvRows: csvRows.length,
      expectedCases: cases.length,
    },
  };
}
