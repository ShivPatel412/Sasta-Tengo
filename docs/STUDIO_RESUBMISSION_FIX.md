# Studio resubmission and telemetry repair

Two independent defects caused a new source submission to appear idle.

1. systemd EnvironmentFile overrides Environment. The old shared configuration supplied /var/lib/shiv-control/snapshot.json, overriding the new owner-writable status path. The Studio ExecStart now explicitly supplies the correct path after environment files are loaded.
2. Intake deduplication reused a cancelled job identity. Resubmission is now conditional on exact owner/request/video binding and cancelled worker state. It requires a fresh request UUID and a compare-and-swap update; a stale nonce never revives a cancelled job.

The worker accepts a fresh generation only if the existing source job is cancelled. It archives the previous complete job snapshot in an owner-only immutable history receipt, rejects historical UUID replay, and prevents replacement of active jobs. An older inference finishing after cancellation cannot overwrite the new generation. Existing source/analysis checkpoints remain governed by their unchanged integrity checks.

Verification:
- 268 dashboard tests passed.
- 4 new worker resubmission tests and 5 existing recovery tests passed.
- Dashboard production build passed in isolated dashboard-resubmit-20261204.
- 24/24 protected CDX-12 file hashes match.
- Existing cancelled execution 157564 preserved; new execution 157590 RUNNING.
- Dashboard backend reports online=true and the actual execution/stage.
- Publishing remains disabled; manual Refresh status remains the only browser status refresh.

Worker evidence: /home/patelsastatengo/projects/shiv-os-gaming-v7/tests/studio-resubmission-v1/completion-race-guard.json
Worker code: scripts/gaming_v71_worker.py in that repository.

Rollback requires restoring the documented worker backup and the previous Studio service, followed by a user-service reload/restart. Never revert or remove the archived cancelled history. The telemetry path defect would return if the old service configuration is restored.

The operational worker directory is not a Git checkout. Its exact reviewed source/test diff and before/after hashes are versioned beside this report in worker-patches/studio-resubmission-v1.patch and .json. The patch is already applied to the live worker; do not apply it again blindly.
