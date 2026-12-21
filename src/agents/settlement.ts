import { runAgent } from '@future-agi/omega-core';
import { loadConfig } from '../config/index.js';
import { serial } from '../providers/queue.js';
import { makeProvider } from '../providers/ollama.js';
import { makeLookup } from '../tools/lookup.js';
import { Id, Args, validateAnswer, type Transaction } from '../validation/transaction.js';

export const agentName = 'SettlementLookupAgent';

export function lookup(id: string) {
  return serial(async () => {
    Id.parse(id);
    const config = loadConfig();
    const provider = makeProvider(config);
    const seen: Transaction[] = [];
    const tool = makeLookup(id, (row) => seen.push(row));

    const result = await runAgent({
      name: agentName,
      instructions: "Call transaction_lookup once with the exact given id. Then output only the returned JSON object containing id,currency,amountMinor,status as strings, no markdown.",
      model: provider.id,
      temperature: 0,
      tools: [tool],
    }, id, {
      providers: [provider],
      providerDefaults: false,
      run: { signal: AbortSignal.timeout(config.INFERENCE_TIMEOUT_MS) },
    });

    const calls = result.messages.flatMap((m) => m.toolCalls ?? []);
    if (calls.length !== 1) {
      throw new Error('Invalid tool call');
    }
    for (const call of calls) {
      const parsed = Args.parse(call.arguments);
      if (call.name !== 'transaction_lookup' || parsed.id !== id) {
        throw new Error('Missing or unexpected tool request');
      }
    }

    if (result.toolResults.length !== 1 || !result.toolResults[0].ok || result.toolResults[0].name !== 'transaction_lookup' || seen.length !== 1) {
      throw new Error('Invalid result');
    }

    return {
      transaction: validateAnswer(result.content, seen[0]),
      model: config.OLLAMA_MODEL,
      tool: result.toolResults[0].name,
    };
  });
}
