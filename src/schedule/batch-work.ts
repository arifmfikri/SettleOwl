import { generateReconciliationCorpus } from '../fixtures/generator.js';
import { replayBatches, type ReplayBatchInput } from '../reconcile/evaluator.js';
import { type ReplayReport } from '../reconcile/types.js';
import { type ScheduledBatchSpec } from './plan.js';

export interface BatchWorkSummary {
  readonly batchId: string;
  readonly focus: ScheduledBatchSpec['focus'];
  readonly totalInputs: number;
  readonly validPairs: number;
  readonly duplicates: number;
  readonly pending: number;
  readonly conflicts: number;
  readonly invalidInputs: number;
  readonly parserDefectCandidates: number;
  readonly usdCount: number;
  readonly usdNetMinor: string;
  readonly jpyCount: number;
  readonly jpyNetMinor: string;
  readonly topEvidence: readonly { readonly case_id: string; readonly evidence_id: string; readonly verdict: string; readonly reason: string }[];
  readonly replay: ReplayReport;
}

const CSV_HEADER = 'batch_id,balance_transaction_id,currency,gross,fee,net';

export function buildScheduledBatchInput(spec: ScheduledBatchSpec): ReplayBatchInput {
  const corpus = generateReconciliationCorpus({
    seed: spec.seed,
    batchCount: 1,
    includeReference: spec.focus === 'precision' || spec.focus === 'bounds',
  });
  if (spec.focus === 'delayed_pair') {
    const delayedCsv = spec.batchId + ',btx_delayed_cross_001,USD,"25.50","0.50","25.00"';
    return { eventsJsonl: corpus.eventsJsonl, settlementCsv: corpus.settlementCsv.trimEnd() + '\n' + delayedCsv + '\n' };
  }
  if (spec.focus === 'pending_recheck') {
    const delayedEvent = JSON.stringify({
      event_id: 'ev_delayed_cross_001',
      balance_transaction_id: 'btx_delayed_cross_001',
      currency: 'USD',
      gross_minor: '2550',
      fee_minor: '50',
      net_minor: '2500',
      occurred_at: '2026-12-22T01:00:00Z',
    });
    return { eventsJsonl: corpus.eventsJsonl.trimEnd() + '\n' + delayedEvent + '\n', settlementCsv: corpus.settlementCsv };
  }
  if (spec.focus === 'csv_format') {
    const crlfCsv = corpus.settlementCsv.replace(/\r?\n/g, '\r\n');
    return { eventsJsonl: corpus.eventsJsonl, settlementCsv: crlfCsv };
  }
  if (spec.focus === 'property_regression') {
    const bigEv = JSON.stringify({
      event_id: 'ev_big_' + spec.batchId,
      balance_transaction_id: 'btx_big_' + spec.batchId,
      currency: 'JPY',
      gross_minor: '9007199254740995',
      fee_minor: '5',
      net_minor: '9007199254740990',
      occurred_at: '2026-12-22T02:00:00Z',
    });
    const bigCsv = CSV_HEADER + '\n' + spec.batchId + ',btx_big_' + spec.batchId + ',JPY,9007199254740995,5,9007199254740990\n';
    return { eventsJsonl: corpus.eventsJsonl.trimEnd() + '\n' + bigEv + '\n', settlementCsv: corpus.settlementCsv.trimEnd() + '\n' + bigCsv.split('\n')[1] + '\n' };
  }
  return { eventsJsonl: corpus.eventsJsonl, settlementCsv: corpus.settlementCsv };
}

export function executeScheduledBatchWork(
  spec: ScheduledBatchSpec,
  priorDelayedBatch?: ReplayBatchInput,
): { input: ReplayBatchInput; summary: BatchWorkSummary } {
  const input = buildScheduledBatchInput(spec);
  const batches = priorDelayedBatch && spec.focus === 'pending_recheck' ? [priorDelayedBatch, input] : [input];
  const finalize = spec.focus !== 'delayed_pair';
  const replay = replayBatches(batches, { finalize });
  const evLines = (input.eventsJsonl ?? '').split(/\r?\n/).filter((l) => l.trim().length > 0).length;
  const csvLines = Math.max(0, (input.settlementCsv ?? '').split(/\r?\n/).filter((l) => l.trim().length > 0).length - 1);
  const topEvidence = replay.findings
    .filter((f) => f.verdict !== 'match')
    .slice(0, 2)
    .map((f) => ({ case_id: f.balance_transaction_id, evidence_id: f.evidence_id, verdict: f.verdict, reason: f.reason }));

  return {
    input,
    summary: {
      batchId: spec.batchId,
      focus: spec.focus,
      totalInputs: evLines + csvLines,
      validPairs: replay.counts.match,
      duplicates: replay.counts.duplicate,
      pending: replay.counts.pending,
      conflicts: replay.counts.source_conflict + replay.counts.currency_mismatch,
      invalidInputs: replay.counts.invalid_input + replay.counts.missing,
      parserDefectCandidates: replay.parserDefectCandidates,
      usdCount: replay.totalsByCurrency.USD.matched_count,
      usdNetMinor: replay.totalsByCurrency.USD.net_minor,
      jpyCount: replay.totalsByCurrency.JPY.matched_count,
      jpyNetMinor: replay.totalsByCurrency.JPY.net_minor,
      topEvidence,
      replay,
    },
  };
}
