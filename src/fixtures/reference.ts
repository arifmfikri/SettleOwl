import { CSV_HEADERS, type Currency } from '../contracts/reconciliation.js';

export interface ManualReferenceCase {
  readonly caseId: string;
  readonly eventId: string;
  readonly batchId: string;
  readonly balanceTransactionId: string;
  readonly currency: Currency;
  readonly grossMinor: bigint;
  readonly feeMinor: bigint;
  readonly netMinor: bigint;
  readonly csvGross: string;
  readonly csvFee: string;
  readonly csvNet: string;
  readonly quoteAllCsv: boolean;
  readonly occurredAt: string;
  readonly reason: string;
}

export function formatMinorToMajor(minor: bigint, currency: Currency, usdDecimals: 0 | 1 | 2 = 2): string {
  if (minor < 0n) {
    throw new Error('Minor amount must be non-negative');
  }
  if (currency === 'JPY') {
    return minor.toString();
  }
  const raw = minor.toString().padStart(3, '0');
  const whole = raw.slice(0, -2);
  const frac = raw.slice(-2);
  if (usdDecimals === 0 && frac === '00') {
    return whole;
  }
  if (usdDecimals === 1 && frac.endsWith('0')) {
    return whole + '.' + frac[0];
  }
  return whole + '.' + frac;
}

export function formatCsvField(value: string, forceQuote = false): string {
  const needsQuote = forceQuote || value.includes(',') || value.includes('"') || value.includes('\n') || value.includes('\r');
  if (!needsQuote) {
    return value;
  }
  return '"' + value.replaceAll('"', '""') + '"';
}

export function formatCsvRow(fields: readonly string[], forceQuote = false): string {
  return fields.map((field) => formatCsvField(field, forceQuote)).join(',');
}

export function csvHeaderLine(): string {
  return CSV_HEADERS.join(',');
}

export const MANUAL_REFERENCE_CASES: readonly ManualReferenceCase[] = [
  {
    caseId: 'ref_usd_standard',
    eventId: 'evt_ref_001',
    batchId: 'batch_ref_01',
    balanceTransactionId: 'btx_ref_001',
    currency: 'USD',
    grossMinor: 1005n,
    feeMinor: 30n,
    netMinor: 975n,
    csvGross: '10.05',
    csvFee: '0.30',
    csvNet: '9.75',
    quoteAllCsv: false,
    occurredAt: '2026-12-20T00:01:00.000Z',
    reason: 'Manual USD reference: 10.05 gross, 0.30 fee, 9.75 net equals 1005, 30, 975 cents',
  },
  {
    caseId: 'ref_jpy_standard',
    eventId: 'evt_ref_002',
    batchId: 'batch_ref_01',
    balanceTransactionId: 'btx_ref_002',
    currency: 'JPY',
    grossMinor: 1500n,
    feeMinor: 50n,
    netMinor: 1450n,
    csvGross: '1500',
    csvFee: '50',
    csvNet: '1450',
    quoteAllCsv: false,
    occurredAt: '2026-12-20T00:02:00.000Z',
    reason: 'Manual JPY zero-decimal reference: 1500 gross, 50 fee, 1450 net equals 1500, 50, 1450 yen',
  },
  {
    caseId: 'ref_usd_decimal_equiv',
    eventId: 'evt_ref_003',
    batchId: 'batch_ref_01',
    balanceTransactionId: 'btx_ref_003',
    currency: 'USD',
    grossMinor: 1050n,
    feeMinor: 0n,
    netMinor: 1050n,
    csvGross: '10.5',
    csvFee: '0',
    csvNet: '10.50',
    quoteAllCsv: false,
    occurredAt: '2026-12-20T00:03:00.000Z',
    reason: 'USD 10.5 and 10.50 both equal 1050 cents with zero fee',
  },
  {
    caseId: 'ref_usd_one_cent_zero_fee',
    eventId: 'evt_ref_004',
    batchId: 'batch_ref_01',
    balanceTransactionId: 'btx_ref_004',
    currency: 'USD',
    grossMinor: 1n,
    feeMinor: 0n,
    netMinor: 1n,
    csvGross: '0.01',
    csvFee: '0.00',
    csvNet: '0.01',
    quoteAllCsv: false,
    occurredAt: '2026-12-20T00:04:00.000Z',
    reason: 'One cent USD charge with zero fee',
  },
  {
    caseId: 'ref_usd_above_safe_int',
    eventId: 'evt_ref_005',
    batchId: 'batch_ref_01',
    balanceTransactionId: 'btx_ref_005',
    currency: 'USD',
    grossMinor: 900719925474099305n,
    feeMinor: 100n,
    netMinor: 900719925474099205n,
    csvGross: '9007199254740993.05',
    csvFee: '1.00',
    csvNet: '9007199254740992.05',
    quoteAllCsv: false,
    occurredAt: '2026-12-20T00:05:00.000Z',
    reason: 'Amount above Number.MAX_SAFE_INTEGER preserved exactly in BigInt',
  },
  {
    caseId: 'ref_usd_quoted_csv',
    eventId: 'evt_ref_006',
    batchId: 'batch_ref_01',
    balanceTransactionId: 'btx_ref_006',
    currency: 'USD',
    grossMinor: 2550n,
    feeMinor: 50n,
    netMinor: 2500n,
    csvGross: '25.5',
    csvFee: '0.50',
    csvNet: '25.00',
    quoteAllCsv: true,
    occurredAt: '2026-12-20T00:06:00.000Z',
    reason: 'RFC 4180 quoted CSV row for USD 25.5 gross, 0.50 fee, 25.00 net',
  },
];
