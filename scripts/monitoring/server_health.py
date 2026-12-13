"""Read-only, bounded host telemetry for the existing Shiv collector."""
import csv
import datetime as dt
import json
import math
import os
import re
import shutil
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


def basic_gpu_health():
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
    return {key: number(value) for key, value in zip(keys, values)}


def number(value):
    try:
        parsed = float(value)
        return parsed if math.isfinite(parsed) and parsed >= 0 else None
    except (TypeError, ValueError):
        return None


def gpu_health():
    result = basic_gpu_health()
    try:
        fields = "name,fan.speed,clocks.current.graphics,clocks.current.memory,utilization.memory"
        extra = run([GPU, f"--query-gpu={fields}", "--format=csv,noheader,nounits"])
        rows = list(csv.reader(extra.stdout.splitlines(), skipinitialspace=True))
        if extra.returncode == 0 and len(rows) == 1 and len(rows[0]) == 5:
            model, *values = rows[0]
            keys = ("fan_percent", "graphics_clock_mhz", "memory_clock_mhz", "memory_controller_percent")
            result.update(zip(keys, map(number, values)))
            result["model"] = model.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return result


def cpu_ticks():
    ticks = {}
    for line in Path("/proc/stat").read_text().splitlines():
        key, *values = line.split()
        if not re.fullmatch(r"cpu[0-9]*", key):
            break
        times = list(map(int, values[:8]))
        ticks[key] = (sum(times), times[3] + times[4])
    return ticks


def wsl_health():
    previous = cpu_ticks()
    time.sleep(0.2)
    current = cpu_ticks()
    utilization = {}
    for key, (total, idle) in current.items():
        if key in previous and total > previous[key][0]:
            delta = total - previous[key][0]
            utilization[key] = round(100 * (1 - (idle - previous[key][1]) / delta), 1)
    mem = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        key, value = line.split(":", 1)
        if key in ("MemTotal", "MemAvailable"):
            mem[key] = int(value.split()[0]) / 1024
    total = mem.get("MemTotal")
    model = re.search(r"^model name\s*:\s*(.+)$", Path("/proc/cpuinfo").read_text(), re.M)
    return {"cpu_percent": utilization.get("cpu"),
            "cores_percent": [utilization.get(key) for key in current if key != "cpu"][:128],
            "logical_cores": os.cpu_count(), "model": model[1].strip() if model else None,
            "ram_total_mib": total,
            "ram_used_mib": total - mem["MemAvailable"] if total and "MemAvailable" in mem else None}


def windows_health():
    script = (
        "$ErrorActionPreference='Stop'; "
        "$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1; "
        "$os = Get-CimInstance Win32_OperatingSystem; "
        "$driveHealth=@{}; "
        "try { "
        "$disks=@{}; Get-Disk | ForEach-Object { $disks[[int]$_.Number]=$_ }; "
        "Get-Partition | Where-Object { [string]$_.DriveLetter -match '^[A-Z]$' } | ForEach-Object { "
        "$disk=$disks[[int]$_.DiskNumber]; "
        "if ($disk) { $driveHealth[[string]$_.DriveLetter]=[string]$disk.HealthStatus } "
        "} } catch { $driveHealth=@{} }; "
        "@{model=$cpu.Name.Trim();cpu_percent=$cpu.LoadPercentage;drive_health=$driveHealth;"
        "clock_mhz=$cpu.CurrentClockSpeed;logical_cores=$cpu.NumberOfLogicalProcessors;"
        "ram_total_mib=$os.TotalVisibleMemorySize / 1024;"
        "ram_used_mib=($os.TotalVisibleMemorySize - $os.FreePhysicalMemory) / 1024}"
        " | ConvertTo-Json -Compress"
    )
    result = run(["/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",
                  "-NoProfile", "-NonInteractive", "-Command", script], 8)
    return json.loads(result.stdout) if result.returncode == 0 else {}


def volumes_health():
    mounts = [("/", "WSL virtual disk")]
    for path in sorted(Path("/mnt").glob("[a-z]")):
        if path.is_mount():
            mounts.append((str(path), "Windows drive"))
    result = []
    for path, scope in mounts[:16]:
        try:
            disk = shutil.disk_usage(path)
            result.append({"mount": path, "scope": scope,
                           **{f"{key}_gb": round(getattr(disk, key) / 1e9, 2)
                              for key in ("total", "used", "free")}})
        except OSError:
            continue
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
                        ("gpu", gpu_health), ("tls", tls_health), ("windows", windows_health),
                        ("wsl", wsl_health), ("volumes", volumes_health)]:
        try:
            result[name] = probe()
        except (OSError, ValueError, subprocess.SubprocessError):
            result[name] = {"status": "unknown"} if name in ("mysql", "tunnel") else {}
    drive_health = result["windows"].pop("drive_health", {})
    for volume in result.get("volumes") or []:
        match = re.fullmatch(r"/mnt/([a-z])", volume["mount"])
        if match:
            health = drive_health.get(match[1].upper())
            if health in ("Healthy", "Warning", "Unhealthy", "Unknown"):
                volume["health"] = health.lower()
    return result


if __name__ == "__main__":
    print(json.dumps(collect_server_health(), allow_nan=False))
