import { type ExpectedCase, type RawSettlementEvent } from '../contracts/reconciliation.js';
import { formatCsvRow, formatMinorToMajor } from './reference.js';

export interface AnomalyBundle {
  readonly events: RawSettlementEvent[];
  readonly csvRows: string[];
  readonly cases: ExpectedCase[];
}

export function buildSeededAnomalies(
  tag: string,
  isoAt: (dayOffset: number, minuteOffset: number) => string,
  nextBigInt: (min: bigint, max: bigint) => bigint,
): AnomalyBundle {
  const events: RawSettlementEvent[] = [];
  const csvRows: string[] = [];
  const cases: ExpectedCase[] = [];
  const batchA = 'batch_' + tag + '_01';
  const batchB = 'batch_' + tag + '_99';

  const dupG = nextBigInt(1200n, 5000n);
  const dupF = 40n;
  const dupN = dupG - dupF;
  const id101 = 'btx_' + tag + '_101';
  const evt101: RawSettlementEvent = { event_id: 'evt_' + tag + '_101', balance_transaction_id: id101, currency: 'USD', gross_minor: dupG.toString(), fee_minor: dupF.toString(), net_minor: dupN.toString(), occurred_at: isoAt(0, 40) };
  events.push(evt101, { ...evt101 });
  csvRows.push(formatCsvRow([batchA, id101, 'USD', formatMinorToMajor(dupG, 'USD'), formatMinorToMajor(dupF, 'USD'), formatMinorToMajor(dupN, 'USD')]));
  cases.push({ case_id: 'case_' + tag + '_101', balance_transaction_id: id101, currency: 'USD', expected_gross_minor: dupG.toString(), expected_fee_minor: dupF.toString(), expected_net_minor: dupN.toString(), expected_outcome: 'duplicate_event', category: 'data_conflict', reason: 'Exact duplicate event_id and payload in events.jsonl' });

  const id102 = 'btx_' + tag + '_102';
  events.push(
    { event_id: 'evt_' + tag + '_102a', balance_transaction_id: id102, currency: 'USD', gross_minor: '2000', fee_minor: '60', net_minor: '1940', occurred_at: isoAt(0, 41) },
    { event_id: 'evt_' + tag + '_102b', balance_transaction_id: id102, currency: 'USD', gross_minor: '2100', fee_minor: '60', net_minor: '2040', occurred_at: isoAt(0, 42) },
  );
  csvRows.push(formatCsvRow([batchA, id102, 'USD', '20.00', '0.60', '19.40']));
  cases.push({ case_id: 'case_' + tag + '_102', balance_transaction_id: id102, currency: 'USD', expected_gross_minor: '2000', expected_fee_minor: '60', expected_net_minor: '1940', expected_outcome: 'conflicting_event', category: 'data_conflict', reason: 'Conflicting gross and net amounts for same balance_transaction_id' });

  const id103 = 'btx_' + tag + '_103';
  events.push({ event_id: 'evt_' + tag + '_103', balance_transaction_id: id103, currency: 'JPY', gross_minor: '3200', fee_minor: '100', net_minor: '3100', occurred_at: isoAt(0, 43) });
  cases.push({ case_id: 'case_' + tag + '_103', balance_transaction_id: id103, currency: 'JPY', expected_gross_minor: '3200', expected_fee_minor: '100', expected_net_minor: '3100', expected_outcome: 'missing_in_csv', category: 'data_conflict', reason: 'ID exists in events.jsonl but missing in settlement.csv' });

  const id104 = 'btx_' + tag + '_104';
  csvRows.push(formatCsvRow([batchA, id104, 'USD', '18.25', '0.55', '17.70']));
  cases.push({ case_id: 'case_' + tag + '_104', balance_transaction_id: id104, currency: 'USD', expected_gross_minor: '1825', expected_fee_minor: '55', expected_net_minor: '1770', expected_outcome: 'missing_in_events', category: 'data_conflict', reason: 'ID exists in settlement.csv but missing in events.jsonl' });

  const id105 = 'btx_' + tag + '_105';
  events.push({ event_id: 'evt_' + tag + '_105', balance_transaction_id: id105, currency: 'JPY', gross_minor: '4800', fee_minor: '120', net_minor: '4680', occurred_at: isoAt(-2, 15) });
  csvRows.push(formatCsvRow([batchB, id105, 'JPY', '4800', '120', '4680']));
  cases.push({ case_id: 'case_' + tag + '_105', balance_transaction_id: id105, currency: 'JPY', expected_gross_minor: '4800', expected_fee_minor: '120', expected_net_minor: '4680', expected_outcome: 'late_arrival', category: 'data_conflict', reason: 'Event occurred two days earlier and arrived late in a later batch' });

  const id106 = 'btx_' + tag + '_106';
  events.push({ event_id: 'evt_' + tag + '_106', balance_transaction_id: id106, currency: 'USD', gross_minor: '1200', fee_minor: '30', net_minor: '1170', occurred_at: isoAt(0, 44) });
  csvRows.push(formatCsvRow([batchA, id106, 'JPY', '1200', '30', '1170']));
  cases.push({ case_id: 'case_' + tag + '_106', balance_transaction_id: id106, currency: 'USD', expected_gross_minor: '1200', expected_fee_minor: '30', expected_net_minor: '1170', expected_outcome: 'currency_mismatch', category: 'data_conflict', reason: 'Event currency is USD while CSV currency is JPY' });

  const id107 = 'btx_' + tag + '_107';
  events.push({ event_id: 'evt_' + tag + '_107', balance_transaction_id: id107, currency: 'USD', gross_minor: '1000', fee_minor: '0', net_minor: '1000', occurred_at: isoAt(0, 45) });
  csvRows.push(formatCsvRow([batchA, id107, 'USD', '10.005', '0.00', '10.005']));
  cases.push({ case_id: 'case_' + tag + '_107', balance_transaction_id: id107, currency: 'USD', expected_gross_minor: null, expected_fee_minor: null, expected_net_minor: null, expected_outcome: 'invalid_usd_precision', category: 'format_error', reason: 'USD 10.005 exceeds 2 decimal places' });

  const id108 = 'btx_' + tag + '_108';
  events.push({ event_id: 'evt_' + tag + '_108', balance_transaction_id: id108, currency: 'JPY', gross_minor: '1500', fee_minor: '50', net_minor: '1450', occurred_at: isoAt(0, 46) });
  csvRows.push(formatCsvRow([batchA, id108, 'JPY', '1500.5', '50', '1450.5']));
  cases.push({ case_id: 'case_' + tag + '_108', balance_transaction_id: id108, currency: 'JPY', expected_gross_minor: null, expected_fee_minor: null, expected_net_minor: null, expected_outcome: 'invalid_jpy_fraction', category: 'format_error', reason: 'JPY 1500.5 has disallowed fractional part' });

  const id109 = 'btx_' + tag + '_109';
  events.push({ event_id: 'evt_' + tag + '_109', balance_transaction_id: id109, currency: 'USD', gross_minor: '1005', fee_minor: '30', net_minor: '974', occurred_at: isoAt(0, 47) });
  csvRows.push(formatCsvRow([batchA, id109, 'USD', '10.05', '0.30', '9.74']));
  cases.push({ case_id: 'case_' + tag + '_109', balance_transaction_id: id109, currency: 'USD', expected_gross_minor: '1005', expected_fee_minor: '30', expected_net_minor: '975', expected_outcome: 'net_mismatch_one_cent', category: 'math_error', reason: 'Reported net 974 cents is off by one cent from 975' });

  return { events, csvRows, cases };
}
