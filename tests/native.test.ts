import { lookup } from '../src/agents/settlement.js';
import { vi, it, afterEach, expect } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); });

it('uses the native Omega agent and returns the verified tool result', async () => {
  const row = { id: 'PAY-001', currency: 'USD', amountMinor: '1005', status: 'settled' };
  let n = 0;
  vi.stubGlobal('fetch', async (input: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (++n > 2) throw Error("excess");
    expect(String(input)).toBe('http://127.0.0.1:11434/api/chat');
    if (n === 1) expect(JSON.stringify(body.messages)).not.toContain('1005');
    if (n === 2) {
      expect(body.messages.at(-1).role).toBe('tool');
      expect(body.messages.at(-1).content).toContain('1005');
      expect(body.format).toBeTypeOf('object');
    }
    const message = n === 1
      ? { role: 'assistant', content: '', tool_calls: [{ function: { name: 'transaction_lookup', arguments: { id: row.id } } }] }
      : { role: 'assistant', content: JSON.stringify(row) };
    return new Response(JSON.stringify({ model: body.model, message, done: true, done_reason: 'stop' }) + '\n');
  });
  const result = await lookup(row.id);
  expect(result.transaction).toEqual(row);
  expect(n).toBe(2);
});
