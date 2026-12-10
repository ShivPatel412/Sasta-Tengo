# AUD-F Runtime integrations

The loopback mock served the Ollama-shaped discovery and generation protocol
and exercised two completed model runs and usage handling. Existing unit
tests cover llama.cpp adapter formatting and the busy-GPU guard. Real
llama.cpp/Ollama discovery, identity, inference, cancellation under streaming
load, measured benchmarks and real GPU utilization are unverified. The
generation path parses a complete JSON response, so end-to-end streaming
is incomplete. Only exact operator-configured private literal origins and
loopback pass runtime validation.

Knowledge tests covered ingestion and lexical retrieval. Encrypted PDFs stay
unindexed. OCR, comprehensive parser compatibility, pgvector semantic search
and RAG remain unavailable or unverified.

Gaming reads enforce HOLD and disabled automatic retry/publication/dispatch.
The 13-check Gaming suite passed with synthetic V7 feed,
candidate and publication receipt fixtures after an initial missing-fixture failure. No real workers or private media
origins were contacted. The Server Control fixture covers labelled host/WSL
values and redaction as synthetic reports. The real collector remains open.
Automation tests verified synthetic-only receipts and disabled production
dispatch. They do not certify third-party workflow history.
