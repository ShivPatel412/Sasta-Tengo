"""Read only bounded telemetry for the V7.1 dashboard."""
import datetime as dt
import json
from pathlib import Path
import re
import subprocess

HOME = Path("/home/patelsastatengo/projects/shiv-os-gaming-v7/jobs/cdx-production-v1")
FEED = HOME / "dashboard-v71/feed.json"
VIDEO = re.compile(r"[A-Za-z0-9_-]{11}")
HASH = re.compile(r"[0-9a-f]{64}")
GPU = Path("/usr/lib/wsl/lib/nvidia-smi")

def load(path, limit=200_000):
    with path.open("rb") as stream:
        raw = stream.read(limit+1)
    if len(raw)>limit:
        raise ValueError("Telemetry exceeds size limit")
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("Telemetry record must be an object")
    return data

def recent(path, started):
    if path.stat().st_mtime < started:
        return None
    return load(path)

def latest_running_progress(job, home=HOME):
    video = job.get("video_id")
    if job.get("state")!="RUNNING" or not isinstance(video,str) or not VIDEO.fullmatch(video):
        return
    try:
        started = dt.datetime.fromisoformat(job["updated"]).timestamp()
        source = load(home / "master" / video / "source.json")
        sha = source.get("sha256")
        if source.get("video_id")!=video or source.get("status")!="PASS" or not isinstance(sha,str) or not HASH.fullmatch(sha):
            return
        journal_path = home / "p0" / sha / "journal.json"
        journal = recent(journal_path,started)
        if not journal or journal.get("schema")!="v7-p0-stage-journal-v1":
            return
        operations = journal.get("operations",{})
        active = [name for name,data in operations.items() if isinstance(data,dict) and data.get("in_flight") is True]
        if len(active)!=1:
            return
        operation = active[0]
        if operation.startswith("transcript:"):
            stage = "transcription"
        elif operation=="local-analysis":
            stage = "analysis"
        else:
            return
        job["stage"] = stage
        job["stages"].update(verification="COMPLETED",**{stage:"RUNNING"})
        job["updated"] = dt.datetime.fromtimestamp(journal_path.stat().st_mtime,dt.timezone.utc).isoformat()
        if stage=="analysis":
            job["stages"]["transcription"] = "COMPLETED"
            receipts = [p/"progress.json" for p in (home/"local-analysis"/sha).iterdir() if HASH.fullmatch(p.name)]
            measured = [(p.stat().st_mtime,p) for p in receipts if p.is_file()]
            if measured:
                latest=max(measured)[1]
                progress=recent(latest,started)
                if progress:
                    job["metrics"].update(analysis_planned=progress.get("total"),analysis_complete=progress.get("verified"))
                    job["updated"]=dt.datetime.fromtimestamp(latest.stat().st_mtime,dt.timezone.utc).isoformat()
    except (OSError,ValueError,KeyError):
        return

def health():
    result={}
    try:
        lines=Path("/proc/meminfo").read_text().splitlines()
        mem={line.split(":")[0]:int(line.split()[1])*1024 for line in lines if line.startswith(("MemTotal:","MemAvailable:"))}
        result.update(ram_total=mem["MemTotal"],ram_used=mem["MemTotal"]-mem["MemAvailable"])
    except (OSError,ValueError,KeyError):
        pass
    try:
        query = "--query-gpu=utilization.gpu,memory.used,memory.total"
        rows = subprocess.check_output([str(GPU),query,"--format=csv,noheader,nounits"],text=True,timeout=2).splitlines()
        if len(rows)==1:
            utilization,used,total=map(int,rows[0].split(","))
            result.update(gpu_percent=utilization,gpu_used_mib=used,gpu_total_mib=total)
    except (OSError,ValueError,subprocess.SubprocessError):
        pass
    return result

def gaming_v71_feed(result, path=FEED):
    try:
        feed=load(path)
        if feed.get("schema")!="v7-dashboard-feed-v1" or not isinstance(feed.get("jobs"),list):
            raise ValueError("Dashboard feed schema mismatch")
        for job in feed["jobs"]:
            latest_running_progress(job)
        feed["health"]=health()
        result.setdefault("automations",{})["gaming_v71"]=feed
    except (OSError,ValueError):
        result["errors"]["gaming_v71"]="StatusUnavailable"
