# FIX-03 AI streaming

Runtime commit `1ffeaafff11008d93a1ee693d0881f734f8d371a` streams Model Lab and Prompt Library output from actual provider chunks. The two authenticated POST endpoints negotiate NDJSON with the dashboard and retain their JSON response contract for other clients. The browser updates output as deltas arrive and retains received text when execution is cancelled or fails.

| Provider | Wire contract | Terminal frame |
| --- | --- | --- |
| llama.cpp | SSE, native completion | `stop: true` |
| Ollama | NDJSON | `done: true` |
| OpenAI-compatible local | SSE, chat-completion deltas | `[DONE]`, after optional usage |

The decoder handles fragmented UTF-8 and line endings. Provider errors and missing terminal frames fail closed. Provider bodies are bounded at 1 MiB and stored output at 48,000 characters. Existing unsigned token columns use 0 for unavailable counts, with a null throughput when completion usage is unavailable. Reported usage is collected from structured provider metadata. Timeout and client cancellation abort upstream; a finally block releases the per-origin runtime slot and detaches listeners. Slot limits are process-local. Cross-replica coordination is unverified. The existing exact private-origin validation, paid-runtime gate, no redirects, GPU check and route write guards remain in place.

Nine disposable HTTP mock tests passed, covering all three wire formats, incremental fragmented UTF-8, final usage, cancellation and disconnect, origin concurrency, slot release, timeout, truncated streams, sanitized provider failure and output bounds. A separate isolated Docker HTTP check verified both routes, six auth/origin/read-only rejections, reported usage, and persisted prompt output. Real inference is tracked in FIX-04.
