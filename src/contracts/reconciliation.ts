import { z } from 'zod';

export const RECONCILIATION_SCHEMA_VERSION = 1 as const;
export const MAX_ID_LENGTH = 64;
export const MAX_MINOR_DIGITS = 24;
export const MAX_MAJOR_LENGTH = 28;
export const MAX_REASON_LENGTH = 200;
export const CURRENCY_DECIMALS = { USD: 2, JPY: 0 } as const;
export const CSV_HEADERS = ['batch_id', 'balance_transaction_id', 'currency', 'gross', 'fee', 'net'] as const;

export const CurrencySchema = z.enum(['USD', 'JPY']);
export type Currency = z.infer<typeof CurrencySchema>;

export const BoundedIdSchema = z.string().min(1).max(MAX_ID_LENGTH).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
export const MinorAmountSchema = z.string().min(1).max(MAX_MINOR_DIGITS).regex(/^(?:0|[1-9][0-9]*)$/);
export const UsdMajorAmountSchema = z.string().min(1).max(MAX_MAJOR_LENGTH).regex(/^(?:0|[1-9][0-9]{0,21})(?:\.[0-9]{1,2})?$/);
export const JpyMajorAmountSchema = z.string().min(1).max(MAX_MAJOR_LENGTH).regex(/^(?:0|[1-9][0-9]{0,23})$/);

export function majorToMinorBigInt(major: string, currency: Currency): bigint {
  if (currency === 'JPY') {
    if (!JpyMajorAmountSchema.safeParse(major).success) {
      throw new Error('Invalid JPY major amount');
    }
    return BigInt(major);
  }
  if (!UsdMajorAmountSchema.safeParse(major).success) {
    throw new Error('Invalid USD major amount');
  }
  const [whole, frac = ''] = major.split('.');
  return BigInt(whole + frac.padEnd(2, '0'));
}

export const RawSettlementEventSchema = z.strictObject({
  event_id: BoundedIdSchema,
  balance_transaction_id: BoundedIdSchema,
  currency: CurrencySchema,
  gross_minor: MinorAmountSchema,
  fee_minor: MinorAmountSchema,
  net_minor: MinorAmountSchema,
  occurred_at: z.iso.datetime(),
});

export const SettlementEventSchema = RawSettlementEventSchema.superRefine((v, ctx) => {
  const g = BigInt(v.gross_minor);
  const f = BigInt(v.fee_minor);
  const n = BigInt(v.net_minor);
  if (f > g) {
    ctx.addIssue({ code: 'custom', path: ['fee_minor'], message: 'fee_minor exceeds gross_minor' });
  }
  if (g - f !== n) {
    ctx.addIssue({ code: 'custom', path: ['net_minor'], message: 'net_minor must equal gross_minor minus fee_minor' });
  }
});

export const SettlementCsvRowSchema = z.strictObject({
  batch_id: BoundedIdSchema,
  balance_transaction_id: BoundedIdSchema,
  currency: CurrencySchema,
  gross: z.string().min(1).max(MAX_MAJOR_LENGTH),
  fee: z.string().min(1).max(MAX_MAJOR_LENGTH),
  net: z.string().min(1).max(MAX_MAJOR_LENGTH),
}).superRefine((v, ctx) => {
  const schema = v.currency === 'USD' ? UsdMajorAmountSchema : JpyMajorAmountSchema;
  let valid = true;
  for (const field of ['gross', 'fee', 'net'] as const) {
    if (!schema.safeParse(v[field]).success) {
      ctx.addIssue({ code: 'custom', path: [field], message: 'Invalid major amount format' });
      valid = false;
    }
  }
  if (!valid) return;
  const g = majorToMinorBigInt(v.gross, v.currency);
  const f = majorToMinorBigInt(v.fee, v.currency);
  const n = majorToMinorBigInt(v.net, v.currency);
  if (f > g) {
    ctx.addIssue({ code: 'custom', path: ['fee'], message: 'fee exceeds gross' });
  }
  if (g - f !== n) {
    ctx.addIssue({ code: 'custom', path: ['net'], message: 'net must equal gross minus fee' });
  }
});

export const ExpectedOutcomeSchema = z.enum([
  'match',
  'duplicate_event',
  'conflicting_event',
  'missing_in_csv',
  'missing_in_events',
  'late_arrival',
  'currency_mismatch',
  'invalid_usd_precision',
  'invalid_jpy_fraction',
  'net_mismatch_one_cent',
]);

export const ExpectedCategorySchema = z.enum(['clean', 'data_conflict', 'format_error', 'math_error']);

export const ExpectedCaseSchema = z.strictObject({
  case_id: BoundedIdSchema,
  balance_transaction_id: BoundedIdSchema,
  currency: CurrencySchema,
  expected_gross_minor: MinorAmountSchema.nullable(),
  expected_fee_minor: MinorAmountSchema.nullable(),
  expected_net_minor: MinorAmountSchema.nullable(),
  expected_outcome: ExpectedOutcomeSchema,
  category: ExpectedCategorySchema,
  reason: z.string().min(1).max(MAX_REASON_LENGTH),
});

export const ExpectedManifestSchema = z.strictObject({
  schemaVersion: z.literal(RECONCILIATION_SCHEMA_VERSION),
  seed: BoundedIdSchema,
  batchCount: z.number().int().min(1).max(50),
  cases: z.array(ExpectedCaseSchema).min(1),
});

export type SettlementEvent = z.infer<typeof SettlementEventSchema>;
export type RawSettlementEvent = z.infer<typeof RawSettlementEventSchema>;
export type SettlementCsvRow = z.infer<typeof SettlementCsvRowSchema>;
export type ExpectedOutcome = z.infer<typeof ExpectedOutcomeSchema>;
export type ExpectedCategory = z.infer<typeof ExpectedCategorySchema>;
export type ExpectedCase = z.infer<typeof ExpectedCaseSchema>;
export type ExpectedManifest = z.infer<typeof ExpectedManifestSchema>;
