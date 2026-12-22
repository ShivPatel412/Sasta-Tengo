# Windows restart/shutdown connection

Status: implementation and mocked-command tests prepared. **Not activated on the home PC.** ServerOS/n8n connectors failed and the ServerOS web page showed Cloudflare Tunnel error 1033. The owner could not access the PC during setup. No production container/service was changed, and no real power command was executed.

## Connection

The authenticated Studio API writes a small, confirmed request into a dedicated Linux directory. Only that directory is bind-mounted into the existing app container. A non-root WSL systemd worker checks it and invokes one fixed Windows command:

- Restart: `/mnt/c/Windows/System32/shutdown.exe /r /t 0`
- Shutdown: `/mnt/c/Windows/System32/shutdown.exe /s /t 0`

There is no HTTP listener, new firewall rule, Windows drive mount in the app, Docker socket, SSH password or arbitrary shell-command input. Existing service/desktop-control policies are untouched. Enabling the separate `PC_POWER_ENABLED` capability grants only these two Windows actions.

`/f` is never used. Windows implies forced application closure when `/t` is greater than zero, so these commands explicitly use `/t 0`. An application can still block power-off, and running server jobs can be interrupted. The app requires a confirmation and Face ID/device passcode first. An `accepted` receipt is not proof the machine restarted or shut down. [Microsoft shutdown command](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/shutdown/).

## Activation on the home PC

Review and deploy only through the existing Studio release process. The current live image, compose project/service name, Linux user and container UID must be inspected first; do not blindly replace the running compose configuration. The API files are `app/api/admin/pc-power/route.js` and `lib/pc-power.mjs`. No database migration is required.

From a reviewed checkout in the home PC’s Ubuntu distribution, using the existing non-root WSL user:

```sh
sudo bash control-room/pc-power/install-wsl.sh --user patelsastatengo
```

This first installs a **dry-run** worker. Its private ledger lives at `/var/lib/shiv-pc-power/private`; only `/var/lib/shiv-pc-power/queue` may be shared with the app. The worker probes `whoami.exe /priv` and checks for `SeShutdownPrivilege`, without calling shutdown.exe. If Windows interop/permission is unavailable, it reports not ready.

Verify the WSL user’s UID/GID matches the app’s approved runtime identity. Otherwise stop and review the runtime identity or a compatible permissions design; do not make the directory world-writable. Install sets queue ownership to the WSL user and mode `2770`, with request/result files private to that UID. A supplemental group alone does not grant access to `0600` files, so matching the app UID is required for the supplied configuration.

Merge the reviewed mount/environment from `deployment/pc-power.compose.override.yaml` into the **existing** Studio service:

```yaml
environment:
  PC_POWER_ENABLED: "1"
  PC_POWER_QUEUE_DIR: /run/shiv-pc-power
volumes:
  - type: bind
    source: /var/lib/shiv-pc-power/queue
    target: /run/shiv-pc-power
    bind:
      create_host_path: false
```

The app image must include the new API. Preserve all existing environment values, networks, mounts, image rollback and runtime user. Deploying/recreating the web container requires the production deployment approval; do not restart databases, n8n, the tunnel or the PC. Normal admin authentication, exact Origin, `MIGRATION_READ_ONLY=0` and a separate five-per-ten-minute power rate limit apply. A dry-run worker never enables the phone buttons.

When the readiness probe and mount permissions have been verified, explicitly enable the worker:

```sh
sudo bash control-room/pc-power/install-wsl.sh --user patelsastatengo --enable-power
systemctl status shiv-pc-power.service --no-pager
```

Installing/enabling does not submit a power request, and the worker rejects requests created before its own start. Do not test real Restart or Shut down while jobs are running. A real power test requires the owner’s separate approval for the selected action.

## Safety and receipts

- Requests contain only a UUID, owner ID, one allowlisted action, confirmation, version and timestamps. No path/command/delay is accepted from the phone.
- Requests expire after 45 seconds. They are never executed after expiry or after a worker restart if they predate its start.
- A private SQLite ledger is committed before invoking Windows. Duplicate UUIDs and crash/reboot recovery never replay a power command; a claimed request interrupted by a worker crash becomes `uncertain`.
- The app persists the pending UUID/action/time, not a Windows credential. Network loss never automatically resubmits. Check status before explicitly clearing it.
- `queued` means the worker has not acknowledged it; `accepted` means it took ownership, not completed power-off; `failed`, `expired`, `simulated` and `uncertain` are explicit outcomes.
- Readiness expires after 15 seconds on the API. The native button’s cached capability expires within 45 seconds, and POST always rechecks the live worker. API status queries cannot read another owner’s UUID.
- No symlinks are followed for queue records. A Linux file lock prevents two workers. The private ledger is never mounted into the web container. At 2,000 queue entries, new requests fail closed pending operator-reviewed history maintenance; keep the ledger when archiving old expired/completed queue files.

## Verification and rollback

```sh
node --test tests/pc-power.test.mjs
python3 -m unittest discover -s control-room/pc-power -p 'test_*.py'
bash -n control-room/pc-power/install-wsl.sh
```

Tests use temporary directories and injected/mock commands; no real power command is run. The iOS contract checks validate stale capabilities and the exact payload. A successful build is not production activation.

To disable future requests: set `PC_POWER_ENABLED=0` through the existing release process and stop/disable **only** `shiv-pc-power.service`. Retain the private ledger so old requests cannot be replayed on re-enable. Removing readiness or stopping the worker does not undo an already-issued Windows power command. Keep the existing before-sign-in WSL/n8n boot task unchanged.
