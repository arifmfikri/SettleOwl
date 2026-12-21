import { it, expect } from 'vitest'
import { validateAnswer, TransactionSchema, type Transaction } from '../src/validation/transaction.js'

const valid: Transaction = { id: 'PAY-001', currency: 'USD', amountMinor: '1005', status: 'settled' }

it('valid transaction passes', () => {
  expect(validateAnswer(JSON.stringify(valid), valid)).toEqual(valid)
})

it('rejects non-string, malformed JSON and missing fields', () => {
  expect(() => validateAnswer(valid, valid)).toThrow()
  expect(() => validateAnswer('', valid)).toThrow()
  expect(() => validateAnswer('{}', valid)).toThrow()
})

it.each([
  { currency: 'EUR' },
  { currency: 'JPY' },
  { id: 'PAY-002' },
  { amountMinor: 7 },
  { amountMinor: '7' },
  { amountMinor: '1.2' },
  { amountMinor: '-5' },
  { status: 'held' },
  { extra: true },
])('rejects invalid or mismatched transaction %o', (patch) => {
  expect(() => validateAnswer(JSON.stringify({ ...valid, ...patch }), valid)).toThrow()
})

it('TransactionSchema.parse retains large integer string', () => {
  const schema = TransactionSchema.parse({ "id": "PAY-999", "currency": "USD", "amountMinor": "9007199254740993", "status": "settled" })
  expect(schema.amountMinor).toBe('9007199254740993')
})
