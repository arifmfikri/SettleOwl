import { lstatSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createProductionAdapter } from '../adapters/settlement-adapter.js';
import { replayBatches, type ReplayBatchInput } from '../reconcile/evaluator.js';
import { type ReplayReport } from '../reconcile/types.js';

const MAX_INPUT_BYTES = 10 * 1024 * 1024;

function readSafeInput(filePath: string, rootDir: string): string {
  const cwdRoot = resolve(rootDir) + sep;
  const tmpRoot = resolve(tmpdir()) + sep;
  const resolved = resolve(rootDir, filePath);
  if (!resolved.startsWith(cwdRoot) && !resolved.startsWith(tmpRoot)) {
    throw new Error('Input path outside allowed workspace');
  }
  const st = lstatSync(resolved);
  if (!st.isFile() || st.size > MAX_INPUT_BYTES) {
    throw new Error('Input path must be a regular file within size limit');
  }
  return readFileSync(resolved, 'utf8');
}

export function runReplayCli(argv: readonly string[], rootDir = process.cwd()): ReplayReport {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      events: { type: 'string', multiple: true },
      csv: { type: 'string', multiple: true },
      'replay-twice': { type: 'boolean', default: false },
      'no-finalize': { type: 'boolean', default: false },
    },
    strict: true,
  });

  const eventPaths = values.events ?? ['fixtures/reconciliation/events.jsonl'];
  const csvPaths = values.csv ?? ['fixtures/reconciliation/settlement.csv'];
  const count = Math.max(eventPaths.length, csvPaths.length);
  const batches: ReplayBatchInput[] = [];

  for (let i = 0; i < count; i += 1) {
    const eventsJsonl = eventPaths[i] ? readSafeInput(eventPaths[i], rootDir) : '';
    const settlementCsv = csvPaths[i] ? readSafeInput(csvPaths[i], rootDir) : '';
    batches.push({ eventsJsonl, settlementCsv });
  }

  const allBatches = values['replay-twice'] ? [...batches, ...batches] : batches;
  return replayBatches(allBatches, {
    adapter: createProductionAdapter(),
    finalize: !values['no-finalize'],
  });
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  const report = runReplayCli(process.argv.slice(2));
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}
