# 9.0.0-GA · GOLDEN BUILD

Designated 30 November 2026 as the best working version and rollback baseline (everything through 8.0.0-GA r211). Tags `v9.0.0-GA`, `GOLDEN-BUILD-9.0.0-GA`; ZIP and SHA-256 in `releases/9.0.0-GA/`. Further changes are folded into 9.0.0-GA (revision bumped in `GOLDEN_BUILD.json`); the first snapshot is kept in `releases/9.0.0-GA-original/` with tag `GOLDEN-BUILD-9.0.0-GA-original`. To revert: deploy that exact ZIP (verify the checksum against `build.json`), then confirm footer `v9.0.0-GA`. Application rollback must preserve live GUS data. Verification: implementing-agent review only; fixture-only browser checks; nothing verified live; 40 test failures predate this work.

# 8.0.0-GA · PREVIOUS GOLDEN BUILD (superseded by 9.0.0-GA; frozen at r211, tag `GOLDEN-BUILD-8.0.0-GA-r211`)

Designated 22 November 2026 as the best working version and rollback baseline (7.0.121-GA code). Tags `v8.0.0-GA`, `GOLDEN-BUILD-8.0.0-GA`; ZIP and SHA-256 in `releases/8.0.0-GA/`. Further changes are folded into 8.0.0-GA (revision bumped in `GOLDEN_BUILD.json`); the first snapshot is kept in `releases/8.0.0-GA-original/` with tag `GOLDEN-BUILD-8.0.0-GA-original`. To revert: deploy that exact ZIP (verify the checksum against `build.json`), then confirm footer `v8.0.0-GA`. Application rollback must preserve live GUS data. Verification: implementing-agent review only; nothing verified in a signed-in browser.

# 7.0.0-GA · PREVIOUS GOLDEN BUILD (superseded by 8.0.0-GA; remains immutable)

Designated 19 November 2026 as the best working version and the rollback baseline (6.26.99-GA plus the epic-row SMART Goal, revision 20261119-7.0.0-r2; first snapshot kept in `releases/7.0.0-GA-original/`, tag `GOLDEN-BUILD-7.0.0-GA-original`). Tags `v7.0.0-GA`, `GOLDEN-BUILD-7.0.0-GA`; ZIP and SHA-256 in `releases/7.0.0-GA/`. To revert: deploy that exact ZIP (verify the checksum against `build.json`), then confirm footer `v7.0.0-GA`. Application rollback must preserve live GUS data. 6.0.0-GA (`GOLDEN-BUILD-6.0.0-GA`) is the previous golden and PLATINUM stays 5.1.1-GA; both remain immutable. The golden dataset snapshot was not re-captured for 7.0.0-GA (needs separate explicit authorization).

# 6.0.0-GA · PREVIOUS GOLDEN BUILD (superseded by 7.0.0-GA; remains immutable)

Designated 15 November 2026. Tags `v6.0.0-GA`, `GOLDEN-BUILD-6.0.0-GA`; ZIP and SHA-256 in `releases/6.0.0-GA/`. To revert: deploy that exact ZIP (verify the checksum against `build.json`), then confirm footer `v6.0.0-GA`. Application rollback must preserve live GUS data. Includes everything through 5.8.0-GA. PLATINUM stays 5.1.1-GA (`docs/PLATINUM_BUILD.md`); 5.0.0-GA (`GOLDEN-BUILD-5.0.0-GA`) is the previous baseline and remains immutable.

# 5.0.0-GA · PREVIOUS GOLDEN BUILD (superseded by 6.0.0-GA; remains immutable)

Frozen at revision 20261115-65. See `docs/PLATINUM_BUILD.md` for the master build.

Designated 15 November 2026 as the best working state. Tags `v5.0.0-GA`, `GOLDEN-BUILD-5.0.0-GA`; ZIP and SHA-256 in `releases/5.0.0-GA/`. To revert: deploy that exact ZIP (verify the checksum against `build.json`), then confirm footer `v5.0.0-GA`. Application rollback must preserve live GUS data. 4.0.0-GA (`GOLDEN-BUILD-4.0.0-GA`) remains immutable as the previous baseline. Revision 20261115-65 folds in the new product logo and the footer changes, removal of the duplicate Sources button and the redesigned Sources & connection panel; the first snapshot is preserved at `releases/5.0.0-GA-original/` and tag `GOLDEN-BUILD-5.0.0-GA-original`. Includes the Hourglass PR cycle-time dashboard (filters, links, engineers, guardrails), dimensional side-bar icons, the Daily Chronicle side-bar link (MQ only), tooltips above the side bar and the header logo.

# 4.0.0-GA · PREVIOUS GOLDEN BUILD

Designated 14 November 2026. Tags `v4.0.0-GA`, `GOLDEN-BUILD-4.0.0-GA`; ZIP and SHA-256 in `releases/4.0.0-GA/`. To revert: deploy that exact ZIP (verify checksum), confirm footer `v4.0.0-GA`. Application rollback must preserve live GUS data. The older 3.0.0-GA procedure below remains valid for that baseline.

# 3.0.0-GA · GOLDEN BUILD

The user designated 3.0.0-GA as the current preferred recovery baseline on 10 November 2026. At the user’s explicit request, the canonical 3.0.0-GA was consolidated with the light-tooltip patch and independent Compact/Full Updates versus expansion controls. Its earlier exact archive is preserved at releases/3.0.0-GA-original/ and GOLDEN-BUILD-3.0.0-GA-original. The private dataset snapshot is unchanged. It includes all changes through the shared executive delta cache, hourly evidence validation, status/review workflow, icon-only exceptions, Completed exemption, and consistently aligned GUS links. This is a user-designated recovery reference; verification limits remain documented below.

## Immutable application baseline

- Tags: `v3.0.0-GA` and `GOLDEN-BUILD-3.0.0-GA`
- Exact application ZIP: `releases/3.0.0-GA/cfs-release-review-tracker.zip`
- SHA-256, review and deployment metadata: `releases/3.0.0-GA/`
- Production: https://gus-apps.internal.salesforce.com/applets/cfs-release-review-tracker/

Preserve these tags and artifacts for future recovery. Earlier `v2.0.0-GA`, `GOLDEN-BUILD-2.0.0-GA`, original tags and archives remain unchanged. They are older recovery options, not the current preferred baseline.

## Backend — GOLDEN Dataset

The complete shared GUS Apps backend was captured separately as a private Salesforce ContentVersion file named **Release Intelligence Backend - GOLDEN Dataset - 3.0.0-GA**. It contains materialized release/epic/settings records and the complete app journal, including deleted release entries, drafts, comment history and stored source fields. Two identical journal reads established a stable capture. The uploaded compressed file was downloaded again and verified by SHA-256 and parsed dataset equality.

Public metadata/checksum is in `GOLDEN_DATASET.json`. The private recovery manifest, authenticated Salesforce file link and additional local copy are under `.local/golden-datasets/3.0.0-GA/`. Dataset contents, Salesforce record IDs and credentials must never enter Git or Pages. The backup created no anonymous download link or new organization-wide share. It preserves saved dashboard data, not an independently queried backup of every underlying Salesforce object or attachment.

## Application recovery

1. Preserve unrelated work. Obtain the exact ZIP and checksum from the 3.0.0-GA release or an isolated checkout of `GOLDEN-BUILD-3.0.0-GA`.
2. Verify the archive SHA-256 against `build.json`. Use the stored ZIP; rebuilding can change ZIP timestamps.
3. Upload that archive and complete GUS Apps review/promotion for the existing slug. Staging alone is not activation.
4. Verify activation and connection/footer version `3.0.0-GA`, then the affected workflow.

Application rollback must preserve live GUS records, comments, releases, drafts and journal history. Never automatically restore the dataset during code rollback: that could discard newer legitimate user work. Dataset restoration requires explicit authorization at restore time, a new pre-restore backup and compatibility checks. Prefer selective recovery through normal backend save paths; preserve the private snapshot as immutable evidence.

## Verification

Focused cache/executive tests and isolated browser checks cover prior feature changes. The 3.0.0-GA release additionally checks private snapshot integrity, application version and GUS icon alignment. Actual production backend journal capture/upload/readback was verified. Actual production model generation was not reverified. See `docs/verification.md` for detailed scope. A GOLDEN designation does not imply untested production behavior was verified.
