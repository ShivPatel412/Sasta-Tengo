# AUD-D Database integrity

Ran the repository setup script shipped inside the exact candidate against
empty MySQL 8.4. Compared it with a separately upgraded synthetic Phase 4
schema. Both contained 93 tables, with zero missing or mismatching columns
and indexes in the comparison. Legacy project/contact rows survived. This
does not establish exact production schema compatibility.

Migration 027 declares next_system_notifications with CREATE TABLE IF NOT
EXISTS. Its definition matches 017, including the code/correlation unique
key. The upgrade and fresh schemas retained compatible definitions. Future
migration order should keep 017 before 027 and review any existing drift.
Fresh bootstrap had omitted 012, 014, 020 and 021. The fix includes them and
ships the SQL in the Docker build context. 008, 009 and 018 target the separate
Job Hunter Supabase provider and are outside this MySQL initializer.

A real MySQL regression inserted disjoint dependency edges concurrently.
Exactly one insert succeeded and the other returned 409. Existing suites
covered one active timer, idempotent recurrence, idea conversion and roadmap
reminders. The audit did not reproduce every booking-overlap interleaving or
compare every production constraint, timezone and currency policy. Compare
the exact production schema and migration history before applying any DDL.
