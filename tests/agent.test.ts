import { describe, it, vi, expect, beforeEach } from 'vitest';
import { runAgent } from '@future-agi/omega-core';
import { lookup as realLookup } from '../src/agents/settlement.js';

vi.mock('@future-agi/omega-core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@future-agi/omega-core')>();
  return {
    ...original,
    runAgent: vi.fn(),
  };
});

describe('lookup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects when Ollama is unavailable', async () => {
    vi.mocked(runAgent).mockRejectedValueOnce(new Error('Ollama unavailable'));

    await expect(realLookup('PAY-001')).rejects.toThrow('Ollama unavailable');
  });

  it('rejects on inference timeout', async () => {
    vi.mocked(runAgent).mockRejectedValueOnce(new DOMException('Inference timeout', 'TimeoutError'));

    await expect(realLookup('PAY-001')).rejects.toThrow('Inference timeout');
  });

  it('rejects when tool is missing', async () => {
    vi.mocked(runAgent, { partial: true }).mockResolvedValueOnce({
      content: '{}',
      messages: [],
      toolResults: [],
    });

    await expect(realLookup('PAY-001')).rejects.toThrow('Invalid tool call');
  });

  it('rejects when unexpected tool is called', async () => {
    vi.mocked(runAgent, { partial: true }).mockResolvedValueOnce({
      content: '{}',
      messages: [{role: 'assistant', content: '', toolCalls: [{id: 'test-call', name: 'delete_payment', arguments: {id: 'PAY-001'}}]}],
      toolResults: [],
    });

    await expect(realLookup('PAY-001')).rejects.toThrow('Missing or unexpected tool request');
  });

  it('handles malformed input before runAgent', async () => {
    const result = realLookup('@invalid-id');

    await expect(result).rejects.toThrow();
    expect(runAgent).not.toHaveBeenCalled();
  });
});
