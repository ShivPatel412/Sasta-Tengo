# PG-06B.10 Acceptance Report — AI Model Lab & Prompt Library

- **Branch**: `migration/postgresql`
- **Target Schema**: `sasta_pg05_val` (`postgres_shared` / `sasta_tengo`)
- **Runtime Policy**: Paid external AI providers remain disabled (`403`), unreachable/unconfigured local runtimes report `unavailable` honestly, and GPU busy threshold (`>= 80%` VRAM) blocks generation (`503`) to protect active GPU workloads.
- **Status**: PASS

## Converted Modules
- `lib/md12-models.mjs`:
  - Dual-dialect Model Lab overview (`COUNT(*) FILTER (WHERE ...)`), `listModelsAndRuntimes` (`ILIKE` search & availability filter via `whereBuilder`), runtime creation and health probing (`is_enabled`, `allowlisted`, `is_paid_external` booleans), model registration & updates (`rtx3080_verified` boolean with measured VRAM evidence gate), playground execution runs (`settings::jsonb`, `RETURNING id`), benchmarks, and human evaluations.
- `lib/md15-prompts.mjs`:
  - Dual-dialect Prompt Library overview (`COUNT(*) FILTER (WHERE is_favorite IS TRUE)`, category metrics), hierarchical collections, prompt search (`is_favorite IS TRUE`, `COALESCE(p.tags, '[]'::jsonb) @> jsonb_build_array($N::text)`, `ILIKE`), prompt CRUD & revision snapshots (`variables::jsonb`, `variables_snapshot::jsonb`), explicit revision restoration, template testing (literal variable substitution preview + optional allowlisted runtime evaluation), relationship links (`ON CONFLICT (owner_id, prompt_id, target_type, target_id) DO UPDATE`), bundle export, and transactional import.

## Test Evidence
- `npm test` (MySQL default): `541` tests, `530` pass, `0` fail, `11` skipped.
- `PG06B_MODELS_PROMPTS=1 node --test tests/db-postgres-models-prompts-acceptance.test.mjs` against `sasta_pg05_val`: `1/1` pass, verifying policy enforcement, unreachable vs mocked healthy runtime probes, RTX 3080 VRAM evidence rule, GPU busy guard, mocked playground execution, benchmarks/evaluations, prompt templates, revisions + restore, link upsert, JSONB tag queries, export/import, and `0` leftover synthetic rows.
