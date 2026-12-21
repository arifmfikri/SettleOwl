import { z } from 'zod';

const schema = z.object({
  OLLAMA_BASE_URL: z.literal('http://127.0.0.1:11434').default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.literal('qwen3.5:4b').default('qwen3.5:4b'),
  OLLAMA_NUM_CTX: z.literal('16384').default('16384').transform(Number),
  MAX_CONCURRENT_INFERENCE: z.literal('1').default('1').transform(Number),
  INFERENCE_TIMEOUT_MS: z.literal('60000').default('60000').transform(Number),
  HEADLESS_TIMEOUT_MS: z.literal('180000').default('180000').transform(Number),
  CODING_TIMEOUT_MS: z.literal('360000').default('360000').transform(Number),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = schema.safeParse(env);
  if (result.success === false || env.OLLAMA_API_KEY !== undefined || env.OLLAMA_HOST !== undefined) {
    throw new Error('Invalid local configuration');
  }
  return result.data;
}

export type Config = ReturnType<typeof loadConfig>;
