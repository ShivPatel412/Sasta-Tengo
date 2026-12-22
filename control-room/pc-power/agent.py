"""Restricted Windows power worker. No listener, shell, arbitrary commands or credentials."""
import argparse
import datetime as dt
import fcntl
import glob
import json
import os
from pathlib import Path
import sqlite3
import stat
import subprocess
import time
import uuid

WINDOWS = Path('/mnt/c/Windows/System32')
COMMANDS = {
    'restart': [str(WINDOWS / 'shutdown.exe'), '/r', '/t', '0'],
    'shutdown': [str(WINDOWS / 'shutdown.exe'), '/s', '/t', '0'],
}


def interop_environment():
    env = os.environ.copy()
    candidates = [env.get('WSL_INTEROP', '')] + sorted(glob.glob('/run/WSL/*_interop'))
    for candidate in candidates:
        try:
            if stat.S_ISSOCK(os.stat(candidate).st_mode):
                env['WSL_INTEROP'] = candidate
                break
        except OSError:
            continue
    return env


def windows_ready():
    try:
        result = subprocess.run([str(WINDOWS / 'whoami.exe'), '/priv'], env=interop_environment(),
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5, check=False)
        return result.returncode == 0 and b'SeShutdownPrivilege' in result.stdout
    except (OSError, subprocess.SubprocessError):
        return False


def execute(action):
    # /t > 0 implies /f on Windows. Use /t 0 and never force-close applications.
    return subprocess.run(COMMANDS[action], env=interop_environment(), stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL, timeout=8, check=False).returncode


def read_json(file):
    fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > 4096:
            raise ValueError('Invalid record')
        return json.loads(source.read(4097))


def atomic_json(file, value):
    temporary = file.with_name(file.name + '.' + str(uuid.uuid4()) + '.tmp')
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        with os.fdopen(fd, 'w') as target:
            json.dump(value, target)
            target.flush()
            os.fsync(target.fileno())
        os.replace(temporary, file)
    finally:
        temporary.unlink(missing_ok=True)


def valid_request(value, identifier, now):
    keys = {'version', 'id', 'owner_id', 'action', 'confirmed', 'created_at', 'expires_at'}
    if not isinstance(value, dict) or set(value) != keys:
        return False
    try:
        return (str(uuid.UUID(identifier)) == identifier and value['id'] == identifier
                and type(value['version']) is int and value['version'] == 1
                and value['action'] in COMMANDS and value['confirmed'] is True
                and isinstance(value['owner_id'], str) and value['owner_id'].isascii()
                and value['owner_id'].isdigit() and 0 < len(value['owner_id']) <= 20
                and type(value['created_at']) is int and type(value['expires_at']) is int
                and 0 < value['expires_at'] - value['created_at'] <= 45000
                and value['created_at'] <= now + 5000)
    except (ValueError, TypeError, KeyError):
        return False


class PowerAgent:
    def __init__(self, queue, private, mode='dry-run', run=execute, probe=windows_ready,
                 clock=lambda: int(time.time() * 1000), handoff=lambda: time.sleep(3)):
        if mode not in ('dry-run', 'live'):
            raise ValueError('Invalid mode')
        self.queue, self.private = Path(queue), Path(private)
        self.mode, self.run, self.probe, self.clock, self.handoff = mode, run, probe, clock, handoff
        self.started_at = self.clock()
        self.lock = open(self.private / 'agent.lock', 'a')
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.lock.close()
            raise
        self.db = sqlite3.connect(self.private / 'ledger.sqlite3')
        self.db.execute('PRAGMA synchronous=FULL')
        self.db.execute('CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, action TEXT, state TEXT)')
        self.db.execute("UPDATE requests SET state='uncertain' WHERE state='claimed'")
        self.db.commit()

    def close(self):
        self.db.close()
        self.lock.close()

    def result(self, identifier, action, state):
        file = self.queue / (identifier + '.result.json')
        value = {'version': 1, 'id': identifier, 'action': action, 'state': state}
        try:
            if read_json(file) == value:
                return
        except (OSError, ValueError, TypeError):
            pass
        atomic_json(file, value)

    def tick(self):
        ready = self.probe()
        now = self.clock()
        atomic_json(self.queue / 'heartbeat.json', {'version': 1, 'ready': ready, 'mode': self.mode,
                    'checked_at': dt.datetime.fromtimestamp(now / 1000, dt.timezone.utc).isoformat()})
        for file in sorted(self.queue.glob('*.request.json'))[:1000]:
            now = self.clock()
            identifier = file.name.removesuffix('.request.json')
            try:
                request = read_json(file)
                if not valid_request(request, identifier, now):
                    continue
            except (OSError, ValueError, TypeError):
                continue  # A request may still be in the writer's fsync; never execute partial data.
            action = request['action']
            existing = self.db.execute('SELECT action,state FROM requests WHERE id=?', (identifier,)).fetchone()
            if existing:
                if existing[0] == action:
                    self.result(identifier, action, existing[1])
                continue
            if request['expires_at'] <= now or request['created_at'] < self.started_at:
                state = 'expired'
            elif not ready:
                state = 'failed'
            elif self.mode == 'dry-run':
                state = 'simulated'
            else:
                state = 'claimed'
            self.db.execute('INSERT INTO requests VALUES (?,?,?)', (identifier, action, state))
            self.db.commit()  # Durable claim BEFORE any OS power command; a crash must not replay it.
            if state != 'claimed':
                self.result(identifier, action, state)
                continue
            self.result(identifier, action, 'accepted')
            self.handoff()  # Give the app time to read the acknowledgement before the network disappears.
            try:
                if request['expires_at'] <= self.clock():
                    state = 'expired'
                else:
                    code = self.run(action)
                    state = 'accepted' if code == 0 else 'failed'
            except subprocess.TimeoutExpired:
                state = 'uncertain'
            except OSError:
                state = 'failed'
            self.db.execute('UPDATE requests SET state=? WHERE id=?', (state, identifier))
            self.db.commit()
            self.result(identifier, action, state)
            break  # At most one new live power request per worker cycle.


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--queue', default='/var/lib/shiv-pc-power/queue')
    parser.add_argument('--private', default='/var/lib/shiv-pc-power/private')
    parser.add_argument('--mode', choices=['dry-run', 'live'], default='dry-run')
    parser.add_argument('--once', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    agent = PowerAgent(args.queue, args.private, mode=args.mode)
    try:
        while True:
            agent.tick()
            if args.once:
                break
            time.sleep(2)
    finally:
        agent.close()


if __name__ == '__main__':
    main()
