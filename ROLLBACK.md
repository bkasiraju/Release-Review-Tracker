# Rollback to the GOLDEN-LIVE BUILD

**4.0.0-LIVE** is the GOLDEN-LIVE BUILD (designated by the user on 22 December 2026, 9.0.0-GA r115.43): the best working state of the ReleaseIQ applet and the target for any rollback or reset.

| Tag | Moves? | Use it for |
|-----|--------|-----------|
| `GOLDEN-LIVE-BUILD-4.0.0-r115.43` | Never | The fixed best working state (9.0.0-GA r115.43, marked by the user 22 December 2026). Use this first. |
| `GOLDEN-LIVE-BUILD-4.0.0` / `v4.0.0-LIVE` | Moves to each new fold into 4.0.0-LIVE | The latest golden build |
| `GOLDEN-LIVE-BUILD-3.3.3` / `v3.3.3-LIVE` | Never (frozen at r115.42) | The previous live build |
| `GOLDEN-LIVE-BUILD-3.3.3-r115.7`, `GOLDEN-LIVE-BUILD-3.3.3-r113` | Never | Earlier fixed golden states (7 December 2026) |
| `GOLDEN-LIVE-BUILD-2.2.2` (r108), `v2.0.0-LIVE` (r103), `v1.1.2-LIVE` (r93) | Never | Older frozen builds |

## Roll back the applet

1. Check out the build:
   ```bash
   git fetch --tags
   git checkout GOLDEN-LIVE-BUILD-4.0.0-r115.43    # or GOLDEN-LIVE-BUILD-4.0.0 (latest), GOLDEN-LIVE-BUILD-3.3.3 (previous)
   ```
2. Check the archived package:
   ```bash
   cd releases/4.0.0-LIVE && shasum -a 256 -c SHA256SUMS && cd ../..
   ```
3. Run the gate and deploy:
   ```bash
   node scripts/test.js && node scripts/test.js browser
   python3 scripts/deploy.py --staging-only
   python3 scripts/deploy.py
   ```
   The deploy needs a review verdict in `.local/platform-review-verdict.json`.
4. Open the applet and check that the footer shows `v4.0.0-LIVE`.

The plan data lives in GUS and the applet store, not in the build, so a rollback does not change any plan or GUS record.
