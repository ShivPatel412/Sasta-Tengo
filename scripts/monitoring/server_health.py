"""Read-only, bounded host telemetry for the existing Shiv collector."""
import datetime as dt
import json
import math
from pathlib import Path
import subprocess
import time

GPU = "/usr/lib/wsl/lib/nvidia-smi"
TLS = Path("/home/patelsastatengo/docker/monitoring/tls/latest.json")


def run(args, timeout=5):
    return subprocess.run(args, text=True, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, timeout=timeout,
                          check=False)


def mysql_health():
    start = time.monotonic()
    result = run(["docker", "exec", "shiv-master-mysql", "sh", "-c",
                  'MYSQL_PWD="$MYSQL_PASSWORD" mysql --protocol=TCP -h 127.0.0.1 '
                  '-u "$MYSQL_USER" -D "$MYSQL_DATABASE" --connect-timeout=3 -N -e "SELECT 1 AS ok;"'], 6)
    ok = result.returncode == 0 and result.stdout.strip() == "1"
    return {"status": "available" if ok else "unavailable",
            "latency_ms": round((time.monotonic() - start) * 1000, 2) if ok else None}


def tunnel_health():
    result = run(["systemctl", "is-active", "cloudflared.service"])
    state = result.stdout.strip()
    return {"status": {"active": "running", "inactive": "stopped",
                       "failed": "failed"}.get(state, "unknown")}


def gpu_health():
    result = run([GPU, "--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit",
                  "--format=csv,noheader,nounits"])
    if result.returncode != 0:
        return {}
    lines = result.stdout.strip().splitlines()
    if len(lines) != 1:
        return {}
    keys = ["utilization_percent", "used_mib", "total_mib", "temp_c", "power_w", "power_limit_w"]
    values = lines[0].split(",")
    if len(values) != len(keys):
        return {}
    result = {}
    for key, value in zip(keys, values):
        try:
            number = float(value.strip())
            result[key] = number if math.isfinite(number) and number >= 0 else None
        except ValueError:
            result[key] = None
    return result


def tls_health():
    if TLS.stat().st_size > 16384:
        return {}
    data = json.loads(TLS.read_text())
    if not isinstance(data.get("tls_verified"), bool):
        return {}
    return {"checked_at": data.get("timestamp"), "verified": data["tls_verified"],
            "days_remaining": data.get("live_days_remaining", data.get("certificate_days_remaining"))}


def collect_server_health():
    result = {"sampled_at": dt.datetime.now(dt.timezone.utc).isoformat()}
    for name, probe in [("mysql", mysql_health), ("tunnel", tunnel_health),
                        ("gpu", gpu_health), ("tls", tls_health)]:
        try:
            result[name] = probe()
        except (OSError, ValueError, subprocess.SubprocessError):
            result[name] = {"status": "unknown"} if name in ("mysql", "tunnel") else {}
    return result


if __name__ == "__main__":
    print(json.dumps(collect_server_health(), allow_nan=False))
