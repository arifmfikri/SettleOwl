import {parseArgs} from 'node:util';
import {lstatSync,readFileSync} from 'node:fs';
import {inspect} from './schema.mjs';
import {readConfig} from './config.mjs';
import {fingerprint} from './fingerprint.mjs';

function main() {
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

    let raw;
    try {
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.size > 32768) return 'UNKNOWN';
      raw = JSON.parse(readFileSync(file, 'utf8'));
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
