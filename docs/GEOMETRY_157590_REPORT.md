# Execution 157590 geometry repair
The original geometry rejection was a detector calibration failure: the compact creator camera was missed by coarse quadrant sampling, leaving no calibrated crop. The old portrait-crop path also conflicted with the authorized full-gameplay padding policy.

The private path now fits the complete 1920x1080 source into the upper 1344 pixels of a 1080x1920 reel, preserving gameplay and HUD. Facecam [1522,126,372,228] covers the lower 576 pixels. Overlapping edge sampling, temporal camera-boundary evidence and full-frame landmark checks reject uncertain or clipped camera crops. Original source pixels, including the embedded source camera, remain intact.

Automatic continuation was demonstrated on the real execution: auto-c93dcb8f6c5a564f failed FACECAM_COVER_CLIPS_FACE; auto-857d579a7974b092 then passed and rendered without manual candidate selection. Original job 157590 completed with PRIVATE_REEL_TECHNICAL_QA_PASSED.

Actual output: 57.783 seconds, 3467 frames, 1080x1920, 60 FPS. Audio/video duration delta 0; two measured audio checks found 0 ms delay. True peak -1.12 dBTP. Every rendered frame had current-pixel face landmarks; no uncertain or face-clipped frames. No unintended black intervals or decode errors. Pipeline elapsed 112.797 seconds includes render, normalization and QA.

12 relevant unit tests passed, plus runtime geometry/pixel checks and real full-interval validation. All 24 protected CDX-12 hashes match. Signed video range request returned 206; unsigned request returned 403. Browser-authenticated UI playback was not exercised. The completed private asset is registered for the existing Reels view.

Cached-analysis telemetry no longer regresses from selection to analysis 100% when verifying completed checkpoints. This changes the backend collector only and introduces no polling.

This is private technical acceptance, not editorial production approval. Editorial review remains pending; no quality score was invented. Captions are absent through the authorized fallback. Instagram and YouTube remain DISABLED. No source download/transcription or historical receipt replacement occurred.

## Evidence and rollback
Machine-readable evidence: tests/geometry-157590-v1/completion.json in the operational worker.
Original operational files: tests/geometry-157590-v1/deployment-backup/ with initial manifest. Final deployed hashes are recorded separately in completion.json, preserving the initial deployment manifest.
To roll back, pause only the V7 private queue at its runner lock, verify current hashes against completion.json, restore backed-up existing files atomically, and quarantine newly added helpers rather than deleting evidence. Restore the previous collector from /root/shiv-studio-routing-backups/gaming-feed-before-geometry-1796407878131181766.py. Resume the original queue timer state. Do not modify completed receipts or source footage.
