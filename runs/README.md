# SettleOwl Sanitized Run Evidence (`runs/`)

All files in this directory are sanitized execution logs and morning reports generated from **synthetic** settlement fixtures using local Ollama (`qwen3.5:4b`, context `16384`) and Future AGI Omega `1.7.0`. No production data, credentials, private paths, or chain-of-thought traces are included.

## Honest Scope Notice (Night Shift 2026)

A continuous 6-hour (`360` to `390` minute) unattended overnight run was **not** completed before the Night Shift 2026 deadline (`2026-12-24 01:29 WIB`). SettleOwl makes **no claim** of fulfilling the 6-hour continuous run duration requirement. The artifacts below document verified shorter executions: a scheduled 3-batch smoke run on the frozen G03B revision and an authentic mid-batch `kill -9` crash-recovery verification against an identical-seed control run.

## Included Runs

| Run Directory | Type | Mode | Summary |
| --- | --- | --- | --- |
| `smoke_g03b_20261224/` | Scheduled 3-batch smoke on frozen commit `675385de45d09c34b99258ba5e65077c4b01bae9` | `model` (local Qwen + Omega) | 3 unique batches, `audit:run` OK (`0` anomalies), `USD` 9 matched (`199420` cents), `JPY` 8 matched (`93912` yen), baseline Sonar status `PASSED`. |
| `demo_plug_r01_20261223/` | Authentic pull-the-plug recovery (`kill -9` mid-`b01_delayed_pair`, resumed in new OS PID) | `model` (local Qwen + Omega) | 4 unique batches completed once each across 2 invocations, `audit:run` OK (`0` anomalies), `USD` 21 matched (`1801439850948503925` cents), `JPY` 12 matched (`116043` yen). |
| `demo_ctrl_r01_20261223/` | Identical-seed control run (`seed: p10b-plug-v1`, single invocation) | `model` (local Qwen + Omega) | Matches `demo_plug_r01_20261223` batch list, symptom clusters, and per-currency BigInt totals identically. |

## Reproduce Locally

```bash
npm ci --ignore-scripts
npm run check
npm run smoke -- --run-id local_smoke_check --seed g03b-final-v1 --with-model
npm run audit:run -- --run-id local_smoke_check
npm run report -- --run-id local_smoke_check
```
