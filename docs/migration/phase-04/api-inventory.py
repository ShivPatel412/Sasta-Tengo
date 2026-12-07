#!/usr/bin/env python3
"""Compare tracked Next.js route files and their exported methods."""
import re
import subprocess

BASELINE = "37ef8888ea759d927364a4cdbfae9576e97fe392"
METHODS = r"GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS"


def git(*args):
    return subprocess.check_output(["git", *args], text=True)


def routes(ref):
    names = git("ls-tree", "-r", "--name-only", ref, "app/api").splitlines()
    return {name: git("show", f"{ref}:{name}") for name in names if re.search(r"/route\.[jt]sx?$", name)}


def methods(source):
    if source is None:
        return "—"
    found = set(re.findall(rf"export\s+(?:async\s+)?(?:const|function)\s+({METHODS})\b", source))
    for block in re.findall(r"export\s*\{([^}]+)\}", source):
        for item in block.split(","):
            name = item.strip().split()[-1]
            if re.fullmatch(METHODS, name):
                found.add(name)
    return ", ".join(sorted(found)) if found else "See source"


def evidence(path):
    if path == "/api/admin/[...path]":
        return "HTTP for sessions, stats, projects/types and appointment/lead subsets"
    if path == "/api/v1/[...path]":
        return "HTTP for project/service reads and all three write types. Experience/education methods inventoried"
    if path in {"/api/jobs/projects", "/api/submit-rsvp", "/api/jobs/whatsapp-leads", "/api/jobs/notifications",
                "/api/admin/project-drafts/[[...path]]", "/api/admin/forms", "/api/admin/whatsapp-leads", "/api/admin/upload", "/api/media/[category]/[filename]"}:
        return "Isolated HTTP with payload, state or byte assertions"
    if path == "/api/admin/github-import":
        return "Mocked GitHub adapter coverage. Authenticated provider call pending"
    if path.startswith("/api/job-hunter/"):
        return "Source inventory. Supabase/worker end-to-end pending"
    if "/gaming-" in path or "funny-reels" in path:
        return "Source inventory. Historical media/worker end-to-end pending"
    return "Source inventory. No Phase 4 HTTP acceptance claim"


baseline, current = routes(BASELINE), routes("HEAD")
print("# ST-12 • Next.js API route acceptance matrix\n")
print("Historical source reference " + BASELINE + ". Vercel is paused. This comparison cannot identify Vercel Project Settings, external serverless rewrites or runtime-only settings.\n")
print(f"Tracked route files: {len(baseline)} historical, {len(current)} Studio. A catch-all route can expose multiple resource contracts.\n")
print("| Route pattern | Vercel exports | Studio exports | Source | Verification |")
print("|---|---|---|---|---|")
for name in sorted(baseline.keys() | current.keys()):
    before, after = baseline.get(name), current.get(name)
    path = name.removeprefix("app").rsplit("/", 1)[0]
    status = "Added" if before is None else "Removed" if after is None else "Unchanged" if before == after else "Changed"
    print(f"| {path} | {methods(before)} | {methods(after)} | {status} | {evidence(path)} |")
