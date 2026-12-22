import {parseArgs} from 'node:util';
import {resolve, sep} from 'node:path';
import {tmpdir} from 'node:os';
import {lstatSync,readFileSync} from 'node:fs';
import {inspect} from './schema.mjs';
import {readConfig} from './config.mjs';
import {fingerprint} from './fingerprint.mjs';

function main() {
  const cwdRoot = resolve(process.cwd()) + sep;
  const tmpRoot = resolve(tmpdir()) + sep;

  try {
    const {values:{file,sha}} = parseArgs(
      {options:{file:{type:'string'},sha:{type:'string'}},strict:true}
    );

    if (!file || !sha) {
      return 'UNKNOWN';
    }

    if (!/^[a-f0-9]{40}$/.test(sha)) {
      return 'UNKNOWN';
    }

    const safeFile = resolve(file);
    if (!safeFile.startsWith(cwdRoot) && !safeFile.startsWith(tmpRoot)) {
      return 'UNKNOWN';
    }

    let raw;
    try {
      const stat = lstatSync(safeFile);
      if (!stat.isFile() || stat.size > 32768) return 'UNKNOWN';
      raw = JSON.parse(readFileSync(safeFile, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') {
        return 'MISSING';
      }
      throw e;
    }

    const config = readConfig();
    const fp = fingerprint();

    return inspect(raw, {config, sha, fingerprint: fp});
  } catch {
    return 'UNKNOWN';
  }
}

const status = main();
console.log(status);
process.exitCode = status === 'PASSED' ? 0 : 1;
