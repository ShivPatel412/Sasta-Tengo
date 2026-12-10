"""Private, checkpoint-bound queue for the V7.1 Dashboard controller."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import json
import logging
import os
from pathlib import Path
import re
import subprocess
import uuid
import urllib.request

from v7_master import resume
from v7_production import HOME, ROOT, read, trusted, write

QUEUE = HOME / "dashboard-v71"
VIDEO = r"[A-Za-z0-9_-]{11}"
JOB = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
EXECUTION = r"[0-9]{1,18}"
MAX_RETRIES = 3

TRANSITIONS = {
    "QUEUED": {"pause": "PAUSED", "cancel": "CANCELLED"},
    "CHECKPOINTED": {"pause": "PAUSED", "cancel": "CANCELLED"},
    "RETRYING": {"pause": "PAUSED", "cancel": "CANCELLED"},
    "PAUSED": {"resume": "QUEUED", "cancel": "CANCELLED"},
    "FAILED": {"retry": "RETRYING", "cancel": "CANCELLED"},
}

def timestamp():
    return datetime.now(timezone.utc).isoformat()

@contextmanager
def locked(path, *, blocking=True):
    with path.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB))
        yield

def actions(job):
    return {action: state for action, state in TRANSITIONS.get(job["state"], {}).items()
            if action != "retry" or (job.get("retryable") and job["attempts"] < MAX_RETRIES)}

def job_files(queue):
    return [path for path in queue.glob("*.json") if re.fullmatch(VIDEO, path.stem)]

def save(queue, path, job):
    write(path, job)
    rows = [read(trusted(file, private=True)) for file in job_files(queue)]
    rows.sort(key=lambda row: row["updated"], reverse=True)
    write(queue / "feed.json", {"schema": "v7-dashboard-feed-v1",
          "jobs": [row | {"actions": list(actions(row))} for row in rows[:150]]})

def receive(action, video, job_id, execution, queue=QUEUE):
    if (action not in {"start","pause","resume","retry","cancel"} or not re.fullmatch(VIDEO, video)
            or not re.fullmatch(JOB, job_id) or not re.fullmatch(EXECUTION, execution)):
        raise ValueError("Invalid controller request")
    queue.mkdir(mode=0o700, parents=True, exist_ok=True)
    trusted(queue, private=True)
    path = queue / f"{video}.json"
    receipt = {"request_id": job_id, "video_id": video, "execution_id": execution, "status": "CONFLICT"}
    with locked(queue / "queue.lock"):
        if not path.exists():
            if action != "start" or any(read(file)["id"] == job_id for file in job_files(queue)):
                return receipt
            now = timestamp()
            job = {"id": job_id, "video_id": video, "execution_id": execution, "state": "QUEUED",
                   "stage": "intake", "attempts": 0, "created": now, "updated": now,
                   "stages": {"intake": "COMPLETED"}, "metrics": {}}
        else:
            job = read(trusted(path, private=True))
            if job["id"] != job_id:
                return receipt
            if action == "start":
                return receipt | {"status": "ACCEPTED", "duplicate": True, "execution_id": job["execution_id"]}
            target = actions(job).get(action)
            if target is None:
                return receipt
            job.update(state=target, updated=timestamp(), last_action_execution_id=execution)
            if job["stage"] != "intake":
                job["stages"][job["stage"]] = target
            if action == "retry":
                job["attempts"] += 1
                job.update(code=None, reason=None)
        save(queue, path, job)
    return receipt | {"status": "ACCEPTED"}

def measured(job, result):
    coverage = result.get("coverage") or {}
    pipeline = result.get("pipeline") or {}
    report = pipeline.get("stages") or {}
    transcript = report.get("transcription") or {}
    current_coverage = transcript.get("coverage") or coverage
    local = report.get("local_analysis") or {}
    regional = report.get("regional_analysis") or {}
    stages = job["stages"]
    metrics = job["metrics"]
    job.update(state="HOLD", code="WORKER_HOLD", reason="The worker has no verified next-stage result.")
    if result.get("stage") in {"RETIRING","RETIRED_DATA_DELETED"}:
        job.update(stage="intake", code="SOURCE_RETIRED", reason="The worker will not reopen this retired source.")
        return
    if coverage:
        states = {"download": "SKIPPED" if result.get("downloaded_bytes_this_run")==0 else "COMPLETED",
                  "verification": "COMPLETED", "transcription": "COMPLETED" if current_coverage.get("status")=="COMPLETE" else "HOLD"}
        stages.update(states)
        metrics.update(segments_planned=current_coverage.get("planned"), segments_complete=current_coverage.get("complete"),
                       segments_failed=len(current_coverage["invalid"]) if isinstance(current_coverage.get("invalid"), list) else None,
                       segments_reused=coverage.get("complete"), downloaded_this_run=result.get("downloaded_bytes_this_run"))
        job["duration_ms"] = coverage.get("source_duration_ms")
    if transcript and stages.get("transcription") != "COMPLETED":
        job["stage"] = "transcription"
        if transcript["status"] == "CHECKPOINTED" and current_coverage.get("complete", 0) > coverage.get("complete", 0):
            job.update(state="CHECKPOINTED", code=None, reason=None)
        elif transcript.get("reason") == "Reviewed transcript image and GPU identity are unset":
            job.update(code="TRANSCRIPT_RUNTIME_UNSET", reason=transcript["reason"])
        elif transcript.get("reason") == "Historical or test checkpoint lane is read-only":
            job.update(code="TRANSCRIPT_READ_ONLY", reason=transcript["reason"])
        elif transcript["status"] in {"RETRY","BLOCKED"}:
            job.update(state="FAILED", code="TRANSCRIPT_WORKER_FAILED",
                       reason="The transcript worker did not return a verified result. Check the private worker journal.",
                       retryable=transcript["status"]=="RETRY")
    elif local:
        job["stage"] = "analysis"
        metrics.update(analysis_planned=local.get("total_segments"), analysis_complete=local.get("completed_segments"),
                       highlights=regional.get("highlight_candidates",local.get("local_candidates")),
                       rendered=regional.get("rendered_reels",local.get("rendered_count")),
                       approved=regional.get("quality_approved_reels",local.get("quality_approved_count")))
        if local["status"] == "COMPLETE":
            stages["analysis"] = "COMPLETED"
            job.update(stage="selection",code="INDEPENDENT_EVIDENCE_REQUIRED",
                       reason="Local analysis complete; independent evidence required for release admission")
        elif local["status"] in {"HOLD","CHECKPOINTED"} and local.get("new_segments",0)>0:
            job.update(state="CHECKPOINTED",code=None,reason=None)
        elif local["status"] in {"RETRY","BLOCKED"}:
            job.update(state="FAILED",code="LOCAL_ANALYSIS_FAILED",
                       reason="The local analysis worker did not return a verified result. Check the private worker journal.",
                       retryable=local["status"]=="RETRY")
    if pipeline.get("status") == "CANCELLED":
        job.update(state="CANCELLED",code="WORKER_CANCELLED",reason="The worker stopped at a cancellation boundary.")
    stages[job["stage"]] = job["state"]

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

class GamingCallback:
    """Opt-in telemetry for one worker tick; never controls the video queue."""
    def __init__(self, key, send=None):
        if not isinstance(key, str) or len(key) < 32:
            raise ValueError("Invalid callback key")
        self.key = key
        self.send = send or self._send

    def _send(self, payload):
        request = urllib.request.Request(
            "https://studio.shivpatel.in/api/jobs/automation-events",
            data=json.dumps(payload).encode(), method="POST",
            headers={"Authorization": "Bearer " + self.key, "Content-Type": "application/json"})
        with urllib.request.build_opener(_NoRedirect).open(request, timeout=10) as response:
            raw = response.read(16385)
            if len(raw) > 16384:
                raise ValueError("Callback response too large")
            return json.loads(raw)

    def start(self, job):
        row = self.send({"action": "begin", "workflow_id": "gaming-v71-worker",
                         "workflow_name": "Gaming V7.1 worker tick", "integration": "gaming",
                         "operation": "workflow", "idempotency_key": job["id"] + ":" + str(uuid.uuid4())})
        if row.get("duplicate"):
            raise ValueError("Duplicate callback identity")
        return self.event({"id": str(row["id"]), "version": int(row["version"])}, "running")

    def event(self, tracking, status, error_code=None):
        payload = dict(tracking, status=status)
        if error_code:
            payload["error_code"] = error_code
        response = self.send(payload)
        if response.get("ok") is not True or response.get("version") != tracking["version"] + 1:
            raise ValueError("Invalid callback acknowledgement")
        return {"id": tracking["id"], "version": response["version"]}

    def finish(self, tracking, state):
        # A tick is not a verified reel release. HOLD/checkpoint are unresolved.
        if state == "CANCELLED":
            return self.event(tracking, "cancelled")
        if state == "FAILED":
            return self.event(tracking, "failed", "UNKNOWN")
        return self.event(tracking, "uncertain", "UNKNOWN")

def configured_callback():
    if os.environ.get("GAMING_AUTOMATION_TRACKING_ENABLED") != "1":
        return None
    try:
        return GamingCallback(os.environ.get("AUTOMATION_CALLBACK_KEY", ""))
    except ValueError:
        logging.warning("Gaming callback configuration unavailable")
        return None

def tick(queue=QUEUE, run=resume, callback=None):
    queue.mkdir(mode=0o700, parents=True, exist_ok=True)
    trusted(queue, private=True)
    with locked(queue / "runner.lock", blocking=False):
        with locked(queue / "queue.lock"):
            rows = [(path, read(trusted(path, private=True))) for path in job_files(queue)]
            for path, job in rows:
                if job["state"] == "RUNNING":
                    job.update(state="FAILED", code="WORKER_INTERRUPTED", updated=timestamp(),
                               reason="The previous worker stopped before reporting a result.", retryable=True)
                    job["stages"][job["stage"]] = "FAILED"
                    save(queue, path, job)
            pending = sorted(((path, job) for path, job in rows if job["state"] in {"QUEUED","RETRYING","CHECKPOINTED"}),
                             key=lambda pair: pair[1]["created"])
            if not pending:
                if not (queue / "feed.json").exists():
                    write(queue / "feed.json", {"schema":"v7-dashboard-feed-v1","jobs":[]})
                return
            path, job = pending[0]
            job.update(state="RUNNING", updated=timestamp(), code=None, reason=None, retryable=False)
            job.setdefault("started", job["updated"])
            job["stage"] = job["stage"] if job["stage"]!="intake" else "verification"
            job["stages"][job["stage"]] = "RUNNING"
            save(queue, path, job)
        callback = callback if callback is not None else configured_callback()
        tracking = None
        if callback:
            try:
                tracking = callback.start(job)
            except Exception:
                logging.warning("Gaming callback start unconfirmed")
        try:
            request = {"schema":"v7-master-request-v1", "request_id":job["id"], "rights_confirmed":True,
                       "youtube_url":"https://www.youtube.com/watch?v="+job["video_id"],
                       "allow_download":True, "execution_mode":"private", "analysis_mode":"LOCAL_ONLY",
                       "publish_instagram":False, "publish_youtube":False}
            previous = HOME / "master" / job["video_id"] / "manifest.json"
            if previous.exists():
                policy = read(trusted(previous, private=True))
                if policy.get("video_id") != job["video_id"]:
                    raise ValueError("Saved source policy identity changed")
                request.update(target_reels=policy["target_reels"], minimum_quality_score=policy["quality_min"],
                               maximum_repair_attempts=policy["repair_max"])
            result = run(request, pipeline=True)
            measured(job, result)
        except BlockingIOError:
            job.update(state="CHECKPOINTED",code="WORKER_BUSY",reason="Waiting for the active worker to release its lock.")
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            logging.exception("V7.1 job %s failed",job["id"])
            integrity = str(error) in {"The saved source no longer matches the job","Immutable receipt changed",
                                       "Saved source policy identity changed"}
            job.update(state="HOLD" if integrity else "FAILED", code="SOURCE_INTEGRITY" if integrity else "WORKER_ERROR",
                       reason=str(error) if integrity else "The worker could not complete this stage. Check the private worker journal.",
                       retryable=not integrity)
        job["stages"][job["stage"]] = job["state"]
        job["updated"] = timestamp()
        with locked(queue / "queue.lock"):
            save(queue, path, job)
        if callback and tracking:
            try:
                callback.finish(tracking, job["state"])
            except Exception:
                logging.warning("Gaming callback completion unconfirmed")

if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["tick","start","pause","resume","retry","cancel"])
    parser.add_argument("identity", nargs="*")
    args = parser.parse_args()
    if args.action == "tick" and not args.identity:
        tick()
    elif args.action != "tick" and len(args.identity) == 3:
        print(json.dumps(receive(args.action,*args.identity)))
    else:
        parser.error("Expected video ID, job ID and execution ID")
