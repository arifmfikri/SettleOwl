import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { BoundedIdSchema } from '../contracts/reconciliation.js';

export const RunLogEventSchema = z.strictObject({
  timestamp: z.iso.datetime(),
  mode: z.enum(['deterministic', 'model']),
  run_id: BoundedIdSchema,
  batch_id: z.string().min(1).max(64),
  agent: z.string().min(1).max(64),
  tool: z.string().min(1).max(64),
  event_type: z.enum([
    'run.started',
    'batch.started',
    'batch.completed',
    'case.processed',
    'pending.rechecked',
    'wait.recorded',
    'agent.decision',
    'agent.error',
    'proposal.recorded',
    'artifact.written',
    'artifact.reconciled',
    'workflow.checkpointed',
    'checkpoint.saved',
    'log.tail_repaired',
    'run.resumed',
    'run.completed',
    'run.halted',
  ]),
  attempt: z.number().int().min(1),
  duration_ms: z.number().int().nonnegative(),
  result: z.enum(['ok', 'skipped_duplicate', 'reconciled', 'needs_review', 'halted', 'error']),
  checkpoint_ref: z.string().max(128).nullable(),
  artifact_ref: z.string().max(160).nullable(),
  stable_id: z.string().min(1).max(128),
  detail: z.string().max(160),
  metrics: z.record(z.string(), z.unknown()).optional(),
});

export type RunLogEvent = z.infer<typeof RunLogEventSchema>;

const REDACT_PATTERNS: readonly RegExp[] = [
  /(?:Bearer\s+[A-Za-z0-9._-]+)/gi,
  /(?:(?:SONAR_TOKEN|API_KEY|SECRET|PASSWORD|TOKEN)\s*[=:]\s*\S+)/gi,
  /(?:sk-[A-Za-z0-9_-]{8,})/g,
  /(?:\/home\/[^\s,;]+)/g,
];

export function sanitizeLogText(text: string): string {
  let clean = text.replace(/[\r\n\t]+/g, ' ').trim();
  for (const pattern of REDACT_PATTERNS) {
    clean = clean.replace(pattern, '[REDACTED]');
  }
  return clean.slice(0, 160);
}

export function resolveRunLogPath(rootDir: string, runId: string): string {
  const safeId = BoundedIdSchema.parse(runId);
  const runsRoot = resolve(rootDir, '.local', 'runs');
  const logPath = resolve(runsRoot, safeId, 'events.jsonl');
  if (!logPath.startsWith(runsRoot + sep)) {
    throw new Error('Run log path outside .local/runs');
  }
  return logPath;
}

export function appendRunLog(rootDir: string, event: Omit<RunLogEvent, 'timestamp'> & { timestamp?: string }): RunLogEvent {
  const logPath = resolveRunLogPath(rootDir, event.run_id);
  const validated = RunLogEventSchema.parse({
    ...event,
    timestamp: event.timestamp ?? new Date().toISOString(),
    detail: sanitizeLogText(event.detail),
  });
  mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 });
  appendFileSync(logPath, JSON.stringify(validated) + '\n', { encoding: 'utf8', mode: 0o600 });
  return validated;
}

export interface RecoveredRunLog {
  readonly events: readonly RunLogEvent[];
  readonly truncatedTailRemoved: boolean;
  readonly corruptMiddleLine: number | null;
}

export function readAndRecoverRunLog(rootDir: string, runId: string, repairTail = false): RecoveredRunLog {
  const logPath = resolveRunLogPath(rootDir, runId);
  if (!existsSync(logPath)) {
    return { events: [], truncatedTailRemoved: false, corruptMiddleLine: null };
  }
  const raw = readFileSync(logPath, 'utf8');
  const rawLines = raw.split('\n');
  if (rawLines.at(-1) === '') rawLines.pop();

  const events: RunLogEvent[] = [];
  let truncatedTailRemoved = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i].trim();
    if (line === '') continue;
    const isLast = i === rawLines.length - 1;
    try {
      const parsed = RunLogEventSchema.parse(JSON.parse(line));
      events.push(parsed);
    } catch {
      if (isLast) {
        truncatedTailRemoved = true;
      } else {
        return { events, truncatedTailRemoved: false, corruptMiddleLine: i + 1 };
      }
    }
  }

  if (truncatedTailRemoved && repairTail) {
    const cleanText = events.map((e) => JSON.stringify(e)).join('\n') + (events.length > 0 ? '\n' : '');
    writeFileSync(logPath, cleanText, { encoding: 'utf8', mode: 0o600 });
  }

  return { events, truncatedTailRemoved, corruptMiddleLine: null };
}
