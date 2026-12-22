import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';

it('handles nonexistent file', () => {
  const result = spawnSync(process.execPath, ['scripts/quality/verify.mjs', '--file', 'tests/quality/absent.json', '--sha', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'], { encoding: 'utf8', timeout: 4000 });
  expect(result.stdout?.trim()).toBe('MISSING');
  expect(result.status).toBe(1);
});

it('handles full sha unknown', () => {
  const result = spawnSync(process.execPath, ['scripts/quality/verify.mjs', '--file', 'package.json', '--sha', 'a1b2c3d4e5f6789012345678901234567890abcd'], { encoding: 'utf8', timeout: 4000 });
  expect(result.stdout?.trim()).toBe('UNKNOWN');
  expect(result.status).toBe(1);
});

it('handles short sha unknown', () => {
  const result = spawnSync(process.execPath, ['scripts/quality/verify.mjs', '--file', 'package.json', '--sha', 'abc'], { encoding: 'utf8', timeout: 4000 });
  expect(result.stdout?.trim()).toBe('UNKNOWN');
  expect(result.status).toBe(1);
});
