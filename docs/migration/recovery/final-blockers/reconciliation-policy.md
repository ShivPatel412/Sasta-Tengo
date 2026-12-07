# Reconciliation and ID decision

The snapshot restore retains all 31 original tables and 122 rows separately. The merged staging database has its own private network and credentials. The scripts check the staging schema name, verify source media hashes, compare rows rather than overwrite primary-key occupants, simulate transaction failure, and require a second application to make zero changes.

## Project IDs

Keep Studio IDs 1–3 and introduce original IDs 4–6 in the scoped rehearsal. Do not merge or redirect original ID 7 to Studio ID 1 without an explicit identity review. The title matches, but canonical repository identity does not. Description, poster, technologies and timestamps also differ. The public apex currently serves ID 7, while the Studio backend serves ID 1. An original automation draft explicitly references ID 7. There is no project FK in the checked schema. The scoped JSON scan and typed-column inventory did not establish external identity. IDs 2 and 3 also have conflicting repository and metadata values.

| Strategy | Assessment |
|---|---|
| Preserve both source-qualified identities | Recommended. Keep source 7 intact in the archival source, preserve Studio 1 and retain the source automation relationship. Approve a mapping before exposing or moving either record. |
| Redirect 7 to 1 | Reject for now. Existing clients and automation would be sent to a record whose identity has not been corroborated. |
| Insert 7 alongside 1 immediately | Reject for the production projects table. The public list would expose a potential duplicate and become seven rows. |
| Rename or replace 1 with 7 | Reject while local records and clients use 1. It can destroy local-only metadata and break existing URLs. |

The source snapshot is the durable record of old IDs. After owner review, either add a reviewed legacy alias with redirects tested for the affected clients, or keep genuinely different records separately and approve the published project count. Do not rewrite the current apex route as a side effect of this merge.

## Table disposition

| Tables | Staging policy |
|---|---|
| projects, project_types | Staged source 4–6 and missing categories only. Preserve target 1–3 and all existing category rows. Compare divergent source rows in the quarantine snapshot. |
| contacts, appointments, services | Added 3 contacts and 2 bookings. Checked service references. Source services is empty. No outbox jobs replayed. |
| next_v7_framing_assets, next_v7_framing_dossiers, next_v7_framing_candidates, next_v7_framing_heads, next_v7_source_requests | Staged source rows. Checked source-owner identity, candidate-to-dossier joins and 28 recovered assets. Never scheduled a worker. |
| next_v7_framing_events, next_workspace_tasks, education | Source and target empty in the recovered checkpoints. Kept target tables. |
| studio_photos | Matched all 8 duplicate originals by mapped owner, original upload hash and identical stored JPEG hash. Preserved existing photo IDs and added 28 source identities. Use source-to-target photo aliases before migrating dependent records. |
| studio_albums, studio_album_photos, studio_jobs, studio_job_events, studio_post_history, studio_settings | Source and target empty in the recovered checkpoints. Tested synthetic album transactions separately. |
| studio_drafts, experience, next_dashboard_preferences, users | Keep target records. Source owner's email matched uniquely for ownership translation. Drafts/settings and profile divergences need editorial review. Do not copy password hashes over the live user. |
| project_automation_drafts | Keep target automation disabled and hold source drafts for per-repository review, including project ID 7 conflict. |
| next_control_snapshot, next_workflow_runs | Archive historical snapshot and runs. Do not report old state as current or replay jobs. |
| next_booking_mutex, next_sessions, next_rate_limits, next_mail_outbox | Keep target operational state. Do not reopen sessions or replay historical notification jobs. |
| next_lead_conversations, next_rsvps, shiv_whatsapp_leads, shiv_whatsapp_message_claims | Studio-only tables retained. |

The full source remains recoverable, and this rehearsal deliberately leaves pending-review rows in their original snapshot. No production merge occurred.
