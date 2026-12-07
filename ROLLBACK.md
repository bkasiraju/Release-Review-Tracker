# Rollback to the GOLDEN-LIVE BUILD

**3.3.3-LIVE** is the GOLDEN-LIVE BUILD: the best working state of the ReleaseIQ applet and the target for any rollback or reset.

| Tag | Moves? | Use it for |
|-----|--------|-----------|
| `GOLDEN-LIVE-BUILD-3.3.3-r115.7` | Never | The fixed best working state (9.0.0-GA r115.7, marked by the user 7 December 2026) |
| `GOLDEN-LIVE-BUILD-3.3.3-r113` | Never | The previous fixed golden state (9.0.0-GA r113, 7 December 2026) |
| `GOLDEN-LIVE-BUILD-3.3.3` / `v3.3.3-LIVE` | Moves to each new fold into 3.3.3-LIVE | The latest golden build |
| `GOLDEN-LIVE-BUILD-2.2.2` (r108), `v2.0.0-LIVE` (r103), `v1.1.2-LIVE` (r93) | Never | Older frozen builds |

## Roll back the applet

1. Check out the build:
   ```bash
   git fetch --tags
   git checkout GOLDEN-LIVE-BUILD-3.3.3-r115.7    # or GOLDEN-LIVE-BUILD-3.3.3 (latest), GOLDEN-LIVE-BUILD-3.3.3-r113 (previous)
   ```
2. Check the archived package:
   ```bash
   cd releases/3.3.3-LIVE && shasum -a 256 -c SHA256SUMS && cd ../..
   ```
3. Run the gate and deploy:
   ```bash
   node scripts/test.js && node scripts/test.js browser
   python3 scripts/deploy.py --staging-only
   python3 scripts/deploy.py
   ```
   The deploy needs a review verdict in `.local/platform-review-verdict.json`.
4. Open the applet and check that the footer shows `v3.3.3-LIVE`.

The plan data lives in GUS and the applet store, not in the build, so a rollback does not change any plan or GUS record.
