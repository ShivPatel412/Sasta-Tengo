"""Run with the existing V7 worker scripts and worker packages on PYTHONPATH."""
from pathlib import Path
import tempfile
import unittest

from gaming_v71_worker import read, receive, tick

VIDEO = "V7fixture01"
JOB = "bbc33bee-7ec3-4bab-ae5f-22b93860cb54"
OTHER = "bbc33bee-7ec3-4bab-ae5f-22b93860cb55"

class DashboardQueueTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.queue = Path(directory.name)

    def receive(self, action, job=JOB, execution="101"):
        return receive(action, VIDEO, job, execution, self.queue)

    def status(self):
        return read(self.queue / "feed.json")["jobs"][0]

    def test_durable_intake_and_checkpoint_safe_controls(self):
        self.assertEqual(self.receive("start")["status"], "ACCEPTED")
        self.assertEqual(self.receive("start", execution="102")["execution_id"], "101")
        self.assertEqual(self.receive("start", OTHER)["status"], "CONFLICT")
        self.assertEqual(self.receive("pause")["status"], "ACCEPTED")
        self.assertEqual(self.status()["stages"]["intake"], "COMPLETED")
        tick(self.queue, run=lambda *_a, **_kw: self.fail("Paused job ran"))
        self.assertEqual(self.receive("resume")["status"], "ACCEPTED")
        self.assertEqual(self.receive("cancel")["status"], "ACCEPTED")
        tick(self.queue, run=lambda *_a, **_kw: self.fail("Cancelled job ran"))

    def test_local_hold_projects_only_measured_data(self):
        self.receive("start")
        def run(request, *, pipeline):
            self.assertTrue(pipeline)
            self.assertEqual(request["analysis_mode"], "LOCAL_ONLY")
            self.assertFalse(request["publish_youtube"] or request["publish_instagram"])
            return {"coverage":{"status":"COMPLETE","planned":17,"complete":17,"invalid":[]},
                    "downloaded_bytes_this_run":0,"pipeline":{"status":"HOLD","stages":{"local_analysis":{
                        "status":"COMPLETE","completed_segments":17,"total_segments":17,"rendered_count":0}}}}
        tick(self.queue,run=run)
        job=self.status()
        self.assertEqual(job["state"],"HOLD")
        self.assertEqual(job["stages"]["selection"],"HOLD")
        self.assertEqual(job["stages"]["download"],"SKIPPED")
        self.assertEqual(job["metrics"]["rendered"],0)
        self.assertEqual(job["metrics"]["segments_reused"],17)
        self.assertNotIn("retry",job["actions"])

    def test_failed_retry_uses_same_job_and_hides_private_errors(self):
        self.receive("start")
        def fail(*_a, **_kw):
            raise OSError("/private/worker/receipt")
        with self.assertLogs(level="ERROR"):
            tick(self.queue,run=fail)
        self.assertIn("retry",self.status()["actions"])
        self.assertNotIn("/private",self.status()["reason"])
        self.assertEqual(self.receive("retry")["status"],"ACCEPTED")
        self.assertEqual(self.status()["id"],JOB)
        self.assertEqual(self.status()["attempts"],1)

    def test_untrusted_identifiers_and_actions_reject(self):
        for action, video, job in [("publish",VIDEO,JOB),("start","../../path",JOB),("start",VIDEO,"bad")]:
            with self.assertRaises(ValueError):
                receive(action,video,job,"101",self.queue)
        self.assertFalse(list(self.queue.glob("*.json")))
