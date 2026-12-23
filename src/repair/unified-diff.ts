import { type WorkspaceSnapshot } from './workspace.js';

function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

export function buildUnifiedDiff(
  before: WorkspaceSnapshot,
  after: WorkspaceSnapshot,
  changedPaths: readonly string[],
): string {
  const chunks: string[] = [];
  for (const rel of changedPaths) {
    const oldLines = before[rel] ? splitLines(before[rel].content) : [];
    const newLines = after[rel] ? splitLines(after[rel].content) : [];
    if (!before[rel] && after[rel]) {
      chunks.push('--- /dev/null', '+++ b/' + rel, '@@ -0,0 +1,' + String(newLines.length) + ' @@', ...newLines.map((l) => '+' + l));
      continue;
    }
    if (before[rel] && !after[rel]) {
      chunks.push('--- a/' + rel, '+++ /dev/null', '@@ -1,' + String(oldLines.length) + ' +0,0 @@', ...oldLines.map((l) => '-' + l));
      continue;
    }
    let prefix = 0;
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix += 1;
    const ctx = Math.max(0, prefix - 3);
    const oldEnd = Math.min(oldLines.length, oldLines.length - suffix + 3);
    const newEnd = Math.min(newLines.length, newLines.length - suffix + 3);
    const body = [
      ...oldLines.slice(ctx, prefix).map((l) => ' ' + l),
      ...oldLines.slice(prefix, oldLines.length - suffix).map((l) => '-' + l),
      ...newLines.slice(prefix, newLines.length - suffix).map((l) => '+' + l),
      ...oldLines.slice(oldLines.length - suffix, oldEnd).map((l) => ' ' + l),
    ];
    chunks.push('--- a/' + rel, '+++ b/' + rel, '@@ -' + String(ctx + 1) + ',' + String(oldEnd - ctx) + ' +' + String(ctx + 1) + ',' + String(newEnd - ctx) + ' @@', ...body);
  }
  return chunks.length > 0 ? chunks.join('\n') + '\n' : '';
}

export function applyUnifiedPatchOnCleanMap(
  cleanFiles: Readonly<Record<string, string>>,
  patchText: string,
): { ok: boolean; appliedFiles: string[]; files: Record<string, string>; error?: string } {
  const files: Record<string, string> = { ...cleanFiles };
  const appliedFiles: string[] = [];
  const lines = splitLines(patchText);
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('--- ')) return { ok: false, appliedFiles, files, error: 'Expected --- header' };
    const oldH = lines[i++].slice(4);
    if (i >= lines.length || !lines[i].startsWith('+++ ')) return { ok: false, appliedFiles, files, error: 'Missing +++ header' };
    const newH = lines[i++].slice(4);
    const rel = newH === '/dev/null' ? oldH.replace(/^a\//, '') : newH.replace(/^b\//, '');
    if (rel.includes('..') || rel.startsWith('/')) return { ok: false, appliedFiles, files, error: 'Unsafe path: ' + rel };
    const src = oldH === '/dev/null' ? [] : splitLines(files[rel] ?? '');
    if (oldH !== '/dev/null' && !(rel in files)) return { ok: false, appliedFiles, files, error: 'Missing file: ' + rel };
    const out: string[] = [];
    let cur = 0;
    while (i < lines.length && lines[i].startsWith('@@ ')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i++]);
      if (!m) return { ok: false, appliedFiles, files, error: 'Invalid hunk header' };
      const target = Number.parseInt(m[1], 10) === 0 ? 0 : Number.parseInt(m[1], 10) - 1;
      while (cur < target) out.push(src[cur++]);
      while (i < lines.length && !lines[i].startsWith('@@ ') && !lines[i].startsWith('--- ')) {
        const p = lines[i][0];
        const t = lines[i++].slice(1);
        if (p === ' ') { if (src[cur] !== t) return { ok: false, appliedFiles, files, error: 'Context mismatch' }; out.push(src[cur++]); }
        else if (p === '-') { if (src[cur] !== t) return { ok: false, appliedFiles, files, error: 'Delete mismatch' }; cur += 1; }
        else if (p === '+') out.push(t);
        else return { ok: false, appliedFiles, files, error: 'Invalid hunk line' };
      }
    }
    while (cur < src.length) out.push(src[cur++]);
    if (newH === '/dev/null') delete files[rel];
    else files[rel] = out.join('\n') + (out.length > 0 ? '\n' : '');
    appliedFiles.push(rel);
  }
  return { ok: true, appliedFiles, files };
}
