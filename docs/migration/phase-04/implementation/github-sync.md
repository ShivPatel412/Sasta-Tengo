# BE-06.04 — Implemented; Pending independent verification
Reused existing repository inspection, metadata revision hashing, README extraction, image validation, content-addressed upload, bounded local Chromium capture, per-repository draft uniqueness and revision-aware manual review.
- Authenticated GET /api/jobs/projects?action=discover&page=1 adds bounded owner-only public repository discovery. Existing worker discovery remains unchanged.
- Worker reuses the existing generated project cover across new revisions instead of unnecessarily calling image generation again.
- Existing screenshot host/DNS gate and media upload decoder remain the trust boundary; no arbitrary browser/capture URL API added.
- Callback /api/jobs/automation-events accepts {action:"begin",...executionInput}; use returned id/version for terminal callbacks. Integrators must not claim successful execution solely from HTTP acknowledgement.
- Machine config export is inactive/manual approval; provider credentials and model availability remain operator prerequisites. No paid generation or screenshots executed.
- Shared retry intents are bounded/manual and do not run the worker. Existing worker scheduler is not activated or rewritten. Provider-side idempotency for generation remains an external limitation.
