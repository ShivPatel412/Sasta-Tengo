"""Upload only the collector's sanitized status snapshot to the self-hosted Studio control room."""
import datetime as dt
import json
import os
from pathlib import Path
from urllib.parse import urlparse
import urllib.request
import urllib.error

DEFAULT_PUSH_URL = 'https://studio.shivpatel.in/api/control-room/snapshot'
MAX_SNAPSHOT_BYTES = 2_000_000
MAX_AGE_SECONDS = 110


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def validate_push_url(raw_url: str) -> str:
    parsed = urlparse(raw_url)
    if parsed.scheme == 'https' and parsed.hostname in {'studio.shivpatel.in'}:
        if parsed.path == '/api/control-room/snapshot' and not parsed.query and not parsed.fragment:
            return raw_url
    if parsed.scheme == 'http' and parsed.hostname in {'127.0.0.1', 'localhost'} or (
        parsed.scheme == 'http' and (parsed.hostname or '').startswith('p5')
    ):
        if parsed.path == '/api/control-room/snapshot' and not parsed.query and not parsed.fragment:
            return raw_url
    raise RuntimeError('Disallowed CONTROL_ROOM_PUSH_URL target')


def build_payload(snapshot_path: Path, now_ts: float | None = None) -> bytes:
    if snapshot_path.is_symlink() or not snapshot_path.is_file():
        raise RuntimeError('Snapshot path is missing or invalid')
    if snapshot_path.stat().st_size > MAX_SNAPSHOT_BYTES:
        raise RuntimeError('Status snapshot exceeds size limit')
    data = json.loads(snapshot_path.read_text(encoding='utf-8'))
    updated_raw = data.get('updated_at')
    if not isinstance(updated_raw, str):
        raise RuntimeError('Snapshot missing updated_at')
    updated = dt.datetime.fromisoformat(updated_raw.replace('Z', '+00:00'))
    now = now_ts if now_ts is not None else dt.datetime.now(dt.timezone.utc).timestamp()
    age = now - updated.timestamp()
    if age > MAX_AGE_SECONDS or age < -30:
        raise RuntimeError(f'Status snapshot is stale or skewed (age_s={int(age)})')
    allowed = ['updated_at', 'source_updated_at', 'n8n', 'codex', 'storage', 'hdd', 'cloud', 'services', 'errors', 'automations']
    return json.dumps({k: data[k] for k in allowed if k in data}).encode('utf-8')


def main():
    key = os.environ.get('CONTROL_ROOM_PUSH_KEY', '')
    if len(key) < 32:
        raise RuntimeError('Status upload key is missing')
    target_url = validate_push_url(os.environ.get('CONTROL_ROOM_PUSH_URL', DEFAULT_PUSH_URL))
    snapshot_path = Path(os.environ.get('CONTROL_ROOM_SNAPSHOT_PATH', '/var/lib/shiv-control/snapshot.json'))
    payload = build_payload(snapshot_path)

    request = urllib.request.Request(
        target_url,
        data=payload,
        method='POST',
        headers={
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + key,
            'User-Agent': 'ShivControlRoom/2.0',
        },
    )
    with urllib.request.build_opener(NoRedirect).open(request, timeout=20) as response:
        if response.status != 200:
            raise RuntimeError(f'Status upload rejected: HTTP {response.status}')
    print('Status snapshot uploaded')


if __name__ == '__main__':
    try:
        main()
    except urllib.error.HTTPError as error:
        raise SystemExit('Status upload failed: HTTP ' + str(error.code))
    except Exception as error:
        raise SystemExit(f'Status upload failed: {type(error).__name__}: {error}')
