import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
import uuid

spec = importlib.util.spec_from_file_location('power_agent', Path(__file__).with_name('agent.py'))
agent = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent)


class PowerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.queue = self.root / 'queue'
        self.private = self.root / 'private'
        self.queue.mkdir()
        self.private.mkdir()
        self.now = 1800000000000
        self.calls = []
        self.worker = agent.PowerAgent(self.queue, self.private, mode='live',
            run=lambda action: self.calls.append(action) or 0, probe=lambda: True,
            clock=lambda: self.now, handoff=lambda: None)

    def tearDown(self):
        self.worker.close()
        self.temp.cleanup()

    def request(self, **changes):
        identifier = str(uuid.uuid4())
        row = dict(version=1, id=identifier, owner_id='7', action='restart', confirmed=True,
                   created_at=self.now, expires_at=self.now + 45000)
        row.update(changes)
        (self.queue / (identifier + '.request.json')).write_text(json.dumps(row))
        return identifier

    def result(self, identifier):
        return json.loads((self.queue / (identifier + '.result.json')).read_text())['state']

    def test_success_is_accepted_not_completed_and_never_replayed(self):
        identifier = self.request()
        self.worker.tick()
        self.worker.tick()
        self.assertEqual(self.calls, ['restart'])
        self.assertEqual(self.result(identifier), 'accepted')

    def test_invalid_expired_and_unconfirmed_requests_never_execute(self):
        expired = self.request(created_at=self.now - 50000, expires_at=self.now - 5000)
        for changes in [dict(action='powershell.exe'), dict(confirmed=False), dict(command='anything'),
                        dict(created_at=self.now + 60000, expires_at=self.now + 65000)]:
            self.request(**changes)
        (self.queue / (str(uuid.uuid4()) + '.request.json')).write_text('{partial')
        self.worker.tick()
        self.assertEqual(self.calls, [])
        self.assertEqual(self.result(expired), 'expired')

    def test_offline_and_dry_run_do_not_call_windows_power(self):
        identifier = self.request()
        self.worker.probe = lambda: False
        self.worker.tick()
        self.assertEqual(self.result(identifier), 'failed')
        self.worker.probe = lambda: True
        self.worker.mode = 'dry-run'
        identifier = self.request(action='shutdown')
        self.worker.tick()
        self.assertEqual(self.result(identifier), 'simulated')
        self.assertEqual(self.calls, [])

    def test_crash_claim_and_pre_start_requests_are_not_replayed(self):
        identifier = self.request()
        self.worker.db.execute('INSERT INTO requests VALUES (?,?,?)', (identifier, 'restart', 'claimed'))
        self.worker.db.commit()
        self.worker.close()
        self.worker = agent.PowerAgent(self.queue, self.private, mode='live',
            run=lambda action: self.calls.append(action), probe=lambda: True,
            clock=lambda: self.now + 1, handoff=lambda: None)
        before_start = self.request()
        self.worker.tick()
        self.assertEqual(self.result(identifier), 'uncertain')
        self.assertEqual(self.result(before_start), 'expired')
        self.assertEqual(self.calls, [])

    def test_symlinks_and_second_worker_are_rejected(self):
        identifier = str(uuid.uuid4())
        outside = self.root / 'outside.json'
        outside.write_text('{}')
        (self.queue / (identifier + '.request.json')).symlink_to(outside)
        self.worker.tick()
        self.assertEqual(self.calls, [])
        with self.assertRaises(BlockingIOError):
            agent.PowerAgent(self.queue, self.private)

    def test_windows_commands_never_force_close_apps_or_use_a_shell(self):
        self.assertEqual(set(agent.COMMANDS), {'restart', 'shutdown'})
        for command in agent.COMMANDS.values():
            self.assertTrue(command[0].endswith('/shutdown.exe'))
            self.assertNotIn('/f', command)
            self.assertEqual(command[-2:], ['/t', '0'])

    def test_expiring_during_handoff_never_executes(self):
        identifier = self.request()
        def expire():
            self.now += 46000
        self.worker.handoff = expire
        self.worker.tick()
        self.assertEqual(self.result(identifier), 'expired')
        self.assertEqual(self.calls, [])


if __name__ == '__main__':
    unittest.main()
