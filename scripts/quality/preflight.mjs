import { readConfig } from './config.mjs';
import { fingerprint } from './fingerprint.mjs';
import { appendFileSync, readFileSync } from 'node:fs';

const config = readConfig();

// Let the Cloud scanner select its service using SONAR_REGION only.
const settings = readFileSync('sonar-project.properties', 'utf8');
if (process.env.SONAR_HOST_URL || process.env.SONAR_REGION ||
    !settings.trim().split(/\r?\n/).every(line =>
      /^sonar\.(sources|tests|sourceEncoding|javascript\.lcov\.reportPaths|qualitygate\.(wait|timeout)|scanner\.metadataFilePath)=[A-Za-z0-9.,_/-]+$/.test(line))) {
  throw new Error('Unexpected scanner configuration');
}


if (process.env.GITHUB_REPOSITORY !== config.repository) {
  throw new Error(`GITHUB_REPOSITORY mismatch: ${process.env.GITHUB_REPOSITORY} !== ${config.repository}`);
}

if (process.env.GITHUB_REF !== 'refs/heads/main') {
  throw new Error(`GITHUB_REF must be refs/heads/main, got ${process.env.GITHUB_REF}`);
}

if (process.env.GITHUB_EVENT_NAME !== 'push') {
  throw new Error(`GITHUB_EVENT_NAME must be push, got ${process.env.GITHUB_EVENT_NAME}`);
}

const shaRegex = /^[0-9a-f]{40}$/;
if (!shaRegex.test(process.env.GITHUB_SHA)) {
  throw new Error(`GITHUB_SHA must match ^[0-9a-f]{40}$, got ${process.env.GITHUB_SHA}`);
}

appendFileSync(process.env.GITHUB_OUTPUT, `key=${config.projectKey}\n`);
appendFileSync(process.env.GITHUB_OUTPUT, `org=${config.organization}\n`);
appendFileSync(process.env.GITHUB_OUTPUT, `host=${config.host}\n`);
appendFileSync(process.env.GITHUB_OUTPUT, `fingerprint=${fingerprint()}\n`);

if (config.region !== 'EU') {
  appendFileSync(process.env.GITHUB_ENV, `SONAR_REGION=${config.region.toLowerCase()}\n`);
}
