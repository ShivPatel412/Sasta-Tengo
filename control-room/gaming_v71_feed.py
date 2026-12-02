"""Read only the V7.1 dashboard projection from the private worker queue."""
import json
from pathlib import Path

FEED = Path("/home/patelsastatengo/projects/shiv-os-gaming-v7/jobs/cdx-production-v1/dashboard-v71/feed.json")

def gaming_v71_feed(result, path=FEED):
    try:
        with path.open("rb") as stream:
            raw = stream.read(200_001)
        if len(raw)>200_000:
            raise ValueError("Dashboard feed exceeds limit")
        feed = json.loads(raw)
        if feed.get("schema") != "v7-dashboard-feed-v1" or not isinstance(feed.get("jobs"), list):
            raise ValueError("Dashboard feed schema mismatch")
        result.setdefault("automations", {})["gaming_v71"] = feed
    except (OSError, ValueError):
        result["errors"]["gaming_v71"] = "StatusUnavailable"
