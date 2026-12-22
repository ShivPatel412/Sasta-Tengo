#!/usr/bin/env bash
# Install only the bounded power worker. Never issues a restart/shutdown command.
set -euo pipefail
if [[ $EUID -ne 0 ]]; then echo 'Run with sudo from the home PC Ubuntu distribution.' >&2; exit 1; fi
agent_user=''
agent_mode=dry-run
while (($#)); do
  case "$1" in
    --user) agent_user=${2:?Missing Linux user}; shift 2 ;;
    --enable-power) agent_mode=live; shift ;;
    *) echo 'Usage: sudo bash install-wsl.sh --user YOUR_WSL_USER [--enable-power]' >&2; exit 1 ;;
  esac
done
[[ "$agent_user" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo 'Supply the existing WSL user with --user.' >&2; exit 1; }
id "$agent_user" >/dev/null
[[ $(id -u "$agent_user") -ne 0 ]] || { echo 'Use a non-root WSL user.' >&2; exit 1; }
[[ $(cat /proc/1/comm) == systemd ]] || { echo 'WSL systemd must be enabled first.' >&2; exit 1; }
[[ -f /mnt/c/Windows/System32/shutdown.exe ]] || { echo 'This installer must run on the target Windows PC in WSL.' >&2; exit 1; }
command -v python3 >/dev/null
agent_source=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
unit_file=/etc/systemd/system/shiv-pc-power.service
if [[ -e "$unit_file" ]] && ! grep -q '^Description=Shiv restricted Windows power worker$' "$unit_file"; then
  echo 'An unrelated service uses this name; refusing to replace it.' >&2; exit 1
fi
agent_group=$(id -gn "$agent_user")
install -d -m 0755 /opt/shiv-pc-power
install -m 0644 "$agent_source/agent.py" /opt/shiv-pc-power/agent.py
install -d -m 0711 /var/lib/shiv-pc-power
install -d -m 0700 -o "$agent_user" -g "$agent_group" /var/lib/shiv-pc-power/private
install -d -m 2770 -o "$agent_user" -g "$agent_group" /var/lib/shiv-pc-power/queue
cat > "$unit_file" <<EOF
[Unit]
Description=Shiv restricted Windows power worker
After=network.target

[Service]
Type=simple
User=$agent_user
Group=$agent_group
UMask=0077
ExecStart=/usr/bin/python3 /opt/shiv-pc-power/agent.py --mode $agent_mode
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/shiv-pc-power

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 "$unit_file"
systemctl daemon-reload
systemctl enable shiv-pc-power.service
systemctl restart shiv-pc-power.service
echo "Worker installed in $agent_mode mode for Linux UID $(id -u "$agent_user"). Installer did not submit a power request."
echo 'Before enabling the app, verify its container UID matches this UID. Do not make the queue world-writable.'
echo 'Bind-mount only /var/lib/shiv-pc-power/queue at /run/shiv-pc-power and set PC_POWER_ENABLED=1 and PC_POWER_QUEUE_DIR=/run/shiv-pc-power.'
echo 'The app image must include the reviewed pc-power API. Deploy it through the existing production release process.'
