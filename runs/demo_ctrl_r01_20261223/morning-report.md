# SettleOwl Morning Report (SYNTHETIC DATA)

> Notice: All transaction inputs and reconciliation metrics below are **synthetic** test data. No financial savings claims are made.

## Run Overview
- Run ID: `demo_ctrl_r01_20261223`
- Mode: `model`
- Start Time (ISO 8601): `2026-12-23T17:13:07.037Z`
- End Time (ISO 8601): `2026-12-23T17:13:37.459Z`
- Total Wall Duration: `30422 ms`
- Active Work Duration: `30409 ms`
- Idle Wait Duration: `0 ms`
- Unique Completed Batches: `4`
- Log Audit Status: `OK` (`0` anomalies)

## Reconciliation Totals (from Actual Log)
| Metric | Count |
|---|---:|
| Total Inputs | 114 |
| Valid Matched Pairs | 28 |
| Duplicates | 5 |
| Pending | 0 |
| Conflicts / Currency Mismatches | 15 |
| Agent Errors / Halts | 0 |
| Proposals / Patches | 0 |
| Isolated Tests Verified | 4 |

## Per-Currency Totals (Never Summed Across Currencies)
| Currency | Unit | Matched Count | Net Minor Total |
|---|---|---:|---:|
| USD | cents | 21 | `1801439850948503925` |
| JPY | yen | 12 | `116043` |

## Quality Gate Status (Baseline vs Candidate)
- Baseline SHA: `cb838432073c9af3921f99c213eca9e97a037530`
- Baseline Sonar Evidence Status: `STALE` (`awaiting_ci`)
- Candidate Sonar Status: `awaiting_ci` (`publishAllowed=false`)
- Sonar Deferred Note: Sonar gate for local candidate changes is deferred (`awaiting_ci` / G03B required).

## Top Key Evidence (Max 2)
- `evi_720553d72dd4` (`btx_e4acc4_101`, `duplicate`): Duplicate identical delivery counted once
- `evi_bf8e85542695` (`btx_e4acc4_102`, `source_conflict`): Conflicting event payload for btx_e4acc4_102

## Failure Examples
- None.

## Top Reviewer Actions
1. Review 15 source conflict / currency mismatch findings before any adapter change.
2. Run manual Git push and SonarQube Cloud verification (G03B) for candidate revision before publication.
