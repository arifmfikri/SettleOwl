# SettleOwl Morning Report (SYNTHETIC DATA)

> Notice: All transaction inputs and reconciliation metrics below are **synthetic** test data. No financial savings claims are made.

## Run Overview
- Run ID: `smoke_g03b_20261224`
- Mode: `model`
- Start Time (ISO 8601): `2026-12-23T17:48:03.801Z`
- End Time (ISO 8601): `2026-12-23T17:48:31.667Z`
- Total Wall Duration: `27866 ms`
- Active Work Duration: `27850 ms`
- Idle Wait Duration: `0 ms`
- Unique Completed Batches: `3`
- Log Audit Status: `OK` (`0` anomalies)

## Reconciliation Totals (from Actual Log)
| Metric | Count |
|---|---:|
| Total Inputs | 68 |
| Valid Matched Pairs | 13 |
| Duplicates | 4 |
| Pending | 0 |
| Conflicts / Currency Mismatches | 12 |
| Agent Errors / Halts | 0 |
| Proposals / Patches | 0 |
| Isolated Tests Verified | 3 |

## Per-Currency Totals (Never Summed Across Currencies)
| Currency | Unit | Matched Count | Net Minor Total |
|---|---|---:|---:|
| USD | cents | 9 | `199420` |
| JPY | yen | 8 | `93912` |

## Quality Gate Status (Baseline vs Candidate)
- Baseline SHA: `675385de45d09c34b99258ba5e65077c4b01bae9`
- Baseline Sonar Evidence Status: `PASSED` (`baseline_passed`)
- Candidate Sonar Status: `awaiting_ci` (`publishAllowed=false`)
- Sonar Deferred Note: Sonar gate for local candidate changes is deferred (`awaiting_ci` / G03B required).

## Top Key Evidence (Max 2)
- `evi_addf5ec8e317` (`btx_40cb93_101`, `duplicate`): Duplicate identical delivery counted once
- `evi_8b3dccd83960` (`btx_40cb93_102`, `source_conflict`): Conflicting event payload for btx_40cb93_102

## Failure Examples
- None.

## Top Reviewer Actions
1. Review 12 source conflict / currency mismatch findings before any adapter change.
2. Run manual Git push and SonarQube Cloud verification (G03B) for candidate revision before publication.
