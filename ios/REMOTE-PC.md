# Remote home PC wake and health

The home PC uses Ethernet MAC `18:C0:4D:38:90:BB`. The owner has verified wake from sleep through the linked RemoteRelay Alexa skill and the Echo Dot 5th generation. Wake from shutdown and wake using mobile data require their own acceptance tests.

The PC tab’s **Start · via Alexa** button opens Amazon Alexa. The owner must turn on **Shiv** there. This is a handoff, not an automatic wake packet or a claim that the PC is running.

**Restart** and **Shut down** use a dedicated, explicitly enabled Windows power connection. They stay disabled until the authenticated backend reports a fresh live worker. Each action requires confirmation and Face ID/device passcode; a persisted request UUID prevents automatic resubmission after network loss. An acknowledgement means accepted, not verified completion. Windows can block power-off when an application needs attention.

The implementation and installer are prepared, but the home connection is **not activated**: ServerOS showed Cloudflare Tunnel error 1033 and the owner could not access the PC. See [Windows activation and rollback](../control-room/pc-power/README.md). The existing backend’s service-operation restrictions are unchanged; no arbitrary desktop commands are submitted and no real restart/shutdown was executed.

The only always-on home devices currently reported by the owner are the Echo and Airtel AOT-5221ZY router. No supported remote control API for Echo wake or authenticated router wake was verified. The Studio app, n8n and ServerOS all run on this PC: routing a wake request through any of those fails when the PC sleeps. An internet-hosted service by itself cannot send a LAN broadcast into the home network.

A direct remote button requires an independent home LAN relay or a verified router/VPN wake facility. Any future relay must remain available with the PC off, authenticate each authorized request, restrict wake to the PC’s saved MAC, and avoid exposing the router administrator interface or unauthenticated UDP to the internet. Its credential must be protected on the device or at an independent online backend, rather than routed exclusively through the sleeping PC. No such relay, router change, port forwarding, paid service or remote wake API was configured in this task.

Health uses the existing authenticated Studio `/api/admin/server/overview` response. It keeps Windows host, WSL and application process scopes distinct. Both the API response timestamp and the collector timestamp must be recent before host metrics appear; after two minutes, retained measurements are no longer shown as current. Collector failure can indicate sleep, power loss, network failure or collection failure, and is labeled **Not reporting fresh data** rather than a proven power state. Data availability matches Server Control on the website; the mobile app does not fabricate or install a separate collector.

Acceptance on the phone: sign into Studio, compare CPU/RAM/GPU/volumes with Server Control, leave health open to check refresh, stop connectivity to observe errors and expiration, then use mobile data with the PC asleep and verify the Alexa handoff separately. Do not test shutdown while jobs are running.
