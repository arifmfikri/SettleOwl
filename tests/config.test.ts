import { describe, it, expect } from 'vitest';
import {loadConfig} from '../src/config/index.js';
import {makeProvider} from '../src/providers/ollama.js';

// Test loadConfig defaults
it('returns local OLLAMA_MODEL qwen3.5:4b, numeric OLLAMA_NUM_CTX 16384 and MAX_CONCURRENT_INFERENCE 1', () => {
  const config = loadConfig({});
  expect(config.OLLAMA_MODEL).toBe('qwen3.5:4b');
  expect(typeof config.OLLAMA_NUM_CTX).toBe('number');
  expect(config.OLLAMA_NUM_CTX).toBe(16384);
  expect(typeof config.MAX_CONCURRENT_INFERENCE).toBe('number');
  expect(config.MAX_CONCURRENT_INFERENCE).toBe(1);
});

// Test makeProvider returns valid provider ID
it('makeProvider(loadConfig({})).id is truthy', () => {
  const config = loadConfig({});
  const provider = makeProvider(config);
  expect(provider.id).toBeTruthy();
});

// Test loadConfig rejects invalid overrides
describe('loadConfig rejects overrides', () => {
  it('rejects OLLAMA_BASE_URL remote or /api', () => {
    expect(() => loadConfig({OLLAMA_BASE_URL: 'http://remote.example.com'}))
      .toThrow();
    expect(() => loadConfig({OLLAMA_BASE_URL: '/api'}))
      .toThrow();
  });

  it('rejects OLLAMA_MODEL override', () => {
    expect(() => loadConfig({OLLAMA_MODEL: 'wrong-model'}))
      .toThrow();
  });

  it('rejects OLLAMA_API_KEY override', () => {
    expect(() => loadConfig({OLLAMA_API_KEY: 'test-key'}))
      .toThrow();
  });

  it('rejects MAX_CONCURRENT_INFERENCE string override', () => {
    expect(() => loadConfig({MAX_CONCURRENT_INFERENCE: '2'}))
      .toThrow();
  });

  it('rejects OLLAMA_NUM_CTX non-default value', () => {
    expect(() => loadConfig({OLLAMA_NUM_CTX: '65536'}))
      .toThrow();
  });

  it('rejects INFERENCE_TIMEOUT_MS zero', () => {
    expect(() => loadConfig({INFERENCE_TIMEOUT_MS: '0'}))
      .toThrow();
  });

  it('rejects HEADLESS_TIMEOUT_MS NaN', () => {
    expect(() => loadConfig({HEADLESS_TIMEOUT_MS: 'NaN'}))
      .toThrow();
  });

  it('rejects CODING_TIMEOUT_MS negative', () => {
    expect(() => loadConfig({CODING_TIMEOUT_MS: '-1'}))
      .toThrow();
  });
});
