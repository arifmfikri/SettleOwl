import { createOllamaChatProvider } from '@future-agi/omega-core';
import type { Config } from '../config/index.js';
import { z } from 'zod';
import { TransactionSchema } from '../validation/transaction.js';

export function makeProvider(
  config: Config,
  outputSchema: z.ZodType = TransactionSchema,
  providerId?: string,
) {
  if (config.OLLAMA_BASE_URL !== 'http://127.0.0.1:11434') {
    throw new Error('Only OLLAMA_BASE_URL http://127.0.0.1:11434 is allowed');
  }
  if (config.OLLAMA_MODEL !== 'qwen3.5:4b') {
    throw new Error('Only OLLAMA_MODEL qwen3.5:4b is allowed');
  }
  if (config.MAX_CONCURRENT_INFERENCE !== 1) {
    throw new Error('Only MAX_CONCURRENT_INFERENCE 1 is allowed');
  }

  return createOllamaChatProvider({
    id: providerId,
    model: 'qwen3.5:4b',
    baseUrl: 'http://127.0.0.1:11434',
    numCtx: config.OLLAMA_NUM_CTX,
    options: { temperature: 0 },
    think: false,
    nativeStructuredOutput: true,
    timeoutMs: config.INFERENCE_TIMEOUT_MS,
    totalTimeoutMs: config.INFERENCE_TIMEOUT_MS,
    fetch: (input, init) => {
      const body: { messages?: { role: string }[]; tools?: unknown; format?: unknown } | undefined =
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      if (!body || !Array.isArray(body.messages)) {
        return globalThis.fetch(input, { ...init, redirect: 'error' });
      }
      const lastMessage = body.messages.at(-1);
      if (lastMessage?.role !== 'tool') {
        return globalThis.fetch(input, { ...init, redirect: 'error' });
      }
      if (!body.format) {
        body.format = z.toJSONSchema(outputSchema);
        delete body.tools;
      }
      return globalThis.fetch(input, { ...init, body: JSON.stringify(body), redirect: 'error' });
    },
  });
}
