import { createHash } from 'node:crypto';
import { createProductionAdapter, type SettlementAdapter } from '../adapters/settlement-adapter.js';
import { type Currency } from '../contracts/reconciliation.js';
import { extractIndependentCsv, extractIndependentEvents, type RefTriple } from './comparator.js';
import { DELTA_CONVENTION, REPLAY_SCHEMA_VERSION, VERDICTS, type EvidenceRecord, type ReplayReport, type VerdictCounts } from './types.js';
import { classifyBucket, type BucketSnapshot } from './verdict.js';

export interface ReplayBatchInput {
  readonly eventsJsonl?: string;
  readonly settlementCsv?: string;
}

interface MutableBucket {
  adapterEvent?: RefTriple;
  adapterCsv?: RefTriple;
  refEvent?: RefTriple;
  refCsv?: RefTriple;
  refInvalidReasons: string[];
  adapterInvalidReasons: string[];
  sourceConflictReasons: string[];
  duplicateCount: number;
  eventIds: Set<string>;
  batchIds: Set<string>;
  eventLines: number[];
  csvLines: number[];
}

function sameTriple(a: RefTriple, b: RefTriple): boolean {
  return a.currency === b.currency && a.gross === b.gross && a.fee === b.fee && a.net === b.net;
}

function emptyCounts(): VerdictCounts {
  const counts = Object.create(null) as VerdictCounts;
  for (const v of VERDICTS) counts[v] = 0;
  return counts;
}

function getBucket(map: Map<string, MutableBucket>, key: string): MutableBucket {
  let b = map.get(key);
  if (!b) {
    b = { refInvalidReasons: [], adapterInvalidReasons: [], sourceConflictReasons: [], duplicateCount: 0, eventIds: new Set(), batchIds: new Set(), eventLines: [], csvLines: [] };
    map.set(key, b);
  }
  return b;
}

export function createReplayEngine(adapter: SettlementAdapter = createProductionAdapter()) {
  const buckets = new Map<string, MutableBucket>();
  const batches: Array<{ eventsJsonl: string; settlementCsv: string }> = [];

  function ingestBatch(input: ReplayBatchInput): void {
    const eventsJsonl = input.eventsJsonl ?? '';
    const settlementCsv = input.settlementCsv ?? '';
    batches.push({ eventsJsonl, settlementCsv });

    for (const ev of extractIndependentEvents(eventsJsonl)) {
      const key = ev.balance_transaction_id ?? 'invalid_event_line_' + String(ev.line);
      const b = getBucket(buckets, key);
      b.eventLines.push(ev.line);
      if (!ev.ok) {
        b.refInvalidReasons.push(ev.error);
        continue;
      }
      b.eventIds.add(ev.event_id);
      if (!b.refEvent) b.refEvent = ev.triple;
      else if (sameTriple(b.refEvent, ev.triple)) b.duplicateCount += 1;
      else b.sourceConflictReasons.push('Conflicting event payload for ' + key);
    }

    for (const row of extractIndependentCsv(settlementCsv)) {
      const key = row.balance_transaction_id ?? 'invalid_csv_line_' + String(row.line);
      const b = getBucket(buckets, key);
      b.csvLines.push(row.line);
      if (!row.ok) {
        b.refInvalidReasons.push(row.error);
        continue;
      }
      b.batchIds.add(row.batch_id);
      if (!b.refCsv) b.refCsv = row.triple;
      else if (sameTriple(b.refCsv, row.triple)) b.duplicateCount += 1;
      else b.sourceConflictReasons.push('Conflicting CSV payload for ' + key);
    }

    for (const ev of adapter.parseEvents(eventsJsonl)) {
      const key = ev.balance_transaction_id ?? 'invalid_event_line_' + String(ev.line);
      const b = getBucket(buckets, key);
      if (!ev.ok) {
        b.adapterInvalidReasons.push(ev.error);
        continue;
      }
      if (!b.adapterEvent) b.adapterEvent = { currency: ev.currency, gross: ev.gross_minor, fee: ev.fee_minor, net: ev.net_minor };
    }

    for (const row of adapter.parseCsv(settlementCsv)) {
      const key = row.balance_transaction_id ?? 'invalid_csv_line_' + String(row.line);
      const b = getBucket(buckets, key);
      if (!row.ok) {
        b.adapterInvalidReasons.push(row.error);
        continue;
      }
      if (!b.adapterCsv) b.adapterCsv = { currency: row.currency, gross: row.gross_minor, fee: row.fee_minor, net: row.net_minor };
    }
  }

  function isRepeatableDefect(key: string, b: MutableBucket): boolean {
    let reEvt: RefTriple | undefined;
    let reCsv: RefTriple | undefined;
    let reErr = false;
    for (const batch of batches) {
      for (const ev of adapter.parseEvents(batch.eventsJsonl)) {
        if (ev.balance_transaction_id !== key) continue;
        if (!ev.ok) reErr = true;
        else if (!reEvt) reEvt = { currency: ev.currency, gross: ev.gross_minor, fee: ev.fee_minor, net: ev.net_minor };
      }
      for (const row of adapter.parseCsv(batch.settlementCsv)) {
        if (row.balance_transaction_id !== key) continue;
        if (!row.ok) reErr = true;
        else if (!reCsv) reCsv = { currency: row.currency, gross: row.gross_minor, fee: row.fee_minor, net: row.net_minor };
      }
    }
    if (b.adapterInvalidReasons.length > 0) return reErr;
    const csvMatches = b.adapterCsv && reCsv ? sameTriple(b.adapterCsv, reCsv) : b.adapterCsv === reCsv;
    const evtMatches = b.adapterEvent && reEvt ? sameTriple(b.adapterEvent, reEvt) : b.adapterEvent === reEvt;
    return csvMatches && evtMatches;
  }

  function snapshot(finalized: boolean): ReplayReport {
    const counts = emptyCounts();
    const totals: Record<Currency, { count: number; gross: bigint; fee: bigint; net: bigint }> = {
      USD: { count: 0, gross: 0n, fee: 0n, net: 0n },
      JPY: { count: 0, gross: 0n, fee: 0n, net: 0n },
    };
    const findings: EvidenceRecord[] = [];
    const keys = [...buckets.keys()].toSorted((a, b) => a.localeCompare(b, 'en'));

    for (const key of keys) {
      const b = buckets.get(key)!;
      const snap: BucketSnapshot = {
        balanceTransactionId: key,
        adapterEvent: b.adapterEvent,
        adapterCsv: b.adapterCsv,
        refEvent: b.refEvent,
        refCsv: b.refCsv,
        refInvalidReasons: b.refInvalidReasons,
        adapterInvalidReasons: b.adapterInvalidReasons,
        sourceConflictReasons: b.sourceConflictReasons,
        duplicateCount: b.duplicateCount,
        sourceRefs: {
          event_ids: [...b.eventIds].toSorted((a, x) => a.localeCompare(x, 'en')),
          batch_ids: [...b.batchIds].toSorted((a, x) => a.localeCompare(x, 'en')),
          event_lines: b.eventLines,
          csv_lines: b.csvLines,
        },
      };
      const needsRepeat = Boolean(b.refEvent && b.refCsv && sameTriple(b.refEvent, b.refCsv) && (!b.adapterEvent || !b.adapterCsv || !sameTriple(b.adapterCsv, b.refCsv) || !sameTriple(b.adapterEvent, b.refEvent) || b.adapterInvalidReasons.length > 0));
      const { record, countMatchedTriple } = classifyBucket(snap, finalized, needsRepeat ? isRepeatableDefect(key, b) : false);
      counts[record.verdict] += 1;
      findings.push(record);
      if (countMatchedTriple) {
        const cur = totals[countMatchedTriple.currency];
        cur.count += 1;
        cur.gross += countMatchedTriple.gross;
        cur.fee += countMatchedTriple.fee;
        cur.net += countMatchedTriple.net;
      }
    }

    const runId = 'rpl_' + createHash('sha256').update(adapter.name + ':' + String(finalized) + ':' + findings.map((f) => f.evidence_id).join(',')).digest('hex').slice(0, 12);
    return {
      schemaVersion: REPLAY_SCHEMA_VERSION,
      runId,
      adapterName: adapter.name,
      finalized,
      deltaConvention: DELTA_CONVENTION,
      counts,
      parserDefectCandidates: counts.parser_defect_candidate,
      totalsByCurrency: {
        USD: { matched_count: totals.USD.count, gross_minor: totals.USD.gross.toString(), fee_minor: totals.USD.fee.toString(), net_minor: totals.USD.net.toString() },
        JPY: { matched_count: totals.JPY.count, gross_minor: totals.JPY.gross.toString(), fee_minor: totals.JPY.fee.toString(), net_minor: totals.JPY.net.toString() },
      },
      findings,
    };
  }

  return { ingestBatch, snapshot, finalize: () => snapshot(true) };
}

export function replayBatches(
  inputs: readonly ReplayBatchInput[],
  options?: { adapter?: SettlementAdapter; finalize?: boolean },
): ReplayReport {
  const engine = createReplayEngine(options?.adapter);
  for (const batch of inputs) engine.ingestBatch(batch);
  return engine.snapshot(options?.finalize ?? true);
}
