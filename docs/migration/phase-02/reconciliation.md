# ST-04, ST-06 and ST-07 • Source inventory and reconciliation

## Sources

| Scope | Evidence | Disposition |
|---|---|---|
| Studio MySQL | shiv-master-mysql / shiv_master_local. Thirty-five InnoDB tables. [Columns, indexes and constraints](local-schema.md). [Exact snapshot row counts](staging-results.txt). | Encrypted logical snapshot backed up and restore-tested. Existing Studio data is the staging destination baseline. |
| Original MariaDB / Hyperdrive | Public Worker projects projection has six items. The authoritative DSN, database dump and schema are unavailable. Vercel's historical provider identity is unverified. | Missing records can be rehearsed with the public projection. A source-side schema diff, full field fidelity check and private record import are blocked. |
| E backup drive | ServerBackups/Databases and Projects contained no existing files before this run. ServerBackups/WSL contains Ubuntu-20261205-135448.vhdx. Read-only mount request returned “A required privilege is not held by the client.” | No original DB or media was recovered from the disk image. No write or mount of that archive occurred. |
| Ancillary data | Local snapshot contains users, sessions, contacts, appointments, experience, project/category/automation data, workspace, leads, Studio albums/photos/drafts/jobs/settings and Gaming Reel event and asset tables. Supabase, historical Blob and n8n sources were not exportable. | Keep source lineage separate. Verify each independently and reconcile cross-store references after receiving approved exports. |

## Visible project reconciliation

| Project | Source public ID | Studio ID before | Proposed staged ID | Treatment |
|---|---:|---:|---:|---|
| Automatic Highlight Generation | 7 | 1 | 1 | Map source ID 7 to local ID 1. No local PK change. Preserve both identities in the planned source-to-target ledger. |
| Hotel Management System | 2 | 2 | 2 | Retain local row. Review metadata differences against the raw source. |
| Library Management System | 3 | 3 | 3 | Retain local row. Review metadata differences against the raw source. |
| Ask Her For Date | 4 | — | 4 | Rehearse insert from public fields only. |
| Appointment Booking Plugin | 5 | — | 5 | Rehearse insert from public fields only. |
| Sasta Tengo | 6 | — | 6 | Rehearse insert from public fields only. |

The three matching titles have different GitHub URLs, descriptions, poster and technology values. Their current titles provide a proposed mapping, not authoritative identity proof. Automatic Highlight Generation also differs in creation time. Before approval, compare raw records and assets with the owner. The local schema has a project-level primary key and category/featured indexes. The automation drafts have a project_id field, so preserve local IDs and use the mapping for original-source references before validating joins. Local project categories already cover the public rows in this rehearsal. The script aborts on conflicting occupant, missing category or changed project inventory. It preserves existing rows and records IDs 4–6 only in the isolated st_phase02 schema.

Private data, credentials, raw dumps and session tokens are excluded from Git. For the final migration, compare table and column definitions, keys and constraints, generated fields, charset/collation, DB timezone and raw values for every table. Deduplicate using verified identity, then resolve relationships by source-qualified mapping. Preserve original timestamps and storage metadata. Keep legacy session rows in the encrypted archive. Decide separately whether to invalidate and reauthenticate sessions at cutover. Use distinct queue ownership to avoid replaying notifications or external jobs.
