# SettleOwl

SettleOwl is a local settlement lookup CLI for payments engineers, backend developers, QA engineers and financial platform teams. P02 retrieves and verifies one synthetic transaction at a time.

## Why minor units matter

A settlement adapter can misread an integer amount as a decimal amount. For example, USD `"1005"` represents 10 dollars and 5 cents, while JPY `"1500"` represents 1,500 yen. A fixed decimal shift can silently change the value. This release establishes a verified source record for future conversion checks.

## Architecture Overview

1. The CLI accepts a transaction ID and starts `SettlementLookupAgent` with Future AGI Omega 1.7.0.
2. Qwen receives the ID and requests the read-only `transaction_lookup` tool through local Ollama.
3. Zod validates the arguments and the matching record in `fixtures/transactions.json`.
4. Omega returns the result to Qwen. SettleOwl checks the structured response against the ID, currency, amount string and status in the fixture.

No calculations are performed by the LLM. SettleOwl preserves minor units as integer strings.

## Technical Stack

Node.js 24, npm, strict TypeScript with ES modules, Zod, Vitest with V8 coverage, Omega and the native Ollama provider.

## Development Environment Setup

You need Node.js 24, npm and a local Ollama instance at `http://127.0.0.1:11434` with `qwen3.5:4b` already installed. Confirm the model appears in `ollama list` before running a lookup. The context size is 16,384 tokens.

Use `.env.example` as a reference only. The application reads the process environment and provides safe defaults. Unset `OLLAMA_HOST` and `OLLAMA_API_KEY` in the current terminal. Do not store credentials in the project.

```bash
# Verify Ollama model availability
ollama list

# Install dependencies without script execution hooks
npm ci --ignore-scripts

# Build the TypeScript project
npm run build
```

## CLI Usage Examples

Try any of the three synthetic transactions.

```bash
# Basic lookup operation
npm run lookup -- --id PAY-001
npm run lookup -- --id PAY-002
npm run lookup -- --id PAY-003
```

A successful lookup shows the agent, model, ID, currency, minor units, status, tool, validation result and elapsed time. For PAY-002, expect USD, `"7219"` and `held`. An unknown ID, missing tool call or mismatch produces a nonzero exit code.

## Testing and Quality Assurance

After installing dependencies, run the deterministic checks offline. They need no GPU or Ollama service.

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Check TypeScript types |
| `npm run build` | Compile TypeScript into dist |
| `npm test` | Run the Vitest suite |
| `npm run coverage` | Generate `coverage/lcov.info` |
| `npm run check` | Run type checking, build, tests and coverage in sequence |

Run `npm run smoke:model` separately after building. It uses real Omega and local Qwen to verify all three IDs in sequence.

## Known Limitations

- Synthetic fixtures only. Never use production or employer data.
- The inference timeout is 60 seconds. No cloud fallback is available.
- Run one CLI process at a time. The queue serializes requests within a single process.

## Development Roadmap

Planned work includes JSONL replay, CSV reconciliation, deterministic BigInt arithmetic, adapter regression testing, local patch proposals, crash recovery and overnight reports.

## AI Coordination Disclosure

Tirion is the primary coding agent. It uses local Qwen to generate code, tests, configuration and documentation. Codex coordinates development, reviews and integrates changes, debugs failures and verifies results. Omega runs SettlementLookupAgent.

## Licensing

This project is distributed under the MIT License. See [LICENSE](LICENSE) for terms and permissions.
