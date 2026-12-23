import {
  BoundedIdSchema,
  CSV_HEADERS,
  CurrencySchema,
  JpyMajorAmountSchema,
  RawSettlementEventSchema,
  UsdMajorAmountSchema,
  majorToMinorBigInt,
  type Currency,
} from '../contracts/reconciliation.js';
import { parseCsvWithHeaders } from './csv.js';

export type ParsedEventEntry =
  | {
      readonly ok: true;
      readonly line: number;
      readonly event_id: string;
      readonly balance_transaction_id: string;
      readonly currency: Currency;
      readonly gross_minor: bigint;
      readonly fee_minor: bigint;
      readonly net_minor: bigint;
      readonly occurred_at: string;
    }
  | {
      readonly ok: false;
      readonly line: number;
      readonly balance_transaction_id?: string;
      readonly event_id?: string;
      readonly error: string;
    };

export type ParsedCsvEntry =
  | {
      readonly ok: true;
      readonly line: number;
      readonly batch_id: string;
      readonly balance_transaction_id: string;
      readonly currency: Currency;
      readonly gross_minor: bigint;
      readonly fee_minor: bigint;
      readonly net_minor: bigint;
    }
  | {
      readonly ok: false;
      readonly line: number;
      readonly balance_transaction_id?: string;
      readonly batch_id?: string;
      readonly error: string;
    };

export interface SettlementAdapter {
  readonly name: string;
  parseEvents(jsonl: string): ParsedEventEntry[];
  parseCsv(csv: string): ParsedCsvEntry[];
}

function parseSingleEventLine(rawLine: string, line: number): ParsedEventEntry {
  let obj: unknown;
  try {
    obj = JSON.parse(rawLine);
  } catch {
    return { ok: false, line, error: 'Malformed JSONL line' };
  }
  const parsed = RawSettlementEventSchema.safeParse(obj);
  if (!parsed.success) {
    const rec = typeof obj === 'object' && obj !== null ? (obj as Record<string, unknown>) : {};
    return {
      ok: false,
      line,
      balance_transaction_id: typeof rec.balance_transaction_id === 'string' ? rec.balance_transaction_id : undefined,
      event_id: typeof rec.event_id === 'string' ? rec.event_id : undefined,
      error: parsed.error.issues[0]?.message ?? 'Invalid event schema',
    };
  }
  const v = parsed.data;
  const gross = BigInt(v.gross_minor);
  const fee = BigInt(v.fee_minor);
  const net = BigInt(v.net_minor);
  if (fee > gross) {
    return { ok: false, line, balance_transaction_id: v.balance_transaction_id, event_id: v.event_id, error: 'fee_minor exceeds gross_minor' };
  }
  return { ok: true, line, event_id: v.event_id, balance_transaction_id: v.balance_transaction_id, currency: v.currency, gross_minor: gross, fee_minor: fee, net_minor: net, occurred_at: v.occurred_at };
}

function parseSingleCsvRecord(rec: Record<string, string>, line: number): ParsedCsvEntry {
  const btxId = BoundedIdSchema.safeParse(rec.balance_transaction_id);
  const batchId = BoundedIdSchema.safeParse(rec.batch_id);
  const cur = CurrencySchema.safeParse(rec.currency);
  if (!btxId.success || !batchId.success || !cur.success) {
    return { ok: false, line, balance_transaction_id: btxId.success ? btxId.data : undefined, batch_id: batchId.success ? batchId.data : undefined, error: 'Invalid CSV identity or currency' };
  }
  const amountSchema = cur.data === 'USD' ? UsdMajorAmountSchema : JpyMajorAmountSchema;
  for (const field of ['gross', 'fee', 'net'] as const) {
    if (!amountSchema.safeParse(rec[field]).success) {
      return { ok: false, line, balance_transaction_id: btxId.data, batch_id: batchId.data, error: 'Invalid ' + cur.data + ' ' + field + ' format: ' + rec[field] };
    }
  }
  const gross = majorToMinorBigInt(rec.gross, cur.data);
  const fee = majorToMinorBigInt(rec.fee, cur.data);
  const net = majorToMinorBigInt(rec.net, cur.data);
  if (fee > gross) {
    return { ok: false, line, balance_transaction_id: btxId.data, batch_id: batchId.data, error: 'CSV fee exceeds gross' };
  }
  return { ok: true, line, batch_id: batchId.data, balance_transaction_id: btxId.data, currency: cur.data, gross_minor: gross, fee_minor: fee, net_minor: net };
}

export function createProductionAdapter(): SettlementAdapter {
  return {
    name: 'production-settlement-adapter',
    parseEvents(jsonl: string): ParsedEventEntry[] {
      const lines = jsonl.split(/\r?\n/);
      const out: ParsedEventEntry[] = [];
      for (let i = 0; i < lines.length; i += 1) {
        const trimmed = lines[i].trim();
        if (trimmed === '') continue;
        out.push(parseSingleEventLine(trimmed, i + 1));
      }
      return out;
    },
    parseCsv(csv: string): ParsedCsvEntry[] {
      const rows = parseCsvWithHeaders(csv, CSV_HEADERS);
      return rows.map((r) => (r.ok ? parseSingleCsvRecord(r.record, r.line) : { ok: false, line: r.line, error: r.error }));
    },
  };
}
