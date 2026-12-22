# SettleOwl Quality Checks Guide

## Configuration (quality.config.json)
Fill the four public values before CI. Blank settings stop the scan.

| Field | Value |
| --- | --- |
| `repository` | GitHub owner/name, case sensitive |
| `organization` | SonarQube Cloud organization key |
| `projectKey` | SonarQube Cloud project key |
| `region` | EU, US or AU |

## Trusted Execution Flow

1. Disable Automatic Analysis in SonarQube Cloud. Set `SONAR_TOKEN` only in GitHub Actions secrets, never locally. Trust only reviewed pushes to main. CI runs no local AI and does not scan pull requests.

2. Run the deterministic checks.
   ```bash
   npm ci --ignore-scripts
   npm run check
   ```

3. CI imports `coverage/lcov.info` and waits up to 300 seconds for the gate. It matches the Sonar task component, analysis key and exact main revision. A passing result requires both a successful scan and an OK gate for that analysis ID.

4. Download `settleowl-quality` from the trusted run for the full push SHA. Extract only `quality.json` to `.local/inbox/quality.json`.

5. Replace FULL_40_HEX_SHA with the commit from the run page, then verify locally.
   ```bash
   npm run verify:quality -- --file .local/inbox/quality.json --sha FULL_40_HEX_SHA
   ```

## Status Meanings

| Status | Meaning |
| --- | --- |
| PASSED | Tests, scan and verified gate passed for the expected revision |
| MISSING | The evidence file is absent |
| STALE | Project, ref, SHA or file fingerprint differs |
| UNKNOWN | Evidence or technical verification is incomplete |
| FAILED | Tests failed or Sonar returned a verified gate error |

## Security Notes

The SHA-256 fingerprint covers sorted relative paths, byte lengths and raw bytes. Local edits or line ending changes can invalidate evidence. Unsigned JSON cannot prove origin. Check the run URL, commit and Sonar analysis before accepting any result.
