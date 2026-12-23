import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { acquireSingleLock, acquireWorkerLocks, type ProcessProbe } from '../src/runtime/lock.js';
import { sanitizeLogText } from '../src/runtime/runlog.js';
import { ADAPTER_VERSION, makePatchKey } from '../src/runtime/state-schema.js';

const temps: string[] = [];
function makeRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'settleowl-lock-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('runtime cross-process locks and identity helpers', () => {
  it('blocks a second worker with a different run_id via global inference lock without deleting it', () => {
    const root = makeRoot();
    const probe: ProcessProbe = () => ({ alive: true, startTicks: '1000' });
    const first = acquireWorkerLocks(root, 'run-alpha', probe);
    expect(() => acquireWorkerLocks(root, 'run-beta', probe)).toThrow(/Active global_inference lock/);
    expect(existsSync(first.globalLock.lockPath)).toBe(true);
    first.releaseAll();
    expect(existsSync(first.globalLock.lockPath)).toBe(false);
  });

  it('blocks a second active worker for the same run_id via per-run lock', () => {
    const root = makeRoot();
    const stateRoot = join(root, '.local', 'state');
    const probe: ProcessProbe = () => ({ alive: true, startTicks: '2222' });
    const runLock = acquireSingleLock(join(stateRoot, 'run-same', 'run.lock'), stateRoot, 'run-same', 'run', probe);
    expect(() => acquireWorkerLocks(root, 'run-same', probe)).toThrow(/Active run lock/);
    expect(existsSync(join(stateRoot, 'inference.lock'))).toBe(false);
    runLock.release();
  });

  it('reclaims stale locks for both dead PIDs and reused PIDs with mismatched start ticks', () => {
    const root = makeRoot();
    const stateRoot = join(root, '.local', 'state');
    mkdirSync(stateRoot, { recursive: true });
    const uid = typeof process.getuid === 'function' ? process.getuid() : 0;
    const lockFile = join(stateRoot, 'inference.lock');

    writeFileSync(lockFile, JSON.stringify({ run_id: 'old-dead', scope: 'global_inference', pid: 99999, process_start_ticks: '111', hostname: hostname(), uid, acquired_at: new Date().toISOString() }));
    const deadProbe: ProcessProbe = (pid) => (pid === 99999 ? { alive: false, startTicks: null } : { alive: true, startTicks: '500' });
    const h1 = acquireWorkerLocks(root, 'run-reclaim-dead', deadProbe);
    expect(h1.globalLock.reclaimedStale).toBe(true);
    h1.releaseAll();

    writeFileSync(lockFile, JSON.stringify({ run_id: 'old-reused', scope: 'global_inference', pid: 4242, process_start_ticks: '111', hostname: hostname(), uid, acquired_at: new Date().toISOString() }));
    const reusedProbe: ProcessProbe = (pid) => (pid === 4242 ? { alive: true, startTicks: '999' } : { alive: true, startTicks: '500' });
    const h2 = acquireWorkerLocks(root, 'run-reclaim-reused', reusedProbe);
    expect(h2.globalLock.reclaimedStale).toBe(true);
    h2.releaseAll();
  });

  it('refuses foreign-owner locks and corrupt lock files without removing them', () => {
    const root = makeRoot();
    const stateRoot = join(root, '.local', 'state');
    mkdirSync(stateRoot, { recursive: true });
    const lockFile = join(stateRoot, 'inference.lock');
    const deadProbe: ProcessProbe = () => ({ alive: false, startTicks: null });

    writeFileSync(lockFile, JSON.stringify({ run_id: 'other-host', scope: 'global_inference', pid: 1234, process_start_ticks: '10', hostname: 'other-machine.local', uid: 9999, acquired_at: new Date().toISOString() }));
    expect(() => acquireWorkerLocks(root, 'run-local', deadProbe)).toThrow(/different host\/uid/);
    expect(existsSync(lockFile)).toBe(true);

    writeFileSync(lockFile, '{corrupt json');
    expect(() => acquireWorkerLocks(root, 'run-local', deadProbe)).toThrow(/Corrupt or unreadable lock/);
    expect(readFileSync(lockFile, 'utf8')).toBe('{corrupt json');
  });

  it('redacts sensitive values in run logs and keeps patch_key stable across batches', () => {
    const clean = sanitizeLogText('Bearer secret.tok SONAR_TOKEN=abc123 sk-1234567890 /home/user/.env');
    expect(clean).not.toContain('secret.tok');
    expect(clean).not.toContain('abc123');
    expect(clean).not.toContain('sk-1234567890');
    expect(clean).not.toContain('/home/user');
    const k1 = makePatchKey(ADAPTER_VERSION, 'parser_defect_candidate');
    const k2 = makePatchKey(ADAPTER_VERSION, 'parser_defect_candidate');
    const k3 = makePatchKey(ADAPTER_VERSION, 'data_conflict');
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });
});
