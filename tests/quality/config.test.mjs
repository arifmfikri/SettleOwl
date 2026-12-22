import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { readConfig } from '../../scripts/quality/config.mjs';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

describe('readConfig', () => {
  let tempDir;
  let configPath;

  beforeEach(() => {
    tempDir = mkdtempSync(tmpdir() + '/owl-config-');
    configPath = `${tempDir}/quality.config.json`;
  });

  afterEach(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  function loadFixture(value) {
    writeFileSync(configPath, JSON.stringify(value));
    return readConfig(tempDir);
  }

  test('valid fixture repository demo/sample with EU region returns correct host', () => {
    expect(loadFixture({
      repository: 'demo/sample',
      organization: 'demo',
      projectKey: 'demo_sample',
      region: 'EU'
    })).toHaveProperty('host', 'https://sonarcloud.io');
  });

  test('valid fixture repository demo/sample with US region returns correct host', () => {
    expect(loadFixture({
      repository: 'demo/sample',
      organization: 'demo',
      projectKey: 'demo_sample',
      region: 'US'
    })).toHaveProperty('host', 'https://sonarqube.us');
  });

  test('valid fixture repository demo/sample with AU region returns correct host', () => {
    expect(loadFixture({
      repository: 'demo/sample',
      organization: 'demo',
      projectKey: 'demo_sample',
      region: 'AU'
    })).toHaveProperty('host', 'https://sonarqube.au');
  });

  test('rejects invalid region', () => {
    expect(() => loadFixture({
      repository: 'demo/sample',
      organization: 'demo',
      projectKey: 'demo_sample',
      region: 'INVALID'
    })).toThrow();
  });

  test('rejects malicious repository (contains path traversal)', () => {
    expect(() => loadFixture({
      repository: 'demo//../../../etc/passwd/sample',
      organization: 'demo',
      projectKey: 'demo_sample',
      region: 'EU'
    })).toThrow();
  });

  test('rejects missing organization', () => {
    expect(() => loadFixture({
      repository: 'demo/sample',
      organization: null,
      projectKey: 'demo_sample',
      region: 'EU'
    })).toThrow();
  });

  test('rejects projectKey with newline injected', () => {
    expect(() => loadFixture({
      repository: 'demo/sample',
      organization: 'demo',
      projectKey: 'demo_sample\ninjected',
      region: 'EU'
    })).toThrow();
  });

  test('rejects injected host field in config', () => {
    const maliciousConfig = JSON.stringify({
      host: 'https://invalid.example',
      projectKey: 'demo_sample',
      organization: 'demo',
      repository: 'demo/sample',
      region: 'EU'
    });

    writeFileSync(configPath, maliciousConfig);

    expect(() => readConfig(tempDir)).toThrow();
  });
});
