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

describe('Quality Stages', () => {
  test('preflight and record stages run with mocked environments', async () => {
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
    vi.stubEnv('CHECK_OUTCOME', 'failure');
    vi.stubEnv('SCAN_OUTCOME', 'skipped');

    try {
      // Import preflight stage
      await import('../../scripts/quality/preflight.mjs');
  
      // Verify readConfig contains expected repository key
      const output = readFileSync(join(dir, 'out'), 'utf8');
      expect(output).toContain('key=demo');
  
      // Import and run record stage
      await import('../../scripts/quality/record.mjs');
  
      // Verify quality.json contains expected failure structure
      const qualityJson = JSON.parse(readFileSync(join(dir, 'quality.json'), 'utf8'));
  
      expect(qualityJson.tests).toBe('FAILED');
      expect(qualityJson.gate).toBe('UNKNOWN');
      expect(qualityJson.analysisId).toBeNull();
      expect(process.exitCode).toBe(1);
    } finally {
      // Restore process.exitCode
      process.exitCode = initialExitCode;
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
