# PG-06B.09 Acceptance Report — Idea Vault & Knowledge Base

- **Branch**: `migration/postgresql`
- **Target Schema**: `sasta_pg05_val` (`postgres_shared` / `sasta_tengo`)
- **Extension Status**: `pgvector 0.8.7` installed in `public` schema (`vector`), while knowledge semantic embedding remains optional and cleanly degrades to deterministic keyword retrieval when no embedding model is configured.
- **Status**: PASS

## Converted Modules
- `lib/md10-ideas.mjs`:
  - Dual-dialect Idea Vault queries using `dialectSql`, `whereBuilder`, `insertedId`, and `affectedCount`.
  - Converted MySQL-specific constructs: `COUNT(*) FILTER (WHERE ...)` in `getIdeaOverview`, `COALESCE(i.tags, '[]'::jsonb) @> jsonb_build_array($N::text)` for tag filtering, `(i.updated_at AT TIME ZONE 'UTC')::date` bounds, `ILIKE` search, `::jsonb` casts on JSONB columns (`tags`, `research_notes`, `business_research`, `technical_research`, `snapshot`, `technologies`, `resource_links`, `metadata`), and `RETURNING id` on all inserts/deletes.
  - Intentional `convertIdeaToProjectWorkspace` preserves private `readiness_state = 'private_draft'`, phases, milestones, events, and duplicate conversion guards in PostgreSQL transactions.
- `lib/md11-knowledge.mjs`:
  - Dual-dialect Knowledge Base overview (`COUNT(*) FILTER (WHERE ...)`), collections tree, tag `@> jsonb_build_array(...)` filtering, `ILIKE` search, parameterized `enrichLinks` across `idea`, `project_workspace`, `task`, and `document`, document revision history, `addKnowledgeLink` upsert targeting `ON CONFLICT (owner_id, document_id, target_type, target_id) DO UPDATE`, knowledge graph, deterministic keyword RAG retrieval, JSON bundle export, and transactional import.

## Test Evidence
- `npm test` (MySQL default): `540` tests, `530` pass, `0` fail, `10` skipped (including `tests/md10-ideas.test.mjs` and `tests/md11-knowledge.test.mjs` mock compatibility preserved).
- `PG06B_IDEAS_KB=1 node --test tests/db-postgres-ideas-kb-acceptance.test.mjs` against `sasta_pg05_val`: `1/1` pass, verifying full Idea Vault CRUD, revisions, optimistic conflicts, untrusted conversations, documents, resources, roadmap phases/milestones, due reminders, JSONB tag filtering, Knowledge Base collections, documents, `ON CONFLICT` link upsert, keyword RAG, export/import, private idea-to-project conversion, duplicate block, and `0` leftover synthetic rows.
