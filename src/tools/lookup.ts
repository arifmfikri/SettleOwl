import { tool } from '@future-agi/omega-core';
import rows from '../../fixtures/transactions.json' with { type: 'json' };
import { Args, TransactionSchema, type Transaction } from '../validation/transaction.js';

export function lookupTransaction(input: unknown): Transaction {
  const parsed = Args.parse(input);
  const row = rows.find((r) => r.id === parsed.id);
  if (!row) {
    throw new Error('Unknown transaction ID');
  }
  return TransactionSchema.parse(row);
}

export function makeLookup(requestedId: string, onLookup: (row: Transaction) => void) {
  return tool({
    name: 'transaction_lookup',
    description: 'Look up a transaction by ID',
    schema: Args,
    execute: async (input: { id: string }) => {
      const row = await lookupTransaction(input);
      if (row.id !== requestedId) {
        throw new Error('ID mismatch');
      }
      onLookup(row);
      return row;
    },
  });
}
