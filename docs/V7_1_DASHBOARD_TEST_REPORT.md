# V7.1 dashboard test report

| Test | Result |
| --- | --- |
| Website baseline | 237 passed |
| Website regression after implementation | 240 passed |
| Existing worker regression on WSL | 377 passed, 1 skipped, 24 subtests passed. The host lacks OpenCV so the separate ranking suite was excluded. |
| New worker queue and telemetry tests | 5 passed |
| Protected file checks | 24 of 24 matched |
| Vercel build | Passed locally |
| Live n8n protection | Unauthenticated POST returned 403 |
| Real authorized source worker run | Local acceptance ID `afb84f31-a61a-4baa-b4be-f8f4a25bc65e`. This ID belongs to the isolated worker test, not n8n. |

Source `zw30FfQruzU` reused 17 verified transcription checkpoints and completed 17 local analysis segments. The source and transcription hashes stayed unchanged. Downloaded bytes and external AI calls were both zero. The worker reported zero highlights, zero rendered reels and zero approved reels. Selection reported `INDEPENDENT_EVIDENCE_REQUIRED` after local analysis. No public publishing ran.

The first worker attempt hit an immutable policy mismatch because the registered source had a target of three. The worker adapter now reuses the source's verified policy instead of changing its manifest.

Authenticated live click-through, screenshots, console and responsive QA remain unverified. Computer Use stopped because it could not reliably establish the Chrome tab URL.
