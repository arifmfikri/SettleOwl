# SettleOwl

SettleOwl is a local Settlement Adapter Watch CLI for payments engineering teams. It reconciles synthetic JSONL event feeds against RFC 4180 settlement CSV batches using deterministic `BigInt` minor-unit rules, triages anomalies with two Future AGI Omega `1.7.0` agents running on local Ollama (`qwen3.5:4b`), isolates repair proposals through headless Tirion, and recovers from mid-batch process crashes without duplicating completed work.

## Why Minor Units Matter

A settlement adapter that applies a fixed decimal shift can silently corrupt money. USD `"1005"` is 10 dollars and 5 cents, while JPY `"1500"` is 1,500 yen. SettleOwl stores all monetary amounts as integer strings and computes arithmetic exclusively with deterministic `BigInt` rules. The LLM never calculates money or relaxes validation.

## Implemented and Verified Capabilities

- **Single-record lookup (`src/agents/settlement.ts`):** `SettlementLookupAgent` on Omega `1.7.0` with read-only `transaction_lookup` and Zod verification against `fixtures/transactions.json`.
- **Synthetic contracts and fixtures (`src/contracts/`, `src/fixtures/`):** Seeded JSONL and CSV generator for USD (0 to 2 decimals) and JPY (0 decimals), including precision edges, values above `Number.MAX_SAFE_INTEGER`, duplicates, delayed arrivals, and conflicts.
- **Deterministic replay and evaluator (`src/adapters/`, `src/reconcile/`):** RFC 4180 CSV parser and independent comparator classifying `match`, `duplicate`, `pending`, `missing`, `invalid_input`, `source_conflict`, `currency_mismatch`, and `parser_defect_candidate`.
- **Two-agent Omega workflow (`src/agents/`):** Triage Agent proposes hypotheses from replay evidence; Verification Agent runs in an isolated session without Triage conclusions, executes allowlisted read-only checks, and blocks unverified IDs or numeric edits.
- **Crash-resumable runtime (`src/runtime/`, `src/schedule/`):** Two-level cross-process locks, atomic checkpoint state, Omega durable-task journaling (`stepKind: 'compute'`), sanitized append-only JSONL run logs, log auditing, and Markdown morning reports.
- **Isolated repair proposals (`src/repair/`):** Runs headless Tirion in an isolated staging copy under `LocalSandbox`, produces Git-free unified diffs, and links local `quality.json` Sonar evidence (`awaiting_ci` until CI verifies the candidate revision).

## Honest Scope and Limitations (Night Shift 2026)

- **No 6-hour continuous run claim:** A continuous 6-hour (`360` to `390` minute) unattended overnight run was **not** completed before the Night Shift 2026 deadline (`2026-12-24 01:29 WIB`). This repository makes no claim of fulfilling the 6-hour duration requirement.
- **Sanitized run evidence (`runs/`):** Contains verified shorter executions with local `qwen3.5:4b` and Omega `1.7.0`, including a 3-batch scheduled smoke run (`runs/smoke_g03b_20261224/`) and an authentic mid-batch `kill -9` pull-the-plug recovery compared against an identical-seed control (`runs/demo_plug_r01_20261223/` vs `runs/demo_ctrl_r01_20261223/`). See [runs/README.md](runs/README.md).
- **Synthetic data only:** All fixtures and run logs are synthetic. Never run SettleOwl on production or employer data.
- **Single local inference:** Requires local Ollama at `http://127.0.0.1:11434` with `qwen3.5:4b` (context `16384`, `think=false`), one active inference at a time, and no cloud fallback.

## Setup and Commands

Requires Node.js 24, npm, and local Ollama (`qwen3.5:4b`) for model-backed commands. Deterministic checks run fully offline without a GPU.

```bash
npm ci --ignore-scripts
npm run check
```

| Command | Purpose |
| --- | --- |
| `npm run check` | Offline typecheck, build, Vitest suite (31 files, 125 tests), and V8 LCOV coverage |
| `npm run lookup -- --id PAY-001` | Single-record Omega + Qwen lookup (`PAY-001`..`PAY-003`) |
| `npm run smoke:model` | Real local model lookup across all three baseline IDs |
| `npm run fixtures` | Generate seeded synthetic JSONL and CSV corpus in `.local/` |
| `npm run replay` | Run deterministic RFC 4180 CSV and JSONL reconciliation |
| `npm run agents:smoke` | Run two-agent Triage + independent Verification workflow on Ollama |
| `npm run repair:smoke` | Run isolated headless Tirion proposal smoke with `quality.json` gate check |
| `npm run smoke -- --run-id <id> --with-model` | Run 3-batch scheduled smoke cycle |
| `npm run demo:crash -- --run-id <id> --with-model` | Run 4-batch crash-recovery scenario |
| `npm run status -- --run-id <id>` / `npm run resume -- --run-id <id>` | Inspect durable checkpoint and resume in a new OS process |
| `npm run audit:run -- --run-id <id>` / `npm run report -- --run-id <id>` | Audit append-only log integrity and generate Markdown morning report |
| `npm run verify:quality -- --file .local/inbox/quality.json --sha <40-hex>` | Verify downloaded SonarQube Cloud CI evidence locally |

## Quality Gate and Verification

- GitHub Actions workflow `.github/workflows/quality.yml` runs on pushes to `main`, executes `npm run check`, imports `coverage/lcov.info` into SonarQube Cloud (`arifmfikri_SettleOwl`, EU), waits for the unmodified Quality Gate, and uploads `quality.json`.
- See [docs/quality.md](docs/quality.md) for the evidence schema and verification flow.

## AI Tools and Agent Disclosure

- **Tirion** (with local Ollama `qwen3.5:4b`): primary coding agent for source code, tests, scripts, configuration, and documentation.
- **Future AGI Omega `1.7.0`**: runtime orchestrating product agents, tool calls, and durable-task journaling locally.
- **Codex**: coordination, review, debugging, and verification during P02 to P03.
- **Antigravity**: coordination, task breakdown, code review, testing, and G03/G03B/final packaging verification during P04 to submission.

## License

Distributed under the MIT License. See [LICENSE](LICENSE).
