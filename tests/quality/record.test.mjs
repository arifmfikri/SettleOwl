import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { vi, describe, test, expect } from 'vitest';

// Mock configuration module
vi.mock('../../scripts/quality/config.mjs', () => ({
  readConfig: () => ({
    repository: 'demo/fixture',
    projectKey: 'demo',
    organization: 'demo',
    host: 'https://sonarcloud.io',
    region: 'EU'
  })
}));

// Mock fingerprint module
vi.mock('../../scripts/quality/fingerprint.mjs', () => ({
  fingerprint: () => 'b'.repeat(64)
}));

vi.mock('node:fs/promises', async (original) => ({
  ...await original(),
  readFile: async () => 'projectKey=demo\nserverUrl=https://sonarcloud.io\nceTaskId=t1\n'
}));
vi.mock('../../scripts/quality/gate.mjs', () => ({
  proveGate: vi.fn(async () => ({gate: 'UNKNOWN', analysisId: null}))
}));

describe('Quality Record Stages', () => {
  test('record stage with synthetic values and unknown gate', async () => {
    const tmpdirPath = join(tmpdir(), 'owl-');
    const dir = mkdtempSync(tmpdirPath);

    // Save initial process.exitCode
    const initialExitCode = process.exitCode;

    // Stub environment variables
    vi.stubEnv('SONAR_REGION', undefined);
    vi.stubEnv('SONAR_HOST_URL', undefined);
    vi.stubEnv('GITHUB_REPOSITORY', 'demo/fixture');
    vi.stubEnv('GITHUB_SHA', 'a'.repeat(40));
    vi.stubEnv('GITHUB_RUN_ID', '12');
    vi.stubEnv('GITHUB_REF', 'refs/heads/main');
    vi.stubEnv('GITHUB_EVENT_NAME', 'push');
    vi.stubEnv('GITHUB_OUTPUT', join(dir, 'out'));
    vi.stubEnv('RUNNER_TEMP', dir);
    vi.stubEnv('EXPECTED_FINGERPRINT', 'b'.repeat(64));
    vi.stubEnv('CHECK_OUTCOME', 'success');
    vi.stubEnv('SCAN_OUTCOME', 'success');

    try {
      const {proveGate} = await import('../../scripts/quality/gate.mjs');
      await import('../../scripts/quality/record.mjs');
      expect(proveGate).toHaveBeenCalledTimes(1);

      const qualityJson = JSON.parse(readFileSync(join(dir, 'quality.json'), 'utf8'));
      expect(qualityJson.tests).toBe('PASSED');
      expect(qualityJson.gate).toBe('UNKNOWN');
      expect(qualityJson.analysisId).toBeNull();
      expect(qualityJson).not.toHaveProperty('token');
      expect(process.exitCode).toBe(1);
    } finally {
      // Restore environment and exit code, cleanup temp dir
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });

      // Restore process.exitCode to original value
      process.exitCode = initialExitCode;
    }
  });
});
