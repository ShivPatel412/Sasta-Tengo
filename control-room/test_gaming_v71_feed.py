from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import tempfile
import unittest

from gaming_v71_feed import latest_running_progress

class LiveTelemetryTests(unittest.TestCase):
    def test_follows_only_the_current_verified_source_journal(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            video="V7fixture01"
            sha="a"*64
            def save(path,data):
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_text(json.dumps(data))
            save(root/"master"/video/"source.json",{"video_id":video,"status":"PASS","sha256":sha})
            save(root/"p0"/sha/"journal.json",{
                "schema":"v7-p0-stage-journal-v1","operations":{"local-analysis":{"in_flight":True}}
            })
            save(root/"local-analysis"/sha/("b"*64)/"progress.json",{"verified":3,"total":10})
            now=datetime.now(timezone.utc)
            job={"video_id":video,"state":"RUNNING","updated":(now+timedelta(minutes=1)).isoformat(),
                 "stage":"verification","stages":{},"metrics":{}}
            latest_running_progress(job,root)
            self.assertEqual(job["stage"],"verification")
            job["updated"]=(now-timedelta(minutes=1)).isoformat()
            latest_running_progress(job,root)
            self.assertEqual(job["stage"],"analysis")
            self.assertEqual(job["stages"]["analysis"],"RUNNING")
            self.assertEqual(job["metrics"],{"analysis_planned":10,"analysis_complete":3})
