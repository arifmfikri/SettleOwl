import { describe, expect, it } from 'vitest';
import {
  ExpectedManifestSchema,
  MAX_ID_LENGTH,
  RECONCILIATION_SCHEMA_VERSION,
  SettlementCsvRowSchema,
  SettlementEventSchema,
  majorToMinorBigInt,
} from '../src/contracts/reconciliation.js';
import {
  MANUAL_REFERENCE_CASES,
  formatCsvField,
  formatCsvRow,
  formatMinorToMajor,
} from '../src/fixtures/reference.js';

describe('reconciliation contract and BigInt money conversion', () => {
  it('converts manual USD and JPY major units to exact BigInt minor units', () => {
    expect(RECONCILIATION_SCHEMA_VERSION).toBe(1);
    expect(majorToMinorBigInt('10.05', 'USD')).toBe(1005n);
    expect(majorToMinorBigInt('0.30', 'USD')).toBe(30n);
    expect(majorToMinorBigInt('9.75', 'USD')).toBe(975n);
    expect(majorToMinorBigInt('1500', 'JPY')).toBe(1500n);
    expect(majorToMinorBigInt('50', 'JPY')).toBe(50n);
    expect(majorToMinorBigInt('1450', 'JPY')).toBe(1450n);
    expect(majorToMinorBigInt('10.5', 'USD')).toBe(1050n);
    expect(majorToMinorBigInt('10.50', 'USD')).toBe(1050n);
    expect(majorToMinorBigInt('10', 'USD')).toBe(1000n);
    expect(majorToMinorBigInt('0.01', 'USD')).toBe(1n);
    expect(majorToMinorBigInt('0.00', 'USD')).toBe(0n);
    expect(majorToMinorBigInt('0', 'USD')).toBe(0n);
    expect(majorToMinorBigInt('9007199254740993.05', 'USD')).toBe(900719925474099305n);
  });

  it('rejects invalid precision, separators, negatives, and unbounded lengths', () => {
    for (const [val, cur] of [['10.005', 'USD'], ['1500.5', 'JPY'], ['1,000.00', 'USD'], ['-1.00', 'USD'], ['1'.repeat(25), 'JPY']] as const) {
      expect(() => majorToMinorBigInt(val, cur)).toThrow();
    }
  });

  it('validates event and CSV schemas including fee and net invariants', () => {
    const evt = { event_id: 'evt_ref_001', balance_transaction_id: 'btx_ref_001', currency: 'USD' as const, gross_minor: '1005', fee_minor: '30', net_minor: '975', occurred_at: '2026-12-20T00:01:00.000Z' };
    expect(SettlementEventSchema.parse(evt)).toEqual(evt);
    expect(() => SettlementEventSchema.parse({ ...evt, fee_minor: '1006', net_minor: '0' })).toThrow();
    expect(() => SettlementEventSchema.parse({ ...evt, net_minor: '974' })).toThrow();
    expect(() => SettlementEventSchema.parse({ ...evt, event_id: 'a'.repeat(MAX_ID_LENGTH + 1) })).toThrow();
    expect(SettlementCsvRowSchema.parse({ batch_id: 'b1', balance_transaction_id: 'x1', currency: 'USD', gross: '10.5', fee: '0', net: '10.50' }).currency).toBe('USD');
    expect(SettlementCsvRowSchema.parse({ batch_id: 'b1', balance_transaction_id: 'x2', currency: 'JPY', gross: '1500', fee: '50', net: '1450' }).currency).toBe('JPY');
    expect(() => SettlementCsvRowSchema.parse({ batch_id: 'b', balance_transaction_id: 'x', currency: 'USD', gross: '10.005', fee: '0.00', net: '10.005' })).toThrow();
    expect(() => SettlementCsvRowSchema.parse({ batch_id: 'b', balance_transaction_id: 'x', currency: 'JPY', gross: '1500.5', fee: '50', net: '1450.5' })).toThrow();
    expect(() => SettlementCsvRowSchema.parse({ batch_id: 'b', balance_transaction_id: 'x', currency: 'USD', gross: '10.00', fee: '11.00', net: '0.00' })).toThrow();
    expect(() => SettlementCsvRowSchema.parse({ batch_id: 'b', balance_transaction_id: 'x', currency: 'USD', gross: '10.05', fee: '0.30', net: '9.74' })).toThrow();
  });

  it('formats minor units, CSV quoting, and verifies independent reference table', () => {
    const q = String.fromCharCode(34);
    expect(formatMinorToMajor(1050n, 'USD', 2)).toBe('10.50');
    expect(formatMinorToMajor(1050n, 'USD', 1)).toBe('10.5');
    expect(formatMinorToMajor(1000n, 'USD', 0)).toBe('10');
    expect(formatMinorToMajor(1500n, 'JPY')).toBe('1500');
    expect(() => formatMinorToMajor(-1n, 'USD')).toThrow();
    expect(formatCsvField('plain')).toBe('plain');
    expect(formatCsvField('a,b')).toBe(q + 'a,b' + q);
    expect(formatCsvField('a' + q + 'b')).toBe(q + 'a' + q + q + 'b' + q);
    expect(formatCsvRow(['batch_ref_01', 'btx_ref_006'], true)).toBe(q + 'batch_ref_01' + q + ',' + q + 'btx_ref_006' + q);
    for (const c of MANUAL_REFERENCE_CASES) {
      expect(c.grossMinor - c.feeMinor).toBe(c.netMinor);
      expect(majorToMinorBigInt(c.csvGross, c.currency)).toBe(c.grossMinor);
      expect(majorToMinorBigInt(c.csvFee, c.currency)).toBe(c.feeMinor);
      expect(majorToMinorBigInt(c.csvNet, c.currency)).toBe(c.netMinor);
    }
    expect(ExpectedManifestSchema.parse({ schemaVersion: 1, seed: 's1', batchCount: 1, cases: [{ case_id: 'c1', balance_transaction_id: 'btx_ref_001', currency: 'USD', expected_gross_minor: '1005', expected_fee_minor: '30', expected_net_minor: '975', expected_outcome: 'match', category: 'clean', reason: 'ok' }] }).schemaVersion).toBe(1);
  });
});
