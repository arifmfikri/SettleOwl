import { z } from 'zod';

export const Id = z.string().regex(/^PAY-[0-9]{3}$/);

export type Id = z.infer<typeof Id>;

export type Currency = 'USD' | 'JPY';

export type Status = 'settled' | 'held' | 'pending';

export const Args = z.strictObject({
  id: Id,
});

export type Args = z.infer<typeof Args>;

export const TransactionSchema = z.strictObject({
  id: Id,
  currency: z.enum(['USD', 'JPY']),
  amountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/),
  status: z.enum(['settled', 'held', 'pending']),
});

export type Transaction = z.infer<typeof TransactionSchema>;

export function validateAnswer(raw: unknown, expected: Transaction): Transaction {
  try {
    if (typeof raw !== 'string') {
      throw new Error('Invalid model response');
    }

    let row: Transaction;
    try {
      const parsed = JSON.parse(raw);
      row = TransactionSchema.parse(parsed);
    } catch (e) {
      throw new Error('Invalid model response');
    }

    if (row.id !== expected.id || row.currency !== expected.currency || row.amountMinor !== expected.amountMinor || row.status !== expected.status) {
      throw new Error('Model response mismatch');
    }

    return row;
  } catch (e) {
    throw new Error('Invalid model response');
  }
}
