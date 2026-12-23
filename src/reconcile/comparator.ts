import { type Currency } from '../contracts/reconciliation.js';

export interface RefTriple {
  readonly currency: Currency;
  readonly gross: bigint;
  readonly fee: bigint;
  readonly net: bigint;
}

export type IndependentEventRef =
  | { readonly ok: true; readonly line: number; readonly event_id: string; readonly balance_transaction_id: string; readonly triple: RefTriple }
  | { readonly ok: false; readonly line: number; readonly balance_transaction_id?: string; readonly error: string };

export type IndependentCsvRef =
  | { readonly ok: true; readonly line: number; readonly batch_id: string; readonly balance_transaction_id: string; readonly triple: RefTriple }
  | { readonly ok: false; readonly line: number; readonly balance_transaction_id?: string; readonly error: string };

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const INT_RE = /^(?:0|[1-9][0-9]{0,23})$/;
const USD_RE = /^(?:0|[1-9][0-9]{0,21})(?:\.[0-9]{1,2})?$/;

export function independentMajorToMinor(raw: string, currency: Currency): bigint | null {
  if (raw.length === 0 || raw.length > 28) return null;
  if (currency === 'JPY') {
    return INT_RE.test(raw) ? BigInt(raw) : null;
  }
  if (!USD_RE.test(raw)) return null;
  const dot = raw.indexOf('.');
  if (dot === -1) return BigInt(raw) * 100n;
  const whole = BigInt(raw.slice(0, dot));
  const fracStr = raw.slice(dot + 1);
  const cents = fracStr.length === 1 ? BigInt(fracStr) * 10n : BigInt(fracStr);
  return whole * 100n + cents;
}

function splitCsvLineSimple(line: string): string[] | null {
  const cols: string[] = [];
  let cur = '';
  let quoted = false;
  let started = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' && !started) {
      quoted = true;
      started = true;
    } else if (ch === ',') {
      cols.push(cur);
      cur = '';
      started = false;
    } else {
      cur += ch;
      started = true;
    }
  }
  if (quoted) return null;
  cols.push(cur);
  return cols;
}

export function extractIndependentEvents(jsonl: string): IndependentEventRef[] {
  const lines = jsonl.split(/\r?\n/);
  const out: IndependentEventRef[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (t === '') continue;
    let obj: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(t);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        out.push({ ok: false, line: i + 1, error: 'Non-object JSONL entry' });
        continue;
      }
      obj = parsed as Record<string, unknown>;
    } catch {
      out.push({ ok: false, line: i + 1, error: 'Malformed JSONL' });
      continue;
    }
    const btx = typeof obj.balance_transaction_id === 'string' && ID_RE.test(obj.balance_transaction_id) ? obj.balance_transaction_id : undefined;
    const evt = typeof obj.event_id === 'string' && ID_RE.test(obj.event_id) ? obj.event_id : undefined;
    const cur = obj.currency === 'USD' || obj.currency === 'JPY' ? obj.currency : undefined;
    const gm = typeof obj.gross_minor === 'string' && INT_RE.test(obj.gross_minor) ? BigInt(obj.gross_minor) : null;
    const fm = typeof obj.fee_minor === 'string' && INT_RE.test(obj.fee_minor) ? BigInt(obj.fee_minor) : null;
    const nm = typeof obj.net_minor === 'string' && INT_RE.test(obj.net_minor) ? BigInt(obj.net_minor) : null;
    if (!btx || !evt || !cur || gm === null || fm === null || nm === null || fm > gm) {
      out.push({ ok: false, line: i + 1, balance_transaction_id: btx, error: 'Invalid independent event fields' });
      continue;
    }
    out.push({ ok: true, line: i + 1, event_id: evt, balance_transaction_id: btx, triple: { currency: cur, gross: gm, fee: fm, net: nm } });
  }
  return out;
}

export function extractIndependentCsv(csv: string): IndependentCsvRef[] {
  const clean = csv.startsWith('\uFEFF') ? csv.slice(1) : csv;
  const lines = clean.split(/\r?\n/);
  const out: IndependentCsvRef[] = [];
  let headerSeen = false;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (t === '') continue;
    const cols = splitCsvLineSimple(t);
    if (!headerSeen) {
      headerSeen = true;
      if (!cols || cols.join(',') !== 'batch_id,balance_transaction_id,currency,gross,fee,net') {
        return [{ ok: false, line: i + 1, error: 'Invalid CSV header' }];
      }
      continue;
    }
    if (!cols || cols.length !== 6) {
      out.push({ ok: false, line: i + 1, error: 'Invalid CSV row shape' });
      continue;
    }
    const [batchId, btxId, rawCur, rawG, rawF, rawN] = cols;
    const btx = ID_RE.test(btxId) ? btxId : undefined;
    const cur = rawCur === 'USD' || rawCur === 'JPY' ? rawCur : undefined;
    if (!btx || !ID_RE.test(batchId) || !cur) {
      out.push({ ok: false, line: i + 1, balance_transaction_id: btx, error: 'Invalid CSV identity or currency' });
      continue;
    }
    const gm = independentMajorToMinor(rawG, cur);
    const fm = independentMajorToMinor(rawF, cur);
    const nm = independentMajorToMinor(rawN, cur);
    if (gm === null || fm === null || nm === null || fm > gm) {
      out.push({ ok: false, line: i + 1, balance_transaction_id: btx, error: 'Invalid independent CSV amounts' });
      continue;
    }
    out.push({ ok: true, line: i + 1, batch_id: batchId, balance_transaction_id: btx, triple: { currency: cur, gross: gm, fee: fm, net: nm } });
  }
  return out;
}
