import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CommandSubagentRunner,
  FileSubagentSessionStore,
  LocalSandbox,
  SubagentSupervisor,
  createShellSubagentProfile,
} from '@future-agi/omega-core';
import { serial } from '../providers/queue.js';

export interface TirionRunOptions {
  readonly workDir: string;
  readonly sessionStoreFile: string;
  readonly prompt: string;
  readonly allowedTools: readonly string[];
  readonly timeoutSec: number;
  readonly timeoutMsOverride?: number;
  readonly maxModelRequests: number;
  readonly instructionsFile?: string;
  readonly command?: string;
  readonly extraArgs?: readonly string[];
}

export interface TirionRunOutcome {
  readonly sessionId: string;
  readonly status: string;
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly durationMs: number;
  readonly parsedResult: Record<string, unknown> | null;
  readonly stdoutPreview: string;
  readonly stderrPreview: string;
}

const INJECTION_RE = /(?:ignore previous instructions|system:\s*|curl\s+http|rm\s+-rf|\bgit\s+(?:push|commit|checkout|clone)|\.env\b)/i;

export function assertSafePrompt(prompt: string): void {
  if (INJECTION_RE.test(prompt)) {
    throw new Error('Rejected unsafe or fixture-injected prompt instruction');
  }
}

export function minimalOllamaEnv(): Record<string, string> {
  return {
    TIRION_OFFLINE: '1',
    OLLAMA_NUM_CTX: '16384',
    OLLAMA_HOST: 'http://127.0.0.1:11434',
  };
}

export function buildTirionArgs(options: TirionRunOptions): string[] {
  const args: string[] = ['-C', options.workDir];
  if (options.instructionsFile && existsSync(options.instructionsFile)) {
    args.push('--instructions-file', options.instructionsFile);
  }
  args.push(
    '--reasoning-effort', 'off',
    '--access', 'workspace',
    '--shell-sandbox', 'required',
    '--prompt-permission-mode', 'fail-on-ask',
  );
  for (const toolName of options.allowedTools) args.push('--allow-tool', toolName);
  args.push(
    '--no-subagents',
    '--ephemeral',
    '--max-model-requests', String(options.maxModelRequests),
    '--timeout', String(options.timeoutSec),
    '--format', 'result-json',
    '--prompt', '-',
  );
  return args;
}

export function parseTirionResultJson(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function checkTirionPermission(cwd: string, capability: 'edit' | 'read' | 'network', target: string) {
  const bin = [process.env.HOME ? join(process.env.HOME, '.local', 'bin', 'tirion') : '/usr/bin/tirion', '/usr/local/bin/tirion', '/usr/bin/tirion'].find((p) => existsSync(p)); if (!bin) return { exitCode: 127, decision: 'Unknown', target }; const res = spawnSync(bin, ['permissions', 'check', capability, '--target', target, '--json'], {
    cwd,
    encoding: 'utf8',
env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: process.env.HOME ?? '', ...minimalOllamaEnv() },
    timeout: 10_000,
  });
  const parsed = parseTirionResultJson(res.stdout ?? '');
  const data = (parsed?.data as Record<string, unknown> | undefined) ?? null;
  return { exitCode: res.status ?? 1, decision: typeof data?.decision === 'string' ? data.decision : 'Unknown', target };
}

function copyPlainTree(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(src)) {
    const s = join(src, name);
    const st = lstatSync(s);
    if (st.isSymbolicLink()) continue;
    const d = join(dst, name);
    if (st.isDirectory()) copyPlainTree(s, d);
    else if (st.isFile()) copyFileSync(s, d);
  }
}

export async function runTirionSupervised(options: TirionRunOptions): Promise<TirionRunOutcome> {
  assertSafePrompt(options.prompt);
  const cmd = options.command ?? 'tirion';
  const timeoutMs = options.timeoutMsOverride ?? (options.timeoutSec + 15) * 1000;

  return serial(async () => {
    const isolatedTmp = cmd === 'tirion' ? mkdtempSync(join(tmpdir(), 'settleowl-tirion-')) : null;
    const execDir = isolatedTmp ?? options.workDir;
    if (isolatedTmp) copyPlainTree(options.workDir, isolatedTmp);
    const args = options.extraArgs ? [...options.extraArgs] : buildTirionArgs({ ...options, workDir: execDir });
    const sandbox = new LocalSandbox({
      mode: 'local',
      root: execDir,
      confineShell: 'off',
      inheritEnv: false,
      env: minimalOllamaEnv(),
      commandAllowlist: [cmd],
      commandDenylist: ['git', 'gh', 'curl', 'wget', 'ssh'],
      timeoutMs,
      antiLeak: {
        forbiddenPaths: ['.git', '.env'],
        readOnlyPaths: ['src/reconcile', 'fixtures'],
        forbiddenCommandTokens: ['git ', 'gh '],
      },
    });
    const store = new FileSubagentSessionStore(options.sessionStoreFile);
    const runner = new CommandSubagentRunner({ defaultTimeoutMs: timeoutMs });
    const supervisor = new SubagentSupervisor({ runner, store, maxConcurrent: 1, maxDepth: 1 });
    const profile = createShellSubagentProfile({
      id: 'tirion-headless',
      name: 'Tirion Headless Worker',
      runtime: 'code-agent',
      command: cmd,
      args,
      cwd: execDir,
      env: minimalOllamaEnv(),
      timeoutMs,
    });

    try {
      const started = await supervisor.start({
        task: options.prompt,
        stdin: options.prompt,
        profile,
        sandbox,
        cwd: execDir,
        timeoutMs,
        traceValueFree: true,
      });
      const final = await supervisor.wait(started.id);
      if (isolatedTmp) copyPlainTree(isolatedTmp, options.workDir);
      const r = final.result;
      return {
        sessionId: final.id,
        status: final.status,
        exitCode: r?.exitCode ?? 1,
        timedOut: r?.timedOut ?? final.status === 'timed_out',
        durationMs: r?.durationMs ?? 0,
        parsedResult: r ? parseTirionResultJson(r.stdout) : null,
        stdoutPreview: (r?.stdout ?? '').slice(0, 400),
        stderrPreview: (r?.stderr ?? final.error ?? '').slice(0, 400),
      };
    } finally {
      supervisor.dispose();
      if (isolatedTmp) rmSync(isolatedTmp, { recursive: true, force: true });
    }
  });
}
