import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { BoundedIdSchema } from '../contracts/reconciliation.js';

export const ALLOWED_STAGE_ENTRIES = ['package.json', 'tsconfig.json', 'vitest.config.ts', 'src', 'tests', 'fixtures'] as const;
export const PROTECTED_PREFIXES = ['src/reconcile/', 'fixtures/', 'quality.config.json', 'sonar-project.properties', 'scripts/quality/', '.github/', 'package.json', 'tsconfig.json', 'vitest.config.ts'] as const;
const FORBIDDEN_NAMES = new Set(['.git', '.local', 'node_modules', 'dist', 'coverage', '.scannerwork']);

export interface FileEntry {
  readonly sha256: string;
  readonly content: string;
}

export type WorkspaceSnapshot = Record<string, FileEntry>;

export interface SnapshotDiffResult {
  readonly ok: boolean;
  readonly violations: readonly string[];
  readonly added: readonly string[];
  readonly modified: readonly string[];
  readonly deleted: readonly string[];
  readonly changedPaths: readonly string[];
}

export function isForbiddenName(name: string): boolean {
  return FORBIDDEN_NAMES.has(name) || /^\.env/i.test(name) || /(?:credentials|secrets?\.json$|\.pem$|\.key$)/i.test(name);
}

export function resolveWorkDir(rootDir: string, caseKey: string): string {
  const safeKey = BoundedIdSchema.parse(caseKey);
  const workRoot = resolve(rootDir, '.local', 'work');
  const workDir = resolve(workRoot, safeKey);
  if (!workDir.startsWith(workRoot + sep)) throw new Error('Work path outside .local/work');
  return workDir;
}

function copySafeTree(srcDir: string, dstDir: string): void {
  mkdirSync(dstDir, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(srcDir)) {
    if (isForbiddenName(name)) continue;
    const sPath = join(srcDir, name);
    const st = lstatSync(sPath);
    if (st.isSymbolicLink()) continue;
    const dPath = join(dstDir, name);
    if (st.isDirectory()) copySafeTree(sPath, dPath);
    else if (st.isFile()) copyFileSync(sPath, dPath);
  }
}

export function snapshotWorkspace(workDir: string): { files: WorkspaceSnapshot; snapshotHash: string } {
  const files: WorkspaceSnapshot = {};
  const walk = (relPrefix: string): void => {
    const abs = relPrefix ? join(workDir, relPrefix) : workDir;
    for (const name of readdirSync(abs)) {
      if (isForbiddenName(name)) throw new Error('Forbidden entry in work snapshot: ' + name);
      const rel = relPrefix ? relPrefix + '/' + name : name;
      const full = join(workDir, rel);
      const st = lstatSync(full);
      if (st.isSymbolicLink()) throw new Error('Symlink forbidden in work snapshot: ' + rel);
      if (st.isDirectory()) walk(rel);
      else if (st.isFile()) {
        const content = readFileSync(full, 'utf8');
        files[rel] = { sha256: createHash('sha256').update(content).digest('hex'), content };
      }
    }
  };
  walk('');
  const hash = createHash('sha256');
  for (const k of Object.keys(files).toSorted((a, b) => a.localeCompare(b, 'en'))) {
    hash.update(k + '|' + files[k].sha256 + '\n');
  }
  return { files, snapshotHash: hash.digest('hex') };
}

export function stageIsolatedWorkspace(rootDir: string, caseKey: string): { workDir: string; files: WorkspaceSnapshot; snapshotHash: string } {
  const workDir = resolveWorkDir(rootDir, caseKey);
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true, mode: 0o700 });
  for (const entry of ALLOWED_STAGE_ENTRIES) {
    const src = join(rootDir, entry);
    if (!existsSync(src)) continue;
    const st = lstatSync(src);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) copySafeTree(src, join(workDir, entry));
    else if (st.isFile()) copyFileSync(src, join(workDir, entry));
  }
  return { workDir, ...snapshotWorkspace(workDir) };
}

export function verifySnapshotChanges(
  before: WorkspaceSnapshot,
  after: WorkspaceSnapshot,
  allowedWritePrefixes: readonly string[],
): SnapshotDiffResult {
  const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  const violations: string[] = [];

  for (const key of [...allKeys].toSorted((a, b) => a.localeCompare(b, 'en'))) {
    const b = before[key];
    const a = after[key];
    if (!b && a) added.push(key);
    else if (b && !a) deleted.push(key);
    else if (b && a && b.sha256 !== a.sha256) modified.push(key);
    else continue;

    if (key.includes('..') || key.startsWith('/')) violations.push('Unsafe path: ' + key);
    if (PROTECTED_PREFIXES.some((p) => (p.endsWith('/') ? key.startsWith(p) : key === p))) {
      violations.push('Protected path modified: ' + key);
    }
    if (b && key.startsWith('tests/')) violations.push('Existing baseline test modified or deleted: ' + key);
    if (!allowedWritePrefixes.some((p) => key.startsWith(p))) {
      violations.push('Path outside write allowlist: ' + key);
    }
  }
  const changedPaths = [...new Set([...added, ...modified, ...deleted])].toSorted((a, b) => a.localeCompare(b, 'en'));
  return { ok: violations.length === 0, violations, added, modified, deleted, changedPaths };
}
