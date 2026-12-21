import { lookup } from '../src/agents/settlement.js';
import { describe, test, vi, expect, afterEach } from 'vitest';

vi.mock('../src/agents/settlement.js', () => ({
  agentName: 'SettlementLookupAgent',
  lookup: vi.fn(),
}));

const originalArgv = process.argv;
const originalExitCode = process.exitCode;

describe('CLI tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    vi.clearAllMocks();
    process.argv = originalArgv;
    process.exitCode = originalExitCode;
  });

  test('--id PAY-001 shows amountMinor', async () => {
    process.argv = ['node', 'cli', '--id', 'PAY-001'];
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.mocked(lookup).mockResolvedValueOnce({
      transaction: { id: 'PAY-001', currency: 'USD', amountMinor: '1005', status: 'settled' },
      tool: 'transaction_lookup', model: 'qwen3.5:4b'
    });
    await import('../src/cli/index.js');
    expect(log.mock.calls.flat()).toContain('1005');
  });

  test('--id bad exits with code 1', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    process.argv = ['node', 'cli', '--id', 'bad'];
    await import('../src/cli/index.js');
    expect(lookup).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  test('--id PAY-001 with offline lookup exits with code 1', async () => {
    process.argv = ['node', 'cli', '--id', 'PAY-001'];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(lookup).mockRejectedValueOnce(new Error('offline'));
    await import('../src/cli/index.js');
    expect(process.exitCode).toBe(1);
  });
});
