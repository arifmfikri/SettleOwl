import { readConfig } from './config.mjs';
import { fingerprint } from './fingerprint.mjs';
import { proveGate } from './gate.mjs';
import { readFile, writeFile } from 'node:fs/promises';

const env = process.env;
const config = readConfig();
const sha = env.GITHUB_SHA;
const scan = env.SCAN_OUTCOME;

let tests;
if (env.CHECK_OUTCOME === 'success') {
  tests = 'PASSED';
} else if (env.CHECK_OUTCOME === 'failure') {
  tests = 'FAILED';
} else {
  tests = 'UNKNOWN';
}

let proof = { gate: 'UNKNOWN', analysisId: null };

async function main() {
  try {
    const scanAttempted = scan === 'success' || scan === 'failure';

    const shaMatches = /^[a-f0-9]{40}$/.test(sha);
    const runIdMatches = /^\d+$/.test(env.GITHUB_RUN_ID);

    if (!shaMatches || !runIdMatches) {
      throw new Error('Invalid SHA or RUN_ID');
    }

    if (tests !== 'PASSED') {
      throw new Error('Tests did not pass');
    }

    const expectedFingerprint = env.EXPECTED_FINGERPRINT;

    if (scanAttempted && env.GITHUB_REPOSITORY === config.repository &&
        env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_EVENT_NAME === 'push') {
      const actualFingerprint = fingerprint();
      if (actualFingerprint !== expectedFingerprint) {
        throw new Error('Fingerprint mismatch');
      }

      const reportContent = await readFile('.scannerwork/report-task.txt', 'utf-8');
      const lines = reportContent.split('\n').filter(line => line.trim() !== '');
      const report = Object.create(null);

      for (const line of lines) {
        const [key, ...valueParts] = line.split('=');
        if (key && key.length > 0) {
          const value = valueParts.join('=').trim();
          if (Object.hasOwn(report, key.trim())) throw new Error('Duplicate report field');
          report[key.trim()] = value;
        }
      }

      proof = await proveGate({ config, sha, scan: env.SCAN_OUTCOME, report, token: env.SONAR_TOKEN });
    }
  } catch {
    proof = { gate: 'UNKNOWN', analysisId: null };
  }

  const output = {
    schemaVersion: 1,
    projectKey: config.projectKey,
    repository: config.repository,
    organization: config.organization,
    region: config.region,
    refType: 'branch',
    branch: 'main',
    sha,
    timestamp: new Date().toISOString(),
    tests,
    scan,
    ...proof,
    runUrl: `https://github.com/${config.repository}/actions/runs/${env.GITHUB_RUN_ID}`,
    fingerprint: env.EXPECTED_FINGERPRINT
  };

  const filepath = `${env.RUNNER_TEMP}/quality.json`;

  await writeFile(filepath, JSON.stringify(output, null, 2), { flag: 'wx', mode: 0o600 });
  if (tests !== 'PASSED' || proof.gate !== 'PASSED') process.exitCode = 1;
}

await main();
