import { type Currency } from '../contracts/reconciliation.js';

export const REPLAY_SCHEMA_VERSION = 1 as const;
export const DELTA_CONVENTION = 'actual_minus_reference' as const;

export const VERDICTS = [
  'match',
  'duplicate',
  'pending',
  'missing',
  'invalid_input',
  'source_conflict',
  'currency_mismatch',
  'parser_defect_candidate',
] as const;

export type Verdict = (typeof VERDICTS)[number];
export type DiagnosisKind = 'none' | 'data_issue' | 'code_defect_candidate';

export interface ColumnDeltas {
  readonly gross_minor: string | null;
  readonly fee_minor: string | null;
  readonly net_minor: string | null;
}

export interface SourceRefs {
  readonly event_ids: readonly string[];
  readonly batch_ids: readonly string[];
  readonly event_lines: readonly number[];
  readonly csv_lines: readonly number[];
}

export interface EvidenceRecord {
  readonly evidence_id: string;
  readonly balance_transaction_id: string;
  readonly verdict: Verdict;
  readonly diagnosis_kind: DiagnosisKind;
  readonly patch_allowed: boolean;
  readonly currency: Currency | null;
  readonly deltas: ColumnDeltas;
  readonly reason: string;
  readonly source_refs: SourceRefs;
}

export interface CurrencyTotals {
  readonly matched_count: number;
  readonly gross_minor: string;
  readonly fee_minor: string;
  readonly net_minor: string;
}

export type VerdictCounts = Record<Verdict, number>;

export interface ReplayReport {
  readonly schemaVersion: typeof REPLAY_SCHEMA_VERSION;
  readonly runId: string;
  readonly adapterName: string;
  readonly finalized: boolean;
  readonly deltaConvention: typeof DELTA_CONVENTION;
  readonly counts: VerdictCounts;
  readonly parserDefectCandidates: number;
  readonly totalsByCurrency: Record<Currency, CurrencyTotals>;
  readonly findings: readonly EvidenceRecord[];
}
