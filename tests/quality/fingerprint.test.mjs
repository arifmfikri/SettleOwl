import {it, expect} from 'vitest';
import {fingerprint} from '../../scripts/quality/fingerprint.mjs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

const tmpdir = os.tmpdir();

it('fingerprint is stable for unchanged files and changes when content or structure changes', ({ onTestFinished }) => {
  const root = fs.mkdtempSync(path.join(tmpdir, 'owl-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));

  // Required files
  const files = [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'vitest.config.ts',
    '.github/workflows/quality.yml',
    'sonar-project.properties',
    'quality.config.json',
    '.env.example',
    '.gitignore',
    'src/a/b.ts',
    'tests/a.test.mjs',
    'fixtures/a.json',
    'scripts/quality/a.mjs'
  ];

  for (const file of files) {
    const dir = path.dirname(path.join(root, file));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(root, file), file.endsWith('.json') ? '{}' : 'export const x = 1;');
  }

  const initialFingerprint = fingerprint(root);

  // Fingerprint should be 64 lowercase hex characters
  expect(initialFingerprint).toHaveLength(64);
  expect(initialFingerprint).toMatch(/^[a-f0-9]+$/);

  // Add .local/inbox/quality.json - fingerprint should NOT change
  const inboxPath = path.join(root, '.local', 'inbox', 'quality.json');
  fs.mkdirSync(path.dirname(inboxPath), { recursive: true });
  fs.writeFileSync(inboxPath, JSON.stringify({ test: true }));

  const afterInboxFingerprint = fingerprint(root);
  expect(afterInboxFingerprint).toBe(initialFingerprint);

  // Add dist/out.js - fingerprint should NOT change
  const distPath = path.join(root, 'dist', 'out.js');
  fs.mkdirSync(path.dirname(distPath), { recursive: true });
  fs.writeFileSync(distPath, 'export default {};\n');

  const afterDistFingerprint = fingerprint(root);
  expect(afterDistFingerprint).toBe(initialFingerprint);

  // Change src/a/b.ts content - fingerprint SHOULD change
  fs.writeFileSync(path.join(root, 'src/a/b.ts'), 'export const x = 2;\n');

  const changedTsFingerprint = fingerprint(root);
  expect(changedTsFingerprint).not.toBe(initialFingerprint);

  // Change fixture a.json - fingerprint SHOULD change
  fs.writeFileSync(path.join(root, 'fixtures/a.json'), '{ "data": "changed" }');

  const changedFixtureFingerprint = fingerprint(root);
  expect(changedFixtureFingerprint).not.toBe(changedTsFingerprint);

  fs.writeFileSync(path.join(root, 'tests/a.test.mjs'), 'export const x = 3;');
  expect(fingerprint(root)).not.toBe(changedFixtureFingerprint);
});
