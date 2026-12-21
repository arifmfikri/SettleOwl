import { describe, it, expect } from 'vitest';
import { lookupTransaction } from '../src/tools/lookup.js';

describe('lookupTransaction', () => {
  it('returns correct object for PAY-001 USD with amountMinor "1005" and status settled', () => {
    const result = lookupTransaction({ id: 'PAY-001' });
    expect(result).toEqual({
      id: 'PAY-001',
      currency: 'USD',
      amountMinor: '1005',
      status: 'settled'
    });
  });

  it('returns correct object for PAY-002 USD with amountMinor "7219" and status held', () => {
    const result = lookupTransaction({ id: 'PAY-002' });
    expect(result).toEqual({
      id: 'PAY-002',
      currency: 'USD',
      amountMinor: '7219',
      status: 'held'
    });
  });

  it('returns correct object for PAY-003 JPY with amountMinor "1500" and status pending', () => {
    const result = lookupTransaction({ id: 'PAY-003' });
    expect(result).toEqual({
      id: 'PAY-003',
      currency: 'JPY',
      amountMinor: '1500',
      status: 'pending'
    });
  });

  it('throws for unknown transaction PAY-999', () => {
    expect(() => lookupTransaction({ id: 'PAY-999' })).toThrow();
  });

  it('throws for malformed ID', () => {
    expect(() => lookupTransaction({ id: 'INVALID' })).toThrow();
  });

  it('throws when extra tool argument amountMinor is passed', () => {
    expect(() => lookupTransaction({ id: 'PAY-001', amountMinor: '1005' })).toThrow();
  });

  it('throws when missing id property', () => {
    expect(() => lookupTransaction({})).toThrow();
  });

  it('throws when id is a number', () => {
    expect(() => lookupTransaction({ id: 123 })).toThrow();
  });
});
