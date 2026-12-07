#!/usr/bin/env python3
"""Deduplicate a staged monitor's state changes. Emits only fixed check names."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("state_file", type=Path)
parser.add_argument("probe", nargs=argparse.REMAINDER)
args = parser.parse_args()
if not args.probe:
    parser.error("a probe command is required")
if not args.state_file.parent.is_dir():
    parser.error("state directory must already exist")
os.umask(0o077)
with args.state_file.with_suffix(".lock").open("a") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    try:
        previous = set(json.loads(args.state_file.read_text()))
    except FileNotFoundError:
        previous = set()
    try:
        result = subprocess.run(args.probe, capture_output=True, text=True, timeout=60)
        current = set(re.findall(r"(?m)^FAIL ([a-z][a-z0-9-]{0,60})$", result.stdout))
        if result.returncode and not current:
            current.add("probe-execution")
    except (OSError, subprocess.TimeoutExpired):
        current = {"probe-execution"}
    for check in sorted(current - previous):
        print("ALERT", check)
    for check in sorted(previous - current):
        print("RECOVERED", check)
    with tempfile.NamedTemporaryFile(dir=args.state_file.parent, mode="w", delete=False) as temporary:
        json.dump(sorted(current), temporary)
    os.replace(temporary.name, args.state_file)
