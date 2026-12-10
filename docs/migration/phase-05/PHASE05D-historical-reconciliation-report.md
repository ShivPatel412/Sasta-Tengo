# Phase 5D — Historical Production Data Reconciliation Report

- **Date (UTC)**: `2026-12-10`
- **Live Production DB Audited (via Phase 5B verified snapshot `shiv_master_local`)**: `41` InnoDB tables, read-only unchanged
- **Recovered Historical Archive Reference**: [original-db-inventory.txt](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/recovery/original-db-inventory.txt), [reconciliation.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/phase-02/reconciliation.md), [reconciliation-policy.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/recovery/final-blockers/reconciliation-policy.md), [reconciled-stage.txt](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/recovery/final-blockers/reconciled-stage.txt)

---

## 1. Executive Reconciliation Determination

- **Are historical projects and Studio photos lost or corrupted?** **No.**
- **Disposition status**: Historical deltas remain **intentionally excluded/quarantined in the encrypted recovery snapshot** per [reconciliation-policy.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/recovery/final-blockers/reconciliation-policy.md) pending explicit operator review because source records have identity and metadata conflicts with live Studio rows (`projects` `1` vs `7`, metadata differences on `2`/`3`, unverified canonical GitHub identity).
- **Live Production Integrity**: Zero live rows were overwritten, merged, or deleted.

---

## 2. Table-by-Table Comparison

| Domain / Table | Live DB (`shiv_master_local`) | Historical Archive Snapshot | Reconciled Elsewhere? | Conflicts / Variance Details | Recommended Action |
| :--- | ---: | ---: | :--- | :--- | :--- |
| **`projects`** | **3** (`id 1..3`) | **6** (`id 2..7`) | Staged only in isolated Phase 2 / recovery staging (`6` rows) | **Title match `1` (`Automatic Highlight Generation`) vs historical `7`**: differing `description`, `poster`, `technologies`, `github_url`, `created_at`, `updated_at` (`repoEqual=false`). Matching titles **`2` (`Hotel Management System`)** and **`3` (`Library Management System`)** also have metadata divergence. Source IDs **`4` (`Ask Her For Date`)**, **`5` (`Appointment Booking Plugin`)**, **`6` (`Sasta Tengo`)** exist only in historical projection/source. | Retain live `1..3` unchanged at cutover. Stage `4..6` and resolve `1` vs `7` only after operator approval. |
| **`project_types`** | **3** | **5** | Staged in recovery (`2` extra historical categories) | Two historical categories absent in live DB (`projects` `1..3` already covered by live categories). | Add missing categories only if importing projects `4..6`. |
| **`studio_photos`** | **8** | **36** | Verified `36/36` accessible in isolated Phase 10 staging | All **`8`** live `studio_photos` match identical SHA-256 bytes in the historical `36` (`8` byte-exact duplicates). **`28` additional original JPEGs** exist in the encrypted historical archive. | Preserve live IDs `1..8`; import `28` additional assets via owner-mapped aliases after approval. |
| **Project Assets (`media/projects/`)** | **3** files | **3** files (SHA-256 verified) | Verified in Phase 5B/5C (`3/3` `media-before.txt` `OK`) | `2/3` public exact-byte match documented previously; `3/3` archived binary hashes intact. | Keep all `3` files intact on `/home/patelsastatengo/server-data/sasta-tengo/media/projects/`. |
| **`contacts`** | **0** | **3** | Staged in recovery only | Held out of live DB to preserve clean Studio cutover baseline (`0` live rows). | Hold or import post-cutover via MD-02 manual review if desired. |
| **`appointments`** | **0** | **2** | Staged in recovery only | Held alongside `5` historical `next_mail_outbox` rows. | Do **not** auto-import mail outbox (`5` rows) to avoid re-sending old notifications. |
| **`project_automation_drafts`** | **3** | **9** | Held in quarantine archive | `6` extra historical drafts; **`1` historical draft references project `id=7`**, which does not match live `id=1` without ID mapping. | Keep target disabled and reconcile project `id=7` reference before importing drafts. |
| **`experience`** | **3** | **3** | Matched live Studio baseline | Profile divergences flagged in [reconciliation-policy.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/recovery/final-blockers/reconciliation-policy.md). | Retain live `3` rows unchanged. |
| **`next_v7_*` Gaming V7 Ledger** | **0** (`assets=0, dossiers=0, candidates=0`) | `assets=28`, `dossiers=2`, `candidates=2`, `heads=1`, `source_requests=3` | Held separately from live Studio DB | Active V7 workers use local host files (`/home/patelsastatengo/projects/shiv-os-gaming-v7/jobs/cdx-production-v1/`) rather than Studio DB. | Keep V7 historical DB rows quarantined; do not trigger workers. |
| **`studio_drafts` / `next_sessions` / `next_dashboard_preferences` / `users`** | `studio_drafts=1`, `next_sessions=1`, `prefs=1`, `users=1` | `studio_drafts=0`, `sessions=5`, `prefs=1`, `users=1` | Live Studio operational state newer | Live DB holds active admin password hash, `1` active session, and newer Studio draft. | Keep live `shiv_master_local` state exclusively; **never overwrite `users` or `next_sessions`**. |

---

## 3. Operator Approval Checklist (Post-Cutover / Separate Decision)

Production upgrade (`020`–`040`) preserves all `41` live tables intact with zero merges. Any subsequent historical import requires explicit sign-off on each independent item:

- [ ] **Projects `4`–`6` (`Ask Her For Date`, `Appointment Booking Plugin`, `Sasta Tengo`)**: Approve insertion of missing historical portfolio records into `projects` + `2` missing `project_types`.
- [ ] **Project `1` vs Historical `7` (`Automatic Highlight Generation`) & `2`/`3` Metadata**: Review differing `description`, `poster`, `technologies`, `github_url`, and timestamps; approve canonical metadata and ID alias before modifying live rows or drafts.
- [ ] **`28` Additional Historical `studio_photos`**: Approve owner-mapped alias import from encrypted historical media backup without disturbing live IDs `1..8`.
- [ ] **`3` Historical Contacts & `2` Appointments**: Approve read-only archival import into MD-02 CRM (`MAIL_DELIVERY_ENABLED=0` mandatory so old emails never re-fire).
- [ ] **`6` Historical Automation Drafts**: Hold until project `7 -> 1` mapping is approved.
