import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { BoundedIdSchema } from '../contracts/reconciliation.js';
import { generateReconciliationCorpus } from '../fixtures/generator.js';

export interface WriteCorpusOptions {
  readonly rootDir?: string;
  readonly seed?: string;
  readonly batchCount?: number;
  readonly outName?: string;
  readonly overwrite?: boolean;
}

export interface WriteCorpusResult {
  readonly relativeDir: string;
  readonly summary: ReturnType<typeof generateReconciliationCorpus>['summary'];
}

export function writeLocalCorpus(options: WriteCorpusOptions = {}): WriteCorpusResult {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const seed = BoundedIdSchema.parse(options.seed ?? 'settleowl-p04-v1');
  const batchCount = options.batchCount ?? 5;
  const outName = BoundedIdSchema.parse(options.outName ?? 'seed-' + seed);

  const localRoot = resolve(rootDir, '.local');
  const fixturesRoot = resolve(localRoot, 'fixtures');
  const targetDir = resolve(fixturesRoot, outName);

  if (!targetDir.startsWith(fixturesRoot + sep)) {
    throw new Error('Target directory must stay inside .local/fixtures');
  }
  if (existsSync(targetDir) && !options.overwrite) {
    throw new Error('Target directory already exists; pass --out with a new name or --overwrite');
  }

  const corpus = generateReconciliationCorpus({ seed, batchCount, includeReference: true });
  mkdirSync(localRoot, { recursive: true, mode: 0o700 });
  mkdirSync(fixturesRoot, { recursive: true, mode: 0o700 });
  mkdirSync(targetDir, { recursive: true, mode: 0o700 });

  writeFileSync(join(targetDir, 'events.jsonl'), corpus.eventsJsonl, { encoding: 'utf8', mode: 0o600 });
  writeFileSync(join(targetDir, 'settlement.csv'), corpus.settlementCsv, { encoding: 'utf8', mode: 0o600 });
  writeFileSync(join(targetDir, 'expected.json'), JSON.stringify(corpus.expected, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });

  return {
    relativeDir: '.local/fixtures/' + outName,
    summary: corpus.summary,
  };
}

export function runFixturesCli(argv: readonly string[], rootDir = process.cwd()): WriteCorpusResult {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      seed: { type: 'string' },
      batches: { type: 'string' },
      out: { type: 'string' },
      overwrite: { type: 'boolean', default: false },
    },
    strict: true,
  });

  const batchCount = values.batches === undefined ? 5 : Number.parseInt(values.batches, 10);
  if (values.batches !== undefined && (!/^[1-9][0-9]*$/.test(values.batches) || !Number.isInteger(batchCount))) {
    throw new Error('Invalid --batches integer');
  }

  return writeLocalCorpus({
    rootDir,
    seed: values.seed,
    batchCount,
    outName: values.out,
    overwrite: values.overwrite,
  });
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  const result = runFixturesCli(process.argv.slice(2));
  process.stdout.write(JSON.stringify(result) + '\n');
}
