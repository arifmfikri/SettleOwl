# SettleOwl P02 Engineering Guidelines

SettleOwl is a payments CLI for synthetic transaction lookup. Tirion writes code, tests, configuration and documentation. Codex coordinates, reviews, debugs and verifies. Future AGI Omega 1.7.0 runs SettlementLookupAgent.

## Runtime Environment
- Use Node.js 24 and npm.
- Keep TypeScript strict with ESM, NodeNext modules and an ES2023 target.
- Use Vitest with V8 coverage.
- Validate tool arguments with Zod and compare every output field against the fixture.
- Use local Ollama at `http://127.0.0.1:11434` with `qwen3.5:4b`, context 16384 and one active inference. Run one CLI process at a time. No cloud, fallback, model swaps or new models.
- Preserve integer strings. Use BigInt for arithmetic. Never ask an LLM to calculate amounts.

## Directory Structure
```
src/
  agents/      # Core settlement logic per ID, synthetic lookup only
  cli/         # Payments CLI entry point and command arguments
  config/      # Environment and schema configs (no secrets)
  providers/   # Ollama client wrapper with strict localhost binding
  tools/       # Read-only transaction_lookup
  validation/  # Shared Zod input and response schemas

tests/         # Vitest tests matching fixture contracts exactly
fixtures/      # JSON fixtures with all required output fields
.local/        # Private artifacts. Preserve .local/p01 unchanged.
runs/          # Reserved for future sanitized public evidence only
```

## Key Constraints
- Keep credentials, private logs and raw recordings out of public files. Never use real transactions or employer data or code.
- Agents, scripts and subprocesses must never use Git or GitHub, install hooks or access .git. The human owner handles version control and publication manually.
- Use original work and truthful evidence for Night Shift 2026.
- Do not modify models.

## Workflow Rules
1. **Investigate** callers, siblings, tests before modifying behavior
2. **Mirror test conventions** when adding tests
3. Run `npm run check` offline and verify `coverage/lcov.info`.
4. Run `npm run smoke:model` separately and confirm a real `transaction_lookup` call for each ID.
5. **Prefer targeted edits**. Use whole-file replacement only if necessary
6. **Verify change** against behavior and fixture contracts. Review before handing off to the owner

## Deliverables
- Typed small modules with integer strings / BigInt arithmetic
- All output fields validated against fixtures using Zod
- Local inference only
