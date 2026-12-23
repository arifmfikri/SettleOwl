import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ExpectedManifestSchema } from '../src/contracts/reconciliation.js';
import { generateReconciliationCorpus } from '../src/fixtures/generator.js';
import { runFixturesCli, writeLocalCorpus } from '../src/cli/fixtures.js';

describe('reconciliation seeded generator, static fixtures, and CLI', () => {
  it('produces identical output for same seed and varied output for different seeds', () => {
    const a1 = generateReconciliationCorpus({ seed: 'alpha-seed', batchCount: 2 });
    const a2 = generateReconciliationCorpus({ seed: 'alpha-seed', batchCount: 2 });
    const b1 = generateReconciliationCorpus({ seed: 'beta-seed', batchCount: 2 });
    expect(a1).toEqual(a2);
    expect(a1.eventsJsonl).not.toBe(b1.eventsJsonl);
    expect(a1.settlementCsv).not.toBe(b1.settlementCsv);
    expect(a1.expected).not.toEqual(b1.expected);
    expect(generateReconciliationCorpus({ seed: 'alpha-seed', batchCount: 1, includeReference: false }).summary.expectedCases).toBe(11);
    expect(() => generateReconciliationCorpus({ seed: 'alpha-seed', batchCount: 0 })).toThrow();
  });

  it('keeps agent inputs free of labels and private paths, and includes all anomaly types', () => {
    const corpus = generateReconciliationCorpus({ seed: 'settleowl-p04-small', batchCount: 1 });
    const manifest = ExpectedManifestSchema.parse(corpus.expected);
    const outcomes = new Set(manifest.cases.map((c) => c.expected_outcome));
    for (const needed of ['match', 'duplicate_event', 'conflicting_event', 'missing_in_csv', 'missing_in_events', 'late_arrival', 'currency_mismatch', 'invalid_usd_precision', 'invalid_jpy_fraction', 'net_mismatch_one_cent'] as const) {
      expect(outcomes.has(needed)).toBe(true);
    }
    const agentInput = corpus.eventsJsonl + '\n' + corpus.settlementCsv;
    for (const leak of ['expected_outcome', 'category', 'reason', 'duplicate_event', 'conflicting_event', 'late_arrival', 'currency_mismatch', 'invalid_usd', 'invalid_jpy', 'net_mismatch', '/home/', '.local/']) {
      expect(agentInput).not.toContain(leak);
    }
    expect(corpus.settlementCsv).toContain('10.005');
    expect(corpus.settlementCsv).toContain('1500.5');
    expect(corpus.settlementCsv).toContain('9007199254740993.05');
  });

  it('keeps P02 transactions.json intact and matches small fixtures in fixtures/reconciliation/', () => {
    const p02 = JSON.parse(readFileSync('fixtures/transactions.json', 'utf8'));
    expect(p02).toHaveLength(3);
    expect(p02[0].id).toBe('PAY-001');
    const expected = generateReconciliationCorpus({ seed: 'settleowl-p04-small', batchCount: 1 });
    expect(readFileSync('fixtures/reconciliation/events.jsonl', 'utf8')).toBe(expected.eventsJsonl);
    expect(readFileSync('fixtures/reconciliation/settlement.csv', 'utf8')).toBe(expected.settlementCsv);
    expect(JSON.parse(readFileSync('fixtures/reconciliation/expected.json', 'utf8'))).toEqual(expected.expected);
    const genSrc = readFileSync('src/fixtures/generator.ts', 'utf8') + readFileSync('src/fixtures/anomalies.ts', 'utf8') + readFileSync('src/fixtures/reference.ts', 'utf8');
    expect(genSrc).not.toContain('majorToMinorBigInt');
    expect(genSrc).not.toContain('SettlementCsvRowSchema');
  });

  it('writes local corpus safely under .local/fixtures without overwriting existing evidence', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'settleowl-p04-'));
    try {
      const r1 = runFixturesCli(['--seed', 'cli-seed-1', '--batches', '2', '--out', 'run-a'], sandbox);
      expect(r1.relativeDir).toBe('.local/fixtures/run-a');
      expect(existsSync(join(sandbox, '.local/fixtures/run-a/events.jsonl'))).toBe(true);
      expect(existsSync(join(sandbox, '.local/fixtures/run-a/settlement.csv'))).toBe(true);
      expect(existsSync(join(sandbox, '.local/fixtures/run-a/expected.json'))).toBe(true);
      expect(() => writeLocalCorpus({ rootDir: sandbox, seed: 'cli-seed-1', outName: 'run-a' })).toThrow();
      const r2 = runFixturesCli(['--seed', 'cli-seed-1', '--batches', '2', '--out', 'run-a', '--overwrite'], sandbox);
      expect(r2.summary.seed).toBe('cli-seed-1');
      expect(() => runFixturesCli(['--batches', '0'], sandbox)).toThrow();
      expect(() => runFixturesCli(['--out', '../escape'], sandbox)).toThrow();
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
