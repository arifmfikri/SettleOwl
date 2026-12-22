import { z } from 'zod';

export const evidenceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  projectKey: z.string().min(1),
  repository: z.string().min(1),
  organization: z.string().min(1),
  region: z.string().min(1),
  refType: z.string().min(1),
  branch: z.string().min(1),
  sha: z.string().regex(/^[0-9a-f]{40}$/),
  timestamp: z.iso.datetime(),
  gate: z.enum(['PASSED','FAILED','UNKNOWN']),
  tests: z.enum(['PASSED','FAILED','UNKNOWN']),
  scan: z.enum(['success','failure','skipped','cancelled']),
  analysisId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/).nullable(),
  runUrl: z.string().url(),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/)
});

export function inspect(raw, expected) {
  const parseResult = evidenceSchema.safeParse(raw);
  if (!parseResult.success) {
    return 'UNKNOWN';
  }

  const data = parseResult.data;

  if (
    ['projectKey','organization','region','repository'].some(key => data[key] !== expected.config[key]) ||
    data.sha !== expected.sha ||
    data.fingerprint !== expected.fingerprint
  ) {
    return 'STALE';
  }

  if (data.refType !== 'branch' || data.branch !== 'main') {
    return 'STALE';
  }

  const prefix = 'https://github.com/' + expected.config.repository + '/actions/runs/';
  if (!data.runUrl.startsWith(prefix) || !/^[1-9][0-9]*$/.test(data.runUrl.slice(prefix.length))) {
    return 'UNKNOWN';
  }

  if (data.tests === 'FAILED') {
    return 'FAILED';
  }

  if (data.tests !== 'PASSED' || !data.analysisId) {
    return 'UNKNOWN';
  }

  if (data.gate === 'FAILED') {
    return 'FAILED';
  }

  if (data.gate !== 'PASSED' || data.scan !== 'success') {
    return 'UNKNOWN';
  }

  return 'PASSED';
}
