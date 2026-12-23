import { createHash } from 'node:crypto';
import { type Currency } from '../contracts/reconciliation.js';
import { type RefTriple } from './comparator.js';
import { type ColumnDeltas, type EvidenceRecord, type SourceRefs, type Verdict } from './types.js';

export interface BucketSnapshot {
  readonly balanceTransactionId: string;
  readonly adapterEvent?: RefTriple;
  readonly adapterCsv?: RefTriple;
  readonly refEvent?: RefTriple;
  readonly refCsv?: RefTriple;
  readonly refInvalidReasons: readonly string[];
  readonly adapterInvalidReasons: readonly string[];
  readonly sourceConflictReasons: readonly string[];
  readonly duplicateCount: number;
  readonly sourceRefs: SourceRefs;
}

const ZERO_DELTAS: ColumnDeltas = { gross_minor: '0', fee_minor: '0', net_minor: '0' };
const NULL_DELTAS: ColumnDeltas = { gross_minor: null, fee_minor: null, net_minor: null };

export function makeEvidenceId(btxId: string, verdict: Verdict, deltas: ColumnDeltas): string {
  const payload = [btxId, verdict, deltas.gross_minor ?? 'null', deltas.fee_minor ?? 'null', deltas.net_minor ?? 'null'].join('|');
  return 'evi_' + createHash('sha256').update(payload).digest('hex').slice(0, 12);
}

function tripleDeltas(actual: RefTriple, reference: RefTriple): ColumnDeltas {
  return {
    gross_minor: (actual.gross - reference.gross).toString(),
    fee_minor: (actual.fee - reference.fee).toString(),
    net_minor: (actual.net - reference.net).toString(),
  };
}

function sameTriple(a: RefTriple, b: RefTriple): boolean {
  return a.currency === b.currency && a.gross === b.gross && a.fee === b.fee && a.net === b.net;
}

function makeRecord(
  btxId: string,
  verdict: Verdict,
  diagnosisKind: EvidenceRecord['diagnosis_kind'],
  patchAllowed: boolean,
  currency: Currency | null,
  deltas: ColumnDeltas,
  reason: string,
  sourceRefs: SourceRefs,
): EvidenceRecord {
  return {
    evidence_id: makeEvidenceId(btxId, verdict, deltas),
    balance_transaction_id: btxId,
    verdict,
    diagnosis_kind: diagnosisKind,
    patch_allowed: patchAllowed,
    currency,
    deltas,
    reason,
    source_refs: sourceRefs,
  };
}

export function classifyBucket(bucket: BucketSnapshot, finalized: boolean, defectRepeatable: boolean): { record: EvidenceRecord; countMatchedTriple?: RefTriple } {
  const { balanceTransactionId: id, refEvent, refCsv, adapterEvent, adapterCsv, sourceRefs } = bucket;

  if (bucket.refInvalidReasons.length > 0) {
    return { record: makeRecord(id, 'invalid_input', 'data_issue', false, refEvent?.currency ?? refCsv?.currency ?? null, NULL_DELTAS, bucket.refInvalidReasons[0], sourceRefs) };
  }
  if (bucket.sourceConflictReasons.length > 0) {
    return { record: makeRecord(id, 'source_conflict', 'data_issue', false, refEvent?.currency ?? refCsv?.currency ?? null, NULL_DELTAS, bucket.sourceConflictReasons[0], sourceRefs) };
  }
  if (!refEvent || !refCsv) {
    const verdict: Verdict = finalized ? 'missing' : 'pending';
    const side = refEvent ? 'settlement.csv' : 'events.jsonl';
    const reason = finalized ? 'Missing counterpart in ' + side + ' at end of data' : 'Awaiting counterpart in ' + side;
    return { record: makeRecord(id, verdict, finalized ? 'data_issue' : 'none', false, refEvent?.currency ?? refCsv?.currency ?? null, NULL_DELTAS, reason, sourceRefs) };
  }
  if (refEvent.currency !== refCsv.currency) {
    return { record: makeRecord(id, 'currency_mismatch', 'data_issue', false, refEvent.currency, NULL_DELTAS, 'Currency mismatch: event=' + refEvent.currency + ', csv=' + refCsv.currency, sourceRefs) };
  }

  const eventExpectedNet = refEvent.gross - refEvent.fee;
  const csvExpectedNet = refCsv.gross - refCsv.fee;
  if (refEvent.net !== eventExpectedNet || refCsv.net !== csvExpectedNet) {
    const netDelta = (refCsv.net - csvExpectedNet).toString();
    const deltas: ColumnDeltas = { gross_minor: (refCsv.gross - refEvent.gross).toString(), fee_minor: (refCsv.fee - refEvent.fee).toString(), net_minor: netDelta };
    return { record: makeRecord(id, 'source_conflict', 'data_issue', false, refEvent.currency, deltas, 'Source data violates gross - fee = net; adapter patch blocked', sourceRefs) };
  }
  if (!sameTriple(refEvent, refCsv)) {
    const deltas = tripleDeltas(refCsv, refEvent);
    return { record: makeRecord(id, 'source_conflict', 'data_issue', false, refEvent.currency, deltas, 'Event and CSV source amounts disagree according to independent comparator', sourceRefs) };
  }

  if (bucket.adapterInvalidReasons.length > 0 || !adapterEvent || !adapterCsv) {
    const verdict: Verdict = defectRepeatable ? 'parser_defect_candidate' : 'invalid_input';
    return { record: makeRecord(id, verdict, defectRepeatable ? 'code_defect_candidate' : 'data_issue', defectRepeatable, refCsv.currency, NULL_DELTAS, 'Adapter failed on valid matched input: ' + (bucket.adapterInvalidReasons[0] ?? 'missing parsed row'), sourceRefs) };
  }

  const csvDiff = !sameTriple(adapterCsv, refCsv);
  const evtDiff = !sameTriple(adapterEvent, refEvent);
  if (csvDiff || evtDiff) {
    const actual = csvDiff ? adapterCsv : adapterEvent;
    const reference = csvDiff ? refCsv : refEvent;
    const deltas = tripleDeltas(actual, reference);
    if (defectRepeatable) {
      return { record: makeRecord(id, 'parser_defect_candidate', 'code_defect_candidate', true, reference.currency, deltas, 'Reproducible adapter output mismatch against independent comparator', sourceRefs) };
    }
    return { record: makeRecord(id, 'source_conflict', 'data_issue', false, reference.currency, deltas, 'Unrepeatable adapter discrepancy', sourceRefs) };
  }

  if (bucket.duplicateCount > 0) {
    return { record: makeRecord(id, 'duplicate', 'none', false, refCsv.currency, ZERO_DELTAS, 'Duplicate identical delivery counted once', sourceRefs), countMatchedTriple: refCsv };
  }
  return { record: makeRecord(id, 'match', 'none', false, refCsv.currency, ZERO_DELTAS, 'Matched across events, CSV, and independent comparator', sourceRefs), countMatchedTriple: refCsv };
}
