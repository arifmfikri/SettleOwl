import { join } from 'path';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import {vi, beforeEach, afterEach, it, expect, describe} from 'vitest';

vi.mock('../../scripts/quality/config.mjs', () => ({
  readConfig: () => ({ repository: 'demo/fixture', organization: 'demo', region: 'EU', projectKey: 'demo' }),
}));

vi.mock('../../scripts/quality/fingerprint.mjs', () => ({
  fingerprint: () => 'b'.repeat(64),
}));

describe('verify.mjs', () => {
  const originalArgs = process.argv;
  const originalCode = process.exitCode;
  let spy;
  beforeEach(() => {
    vi.resetModules();
    spy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    spy.mockRestore();
    process.argv = originalArgs;
    process.exitCode = originalCode;
  });

  it('logs MISSING for missing file', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'owl-'));
    try {
      process.argv = ['node', 'cli', '--file', join(tmpDir, 'test.txt'), '--sha', 'a'.repeat(40)];
      await import('../../scripts/quality/verify.mjs');
      expect(spy).toHaveBeenCalledWith('MISSING');
      expect(process.exitCode).toBe(1);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it('logs oversized for large file', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'owl-'));
    try {
      writeFileSync(join(tmpDir, 'test.txt'), 'x'.repeat(33000));
      process.argv = ['node', 'cli', '--file', join(tmpDir, 'test.txt'), '--sha', 'a'.repeat(40)];
      await import('../../scripts/quality/verify.mjs');
      expect(spy).toHaveBeenCalledWith('UNKNOWN');
      expect(process.exitCode).toBe(1);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it('logs malformed for invalid JSON', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'owl-'));
    try {
      writeFileSync(join(tmpDir, 'test.txt'), '{');
      process.argv = ['node', 'cli', '--file', join(tmpDir, 'test.txt'), '--sha', 'a'.repeat(40)];
      await import('../../scripts/quality/verify.mjs');
      expect(spy).toHaveBeenCalledWith('UNKNOWN');
      expect(process.exitCode).toBe(1);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it('logs short SHA', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'owl-'));
    try {
      writeFileSync(join(tmpDir, 'test.txt'), '{}');
      process.argv = ['node', 'cli', '--file', join(tmpDir, 'test.txt'), '--sha', 'a'.repeat(20)];
      await import('../../scripts/quality/verify.mjs');
      expect(spy).toHaveBeenCalledWith('UNKNOWN');
      expect(process.exitCode).toBe(1);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it('logs UNKNOWN for empty object', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'owl-'));
    try {
      writeFileSync(join(tmpDir, 'test.txt'), '{}');
      process.argv = ['node', 'cli', '--file', join(tmpDir, 'test.txt'), '--sha', 'a'.repeat(40)];
      await import('../../scripts/quality/verify.mjs');
      expect(spy).toHaveBeenCalledWith('UNKNOWN');
      expect(process.exitCode).toBe(1);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

});
