import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { BoundedIdSchema } from '../contracts/reconciliation.js';

export const LockRecordSchema = z.strictObject({
  run_id: BoundedIdSchema,
  scope: z.enum(['global_inference', 'run']),
  pid: z.number().int().positive(),
  process_start_ticks: z.string().min(1).max(64),
  hostname: z.string().min(1).max(128),
  uid: z.number().int().nonnegative(),
  acquired_at: z.iso.datetime(),
});

export type LockRecord = z.infer<typeof LockRecordSchema>;

export interface ProcessProbeResult {
  readonly alive: boolean;
  readonly startTicks: string | null;
}

export type ProcessProbe = (pid: number) => ProcessProbeResult;

export interface LockHandle {
  readonly lockPath: string;
  readonly record: LockRecord;
  readonly reclaimedStale: boolean;
  release(): void;
}

export function readLinuxStartTicks(pid: number): string | null {
  try {
    const stat = readFileSync('/proc/' + String(pid) + '/stat', 'utf8');
    const closeParen = stat.lastIndexOf(')');
    if (closeParen === -1) return null;
    const fields = stat.slice(closeParen + 2).trim().split(/\s+/);
    return fields[19] ?? null;
  } catch {
    return null;
  }
}

export const defaultProcessProbe: ProcessProbe = (pid: number): ProcessProbeResult => {
  try {
    process.kill(pid, 0);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ESRCH') return { alive: false, startTicks: null };
  }
  return { alive: true, startTicks: readLinuxStartTicks(pid) };
};

function currentUid(): number {
  return typeof process.getuid === 'function' ? process.getuid() : 0;
}

function makeLockRecord(runId: string, scope: LockRecord['scope'], probe: ProcessProbe): LockRecord {
  const selfTicks = probe(process.pid).startTicks ?? 'self-' + String(process.pid);
  return {
    run_id: runId,
    scope,
    pid: process.pid,
    process_start_ticks: selfTicks,
    hostname: hostname(),
    uid: currentUid(),
    acquired_at: new Date().toISOString(),
  };
}

function tryReadExistingLock(lockPath: string): LockRecord | null {
  try {
    const raw = JSON.parse(readFileSync(lockPath, 'utf8'));
    const parsed = LockRecordSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function acquireSingleLock(
  lockPath: string,
  allowedRoot: string,
  runId: string,
  scope: LockRecord['scope'],
  probe: ProcessProbe = defaultProcessProbe,
): LockHandle {
  const safeId = BoundedIdSchema.parse(runId);
  const root = resolve(allowedRoot) + sep;
  const resolved = resolve(lockPath);
  if (!resolved.startsWith(root)) {
    throw new Error('Lock path outside allowed state directory');
  }
  mkdirSync(dirname(resolved), { recursive: true, mode: 0o700 });
  const record = makeLockRecord(safeId, scope, probe);
  let reclaimedStale = false;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(resolved, JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      let released = false;
      return {
        lockPath: resolved,
        record,
        reclaimedStale,
        release() {
          if (released) return;
          released = true;
          const current = tryReadExistingLock(resolved);
          if (current && current.pid === record.pid && current.process_start_ticks === record.process_start_ticks && current.run_id === record.run_id) {
            try { unlinkSync(resolved); } catch { /* already gone */ }
          }
        },
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }

    const existing = tryReadExistingLock(resolved);
    if (!existing) {
      throw new Error('Corrupt or unreadable lock file at ' + scope + '; refusing blind takeover');
    }
    if (existing.hostname !== record.hostname || existing.uid !== record.uid) {
      throw new Error('Lock owned by different host/uid (' + existing.hostname + '/' + String(existing.uid) + '); refusing takeover');
    }
    const status = probe(existing.pid);
    const sameLiveProcess = status.alive && (status.startTicks === null || status.startTicks === existing.process_start_ticks);
    if (sameLiveProcess) {
      throw new Error('Active ' + scope + ' lock held by run_id=' + existing.run_id + ' pid=' + String(existing.pid));
    }
    unlinkSync(resolved);
    reclaimedStale = true;
  }
  throw new Error('Failed to acquire ' + scope + ' lock after stale cleanup');
}

export function acquireWorkerLocks(
  rootDir: string,
  runId: string,
  probe: ProcessProbe = defaultProcessProbe,
): { globalLock: LockHandle; runLock: LockHandle; releaseAll: () => void } {
  const safeId = BoundedIdSchema.parse(runId);
  const stateRoot = resolve(rootDir, '.local', 'state');
  const globalLock = acquireSingleLock(join(stateRoot, 'inference.lock'), stateRoot, safeId, 'global_inference', probe);
  try {
    const runLock = acquireSingleLock(join(stateRoot, safeId, 'run.lock'), stateRoot, safeId, 'run', probe);
    return {
      globalLock,
      runLock,
      releaseAll() {
        runLock.release();
        globalLock.release();
      },
    };
  } catch (err) {
    globalLock.release();
    throw err;
  }
}
