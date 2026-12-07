# Phase 7 • Dashboard integrations

| Task | Architecture and verification | Remaining gap |
|---|---|---|
| ST-21 n8n | Studio admin APIs and scoped machine callbacks connect to existing n8n. Read-only workflow discovery is recorded in Phase 5. Phase 4 ran a disposable n8n workflow against the staged project API and verified revision readback. Production workflow API rejected anonymous access. | No approved live workflow execution, callback or history synchronization. Do not activate archived workflows. |
| ST-22 Gaming V7 | Dashboard intake and framing APIs feed the existing queue worker. Existing timers remain enabled. Private preview uses authenticated signed gateway URLs. Isolated Node tests cover intake gating, queue states, dispatch, signed media, candidates and decisions. Five worker/feed fixture tests passed using the existing V7 source path. | Real job snapshots, original signed media, callbacks and publication status still require an approved synthetic end-to-end fixture. No GPU jobs or external publishing ran. |
| ST-23 Studio media | Current app has a persistent local project image adapter verified in Phase 4. Phase 5 found eight historical photo references and no mounted photo objects. The historical Instagram Studio implementation was removed upstream. | Original albums, photo jobs, drafts, Drive Picker, previews and downloads remain blocked on the archive, integration config and restoring their original implementation where needed. |

Evidence: [Node fixtures](integration-unit.txt), [framing fixtures](framing.txt), [worker fixtures](worker.txt), [live authorization](live-auth.txt). No production integration or workflow was changed.
